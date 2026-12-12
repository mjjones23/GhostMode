/**
 * Offline sync queue (Batch 4).
 * Queues account-linked sync ops while offline and flushes when connectivity returns.
 * Never stores passwords or credentials in the queue.
 * Ops are uid-scoped so account switches cannot flush another user's work.
 */

import { isCloudSyncEnabled } from '../config/cloudFlags';
import { redactForLogs } from '../utils/authErrors';

const QUEUE_KEY = '@ghostmode/offline_sync_queue';
const MAX_QUEUE = 50;

async function readQueue() {
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeQueue(items) {
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(items.slice(0, MAX_QUEUE)));
}

function sanitizeOp(op) {
  if (!op || typeof op !== 'object') return null;
  const type = String(op.type || '').trim();
  if (!['upload', 'download', 'deleteCloud'].includes(type)) return null;
  const uid = String(op.uid || '').trim();
  if (!uid || uid.startsWith('local:')) return null;
  return {
    id: op.id || `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    uid,
    createdAt: op.createdAt || new Date().toISOString(),
    attempts: Number(op.attempts) || 0,
    lastError: op.lastError ? String(op.lastError).slice(0, 200) : null,
  };
}

export async function getOfflineSyncQueue() {
  return readQueue();
}

export async function enqueueOfflineSyncOp(op) {
  if (!isCloudSyncEnabled()) {
    return { ok: false, skipped: true, reason: 'CLOUD_SYNC_ENABLED is false.' };
  }
  const safe = sanitizeOp(op);
  if (!safe || !safe.uid) {
    return { ok: false, error: 'Invalid sync operation.' };
  }
  const queue = await readQueue();
  // Drop any ops for other accounts when enqueueing for the active uid.
  const sameAccount = queue.filter((item) => item.uid === safe.uid);
  const deduped = sameAccount.filter(
    (item) => !(item.type === safe.type && item.uid === safe.uid)
  );
  deduped.push(safe);
  await writeQueue(deduped);
  return { ok: true, queueSize: deduped.length, op: safe };
}

export async function clearOfflineSyncQueue() {
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  await AsyncStorage.removeItem(QUEUE_KEY);
  return { ok: true };
}

/**
 * Keep only ops for activeUid. Clears the whole queue when activeUid is empty
 * (logout / no signed-in cloud user).
 */
export async function isolateOfflineSyncQueueForUid(activeUid) {
  const uid = String(activeUid || '').trim();
  if (!uid || uid.startsWith('local:')) {
    await clearOfflineSyncQueue();
    return { ok: true, cleared: true, kept: 0 };
  }
  const queue = await readQueue();
  const kept = queue.filter((item) => item.uid === uid);
  const removed = queue.length - kept.length;
  await writeQueue(kept);
  return { ok: true, cleared: false, kept: kept.length, removed };
}

/**
 * Flush queued ops using provided handlers.
 * When activeUid is set, only that account's ops run — others are dropped.
 */
export async function flushOfflineSyncQueue({
  upload,
  download,
  deleteCloud,
  maxAttempts = 5,
  activeUid = null,
} = {}) {
  if (!isCloudSyncEnabled()) {
    return { ok: false, skipped: true, reason: 'CLOUD_SYNC_ENABLED is false.' };
  }

  let queue = await readQueue();
  if (activeUid) {
    const uid = String(activeUid).trim();
    const foreign = queue.filter((item) => item.uid !== uid);
    queue = queue.filter((item) => item.uid === uid);
    if (foreign.length) {
      // Never execute another account's pending ops.
      await writeQueue(queue);
    }
  }

  if (!queue.length) {
    return { ok: true, processed: 0, remaining: 0, results: [] };
  }

  const remaining = [];
  const results = [];

  for (const op of queue) {
    try {
      let result;
      if (op.type === 'upload' && typeof upload === 'function') {
        result = await upload(op.uid);
      } else if (op.type === 'download' && typeof download === 'function') {
        result = await download(op.uid);
      } else if (op.type === 'deleteCloud' && typeof deleteCloud === 'function') {
        result = await deleteCloud(op.uid);
      } else {
        throw new Error('Handler missing for operation.');
      }
      if (result && result.ok === false && !result.skipped) {
        throw new Error(result.error || result.reason || 'Operation failed');
      }
      results.push({ id: op.id, ok: true, type: op.type, uid: op.uid });
    } catch (error) {
      const attempts = (op.attempts || 0) + 1;
      const failed = {
        ...op,
        attempts,
        lastError: String(error?.message || 'failed').slice(0, 200),
      };
      results.push({
        id: op.id,
        ok: false,
        type: op.type,
        uid: op.uid,
        error: failed.lastError,
      });
      if (attempts < maxAttempts) {
        remaining.push(failed);
      }
    }
  }

  await writeQueue(remaining);
  return {
    ok: true,
    processed: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    remaining: remaining.length,
    results: results.map((r) => redactForLogs(r)),
  };
}

export const OFFLINE_SYNC_QUEUE_KEY = QUEUE_KEY;

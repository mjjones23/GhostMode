/**
 * Account-linked Firestore storage (Batch 3–4).
 *
 * Writes stay blocked while CLOUD_SYNC_ENABLED / CLOUD_MIGRATION_ENABLED are false
 * (migration flag required for full upload/migrate; sync flag required for download/delete).
 *
 * Path model:
 *   users/{uid}
 *   users/{uid}/data/journal|moods|plans|memories|settings|reasons|achievements|weeklyReport
 *
 * Never stores passwords or password hashes.
 */

import {
  CLOUD_DATA_SCHEMA_VERSION,
  isCloudMigrationEnabled,
  isCloudSyncEnabled,
} from '../config/cloudFlags';
import {
  applyCloudPayloadToLocal,
  buildLocalCloudPayload,
  mergeByTimestamp,
  validateCloudPayload,
} from '../utils/cloudMigration';
import { ensureFirestore, getFirebaseBootstrapStatus } from './firebaseApp';
import {
  enqueueOfflineSyncOp,
  flushOfflineSyncQueue,
  isolateOfflineSyncQueueForUid,
  clearOfflineSyncQueue,
} from './offlineSyncQueue';
import {
  clearLocalMigrationBackup,
} from '../utils/cloudMigration';

export const FIRESTORE_COLLECTIONS = {
  users: 'users',
  data: 'data',
};

export const FIRESTORE_DATA_DOCS = [
  'journal',
  'moods',
  'plans',
  'memories',
  'settings',
  'reasons',
  'achievements',
  'weeklyReport',
];

export function getFirestoreSyncStatus() {
  const bootstrap = getFirebaseBootstrapStatus();
  return {
    syncEnabled: isCloudSyncEnabled(),
    migrationEnabled: isCloudMigrationEnabled(),
    envConfigured: bootstrap.envConfigured,
    ready: bootstrap.syncReady,
    schemaVersion: CLOUD_DATA_SCHEMA_VERSION,
    paths: {
      profile: 'users/{uid}',
      journal: 'users/{uid}/data/journal',
      moods: 'users/{uid}/data/moods',
      plans: 'users/{uid}/data/plans',
      memories: 'users/{uid}/data/memories',
      settings: 'users/{uid}/data/settings',
      reasons: 'users/{uid}/data/reasons',
      achievements: 'users/{uid}/data/achievements',
      weeklyReport: 'users/{uid}/data/weeklyReport',
    },
  };
}

function assertSafeUid(uid) {
  const id = String(uid || '').trim();
  if (!id || id.length > 128) return null;
  if (!/^[A-Za-z0-9:_-]+$/.test(id)) return null;
  if (id.startsWith('local:')) return null;
  return id;
}

function dataDocRef(db, uid, docId) {
  const { doc } = require('firebase/firestore');
  return doc(
    db,
    FIRESTORE_COLLECTIONS.users,
    uid,
    FIRESTORE_COLLECTIONS.data,
    docId
  );
}

/**
 * Dry-run preview of what would be written for an account.
 * Does not touch Firestore.
 */
export async function previewFirestoreUpload(uid) {
  const safeUid = assertSafeUid(uid);
  const payload = await buildLocalCloudPayload();
  const validation = validateCloudPayload(payload);
  return {
    ok: validation.ok,
    error: validation.error || null,
    uid: safeUid,
    wouldWrite: false,
    syncEnabled: isCloudSyncEnabled(),
    migrationEnabled: isCloudMigrationEnabled(),
    counts: {
      journal: payload.data.journal?.length || 0,
      moods: payload.data.moods?.length || 0,
      memories: payload.data.coachMemories?.length || 0,
      reasons: payload.data.reasons?.length || 0,
      planDays: payload.data.dailyPlans
        ? Object.keys(payload.data.dailyPlans).length
        : 0,
      hasAchievements: Boolean(payload.data.achievements),
      hasWeeklyReport: Boolean(payload.data.weeklyReport),
    },
  };
}

async function writePayloadToFirestore(db, safeUid, payload) {
  const { doc, setDoc, serverTimestamp } = require('firebase/firestore');
  const userRef = doc(db, FIRESTORE_COLLECTIONS.users, safeUid);

  await setDoc(
    userRef,
    {
      schemaVersion: CLOUD_DATA_SCHEMA_VERSION,
      updatedAt: serverTimestamp(),
      mainGoal: payload.data.mainGoal || null,
      noContactStart: payload.data.noContactStart || null,
    },
    { merge: true }
  );

  await setDoc(dataDocRef(db, safeUid, 'journal'), {
    items: payload.data.journal || [],
    updatedAt: serverTimestamp(),
  });
  await setDoc(dataDocRef(db, safeUid, 'moods'), {
    items: payload.data.moods || [],
    updatedAt: serverTimestamp(),
  });
  await setDoc(dataDocRef(db, safeUid, 'plans'), {
    items: payload.data.dailyPlans || {},
    updatedAt: serverTimestamp(),
  });
  await setDoc(dataDocRef(db, safeUid, 'memories'), {
    items: payload.data.coachMemories || [],
    enabled: Boolean(payload.data.coachMemoryEnabled),
    contextShare: Boolean(payload.data.coachContextShare),
    updatedAt: serverTimestamp(),
  });
  await setDoc(dataDocRef(db, safeUid, 'settings'), {
    reminder: payload.data.reminder || null,
    updatedAt: serverTimestamp(),
  });
  await setDoc(dataDocRef(db, safeUid, 'reasons'), {
    items: payload.data.reasons || [],
    updatedAt: serverTimestamp(),
  });
  await setDoc(dataDocRef(db, safeUid, 'achievements'), {
    state: payload.data.achievements || null,
    updatedAt: serverTimestamp(),
  });
  await setDoc(dataDocRef(db, safeUid, 'weeklyReport'), {
    report: payload.data.weeklyReport || null,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Uploads account-linked data to Firestore.
 * Hard no-op until both sync and migration flags are enabled.
 */
export async function uploadAccountDataToFirestore(uid, { enqueueIfOffline = true } = {}) {
  if (!isCloudSyncEnabled() || !isCloudMigrationEnabled()) {
    return {
      ok: false,
      skipped: true,
      reason:
        'Firestore uploads are disabled until CLOUD_SYNC_ENABLED and CLOUD_MIGRATION_ENABLED pass security review.',
    };
  }

  const safeUid = assertSafeUid(uid);
  if (!safeUid) {
    return { ok: false, error: 'Valid Firebase uid is required.' };
  }

  const dbResult = ensureFirestore();
  if (!dbResult.ok) {
    if (enqueueIfOffline) {
      await enqueueOfflineSyncOp({ type: 'upload', uid: safeUid });
      return {
        ok: false,
        queued: true,
        reason: dbResult.reason,
        error: dbResult.error,
      };
    }
    return { ok: false, reason: dbResult.reason, error: dbResult.error };
  }

  const payload = await buildLocalCloudPayload();
  const validation = validateCloudPayload(payload);
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }

  try {
    await writePayloadToFirestore(dbResult.db, safeUid, payload);
    return { ok: true, uid: safeUid, written: true };
  } catch (error) {
    if (enqueueIfOffline) {
      await enqueueOfflineSyncOp({ type: 'upload', uid: safeUid });
      return {
        ok: false,
        queued: true,
        error: error?.message || 'Upload failed.',
      };
    }
    return { ok: false, error: error?.message || 'Upload failed.' };
  }
}

/**
 * Download account-linked cloud data (owner uid only).
 */
export async function downloadAccountDataFromFirestore(uid) {
  if (!isCloudSyncEnabled()) {
    return {
      ok: false,
      skipped: true,
      reason: 'CLOUD_SYNC_ENABLED is false.',
    };
  }

  const safeUid = assertSafeUid(uid);
  if (!safeUid) {
    return { ok: false, error: 'Valid Firebase uid is required.' };
  }

  const dbResult = ensureFirestore();
  if (!dbResult.ok) {
    return { ok: false, reason: dbResult.reason, error: dbResult.error };
  }

  const { doc, getDoc } = require('firebase/firestore');
  const userSnap = await getDoc(doc(dbResult.db, FIRESTORE_COLLECTIONS.users, safeUid));
  const profile = userSnap.exists() ? userSnap.data() : {};

  const readDoc = async (id) => {
    const snap = await getDoc(dataDocRef(dbResult.db, safeUid, id));
    return snap.exists() ? snap.data() : null;
  };

  const [journal, moods, plans, memories, settings, reasons, achievements, weeklyReport] =
    await Promise.all([
      readDoc('journal'),
      readDoc('moods'),
      readDoc('plans'),
      readDoc('memories'),
      readDoc('settings'),
      readDoc('reasons'),
      readDoc('achievements'),
      readDoc('weeklyReport'),
    ]);

  const payload = {
    schemaVersion: profile.schemaVersion || CLOUD_DATA_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      journal: journal?.items || [],
      moods: moods?.items || [],
      dailyPlans: plans?.items || {},
      coachMemories: memories?.items || [],
      coachMemoryEnabled: Boolean(memories?.enabled),
      coachContextShare: Boolean(memories?.contextShare),
      reminder: settings?.reminder || null,
      reasons: reasons?.items || [],
      achievements: achievements?.state || null,
      weeklyReport: weeklyReport?.report || null,
      mainGoal: profile.mainGoal || null,
      noContactStart: profile.noContactStart || null,
    },
  };

  const validation = validateCloudPayload(payload);
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }

  return { ok: true, uid: safeUid, payload };
}

/**
 * Pull cloud data and merge into local storage (local/timestamp-aware; never wipes credentials).
 */
export async function syncCloudToLocal(uid, { strategy = 'timestamp' } = {}) {
  const downloaded = await downloadAccountDataFromFirestore(uid);
  if (!downloaded.ok) return downloaded;

  if (strategy === 'timestamp') {
    const localPayload = await buildLocalCloudPayload({ includeCoachMemories: true });
    const cloud = downloaded.payload.data;
    const merged = {
      ...downloaded.payload,
      data: {
        ...cloud,
        journal: mergeByTimestamp(localPayload.data.journal, cloud.journal),
        moods: mergeByTimestamp(localPayload.data.moods, cloud.moods),
        reasons: mergeByTimestamp(localPayload.data.reasons, cloud.reasons),
        coachMemories: cloud.coachMemoryEnabled
          ? mergeByTimestamp(localPayload.data.coachMemories, cloud.coachMemories)
          : localPayload.data.coachMemories,
        dailyPlans: {
          ...(cloud.dailyPlans || {}),
          ...(localPayload.data.dailyPlans || {}),
        },
        achievements: localPayload.data.achievements || cloud.achievements,
        noContactStart:
          localPayload.data.noContactStart || cloud.noContactStart,
        mainGoal: localPayload.data.mainGoal || cloud.mainGoal,
        reminder: localPayload.data.reminder || cloud.reminder,
      },
    };
    const applied = await applyCloudPayloadToLocal(merged, { mode: 'replace' });
    return { ok: applied.ok, error: applied.error, merged: true, uid };
  }

  const applied = await applyCloudPayloadToLocal(downloaded.payload, {
    mode: 'merge',
  });
  return { ok: applied.ok, error: applied.error, merged: true, uid };
}

function isBenignDeleteError(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || '').toLowerCase();
  return (
    code === 'not-found' ||
    message.includes('not found') ||
    message.includes('no document')
  );
}

/**
 * Delete all cloud documents for the signed-in uid.
 * Does not delete local data.
 * Reports partial failures instead of claiming full success.
 */
export async function deleteAccountCloudData(uid) {
  if (!isCloudSyncEnabled()) {
    return {
      ok: false,
      skipped: true,
      reason: 'CLOUD_SYNC_ENABLED is false.',
    };
  }

  const safeUid = assertSafeUid(uid);
  if (!safeUid) {
    return { ok: false, error: 'Valid Firebase uid is required.' };
  }

  const dbResult = ensureFirestore();
  if (!dbResult.ok) {
    return { ok: false, reason: dbResult.reason, error: dbResult.error };
  }

  const { doc, deleteDoc } = require('firebase/firestore');
  const deleted = [];
  const failed = [];

  for (const docId of FIRESTORE_DATA_DOCS) {
    try {
      await deleteDoc(dataDocRef(dbResult.db, safeUid, docId));
      deleted.push(`data/${docId}`);
    } catch (error) {
      if (!isBenignDeleteError(error)) {
        failed.push({ path: `data/${docId}`, error: String(error?.message || 'delete failed') });
      }
    }
  }

  try {
    await deleteDoc(doc(dbResult.db, FIRESTORE_COLLECTIONS.users, safeUid));
    deleted.push('users/{uid}');
  } catch (error) {
    if (!isBenignDeleteError(error)) {
      failed.push({ path: 'users/{uid}', error: String(error?.message || 'delete failed') });
    }
  }

  if (failed.length) {
    // Leave queue entry so a later flush can retry remaining deletes.
    await enqueueOfflineSyncOp({ type: 'deleteCloud', uid: safeUid });
    return {
      ok: false,
      partial: true,
      uid: safeUid,
      deleted,
      failed,
      localDataPreserved: true,
      authDeleteSafe: false,
      error: 'Some cloud records could not be deleted. Retry before removing Auth.',
    };
  }

  await isolateOfflineSyncQueueForUid(safeUid);
  await clearOfflineSyncQueue();
  await clearLocalMigrationBackup();

  return {
    ok: true,
    uid: safeUid,
    deleted: true,
    deletedPaths: deleted,
    localDataPreserved: true,
    authDeleteSafe: true,
  };
}

/**
 * Isolate cloud-bound device state after login/logout so another account
 * cannot inherit pending sync ops or migration backups.
 */
export async function isolateCloudStateForAccount(activeUid = null) {
  const isolation = await isolateOfflineSyncQueueForUid(activeUid);
  if (!activeUid) {
    await clearLocalMigrationBackup();
  }
  return { ok: true, isolation };
}

/** Flush offline queue using Firestore handlers (active account only). */
export async function flushFirestoreOfflineQueue(activeUid) {
  if (activeUid) {
    await isolateOfflineSyncQueueForUid(activeUid);
  }
  return flushOfflineSyncQueue({
    activeUid: activeUid || null,
    upload: (uid) => uploadAccountDataToFirestore(uid, { enqueueIfOffline: false }),
    download: (uid) => syncCloudToLocal(uid),
    deleteCloud: (uid) => deleteAccountCloudData(uid),
  });
}

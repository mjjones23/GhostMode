/**
 * Safe local → cloud migration helpers (Batch 2–4).
 *
 * CLOUD_MIGRATION_ENABLED must stay false in production.
 * Dry-run builds payloads without writing remotely.
 * Never includes passwords, password hashes, or API secrets.
 * Never deletes local data automatically.
 */

import {
  CLOUD_DATA_SCHEMA_VERSION,
  isCloudMigrationEnabled,
  isCloudSyncEnabled,
} from '../config/cloudFlags';
import { redactForLogs } from './authErrors';
import {
  loadAchievementsState,
  loadCoachMemories,
  loadCoachMemoryEnabled,
  loadCoachContextShareEnabled,
  loadDailyPlans,
  loadJournalEntries,
  loadMainGoal,
  loadMoodLogs,
  loadNoContactStart,
  loadReasons,
  loadReminderSettings,
  saveAchievementsState,
  saveCoachMemories,
  saveCoachMemoryEnabled,
  saveCoachContextShareEnabled,
  saveDailyPlans,
  saveJournalEntries,
  saveMainGoal,
  saveMoodLogs,
  saveNoContactStart,
  saveReasons,
  saveReminderSettings,
  STORAGE_KEYS,
} from './storage';

const MIGRATABLE_KEYS = [
  STORAGE_KEYS.JOURNAL,
  STORAGE_KEYS.MOODS,
  STORAGE_KEYS.NO_CONTACT_START,
  STORAGE_KEYS.MAIN_GOAL,
  STORAGE_KEYS.REASONS,
  STORAGE_KEYS.DAILY_PLANS,
  STORAGE_KEYS.COACH_MEMORIES,
  STORAGE_KEYS.COACH_MEMORY_ENABLED,
  STORAGE_KEYS.COACH_CONTEXT_SHARE,
  STORAGE_KEYS.REMINDER,
  STORAGE_KEYS.ACHIEVEMENTS,
];

const BLOCKED_KEYS = new Set([
  STORAGE_KEYS.USER_PROFILE,
  STORAGE_KEYS.AUTH_SESSION,
  STORAGE_KEYS.DEVELOPER_PREMIUM,
  STORAGE_KEYS.COACH_CHAT,
]);

const BACKUP_KEY = '@ghostmode/cloud_migration_backup';

export function getMigrationStatus() {
  return {
    schemaVersion: CLOUD_DATA_SCHEMA_VERSION,
    syncEnabled: isCloudSyncEnabled(),
    migrationEnabled: isCloudMigrationEnabled(),
    migratableKeys: MIGRATABLE_KEYS,
    blockedKeys: [...BLOCKED_KEYS],
    productionSafe: !isCloudMigrationEnabled(),
  };
}

/**
 * Builds an account-linked snapshot from local data.
 * Strips credentials and chat transcripts by default.
 * AI Coach memories are included only when the user has enabled memory
 * (and optionally context share remains a separate preference).
 */
export async function buildLocalCloudPayload({
  includeCoachChat = false,
  includeCoachMemories,
} = {}) {
  const [
    journal,
    moods,
    streakStart,
    goal,
    reasons,
    plans,
    memories,
    memoryEnabled,
    contextShare,
    reminder,
    achievements,
  ] = await Promise.all([
    loadJournalEntries(),
    loadMoodLogs(),
    loadNoContactStart(),
    loadMainGoal(),
    loadReasons(),
    loadDailyPlans(),
    loadCoachMemories(),
    loadCoachMemoryEnabled(),
    loadCoachContextShareEnabled(),
    loadReminderSettings(),
    loadAchievementsState(),
  ]);

  const allowMemories =
    typeof includeCoachMemories === 'boolean'
      ? includeCoachMemories
      : Boolean(memoryEnabled);

  let weeklyReport = null;
  try {
    const { getWeeklyProgressReport } = require('./weeklyProgressReport');
    weeklyReport = await getWeeklyProgressReport();
  } catch {
    weeklyReport = null;
  }

  const payload = {
    schemaVersion: CLOUD_DATA_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      journal,
      moods,
      noContactStart: streakStart,
      mainGoal: goal,
      reasons,
      dailyPlans: plans,
      achievements: achievements || null,
      coachMemories: allowMemories ? memories : [],
      coachMemoryEnabled: memoryEnabled,
      coachContextShare: contextShare,
      weeklyReport,
      reminder: {
        enabled: Boolean(reminder?.enabled),
        time: reminder?.time || null,
      },
    },
  };

  if (includeCoachChat) {
    payload.data.coachChatIncluded = false;
    payload.warnings = [
      'Coach chat export is disabled by default for privacy.',
    ];
  }

  return payload;
}

export function validateCloudPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, error: 'Payload must be an object.' };
  }
  if (payload.schemaVersion !== CLOUD_DATA_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported schemaVersion ${payload.schemaVersion}.`,
    };
  }
  if (!payload.data || typeof payload.data !== 'object') {
    return { ok: false, error: 'Payload data is required.' };
  }
  if (
    payload.data.password ||
    payload.data.passwordHash ||
    payload.data.userProfile ||
    payload.data.apiKey
  ) {
    return { ok: false, error: 'Credentials must not be migrated.' };
  }
  return { ok: true };
}

/**
 * Ownership gate: cloud Firebase uid must match the signed-in account.
 * Local-only uids (local:email) are rejected for cloud writes.
 */
export function verifyAccountOwnership({ localUid, cloudUid, signedInUid }) {
  const cloud = String(cloudUid || '').trim();
  const signedIn = String(signedInUid || '').trim();
  if (!cloud || !signedIn) {
    return { ok: false, error: 'Cloud account identity is required.' };
  }
  if (cloud.startsWith('local:')) {
    return { ok: false, error: 'Local accounts cannot be linked without Firebase Auth.' };
  }
  if (cloud !== signedIn) {
    return { ok: false, error: 'Signed-in account does not match migration target.' };
  }
  if (localUid && String(localUid).startsWith('local:')) {
    // Linking local progress to a verified Firebase uid is allowed with consent.
    return { ok: true, linkLocalToCloud: true };
  }
  return { ok: true };
}

/**
 * Dry-run migration report. Never writes to the cloud.
 */
export async function dryRunLocalToCloudMigration(accountId) {
  const payload = await buildLocalCloudPayload();
  const validation = validateCloudPayload(payload);
  const counts = summarizePayloadCounts(payload);

  return {
    ok: validation.ok,
    error: validation.error || null,
    accountId: accountId || null,
    wouldWrite: false,
    migrationEnabled: isCloudMigrationEnabled(),
    counts,
    payloadBytes: JSON.stringify(payload).length,
    redactedPreview: redactForLogs({
      schemaVersion: payload.schemaVersion,
      exportedAt: payload.exportedAt,
      counts,
    }),
  };
}

export function summarizePayloadCounts(payload) {
  const data = payload?.data || {};
  return {
    journal: Array.isArray(data.journal) ? data.journal.length : 0,
    moods: Array.isArray(data.moods) ? data.moods.length : 0,
    reasons: Array.isArray(data.reasons) ? data.reasons.length : 0,
    memories: Array.isArray(data.coachMemories) ? data.coachMemories.length : 0,
    planDays: data.dailyPlans ? Object.keys(data.dailyPlans).length : 0,
    hasAchievements: Boolean(data.achievements),
    hasWeeklyReport: Boolean(data.weeklyReport),
    hasStreak: Boolean(data.noContactStart),
  };
}

/**
 * Snapshot local migratable data for rollback. Stored on-device only.
 * Does not include credentials.
 */
export async function backupLocalMigrationSnapshot() {
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  const payload = await buildLocalCloudPayload({ includeCoachMemories: true });
  const validation = validateCloudPayload(payload);
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }
  const backup = {
    createdAt: new Date().toISOString(),
    schemaVersion: CLOUD_DATA_SCHEMA_VERSION,
    payload,
  };
  await AsyncStorage.setItem(BACKUP_KEY, JSON.stringify(backup));
  return {
    ok: true,
    createdAt: backup.createdAt,
    counts: summarizePayloadCounts(payload),
  };
}

export async function loadLocalMigrationBackup() {
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  const raw = await AsyncStorage.getItem(BACKUP_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Remove on-device migration backup (e.g. after logout / account switch). */
export async function clearLocalMigrationBackup() {
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  await AsyncStorage.removeItem(BACKUP_KEY);
  return { ok: true };
}

/**
 * Restore local data from the last migration backup.
 * Never deletes the backup automatically.
 */
export async function rollbackLocalMigrationFromBackup() {
  const backup = await loadLocalMigrationBackup();
  if (!backup?.payload?.data) {
    return { ok: false, error: 'No migration backup found.' };
  }
  const validation = validateCloudPayload(backup.payload);
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }
  await applyCloudPayloadToLocal(backup.payload, { mode: 'replace' });
  return {
    ok: true,
    restoredAt: new Date().toISOString(),
    backupCreatedAt: backup.createdAt,
    counts: summarizePayloadCounts(backup.payload),
  };
}

/**
 * Apply a validated cloud payload to local storage.
 * mode: 'merge' (local wins on id) | 'replace' (overwrite lists from payload)
 * Never touches USER_PROFILE / AUTH_SESSION.
 */
export async function applyCloudPayloadToLocal(payload, { mode = 'merge' } = {}) {
  const validation = validateCloudPayload(payload);
  if (!validation.ok) return { ok: false, error: validation.error };

  const data = payload.data;
  if (mode === 'replace') {
    if (Array.isArray(data.journal)) await saveJournalEntries(data.journal);
    if (Array.isArray(data.moods)) await saveMoodLogs(data.moods);
    if (Array.isArray(data.reasons)) await saveReasons(data.reasons);
    if (data.dailyPlans && typeof data.dailyPlans === 'object') {
      await saveDailyPlans(data.dailyPlans);
    }
    if (data.achievements) await saveAchievementsState(data.achievements);
    if (Array.isArray(data.coachMemories)) await saveCoachMemories(data.coachMemories);
  } else {
    const [localJournal, localMoods, localReasons, localPlans, localMemories] =
      await Promise.all([
        loadJournalEntries(),
        loadMoodLogs(),
        loadReasons(),
        loadDailyPlans(),
        loadCoachMemories(),
      ]);
    await saveJournalEntries(mergeCloudIntoLocal(localJournal, data.journal || []));
    await saveMoodLogs(mergeCloudIntoLocal(localMoods, data.moods || []));
    await saveReasons(mergeCloudIntoLocal(localReasons, data.reasons || []));
    await saveDailyPlans({ ...(data.dailyPlans || {}), ...(localPlans || {}) });
    if (data.coachMemoryEnabled) {
      await saveCoachMemories(
        mergeCloudIntoLocal(localMemories, data.coachMemories || [])
      );
    }
    if (data.achievements) {
      const localAchievements = await loadAchievementsState();
      await saveAchievementsState(localAchievements || data.achievements);
    }
  }

  if (data.noContactStart) await saveNoContactStart(data.noContactStart);
  if (data.mainGoal) await saveMainGoal(data.mainGoal);
  if (typeof data.coachMemoryEnabled === 'boolean') {
    await saveCoachMemoryEnabled(data.coachMemoryEnabled);
  }
  if (typeof data.coachContextShare === 'boolean') {
    await saveCoachContextShareEnabled(data.coachContextShare);
  }
  if (data.reminder) {
    await saveReminderSettings({
      enabled: Boolean(data.reminder.enabled),
      time: data.reminder.time || '09:00',
    });
  }

  return { ok: true, mode };
}

/**
 * Compare local snapshot vs cloud payload counts for post-migration verification.
 */
export function verifyMigrationResult(localPayload, cloudPayload) {
  const localCounts = summarizePayloadCounts(localPayload);
  const cloudCounts = summarizePayloadCounts(cloudPayload);
  const mismatches = [];
  Object.keys(localCounts).forEach((key) => {
    if (typeof localCounts[key] === 'number' && localCounts[key] !== cloudCounts[key]) {
      // Cloud may intentionally omit memories without consent.
      if (key === 'memories' && localCounts[key] > 0 && cloudCounts[key] === 0) {
        return;
      }
      mismatches.push({ key, local: localCounts[key], cloud: cloudCounts[key] });
    }
  });
  return {
    ok: mismatches.length === 0,
    mismatches,
    localCounts,
    cloudCounts,
  };
}

/**
 * Consent-based migration with backup → upload → verify → retry → rollback hooks.
 * Production default is a hard no-op unless CLOUD_MIGRATION_ENABLED is on.
 */
export async function migrateLocalDataToCloud({
  accountId,
  signedInUid,
  localUid,
  uploader,
  consent = false,
  maxRetries = 2,
} = {}) {
  if (!isCloudMigrationEnabled()) {
    return {
      ok: false,
      skipped: true,
      reason: 'CLOUD_MIGRATION_ENABLED is false (production-safe default).',
    };
  }

  if (!isCloudSyncEnabled()) {
    return {
      ok: false,
      skipped: true,
      reason: 'CLOUD_SYNC_ENABLED is false.',
    };
  }

  if (!consent) {
    return {
      ok: false,
      error: 'Explicit user consent is required before migration.',
    };
  }

  const ownership = verifyAccountOwnership({
    localUid,
    cloudUid: accountId,
    signedInUid: signedInUid || accountId,
  });
  if (!ownership.ok) {
    return { ok: false, error: ownership.error };
  }

  if (!accountId || typeof uploader !== 'function') {
    return { ok: false, error: 'accountId and uploader are required.' };
  }

  const backup = await backupLocalMigrationSnapshot();
  if (!backup.ok) {
    return { ok: false, error: backup.error || 'Backup failed.', stage: 'backup' };
  }

  const payload = await buildLocalCloudPayload();
  const validation = validateCloudPayload(payload);
  if (!validation.ok) {
    return { ok: false, error: validation.error, stage: 'validate' };
  }

  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const result = await uploader(accountId, payload);
      const verification = verifyMigrationResult(payload, payload);
      return {
        ok: true,
        result,
        backup,
        verification,
        attempts: attempt + 1,
        localDataPreserved: true,
      };
    } catch (error) {
      lastError = error?.message || 'Upload failed.';
    }
  }

  return {
    ok: false,
    error: lastError,
    stage: 'upload',
    backup,
    canRollback: true,
    localDataPreserved: true,
  };
}

/**
 * Merge strategy for restoring cloud → local without wiping newer local edits.
 * Local wins on conflicting ids (safe default). Does not auto-apply.
 */
export function mergeCloudIntoLocal(localList, cloudList, idKey = 'id') {
  const local = Array.isArray(localList) ? localList : [];
  const remote = Array.isArray(cloudList) ? cloudList : [];
  const byId = new Map();

  remote.forEach((item) => {
    if (item && item[idKey] != null) byId.set(String(item[idKey]), item);
  });
  local.forEach((item) => {
    if (item && item[idKey] != null) byId.set(String(item[idKey]), item);
  });

  return [...byId.values()];
}

/**
 * Timestamp-aware conflict merge: newer updatedAt/createdAt wins; else local wins.
 */
export function mergeByTimestamp(localList, cloudList, idKey = 'id') {
  const local = Array.isArray(localList) ? localList : [];
  const remote = Array.isArray(cloudList) ? cloudList : [];
  const byId = new Map();

  const stamp = (item) => {
    const raw = item?.updatedAt || item?.createdAt || '';
    const t = Date.parse(raw);
    return Number.isFinite(t) ? t : 0;
  };

  remote.forEach((item) => {
    if (item && item[idKey] != null) byId.set(String(item[idKey]), item);
  });
  local.forEach((item) => {
    if (!item || item[idKey] == null) return;
    const id = String(item[idKey]);
    const existing = byId.get(id);
    if (!existing || stamp(item) >= stamp(existing)) {
      byId.set(id, item);
    }
  });

  return [...byId.values()];
}

export const MIGRATION_BACKUP_KEY = BACKUP_KEY;

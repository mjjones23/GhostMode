/**
 * Account-linked Firestore storage (Batch 3 groundwork).
 *
 * Writes stay blocked while CLOUD_SYNC_ENABLED / CLOUD_MIGRATION_ENABLED are false.
 * Path model:
 *   users/{uid}/profile
 *   users/{uid}/data/journal|moods|plans|memories|settings
 *
 * Never stores passwords or password hashes.
 */

import {
  CLOUD_MIGRATION_ENABLED,
  CLOUD_SYNC_ENABLED,
  CLOUD_DATA_SCHEMA_VERSION,
} from '../config/cloudFlags';
import {
  buildLocalCloudPayload,
  validateCloudPayload,
} from '../utils/cloudMigration';
import { ensureFirestore, getFirebaseBootstrapStatus } from './firebaseApp';

export const FIRESTORE_COLLECTIONS = {
  users: 'users',
  data: 'data',
};

export function getFirestoreSyncStatus() {
  const bootstrap = getFirebaseBootstrapStatus();
  return {
    syncEnabled: CLOUD_SYNC_ENABLED,
    migrationEnabled: CLOUD_MIGRATION_ENABLED,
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
    },
  };
}

function assertSafeUid(uid) {
  const id = String(uid || '').trim();
  if (!id || id.length > 128) return null;
  if (!/^[A-Za-z0-9:_-]+$/.test(id)) return null;
  return id;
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
    syncEnabled: CLOUD_SYNC_ENABLED,
    migrationEnabled: CLOUD_MIGRATION_ENABLED,
    counts: {
      journal: payload.data.journal?.length || 0,
      moods: payload.data.moods?.length || 0,
      memories: payload.data.coachMemories?.length || 0,
      planDays: payload.data.dailyPlans
        ? Object.keys(payload.data.dailyPlans).length
        : 0,
    },
  };
}

/**
 * Uploads account-linked data to Firestore.
 * Hard no-op until both sync and migration flags are enabled.
 */
export async function uploadAccountDataToFirestore(uid) {
  if (!CLOUD_SYNC_ENABLED || !CLOUD_MIGRATION_ENABLED) {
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
    return { ok: false, reason: dbResult.reason, error: dbResult.error };
  }

  const payload = await buildLocalCloudPayload();
  const validation = validateCloudPayload(payload);
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }

  const { doc, setDoc, serverTimestamp } = require('firebase/firestore');
  const userRef = doc(dbResult.db, FIRESTORE_COLLECTIONS.users, safeUid);
  const dataRoot = `${FIRESTORE_COLLECTIONS.users}/${safeUid}/${FIRESTORE_COLLECTIONS.data}`;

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

  await setDoc(doc(dbResult.db, dataRoot, 'journal'), {
    items: payload.data.journal || [],
    updatedAt: serverTimestamp(),
  });
  await setDoc(doc(dbResult.db, dataRoot, 'moods'), {
    items: payload.data.moods || [],
    updatedAt: serverTimestamp(),
  });
  await setDoc(doc(dbResult.db, dataRoot, 'plans'), {
    items: payload.data.dailyPlans || {},
    updatedAt: serverTimestamp(),
  });
  await setDoc(doc(dbResult.db, dataRoot, 'memories'), {
    items: payload.data.coachMemories || [],
    enabled: Boolean(payload.data.coachMemoryEnabled),
    contextShare: Boolean(payload.data.coachContextShare),
    updatedAt: serverTimestamp(),
  });
  await setDoc(doc(dbResult.db, dataRoot, 'settings'), {
    reminder: payload.data.reminder || null,
    updatedAt: serverTimestamp(),
  });

  return { ok: true, uid: safeUid, written: true };
}

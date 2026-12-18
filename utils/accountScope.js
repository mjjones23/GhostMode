/**
 * Account-scoped AsyncStorage keys (Batch 5).
 *
 * Recovery data (journal, moods, plans, memories, …) is stored under
 * `@ghostmode/a/{scopeId}/…` so switching accounts cannot expose another
 * user's local recovery data.
 *
 * Legacy unscoped `@ghostmode/…` keys are copied into a scope ONLY when:
 * - the user gives explicit consent, AND
 * - account ownership is verified (email match).
 * Legacy keys are never auto-deleted.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

export const ACCOUNT_SCOPE_META = {
  ACTIVE: '@ghostmode/active_account_scope',
  LEGACY_CLAIMED_BY: '@ghostmode/legacy_scope_claimed_by',
};

/** Keys that stay device-global (identity / session). */
export const UNSCOPED_STORAGE_KEYS = new Set([
  '@ghostmode/user_profile',
  '@ghostmode/auth_session',
  '@ghostmode/developer_premium',
  ACCOUNT_SCOPE_META.ACTIVE,
  ACCOUNT_SCOPE_META.LEGACY_CLAIMED_BY,
  '@ghostmode/offline_sync_queue',
  '@ghostmode/cloud_migration_backup',
]);

/** Recovery keys that may exist in the pre–Batch 5 unscoped layout. */
export const LEGACY_RECOVERY_KEY_CANDIDATES = [
  '@ghostmode/journal',
  '@ghostmode/moods',
  '@ghostmode/no_contact_start',
  '@ghostmode/reminder',
  '@ghostmode/setup_complete',
  '@ghostmode/main_goal',
  '@ghostmode/daily_healing',
  '@ghostmode/daily_recovery_quote',
  '@ghostmode/reasons',
  '@ghostmode/daily_checkins',
  '@ghostmode/daily_checkins_migrated',
  '@ghostmode/coach_chat',
  '@ghostmode/last_celebrated_milestone',
  '@ghostmode/daily_plans',
  '@ghostmode/achievements',
  '@ghostmode/coach_context_share',
  '@ghostmode/coach_memories',
  '@ghostmode/coach_memory_enabled',
  '@ghostmode/music_preferences',
  '@ghostmode/coach_personality',
  '@ghostmode/coach_voice_preference',
  '@ghostmode/voice_usage_stats',
];

let activeScopeId = null;

export function getActiveAccountScopeId() {
  return activeScopeId;
}

export function sanitizeScopeId(scopeId) {
  const raw = String(scopeId || '').trim();
  if (!raw) return null;
  if (raw.length > 128) return raw.slice(0, 128);
  if (!/^[A-Za-z0-9:@._-]+$/.test(raw)) {
    return raw.replace(/[^A-Za-z0-9:@._-]/g, '_').slice(0, 128);
  }
  return raw;
}

export function normalizeAccountEmail(email) {
  return String(email || '')
    .trim()
    .toLowerCase();
}

/**
 * Maps a logical `@ghostmode/foo` key to the active account bucket.
 */
export function resolveScopedStorageKey(baseKey, scopeId = activeScopeId) {
  const key = String(baseKey || '');
  if (!key.startsWith('@ghostmode/')) return key;
  if (UNSCOPED_STORAGE_KEYS.has(key)) return key;
  const scope = sanitizeScopeId(scopeId);
  if (!scope) return key;
  return key.replace(/^@ghostmode\//, `@ghostmode/a/${scope}/`);
}

export async function hydrateActiveAccountScope() {
  try {
    const stored = await AsyncStorage.getItem(ACCOUNT_SCOPE_META.ACTIVE);
    activeScopeId = sanitizeScopeId(stored);
  } catch {
    activeScopeId = null;
  }
  return activeScopeId;
}

async function readLegacyProfileEmail() {
  try {
    const raw = await AsyncStorage.getItem('@ghostmode/user_profile');
    if (!raw) return null;
    const profile = JSON.parse(raw);
    return normalizeAccountEmail(profile?.email);
  } catch {
    return null;
  }
}

export async function hasUnscopedLegacyRecoveryData(
  logicalKeys = LEGACY_RECOVERY_KEY_CANDIDATES
) {
  for (const key of logicalKeys) {
    if (UNSCOPED_STORAGE_KEYS.has(key)) continue;
    const value = await AsyncStorage.getItem(key);
    if (value != null && value !== '') return true;
  }
  return false;
}

/**
 * Ownership gate for claiming device-local legacy recovery data.
 * - local:{email} scopes must match the signed-in email
 * - cloud uids may claim only when signed-in email matches the device profile email
 *   (same person linking their prior local progress) — never a different account
 */
export function verifyLegacyMigrationOwnership({
  scopeId,
  signedInEmail,
  legacyProfileEmail,
} = {}) {
  const scope = sanitizeScopeId(scopeId);
  const email = normalizeAccountEmail(signedInEmail);
  const legacyEmail = normalizeAccountEmail(legacyProfileEmail);

  if (!scope || !email) {
    return { ok: false, error: 'Signed-in account email is required.' };
  }

  if (scope.startsWith('local:')) {
    const scopedEmail = normalizeAccountEmail(scope.slice('local:'.length));
    if (!scopedEmail || scopedEmail !== email) {
      return { ok: false, error: 'Local scope does not match signed-in email.' };
    }
    if (legacyEmail && legacyEmail !== email) {
      return {
        ok: false,
        error: 'Legacy device data belongs to a different account.',
      };
    }
    return { ok: true, mode: 'local' };
  }

  // Firebase / cloud uid
  if (!legacyEmail) {
    return {
      ok: false,
      error: 'No local account email found to verify ownership of legacy data.',
    };
  }
  if (legacyEmail !== email) {
    return {
      ok: false,
      error: 'Cloud account email does not own this device’s legacy recovery data.',
    };
  }
  return { ok: true, mode: 'cloud_link' };
}

export async function getLegacyMigrationOffer({
  scopeId,
  signedInEmail,
  logicalKeys = LEGACY_RECOVERY_KEY_CANDIDATES,
} = {}) {
  const scope = sanitizeScopeId(scopeId);
  const hasLegacy = await hasUnscopedLegacyRecoveryData(logicalKeys);
  const claimedBy = await AsyncStorage.getItem(ACCOUNT_SCOPE_META.LEGACY_CLAIMED_BY);
  const legacyProfileEmail = await readLegacyProfileEmail();
  const ownership = verifyLegacyMigrationOwnership({
    scopeId: scope,
    signedInEmail,
    legacyProfileEmail,
  });

  return {
    available:
      Boolean(scope) &&
      hasLegacy &&
      ownership.ok &&
      (!claimedBy || claimedBy === scope),
    hasLegacy,
    claimedBy: claimedBy || null,
    alreadyClaimedByOther: Boolean(claimedBy && claimedBy !== scope),
    ownershipOk: ownership.ok,
    ownershipError: ownership.error || null,
    scopeId: scope,
  };
}

/**
 * Copy legacy unscoped recovery keys into a scope bucket.
 * Requires explicit consent + ownership verification.
 * Does not delete legacy keys.
 */
export async function migrateLegacyKeysToScope(
  scopeId,
  logicalKeys = [],
  { consent = false, signedInEmail = null } = {}
) {
  const scope = sanitizeScopeId(scopeId);
  if (!scope) return { ok: false, error: 'scope_required' };
  if (!consent) {
    return { ok: false, error: 'Explicit consent is required to migrate legacy data.' };
  }

  const legacyProfileEmail = await readLegacyProfileEmail();
  const ownership = verifyLegacyMigrationOwnership({
    scopeId: scope,
    signedInEmail,
    legacyProfileEmail,
  });
  if (!ownership.ok) {
    return { ok: false, error: ownership.error };
  }

  const claimed = await AsyncStorage.getItem(ACCOUNT_SCOPE_META.LEGACY_CLAIMED_BY);
  if (claimed && claimed !== scope) {
    return {
      ok: false,
      skipped: true,
      reason: 'legacy_claimed_by_other_account',
      claimedBy: claimed,
    };
  }

  const keys = logicalKeys.length ? logicalKeys : LEGACY_RECOVERY_KEY_CANDIDATES;
  let copied = 0;
  for (const baseKey of keys) {
    if (UNSCOPED_STORAGE_KEYS.has(baseKey)) continue;
    const scopedKey = resolveScopedStorageKey(baseKey, scope);
    const existingScoped = await AsyncStorage.getItem(scopedKey);
    if (existingScoped != null) continue;
    const legacy = await AsyncStorage.getItem(baseKey);
    if (legacy == null) continue;
    await AsyncStorage.setItem(scopedKey, legacy);
    copied += 1;
  }

  if (!claimed) {
    await AsyncStorage.setItem(ACCOUNT_SCOPE_META.LEGACY_CLAIMED_BY, scope);
  }

  return {
    ok: true,
    copied,
    scope,
    legacyPreserved: true,
    ownership: ownership.mode,
  };
}

/**
 * Copy recovery keys from a local:{email} scope into a cloud uid.
 * Requires the signed-in email to own that local scope.
 * Does not delete the local copy and does not overwrite cloud keys.
 */
export async function copyScopedRecoveryData({
  fromScopeId,
  toScopeId,
  signedInEmail,
  logicalKeys = LEGACY_RECOVERY_KEY_CANDIDATES,
  consent = false,
} = {}) {
  if (!consent) {
    return { ok: false, error: 'Explicit consent is required to copy recovery data.' };
  }
  const from = sanitizeScopeId(fromScopeId);
  const to = sanitizeScopeId(toScopeId);
  const email = normalizeAccountEmail(signedInEmail);
  if (!from || !to || from === to) {
    return { ok: false, error: 'Distinct source and destination scopes are required.' };
  }
  if (!from.startsWith('local:') || to.startsWith('local:')) {
    return { ok: false, error: 'Scope copy only links a local account to a cloud account.' };
  }
  const fromEmail = normalizeAccountEmail(from.slice('local:'.length));
  if (!email || fromEmail !== email) {
    return { ok: false, error: 'Local scope does not match signed-in email.' };
  }

  let copied = 0;
  for (const baseKey of logicalKeys) {
    if (UNSCOPED_STORAGE_KEYS.has(baseKey)) continue;
    const sourceKey = resolveScopedStorageKey(baseKey, from);
    const destKey = resolveScopedStorageKey(baseKey, to);
    const existing = await AsyncStorage.getItem(destKey);
    if (existing != null) continue;
    const value = await AsyncStorage.getItem(sourceKey);
    if (value == null || value === '') continue;
    await AsyncStorage.setItem(destKey, value);
    copied += 1;
  }

  return { ok: true, copied, from, to, sourcePreserved: true };
}

/**
 * Activate an account scope. Does NOT migrate legacy data unless
 * migrateLegacy + consent + signedInEmail are all provided.
 */
export async function setActiveAccountScope(
  scopeId,
  {
    migrateLegacy = false,
    consent = false,
    signedInEmail = null,
    logicalKeys = [],
  } = {}
) {
  const scope = sanitizeScopeId(scopeId);
  activeScopeId = scope;
  if (scope) {
    await AsyncStorage.setItem(ACCOUNT_SCOPE_META.ACTIVE, scope);
  } else {
    await AsyncStorage.removeItem(ACCOUNT_SCOPE_META.ACTIVE);
  }

  let migration = null;
  if (migrateLegacy && consent && scope) {
    migration = await migrateLegacyKeysToScope(scope, logicalKeys, {
      consent: true,
      signedInEmail,
    });
  }

  return { ok: true, scopeId: scope, migration };
}

export async function clearActiveAccountScope() {
  activeScopeId = null;
  await AsyncStorage.removeItem(ACCOUNT_SCOPE_META.ACTIVE);
  return { ok: true };
}

/** Test helper */
export function __setActiveAccountScopeForTests(scopeId) {
  activeScopeId = sanitizeScopeId(scopeId);
}

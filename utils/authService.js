import { copyScopedRecoveryData, LEGACY_RECOVERY_KEY_CANDIDATES } from './accountScope';
import {
  bindAccountStorageScope,
  consentMigrateLegacyLocalData,
  getLegacyLocalDataMigrationOffer,
  hydrateActiveAccountScope,
  loadLoggedInUser,
  loadUserProfile,
  loginLocalUser,
  logoutLocalUser,
  registerLocalUser,
  unbindAccountStorageScope,
} from './storage';
import { getAuthMode, isFirebaseConfigured } from '../config/firebaseConfig';
import {
  cloudDeleteAuthUser,
  cloudGetCurrentUser,
  cloudLogin,
  cloudLogout,
  cloudReauthenticate,
  cloudReloadUser,
  cloudSendEmailVerification,
  cloudSendPasswordReset,
  cloudSignUp,
  getCloudAuthStatus,
  subscribeCloudAuth,
} from '../services/cloudAuthService';

/**
 * Ghost Mode auth service (Batch 2–4).
 * Defaults to local AsyncStorage accounts.
 * Cloud (Firebase) activates only when CLOUD_AUTH_ENABLED + env config are set.
 */

function mapLocalUser(user) {
  if (!user) return null;
  return {
    uid: `local:${user.email}`,
    name: user.name,
    email: user.email,
    emailVerified: false,
    provider: 'local',
  };
}

async function isolateCloudBoundDeviceState(activeUid = null) {
  try {
    const { isolateCloudStateForAccount } = require('../services/firestoreSyncService');
    await isolateCloudStateForAccount(activeUid);
  } catch {
    // Isolation helpers must never block auth.
  }
}

/**
 * Bind storage to the signed-in account.
 * Legacy local recovery data is NEVER copied here — that requires explicit
 * consent + ownership verification via consentMigrateLegacyLocalData.
 */
const LINKABLE_CLOUD_CODES = new Set([
  'auth/user-not-found',
  'auth/invalid-credential',
  'auth/wrong-password',
]);

/**
 * When cloud auth is configured, a failed Firebase login must not become a
 * silent local success. A matching local password can link into Firebase.
 * Network loss may keep the existing local session.
 */
export function resolveCloudLoginFailure({ cloudCode, localPasswordOk }) {
  if (cloudCode === 'auth/network-request-failed' && localPasswordOk) {
    return 'local-offline';
  }
  if (localPasswordOk && LINKABLE_CLOUD_CODES.has(cloudCode)) {
    return 'link-local';
  }
  return 'deny';
}

async function adoptOwnedLocalProgress(user) {
  if (!user?.uid || !user?.email || String(user.uid).startsWith('local:')) {
    return { copied: 0 };
  }
  const email = String(user.email).trim().toLowerCase();
  const copiedScope = await copyScopedRecoveryData({
    fromScopeId: `local:${email}`,
    toScopeId: user.uid,
    signedInEmail: email,
    logicalKeys: LEGACY_RECOVERY_KEY_CANDIDATES,
    consent: true,
  });
  const offer = await getLegacyLocalDataMigrationOffer({
    scopeId: user.uid,
    signedInEmail: email,
  });
  const legacy = offer?.available
    ? await consentMigrateLegacyLocalData({
        scopeId: user.uid,
        signedInEmail: email,
        consent: true,
      })
    : { copied: 0, skipped: true };
  return {
    copied: (copiedScope.copied || 0) + (legacy.copied || 0),
    scope: copiedScope,
    legacy,
  };
}

async function bindStorageForUser(user) {
  if (!user?.uid) {
    await unbindAccountStorageScope();
    return;
  }
  await bindAccountStorageScope(user.uid, {
    migrateLegacy: false,
    consent: false,
    signedInEmail: user.email || null,
  });
}

/** Create a new account. */
export async function signUpUser({ name, email, password }) {
  if (isFirebaseConfigured()) {
    const cloud = await cloudSignUp({ name, email, password });
    if (!cloud.ok) return cloud;
    await bindStorageForUser(cloud.user);
    await isolateCloudBoundDeviceState(cloud.user?.uid || null);
    await adoptOwnedLocalProgress(cloud.user);
    return cloud;
  }

  const result = await registerLocalUser({ name, email, password });
  if (!result.ok) return result;

  const localUser = mapLocalUser(result.user);
  await bindStorageForUser(localUser);
  await isolateCloudBoundDeviceState(null);
  return {
    ok: true,
    user: localUser,
    mode: 'local',
  };
}

/** Sign in with email and password. */
export async function loginUser({ email, password }) {
  if (isFirebaseConfigured()) {
    const cloud = await cloudLogin({ email, password });
    if (cloud.ok) {
      await bindStorageForUser(cloud.user);
      await isolateCloudBoundDeviceState(cloud.user?.uid || null);
      await adoptOwnedLocalProgress(cloud.user);
      return cloud;
    }

    const local = await loginLocalUser({ email, password });
    const decision = resolveCloudLoginFailure({
      cloudCode: cloud.code,
      localPasswordOk: Boolean(local.ok),
    });

    if (decision === 'link-local') {
      const linked = await cloudSignUp({
        name: local.user?.name,
        email,
        password,
      });
      if (linked.ok) {
        await bindStorageForUser(linked.user);
        await isolateCloudBoundDeviceState(linked.user?.uid || null);
        await adoptOwnedLocalProgress(linked.user);
        return { ...linked, migratedFromLocal: true };
      }
      await logoutLocalUser();
      if (linked.code === 'auth/email-already-in-use') {
        return {
          ok: false,
          code: 'auth/wrong-password',
          message: 'Incorrect email or password.',
        };
      }
      return linked;
    }

    if (decision === 'local-offline') {
      const localUser = mapLocalUser(local.user);
      await bindStorageForUser(localUser);
      await isolateCloudBoundDeviceState(null);
      return {
        ok: true,
        user: localUser,
        mode: 'local',
        offline: true,
      };
    }

    if (local.ok) {
      await logoutLocalUser();
    }
    return {
      ok: false,
      code: cloud.code || null,
      message: cloud.message || 'Could not sign in.',
    };
  }

  const result = await loginLocalUser({ email, password });
  if (!result.ok) return result;

  const localUser = mapLocalUser(result.user);
  await bindStorageForUser(localUser);
  await isolateCloudBoundDeviceState(null);
  return {
    ok: true,
    user: localUser,
    mode: 'local',
  };
}

/** Sign the current user out. */
export async function logoutUser() {
  if (isFirebaseConfigured()) {
    await cloudLogout();
  }
  try {
    const { teardownMusicPlayer } = require('../services/musicPlayerService');
    await teardownMusicPlayer();
  } catch {
    // Music teardown must never block logout.
  }
  try {
    const { teardownVoiceCoaching } = require('../services/voiceSessionService');
    await teardownVoiceCoaching();
  } catch {
    // Voice teardown must never block logout.
  }
  await isolateCloudBoundDeviceState(null);
  await logoutLocalUser();
  // Keep scoped buckets on disk; unbind so the next account cannot read them.
  await unbindAccountStorageScope();
  return { ok: true, mode: getAuthMode() };
}

/** Return the signed-in user, or null if logged out. */
export async function getCurrentUser() {
  await hydrateActiveAccountScope();
  if (isFirebaseConfigured()) {
    const cloudUser = await cloudGetCurrentUser();
    if (cloudUser) {
      await bindStorageForUser(cloudUser, { migrateLegacy: false });
      return cloudUser;
    }
  }

  const user = await loadLoggedInUser();
  const mapped = mapLocalUser(user);
  if (mapped) {
    await bindStorageForUser(mapped);
  }
  return mapped;
}

export function getAuthStatus() {
  return {
    mode: getAuthMode(),
    cloud: getCloudAuthStatus(),
  };
}

export async function sendPasswordResetEmail(email) {
  const result = await cloudSendPasswordReset(email);
  if (!result?.ok) return result;
  try {
    const profile = await loadUserProfile();
    const localEmail = String(profile?.email || '')
      .trim()
      .toLowerCase();
    const requested = String(email || '')
      .trim()
      .toLowerCase();
    return {
      ...result,
      localAccountOnDevice: Boolean(localEmail && localEmail === requested),
    };
  } catch {
    return result;
  }
}

export async function sendEmailVerification() {
  return cloudSendEmailVerification();
}

export async function reloadAuthUser() {
  if (!isFirebaseConfigured()) {
    const user = await getCurrentUser();
    return { ok: true, user, skipped: true };
  }
  return cloudReloadUser();
}

export function subscribeAuth(callback) {
  if (isFirebaseConfigured()) {
    return subscribeCloudAuth(callback);
  }
  // Local mode: one-shot current user (session is AsyncStorage-backed).
  let cancelled = false;
  (async () => {
    const user = await getCurrentUser();
    if (!cancelled) callback(user);
  })();
  return () => {
    cancelled = true;
  };
}

/**
 * Delete cloud Auth user after optional reauth.
 * Does not clear local AsyncStorage — caller must decide.
 */
export async function deleteCloudAuthAccount({ email, password } = {}) {
  if (!isFirebaseConfigured()) {
    return {
      ok: false,
      skipped: true,
      message: 'Cloud account deletion is inactive while cloud auth is off.',
    };
  }
  if (password) {
    const reauth = await cloudReauthenticate({ email, password });
    if (!reauth.ok) return reauth;
  }
  return cloudDeleteAuthUser();
}

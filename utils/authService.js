import {
  bindAccountStorageScope,
  hydrateActiveAccountScope,
  loadLoggedInUser,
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
    if (cloud.ok) {
      await bindStorageForUser(cloud.user);
      await isolateCloudBoundDeviceState(cloud.user?.uid || null);
      return cloud;
    }
    // Fall back to local so development never bricks signup.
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
      // Bind recovery storage to this uid; drop other accounts' sync residue.
      // Do not copy legacy device data into a newly signed-in account.
      await bindStorageForUser(cloud.user);
      await isolateCloudBoundDeviceState(cloud.user?.uid || null);
      return cloud;
    }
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
  return cloudSendPasswordReset(email);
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

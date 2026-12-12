import {
  loadLoggedInUser,
  loginLocalUser,
  logoutLocalUser,
  registerLocalUser,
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

/** Create a new account. */
export async function signUpUser({ name, email, password }) {
  if (isFirebaseConfigured()) {
    const cloud = await cloudSignUp({ name, email, password });
    if (cloud.ok) {
      await isolateCloudBoundDeviceState(cloud.user?.uid || null);
      return cloud;
    }
    // Fall back to local so development never bricks signup.
  }

  const result = await registerLocalUser({ name, email, password });
  if (!result.ok) return result;

  await isolateCloudBoundDeviceState(null);
  return {
    ok: true,
    user: mapLocalUser(result.user),
    mode: 'local',
  };
}

/** Sign in with email and password. */
export async function loginUser({ email, password }) {
  if (isFirebaseConfigured()) {
    const cloud = await cloudLogin({ email, password });
    if (cloud.ok) {
      // Drop other accounts' pending sync ops / migration backups.
      await isolateCloudBoundDeviceState(cloud.user?.uid || null);
      return cloud;
    }
  }

  const result = await loginLocalUser({ email, password });
  if (!result.ok) return result;

  await isolateCloudBoundDeviceState(null);
  return {
    ok: true,
    user: mapLocalUser(result.user),
    mode: 'local',
  };
}

/** Sign the current user out. */
export async function logoutUser() {
  if (isFirebaseConfigured()) {
    await cloudLogout();
  }
  await isolateCloudBoundDeviceState(null);
  await logoutLocalUser();
  return { ok: true, mode: getAuthMode() };
}

/** Return the signed-in user, or null if logged out. */
export async function getCurrentUser() {
  if (isFirebaseConfigured()) {
    const cloudUser = await cloudGetCurrentUser();
    if (cloudUser) return cloudUser;
  }

  const user = await loadLoggedInUser();
  return mapLocalUser(user);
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

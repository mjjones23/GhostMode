/**
 * Secure cloud authentication adapter (Firebase) — Batch 4.
 * Inactive until CLOUD_AUTH_ENABLED + Firebase env are set.
 * Local AsyncStorage accounts remain the default path.
 */

import { getAuthMode, isFirebaseConfigured } from '../config/firebaseConfig';
import {
  CLOUD_AUTH_ENABLED,
  isCloudAuthEnabled,
} from '../config/cloudFlags';
import { mapAuthError, redactForLogs } from '../utils/authErrors';
import {
  ensureFirebaseAuth,
  getFirebaseBootstrapStatus,
} from './firebaseApp';

let initError = null;
let authUnsub = null;

export function getCloudAuthStatus() {
  const bootstrap = getFirebaseBootstrapStatus();
  return {
    flagEnabled: isCloudAuthEnabled(),
    productionFlag: CLOUD_AUTH_ENABLED,
    envConfigured: bootstrap.envConfigured,
    ready: isFirebaseConfigured(),
    mode: getAuthMode(),
    persistence: 'react-native-async-storage',
    initError: initError || bootstrap.initError,
    projectId: bootstrap.projectId,
  };
}

/**
 * Initializes Firebase Auth with React Native AsyncStorage persistence.
 * No-op while cloud auth is disabled so local accounts stay undisturbed.
 */
export async function initCloudAuth() {
  const result = ensureFirebaseAuth();
  if (!result.ok) {
    initError = result.error || result.reason || null;
    return result;
  }
  initError = null;
  return { ok: true, auth: result.auth, persistenceSource: result.persistenceSource };
}

function mapFirebaseUser(user, nameHint = '') {
  if (!user) return null;
  return {
    uid: user.uid,
    name: nameHint || user.displayName || user.email?.split('@')[0] || 'Member',
    email: user.email || '',
    emailVerified: Boolean(user.emailVerified),
    provider: 'firebase',
  };
}

function failFromError(error, fallback) {
  const mapped = mapAuthError(error, fallback);
  return {
    ok: false,
    message: mapped.message,
    code: mapped.code,
  };
}

export async function cloudSignUp({ name, email, password }) {
  const ready = await initCloudAuth();
  if (!ready.ok) {
    return {
      ok: false,
      message:
        'Cloud sign-up is not active yet. Local accounts still work on this device.',
      reason: ready.reason,
    };
  }

  try {
    const {
      createUserWithEmailAndPassword,
      updateProfile,
      sendEmailVerification,
    } = require('firebase/auth');
    const credential = await createUserWithEmailAndPassword(
      ready.auth,
      String(email || '').trim(),
      String(password || '')
    );
    if (name) {
      await updateProfile(credential.user, { displayName: String(name).trim() });
    }
    try {
      await sendEmailVerification(credential.user);
    } catch {
      // Account created; verification can be resent later.
    }
    return {
      ok: true,
      user: mapFirebaseUser(credential.user, name),
      mode: 'firebase',
      verificationSent: true,
    };
  } catch (error) {
    return failFromError(error, 'Cloud sign-up failed.');
  }
}

export async function cloudLogin({ email, password }) {
  const ready = await initCloudAuth();
  if (!ready.ok) {
    return {
      ok: false,
      message: 'Cloud sign-in is not active yet.',
      reason: ready.reason,
    };
  }

  try {
    const { signInWithEmailAndPassword } = require('firebase/auth');
    const credential = await signInWithEmailAndPassword(
      ready.auth,
      String(email || '').trim(),
      String(password || '')
    );
    return {
      ok: true,
      user: mapFirebaseUser(credential.user),
      mode: 'firebase',
    };
  } catch (error) {
    return failFromError(error, 'Cloud sign-in failed.');
  }
}

export async function cloudLogout() {
  const ready = await initCloudAuth();
  if (!ready.ok) return { ok: true, skipped: true };
  try {
    const { signOut } = require('firebase/auth');
    await signOut(ready.auth);
    return { ok: true };
  } catch (error) {
    return failFromError(error, 'Cloud logout failed.');
  }
}

export async function cloudGetCurrentUser() {
  const ready = await initCloudAuth();
  if (!ready.ok) return null;
  return mapFirebaseUser(ready.auth?.currentUser || null);
}

/** Send (or resend) email verification for the signed-in user. */
export async function cloudSendEmailVerification() {
  const ready = await initCloudAuth();
  if (!ready.ok) {
    return { ok: false, skipped: true, reason: ready.reason };
  }
  const user = ready.auth?.currentUser;
  if (!user) {
    return { ok: false, message: 'You must be signed in to verify your email.' };
  }
  if (user.emailVerified) {
    return { ok: true, alreadyVerified: true };
  }
  try {
    const { sendEmailVerification } = require('firebase/auth');
    await sendEmailVerification(user);
    return { ok: true, sent: true };
  } catch (error) {
    return failFromError(error, 'Could not send verification email.');
  }
}

/** Reload auth user to pick up emailVerified / profile changes. */
export async function cloudReloadUser() {
  const ready = await initCloudAuth();
  if (!ready.ok) return { ok: false, skipped: true, reason: ready.reason };
  const user = ready.auth?.currentUser;
  if (!user) return { ok: false, message: 'Not signed in.' };
  try {
    await user.reload();
    return { ok: true, user: mapFirebaseUser(ready.auth.currentUser) };
  } catch (error) {
    return failFromError(error, 'Could not refresh account.');
  }
}

/** Password reset email (no session required). */
export async function cloudSendPasswordReset(email) {
  const ready = await initCloudAuth();
  if (!ready.ok) {
    return {
      ok: false,
      skipped: true,
      reason: ready.reason,
      message: 'Password reset is not available until cloud auth is enabled.',
    };
  }
  const trimmed = String(email || '').trim();
  if (!trimmed) {
    return { ok: false, message: 'Please enter your email address.', code: 'auth/missing-email' };
  }
  try {
    const { sendPasswordResetEmail } = require('firebase/auth');
    await sendPasswordResetEmail(ready.auth, trimmed);
    return { ok: true, sent: true };
  } catch (error) {
    return failFromError(error, 'Could not send password reset email.');
  }
}

/**
 * Delete the Firebase Auth user. Caller should wipe Firestore data first.
 * Requires a recent login for sensitive accounts.
 */
export async function cloudDeleteAuthUser() {
  const ready = await initCloudAuth();
  if (!ready.ok) {
    return { ok: false, skipped: true, reason: ready.reason };
  }
  const user = ready.auth?.currentUser;
  if (!user) {
    return { ok: false, message: 'Not signed in.' };
  }
  try {
    await user.delete();
    return { ok: true, deleted: true };
  } catch (error) {
    return failFromError(error, 'Could not delete cloud account.');
  }
}

/**
 * Re-authenticate before sensitive actions (delete account).
 */
export async function cloudReauthenticate({ email, password }) {
  const ready = await initCloudAuth();
  if (!ready.ok) {
    return { ok: false, skipped: true, reason: ready.reason };
  }
  const user = ready.auth?.currentUser;
  if (!user) return { ok: false, message: 'Not signed in.' };
  try {
    const { EmailAuthProvider, reauthenticateWithCredential } = require('firebase/auth');
    const credential = EmailAuthProvider.credential(
      String(email || user.email || '').trim(),
      String(password || '')
    );
    await reauthenticateWithCredential(user, credential);
    return { ok: true };
  } catch (error) {
    return failFromError(error, 'Could not confirm your password.');
  }
}

/**
 * Subscribe to Firebase Auth state (persistent sessions).
 * Returns an unsubscribe function. No-op when cloud auth inactive.
 */
export function subscribeCloudAuth(callback) {
  if (typeof callback !== 'function') return () => {};
  if (!isFirebaseConfigured()) {
    callback(null);
    return () => {};
  }
  const ready = ensureFirebaseAuth();
  if (!ready.ok) {
    callback(null);
    return () => {};
  }
  if (authUnsub) {
    authUnsub();
    authUnsub = null;
  }
  const { onAuthStateChanged } = require('firebase/auth');
  authUnsub = onAuthStateChanged(ready.auth, (user) => {
    callback(mapFirebaseUser(user));
  });
  return () => {
    if (authUnsub) {
      authUnsub();
      authUnsub = null;
    }
  };
}

/** Safe status log helper — never includes secrets. */
export function getCloudAuthDebugSnapshot() {
  return redactForLogs({
    ...getCloudAuthStatus(),
  });
}

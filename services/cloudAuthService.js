/**
 * Secure cloud authentication adapter (Firebase).
 * Inactive until CLOUD_AUTH_ENABLED + Firebase env are set.
 * Local AsyncStorage accounts remain the default path.
 */

import { getAuthMode, isFirebaseConfigured } from '../config/firebaseConfig';
import { CLOUD_AUTH_ENABLED } from '../config/cloudFlags';
import {
  ensureFirebaseAuth,
  getFirebaseBootstrapStatus,
} from './firebaseApp';

let initError = null;

export function getCloudAuthStatus() {
  const bootstrap = getFirebaseBootstrapStatus();
  return {
    flagEnabled: CLOUD_AUTH_ENABLED,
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
  return { ok: true, auth: result.auth };
}

function mapFirebaseUser(user, nameHint = '') {
  if (!user) return null;
  return {
    uid: user.uid,
    name: nameHint || user.displayName || user.email?.split('@')[0] || 'Member',
    email: user.email || '',
    provider: 'firebase',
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
    const { createUserWithEmailAndPassword, updateProfile } = require('firebase/auth');
    const credential = await createUserWithEmailAndPassword(
      ready.auth,
      String(email || '').trim(),
      String(password || '')
    );
    if (name) {
      await updateProfile(credential.user, { displayName: String(name).trim() });
    }
    return {
      ok: true,
      user: mapFirebaseUser(credential.user, name),
      mode: 'firebase',
    };
  } catch (error) {
    return {
      ok: false,
      message: error?.message || 'Cloud sign-up failed.',
      code: error?.code,
    };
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
    return {
      ok: false,
      message: error?.message || 'Cloud sign-in failed.',
      code: error?.code,
    };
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
    return { ok: false, message: error?.message || 'Cloud logout failed.' };
  }
}

export async function cloudGetCurrentUser() {
  const ready = await initCloudAuth();
  if (!ready.ok) return null;
  return mapFirebaseUser(ready.auth?.currentUser || null);
}

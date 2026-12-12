/**
 * Shared Firebase app bootstrap (Batch 3).
 * Safe to import while CLOUD_AUTH_ENABLED / CLOUD_SYNC_ENABLED remain false.
 * Auth and Firestore accessors stay inert until flags + env are ready.
 */

import {
  firebaseConfig,
  hasFirebaseEnvConfig,
  isFirebaseConfigured,
} from '../config/firebaseConfig';
import {
  isCloudAuthEnabled,
  isCloudSyncEnabled,
} from '../config/cloudFlags';

let firebaseApp = null;
let firebaseAuth = null;
let firestoreDb = null;
let initError = null;

export function getFirebaseBootstrapStatus() {
  return {
    envConfigured: hasFirebaseEnvConfig(),
    authFlag: isCloudAuthEnabled(),
    syncFlag: isCloudSyncEnabled(),
    authReady: isFirebaseConfigured(),
    syncReady: isCloudSyncEnabled() && hasFirebaseEnvConfig(),
    appInitialized: Boolean(firebaseApp),
    authInitialized: Boolean(firebaseAuth),
    firestoreInitialized: Boolean(firestoreDb),
    initError,
    projectId: firebaseConfig.projectId || null,
  };
}

/**
 * Initializes the Firebase app singleton when env config is present.
 * Does not require CLOUD_AUTH_ENABLED — useful for dry status checks.
 */
export function ensureFirebaseApp() {
  if (!hasFirebaseEnvConfig()) {
    return { ok: false, reason: 'firebase_env_missing' };
  }

  if (firebaseApp) {
    return { ok: true, app: firebaseApp };
  }

  try {
    const { initializeApp, getApps } = require('firebase/app');
    firebaseApp = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
    initError = null;
    return { ok: true, app: firebaseApp };
  } catch (error) {
    initError = error?.message || 'firebase_app_init_failed';
    return { ok: false, reason: 'firebase_app_init_failed', error: initError };
  }
}

/**
 * Auth with React Native AsyncStorage persistence.
 * Only returns auth when cloud auth is enabled and configured.
 */
export function ensureFirebaseAuth() {
  if (!isFirebaseConfigured()) {
    return { ok: false, reason: 'cloud_auth_inactive' };
  }

  const appResult = ensureFirebaseApp();
  if (!appResult.ok) return appResult;

  if (firebaseAuth) {
    return { ok: true, auth: firebaseAuth, app: firebaseApp };
  }

  try {
    const { getAuth, initializeAuth } = require('firebase/auth');
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    const { createReactNativeAuthPersistence } = require('../utils/firebaseRnPersistence');
    const { persistence, source } = createReactNativeAuthPersistence(AsyncStorage);

    try {
      firebaseAuth = initializeAuth(firebaseApp, { persistence });
    } catch (error) {
      // initializeAuth throws if Auth was already initialized in this JS runtime.
      const code = error?.code || '';
      if (code === 'auth/already-initialized' || /already/i.test(String(error?.message || ''))) {
        firebaseAuth = getAuth(firebaseApp);
      } else {
        throw error;
      }
    }

    initError = null;
    return {
      ok: true,
      auth: firebaseAuth,
      app: firebaseApp,
      persistenceSource: source,
    };
  } catch (error) {
    initError = error?.message || 'firebase_auth_init_failed';
    return { ok: false, reason: 'firebase_auth_init_failed', error: initError };
  }
}

/**
 * Firestore accessor. Blocked while CLOUD_SYNC_ENABLED is false.
 */
export function ensureFirestore() {
  if (!isCloudSyncEnabled()) {
    return { ok: false, reason: 'cloud_sync_inactive' };
  }
  if (!hasFirebaseEnvConfig()) {
    return { ok: false, reason: 'firebase_env_missing' };
  }

  const appResult = ensureFirebaseApp();
  if (!appResult.ok) return appResult;

  if (firestoreDb) {
    return { ok: true, db: firestoreDb, app: firebaseApp };
  }

  try {
    const { getFirestore } = require('firebase/firestore');
    firestoreDb = getFirestore(firebaseApp);
    initError = null;
    return { ok: true, db: firestoreDb, app: firebaseApp };
  } catch (error) {
    initError = error?.message || 'firestore_init_failed';
    return { ok: false, reason: 'firestore_init_failed', error: initError };
  }
}

/** Test helper — clears in-memory singletons without touching user data. */
export function resetFirebaseSingletonsForTests() {
  firebaseApp = null;
  firebaseAuth = null;
  firestoreDb = null;
  initError = null;
}

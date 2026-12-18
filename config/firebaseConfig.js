/**
 * Firebase setup for Ghost Mode Authentication (Batch 3–4).
 *
 * Cloud auth stays OFF until CLOUD_AUTH_ENABLED is true AND env config is filled.
 * Firebase web API keys are public identifiers — still keep them in Git-ignored `.env`.
 * Protect the project with Auth Email/Password, Firestore rules, and App Check before launch.
 *
 * Local setup:
 * 1. Copy Firebase web config into root `.env` as EXPO_PUBLIC_FIREBASE_*
 * 2. Ensure `firebase` is installed (`npx expo install firebase`)
 * 3. Keep CLOUD_AUTH_ENABLED / CLOUD_SYNC_ENABLED / CLOUD_MIGRATION_ENABLED false
 *    until Console Auth + Firestore rules are verified
 */

import Constants from 'expo-constants';
import { isCloudAuthEnabled } from './cloudFlags';
import {
  isStagingBuild,
  validateFirebaseProjectForEnv,
} from './stagingGuard';

function extraFirebase() {
  const extra =
    Constants.expoConfig?.extra?.firebase ||
    Constants.manifest?.extra?.firebase ||
    {};
  return extra && typeof extra === 'object' ? extra : {};
}

function readPublic(envValue, extraValue) {
  const fromEnv = String(envValue || '').trim();
  if (fromEnv) return fromEnv;
  return String(extraValue || '').trim();
}

const embeddedFirebase = extraFirebase();

/**
 * Legacy local-only switch. Prefer isCloudAuthEnabled() + isFirebaseConfigured().
 * When true, forces local AsyncStorage auth regardless of Firebase env.
 */
export const USE_LOCAL_AUTH = !isCloudAuthEnabled();

/** Firebase project settings — loaded from EXPO_PUBLIC_* env (never hardcode secrets). */
export const firebaseConfig = {
  apiKey: readPublic(process.env.EXPO_PUBLIC_FIREBASE_API_KEY, embeddedFirebase.apiKey),
  authDomain: readPublic(
    process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
    embeddedFirebase.authDomain
  ),
  projectId: readPublic(
    process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
    embeddedFirebase.projectId
  ),
  storageBucket: readPublic(
    process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
    embeddedFirebase.storageBucket
  ),
  messagingSenderId: readPublic(
    process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    embeddedFirebase.messagingSenderId
  ),
  appId: readPublic(process.env.EXPO_PUBLIC_FIREBASE_APP_ID, embeddedFirebase.appId),
};

export function hasFirebaseEnvConfig() {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.projectId &&
      firebaseConfig.appId
  );
}

/** Ready for live Firebase Auth calls (flag + env + staging isolation). */
export function isFirebaseConfigured() {
  if (!isCloudAuthEnabled() || !hasFirebaseEnvConfig()) return false;
  if (isStagingBuild()) {
    const check = validateFirebaseProjectForEnv(firebaseConfig.projectId);
    return check.ok;
  }
  return true;
}

/** Which auth backend the app should use. */
export function getAuthMode() {
  return isFirebaseConfigured() ? 'firebase' : 'local';
}

export function getFirebaseProjectLabel() {
  return firebaseConfig.projectId || 'unconfigured';
}

/**
 * Staging environment isolation (Batch 9–10).
 *
 * When EXPO_PUBLIC_APP_ENV=staging, refuse production Railway hosts and
 * unexpected Firebase projects. Missing staging config fails safe (no API).
 * Production / unmarked builds keep existing behavior.
 *
 * Approved staging Firebase (exclusive): ghost-mode-ai-dev
 */

/** Sole Firebase project approved for v2.0 development + staging. */
export const APPROVED_STAGING_FIREBASE_PROJECT_ID = 'ghost-mode-ai-dev';

const PRODUCTION_API_HOST_MARKERS = [
  'ghostmode-backend-production',
  'ghostmode-backend-production.up.railway.app',
  // Future production-looking hostnames should stay blocked in staging.
  'ghostmode-backend.up.railway.app',
];

function readAppEnv() {
  return String(process.env.EXPO_PUBLIC_APP_ENV || '')
    .trim()
    .toLowerCase();
}

export function getAppEnv() {
  const env = readAppEnv();
  if (env === 'staging' || env === 'production' || env === 'development') {
    return env;
  }
  return 'unspecified';
}

export function isStagingBuild() {
  return getAppEnv() === 'staging';
}

function hostLooksLikeProduction(url) {
  const lower = String(url || '').toLowerCase();
  return PRODUCTION_API_HOST_MARKERS.some((marker) => lower.includes(marker));
}

/**
 * Validate coach API URL for the current app env.
 * @returns {{ ok: true, url: string } | { ok: false, url: '', reason: string }}
 */
export function validateCoachApiUrlForEnv(rawUrl) {
  const url = String(rawUrl || '').trim().replace(/\/$/, '');
  const env = getAppEnv();

  if (env === 'staging') {
    if (!url) {
      return {
        ok: false,
        url: '',
        reason: 'staging_api_url_missing',
      };
    }
    if (hostLooksLikeProduction(url)) {
      return {
        ok: false,
        url: '',
        reason: 'staging_blocked_production_api',
      };
    }
    if (!/^https:\/\//i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1|10\.|192\.168\.)/i.test(url)) {
      return {
        ok: false,
        url: '',
        reason: 'staging_api_url_insecure',
      };
    }
    return { ok: true, url };
  }

  // Non-staging: preserve existing behavior (empty allowed).
  return { ok: true, url };
}

/**
 * Validate Firebase project for staging builds.
 * Staging must use ghost-mode-ai-dev exclusively; allowlist env must match.
 */
export function validateFirebaseProjectForEnv(projectId) {
  const env = getAppEnv();
  const id = String(projectId || '').trim();
  if (env !== 'staging') {
    return { ok: true, projectId: id };
  }

  const allowed = String(
    process.env.EXPO_PUBLIC_STAGING_FIREBASE_PROJECT_ID || ''
  ).trim();
  if (!allowed) {
    return {
      ok: false,
      projectId: '',
      reason: 'staging_firebase_project_unconfigured',
    };
  }
  if (allowed !== APPROVED_STAGING_FIREBASE_PROJECT_ID) {
    return {
      ok: false,
      projectId: '',
      reason: 'staging_firebase_allowlist_not_approved',
    };
  }
  if (!id) {
    return {
      ok: false,
      projectId: '',
      reason: 'staging_firebase_project_missing',
    };
  }
  if (id !== allowed || id !== APPROVED_STAGING_FIREBASE_PROJECT_ID) {
    return {
      ok: false,
      projectId: '',
      reason: 'staging_firebase_project_mismatch',
    };
  }
  return { ok: true, projectId: id };
}

export function getStagingIsolationStatus({
  coachApiUrl = '',
  firebaseProjectId = '',
} = {}) {
  const env = getAppEnv();
  const api = validateCoachApiUrlForEnv(coachApiUrl);
  const firebase = validateFirebaseProjectForEnv(firebaseProjectId);
  return {
    appEnv: env,
    isStaging: env === 'staging',
    apiOk: api.ok,
    apiReason: api.reason || null,
    firebaseOk: firebase.ok,
    firebaseReason: firebase.reason || null,
    isolated: env !== 'staging' || (api.ok && firebase.ok),
  };
}

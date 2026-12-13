/**
 * Firebase ID token verification (Batch 8 hardened; Batch 10 Admin v14 modular).
 *
 * When quota or premium enforcement is active, billable routes must fail closed
 * if Firebase Admin is unavailable — never trust client-supplied account IDs.
 *
 * firebase-admin@14 removed the namespaced API (admin.credential / admin.auth /
 * admin.apps). Use modular entry points and expose a thin shim for callers that
 * still expect admin.auth() / admin.firestore().
 */

const {
  initializeApp,
  getApps,
  cert,
  applicationDefault,
} = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

let adminApp = null;
let initError = null;

function envBool(name, fallback) {
  const raw = process.env[name];
  if (raw == null || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).toLowerCase());
}

const APPROVED_STAGING_FIREBASE_PROJECT_ID = 'ghost-mode-ai-dev';

function loadServiceAccount() {
  const raw = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return { ok: false, error: 'firebase_service_account_missing' };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'firebase_service_account_invalid_json' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'firebase_service_account_invalid_json' };
  }
  if (parsed.type !== 'service_account') {
    return { ok: false, error: 'firebase_service_account_invalid_type' };
  }
  if (
    typeof parsed.private_key !== 'string' ||
    parsed.private_key.length < 100 ||
    !parsed.private_key.includes('BEGIN')
  ) {
    return { ok: false, error: 'firebase_service_account_incomplete' };
  }
  if (typeof parsed.client_email !== 'string' || !parsed.client_email) {
    return { ok: false, error: 'firebase_service_account_incomplete' };
  }
  if (typeof parsed.project_id !== 'string' || !parsed.project_id) {
    return { ok: false, error: 'firebase_service_account_missing_project' };
  }
  // Staging/dev exclusive project for Batch 10. Reject other projects.
  if (parsed.project_id !== APPROVED_STAGING_FIREBASE_PROJECT_ID) {
    return { ok: false, error: 'firebase_service_account_unapproved_project' };
  }
  return { ok: true, serviceAccount: parsed, projectId: parsed.project_id };
}

function wrapAdminApp(app) {
  return {
    app,
    auth: () => getAuth(app),
    firestore: () => getFirestore(app),
  };
}

function getAdmin() {
  if (adminApp) return { ok: true, admin: wrapAdminApp(adminApp) };
  if (initError) return { ok: false, error: initError };

  try {
    const existing = getApps();
    if (existing.length) {
      adminApp = existing[0];
      return { ok: true, admin: wrapAdminApp(adminApp) };
    }

    const loaded = loadServiceAccount();
    if (loaded.ok) {
      adminApp = initializeApp({
        credential: cert(loaded.serviceAccount),
        projectId: loaded.projectId,
      });
    } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      adminApp = initializeApp({
        credential: applicationDefault(),
      });
    } else {
      initError = loaded.error || 'firebase_admin_not_configured';
      return { ok: false, error: initError };
    }

    return { ok: true, admin: wrapAdminApp(adminApp) };
  } catch (error) {
    // Never surface raw stack/key material to API clients.
    const code = error && error.code ? String(error.code) : '';
    initError = code.startsWith('app/')
      ? 'firebase_admin_init_failed'
      : 'firebase_admin_init_failed';
    // Safe operational breadcrumb only — no PEM / JSON / emails.
    console.warn('[firebaseAuth] Admin init failed', {
      code: initError,
      name: error && error.name ? String(error.name) : 'Error',
    });
    return { ok: false, error: initError };
  }
}

function isFirebaseAuthConfigured() {
  return Boolean(
    String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim() ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS
  );
}

/** True only when Admin SDK initializes successfully with an approved SA. */
function isFirebaseAdminReady() {
  return getAdmin().ok === true;
}

/** Safe error code when Admin is not ready (never includes secrets). */
function getFirebaseAdminInitError() {
  if (adminApp) return null;
  if (initError) return initError;
  const loaded = loadServiceAccount();
  if (!loaded.ok) return loaded.error;
  return null;
}

function getConfiguredFirebaseProjectId() {
  const loaded = loadServiceAccount();
  if (loaded.ok) return loaded.projectId;
  return null;
}

/**
 * When quota/premium enforcement is on, Firebase identity is mandatory.
 * Override with REQUIRE_FIREBASE_IDENTITY=0 only for isolated local tests.
 */
function requiresFirebaseIdentity() {
  if (envBool('REQUIRE_FIREBASE_IDENTITY', null) === false) return false;
  if (envBool('REQUIRE_FIREBASE_IDENTITY', null) === true) return true;
  // Default: required whenever quota enforcement is active.
  return envBool('QUOTA_ENFORCEMENT', true);
}

/**
 * Verify Authorization Bearer Firebase ID token.
 */
async function verifyIdTokenFromRequest(req) {
  const getHeader =
    typeof req.get === 'function'
      ? (name) => req.get(name)
      : (name) => req.headers?.[String(name).toLowerCase()];
  const header = String(getHeader('Authorization') || '').trim();
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return { ok: false, status: 401, error: 'id_token_required' };
  }

  // Reject mistaking voice session tokens for Firebase tokens.
  if (token.includes('.') && token.split('.').length === 2 && !token.startsWith('eyJ')) {
    return { ok: false, status: 401, error: 'firebase_id_token_required' };
  }

  if (!isFirebaseAuthConfigured()) {
    return { ok: false, status: 503, error: 'firebase_auth_unavailable' };
  }

  const loaded = getAdmin();
  if (!loaded.ok) {
    return {
      ok: false,
      status: 503,
      error: 'firebase_auth_unavailable',
      message:
        'Firebase Admin could not initialize. Confirm FIREBASE_SERVICE_ACCOUNT_JSON is the full service-account JSON for ghost-mode-ai-dev.',
    };
  }

  try {
    const decoded = await loaded.admin.auth().verifyIdToken(token, true);
    return {
      ok: true,
      uid: decoded.uid,
      email: decoded.email || null,
      authTime: decoded.auth_time || null,
    };
  } catch {
    return { ok: false, status: 401, error: 'id_token_invalid' };
  }
}

/**
 * Resolve verified account id for billable work.
 * Prefer Firebase UID; never trust client body accountId when enforcement requires Firebase.
 */
async function resolveVerifiedAccount(req, { requireFirebase = false } = {}) {
  const mustVerify = requireFirebase || requiresFirebaseIdentity();
  const getHeader =
    typeof req.get === 'function'
      ? (name) => req.get(name)
      : (name) => req.headers?.[String(name).toLowerCase()];
  const header = String(getHeader('Authorization') || '').trim();
  const hasBearer = /^Bearer\s+/i.test(header);

  if (mustVerify) {
    if (!isFirebaseAuthConfigured()) {
      return {
        ok: false,
        status: 503,
        error: 'firebase_auth_unavailable',
        message:
          'Verified Firebase identity is required for billable AI usage, but Firebase Admin is not configured.',
      };
    }
    const verified = await verifyIdTokenFromRequest(req);
    if (!verified.ok) return verified;
    return {
      ok: true,
      accountId: verified.uid,
      provider: 'firebase',
      email: verified.email,
    };
  }

  if (hasBearer && isFirebaseAuthConfigured()) {
    const verified = await verifyIdTokenFromRequest(req);
    if (!verified.ok) return verified;
    return {
      ok: true,
      accountId: verified.uid,
      provider: 'firebase',
      email: verified.email,
    };
  }

  // Legacy local compatibility — only when Firebase is not required.
  const claimed = String(req.body?.accountId || req.query?.accountId || '')
    .trim()
    .toLowerCase()
    .slice(0, 120);
  if (!claimed || !/^[a-z0-9:@._+-]+$/i.test(claimed)) {
    return { ok: false, status: 400, error: 'accountId_required' };
  }
  return {
    ok: true,
    accountId: claimed,
    provider: 'legacy_claimed',
    legacy: true,
  };
}

function __resetFirebaseAuthForTests() {
  adminApp = null;
  initError = null;
}

module.exports = {
  isFirebaseAuthConfigured,
  isFirebaseAdminReady,
  getFirebaseAdminInitError,
  getConfiguredFirebaseProjectId,
  requiresFirebaseIdentity,
  verifyIdTokenFromRequest,
  resolveVerifiedAccount,
  getAdmin,
  APPROVED_STAGING_FIREBASE_PROJECT_ID,
  __resetFirebaseAuthForTests,
};

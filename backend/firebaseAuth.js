/**
 * Firebase ID token verification (Batch 8 hardened).
 *
 * When quota or premium enforcement is active, billable routes must fail closed
 * if Firebase Admin is unavailable — never trust client-supplied account IDs.
 */

let adminApp = null;
let initError = null;

function envBool(name, fallback) {
  const raw = process.env[name];
  if (raw == null || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).toLowerCase());
}

function loadServiceAccount() {
  const raw = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return null;
}

function getAdmin() {
  if (adminApp) return { ok: true, admin: require('firebase-admin') };
  if (initError) return { ok: false, error: initError };

  try {
    // eslint-disable-next-line global-require
    const admin = require('firebase-admin');
    if (admin.apps.length) {
      adminApp = admin.app();
      return { ok: true, admin };
    }

    const serviceAccount = loadServiceAccount();
    if (serviceAccount) {
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
    } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      admin.initializeApp({
        credential: admin.credential.applicationDefault(),
      });
    } else {
      initError = 'firebase_admin_not_configured';
      return { ok: false, error: initError };
    }

    adminApp = admin.app();
    return { ok: true, admin };
  } catch (error) {
    initError = error?.message || 'firebase_admin_init_failed';
    return { ok: false, error: initError };
  }
}

function isFirebaseAuthConfigured() {
  return Boolean(
    String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim() ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS
  );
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
    return { ok: false, status: 503, error: loaded.error };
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
  requiresFirebaseIdentity,
  verifyIdTokenFromRequest,
  resolveVerifiedAccount,
  getAdmin,
  __resetFirebaseAuthForTests,
};

/**
 * App Store Server Notifications V2 — cryptographic verification (Batch 8).
 *
 * Uses Apple's official @apple/app-store-server-library SignedDataVerifier to
 * validate certificate trust chains, signed notification + transaction data,
 * bundle identity, and environment before any entitlement mutation.
 *
 * Docs: https://developer.apple.com/documentation/appstoreservernotifications
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  SignedDataVerifier,
  Environment,
} = require('@apple/app-store-server-library');
const {
  setEntitlement,
  bindAppleTransaction,
  resolveAccountForAppleTransaction,
  getEntitlement,
} = require('./entitlementStore');

const PROCESSED = new Map(); // notificationUUID → at (replay protection)

const CERT_DIR = process.env.APPLE_ROOT_CA_DIR
  ? path.resolve(process.env.APPLE_ROOT_CA_DIR)
  : path.join(__dirname, 'certs');

function assnEnabled() {
  return ['1', 'true', 'yes', 'on'].includes(
    String(process.env.APPLE_ASSN_ENABLED || '').trim().toLowerCase()
  );
}

function getBundleId() {
  return String(process.env.APPLE_BUNDLE_ID || 'com.mjjones.ghostmode').trim();
}

function getAppAppleId() {
  const raw = String(process.env.APPLE_APP_APPLE_ID || '').trim();
  if (!raw) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : undefined;
}

function loadAppleRootCertificates() {
  const names = [
    'AppleRootCA-G3.cer',
    'AppleRootCA-G2.cer',
    'AppleIncRootCertificate.cer',
    'AppleComputerRootCertificate.cer',
  ];
  const buffers = [];
  for (const name of names) {
    const full = path.join(CERT_DIR, name);
    if (fs.existsSync(full)) {
      buffers.push(fs.readFileSync(full));
    }
  }
  return buffers;
}

function rememberNotification(uuid) {
  const id = String(uuid || '').trim();
  if (!id) return { replay: false };
  if (PROCESSED.has(id)) return { replay: true };
  PROCESSED.set(id, Date.now());
  if (PROCESSED.size > 5000) {
    const first = PROCESSED.keys().next().value;
    PROCESSED.delete(first);
  }
  return { replay: false };
}

/**
 * Unverified decode for environment peek only. Never used to grant entitlements.
 */
function decodeJwsPayload(jws) {
  const parts = String(jws || '').split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function peekEnvironment(signedPayload) {
  const payload = decodeJwsPayload(signedPayload);
  const env = payload?.data?.environment || payload?.summary?.environment;
  if (String(env).toUpperCase() === 'SANDBOX') return Environment.SANDBOX;
  return Environment.PRODUCTION;
}

function createVerifier(environment) {
  const roots = loadAppleRootCertificates();
  if (!roots.length) {
    throw new Error('apple_root_certificates_missing');
  }
  const appAppleId =
    environment === Environment.PRODUCTION ? getAppAppleId() : undefined;
  if (environment === Environment.PRODUCTION && appAppleId == null) {
    throw new Error('apple_app_apple_id_required_for_production');
  }
  const enableOnlineChecks = !['0', 'false', 'no', 'off'].includes(
    String(process.env.APPLE_ASSN_ONLINE_CHECKS || '1').toLowerCase()
  );
  return new SignedDataVerifier(
    roots,
    enableOnlineChecks,
    environment,
    getBundleId(),
    appAppleId
  );
}

/**
 * Cryptographically verify signedPayload. Rejects unsigned / invalid / untrusted.
 */
async function verifySignedNotification(signedPayload) {
  if (!signedPayload || typeof signedPayload !== 'string') {
    return { ok: false, status: 400, error: 'invalid_signed_payload' };
  }
  // Reject obvious unsigned/truncated payloads before calling the verifier.
  const parts = signedPayload.split('.');
  if (parts.length !== 3) {
    return { ok: false, status: 400, error: 'invalid_signed_payload' };
  }

  try {
    const environment = peekEnvironment(signedPayload);
    const verifier = createVerifier(environment);
    const notification = await verifier.verifyAndDecodeNotification(signedPayload);

    let transaction = null;
    if (notification?.data?.signedTransactionInfo) {
      transaction = await verifier.verifyAndDecodeTransaction(
        notification.data.signedTransactionInfo
      );
    }

    let renewalInfo = null;
    if (notification?.data?.signedRenewalInfo) {
      try {
        renewalInfo = await verifier.verifyAndDecodeRenewalInfo(
          notification.data.signedRenewalInfo
        );
      } catch {
        renewalInfo = null;
      }
    }

    return {
      ok: true,
      notification,
      transaction,
      renewalInfo,
      environment:
        notification?.data?.environment ||
        (environment === Environment.SANDBOX ? 'Sandbox' : 'Production'),
      signatureVerified: true,
    };
  } catch (error) {
    const statusCode = error?.status;
    return {
      ok: false,
      status: 401,
      error: 'signature_verification_failed',
      detail: error?.message || String(statusCode || 'untrusted'),
    };
  }
}

function mapNotificationToEntitlement(notification, transaction) {
  const notificationType = String(notification?.notificationType || '').toUpperCase();
  const subtype = String(notification?.subtype || '').toUpperCase();
  const appAccountToken =
    transaction?.appAccountToken ||
    notification?.data?.appAccountToken ||
    null;
  const originalTransactionId = transaction?.originalTransactionId || null;
  const productId = transaction?.productId || null;
  const expiresDate = transaction?.expiresDate
    ? new Date(Number(transaction.expiresDate)).toISOString()
    : null;
  const environment = notification?.data?.environment || null;
  const bundleId = notification?.data?.bundleId || transaction?.bundleId || null;

  const activates = [
    'SUBSCRIBED',
    'DID_RENEW',
    'OFFER_REDEEMED',
    'DID_CHANGE_RENEWAL_STATUS',
  ].includes(notificationType);
  const deactivates = [
    'EXPIRED',
    'REVOKE',
    'GRACE_PERIOD_EXPIRED',
    'REFUND',
  ].includes(notificationType);

  return {
    notificationType,
    subtype,
    appAccountToken,
    originalTransactionId,
    productId,
    expiresDate,
    environment,
    bundleId,
    activates: activates && subtype !== 'AUTO_RENEW_DISABLED',
    deactivates,
  };
}

/**
 * Handle ASSN V2 body: { signedPayload }
 * Never mutates entitlements unless cryptographic verification succeeds.
 */
async function handleAppStoreNotification(body) {
  if (!assnEnabled()) {
    return {
      ok: false,
      status: 503,
      error: 'assn_disabled',
      message:
        'App Store Server Notifications V2 are prepared but not enabled. Set APPLE_ASSN_ENABLED=1 after certificates and APPLE_APP_APPLE_ID are configured.',
    };
  }

  const signedPayload = body?.signedPayload || body?.signed_payload;
  if (!signedPayload) {
    return { ok: false, status: 400, error: 'invalid_signed_payload' };
  }

  const verified = await verifySignedNotification(signedPayload);
  if (!verified.ok) {
    return verified;
  }

  const { notification, transaction, environment } = verified;
  const mapped = mapNotificationToEntitlement(notification, transaction);

  if (mapped.bundleId && mapped.bundleId !== getBundleId()) {
    return { ok: false, status: 400, error: 'bundle_mismatch' };
  }

  const uuid = notification.notificationUUID || notification.notification_uuid;
  const replay = rememberNotification(uuid);
  if (replay.replay) {
    return {
      ok: true,
      duplicate: true,
      notificationUUID: uuid,
      signatureVerified: true,
    };
  }

  // Prefer appAccountToken (Ghost account id set at purchase). Else prior binding.
  let accountId = mapped.appAccountToken
    ? String(mapped.appAccountToken).trim().toLowerCase()
    : null;

  if (!accountId && mapped.originalTransactionId) {
    accountId = resolveAccountForAppleTransaction(mapped.originalTransactionId);
  }

  if (!accountId && mapped.originalTransactionId) {
    accountId = `apple:${mapped.originalTransactionId}`;
  }

  // Ownership conflict: appAccountToken must match existing binding.
  if (mapped.appAccountToken && mapped.originalTransactionId) {
    const bound = resolveAccountForAppleTransaction(mapped.originalTransactionId);
    if (
      bound &&
      bound !== String(mapped.appAccountToken).trim().toLowerCase()
    ) {
      return {
        ok: false,
        status: 409,
        error: 'account_ownership_conflict',
        message:
          'This Apple subscription is already linked to a different Ghost Mode account.',
      };
    }
    bindAppleTransaction(
      mapped.originalTransactionId,
      String(mapped.appAccountToken).trim().toLowerCase()
    );
  } else if (mapped.originalTransactionId && accountId) {
    bindAppleTransaction(mapped.originalTransactionId, accountId);
  }

  const source =
    String(environment).toUpperCase() === 'SANDBOX' ||
    String(mapped.environment).toUpperCase() === 'SANDBOX'
      ? 'apple_sandbox'
      : 'apple';

  if (accountId && mapped.activates) {
    setEntitlement(accountId, {
      active: true,
      productId: mapped.productId,
      source,
      expiresAt: mapped.expiresDate,
      originalTransactionId: mapped.originalTransactionId,
    });
  } else if (accountId && mapped.deactivates) {
    setEntitlement(accountId, {
      active: false,
      productId: mapped.productId,
      source,
      expiresAt: mapped.expiresDate || new Date().toISOString(),
      originalTransactionId: mapped.originalTransactionId,
    });
  }

  return {
    ok: true,
    notificationUUID: uuid,
    type: mapped.notificationType,
    environment: mapped.environment || environment,
    handled: Boolean(accountId && (mapped.activates || mapped.deactivates)),
    signatureVerified: true,
    accountId: accountId || null,
  };
}

/** @type {null | ((signedPayload: string) => Promise<object>)} */
let verifyOverrideForTests = null;

function __setVerifyOverrideForTests(fn) {
  verifyOverrideForTests = typeof fn === 'function' ? fn : null;
}

function __resetAssnForTests() {
  PROCESSED.clear();
  verifyOverrideForTests = null;
}

// Wrap handle path: if test override is set, use it instead of crypto verify.
const _handleAppStoreNotificationImpl = handleAppStoreNotification;

async function handleAppStoreNotificationWithTestHook(body) {
  if (verifyOverrideForTests) {
    if (!assnEnabled()) {
      return {
        ok: false,
        status: 503,
        error: 'assn_disabled',
      };
    }
    const signedPayload = body?.signedPayload || body?.signed_payload;
    const verified = await verifyOverrideForTests(signedPayload);
    if (!verified?.ok) {
      return (
        verified || {
          ok: false,
          status: 401,
          error: 'signature_verification_failed',
        }
      );
    }
    // Re-enter mapping with a synthetic verified shape via temporary override
    // of verifySignedNotification by mutating the call path below.
    const notification = verified.notification;
    const transaction = verified.transaction;
    const environment = verified.environment || 'Sandbox';
    const mapped = mapNotificationToEntitlement(notification, transaction);
    const uuid = notification.notificationUUID;
    const replay = rememberNotification(uuid);
    if (replay.replay) {
      return {
        ok: true,
        duplicate: true,
        notificationUUID: uuid,
        signatureVerified: true,
      };
    }
    let accountId = mapped.appAccountToken
      ? String(mapped.appAccountToken).trim().toLowerCase()
      : null;
    if (!accountId && mapped.originalTransactionId) {
      accountId =
        resolveAccountForAppleTransaction(mapped.originalTransactionId) ||
        `apple:${mapped.originalTransactionId}`;
    }
    if (mapped.appAccountToken && mapped.originalTransactionId) {
      const bound = resolveAccountForAppleTransaction(mapped.originalTransactionId);
      if (
        bound &&
        bound !== String(mapped.appAccountToken).trim().toLowerCase()
      ) {
        return { ok: false, status: 409, error: 'account_ownership_conflict' };
      }
      bindAppleTransaction(
        mapped.originalTransactionId,
        String(mapped.appAccountToken).trim().toLowerCase()
      );
    }
    const source =
      String(environment).toUpperCase() === 'SANDBOX'
        ? 'apple_sandbox'
        : 'apple';
    if (accountId && mapped.activates) {
      setEntitlement(accountId, {
        active: true,
        productId: mapped.productId,
        source,
        expiresAt: mapped.expiresDate,
        originalTransactionId: mapped.originalTransactionId,
      });
    } else if (accountId && mapped.deactivates) {
      setEntitlement(accountId, {
        active: false,
        productId: mapped.productId,
        source,
        expiresAt: mapped.expiresDate || new Date().toISOString(),
        originalTransactionId: mapped.originalTransactionId,
      });
    }
    return {
      ok: true,
      notificationUUID: uuid,
      type: mapped.notificationType,
      environment,
      handled: Boolean(accountId && (mapped.activates || mapped.deactivates)),
      signatureVerified: true,
      accountId: accountId || null,
    };
  }
  return _handleAppStoreNotificationImpl(body);
}

module.exports = {
  assnEnabled,
  handleAppStoreNotification: handleAppStoreNotificationWithTestHook,
  verifySignedNotification,
  decodeJwsPayload,
  mapNotificationToEntitlement,
  loadAppleRootCertificates,
  createVerifier,
  __resetAssnForTests,
  __setVerifyOverrideForTests,
  _crypto: crypto,
  getEntitlement,
};

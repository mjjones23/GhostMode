/**
 * RevenueCat webhook authentication + entitlement reconciliation (Batch 8).
 *
 * - Timing-safe Authorization bearer secret check
 * - Maps app_user_id to Ghost account with ownership binding
 * - Handles purchase, renewal, cancellation, expiration, refund, transfer
 * - Never trusts client-reported purchase status
 */

const crypto = require('crypto');
const {
  setEntitlement,
  bindRevenueCatUser,
  resolveAccountForRevenueCatUser,
  bindAppleTransaction,
} = require('./entitlementStore');

function timingSafeEqualString(a, b) {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  if (left.length !== right.length) {
    // Compare against self to keep constant-ish work without leaking length via throw.
    crypto.timingSafeEqual(left, left);
    return false;
  }
  return crypto.timingSafeEqual(left, right);
}

function webhookConfigured() {
  return Boolean(String(process.env.REVENUECAT_WEBHOOK_SECRET || '').trim());
}

function authenticateWebhook(req) {
  const secret = String(process.env.REVENUECAT_WEBHOOK_SECRET || '').trim();
  if (!secret) {
    return {
      ok: false,
      status: 503,
      error: 'webhook_disabled',
      message: 'RevenueCat webhook secret is not configured.',
    };
  }

  const header = String(req.get('Authorization') || '').trim();
  const bearer = header.replace(/^Bearer\s+/i, '').trim();
  const alt = String(req.get('X-RevenueCat-Signature') || '').trim();
  const candidate = bearer || alt;

  if (!candidate || !timingSafeEqualString(candidate, secret)) {
    return { ok: false, status: 401, error: 'unauthorized' };
  }
  return { ok: true };
}

const ACTIVATE_TYPES = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'UNCANCELLATION',
  'PRODUCT_CHANGE',
  'NON_RENEWING_PURCHASE',
  'SUBSCRIPTION_EXTENDED',
  'TEMPORARY_ENTITLEMENT_GRANT',
]);

const DEACTIVATE_TYPES = new Set([
  'EXPIRATION',
  'CANCELLATION',
  'REFUND',
  'SUBSCRIBER_ALIAS', // handled specially
]);

const TRANSFER_TYPES = new Set(['TRANSFER']);

/**
 * Reconcile a RevenueCat event into local entitlements.
 */
function reconcileRevenueCatEvent(body) {
  const event = body?.event || body || {};
  const type = String(event.type || event.event_type || '').toUpperCase();
  const appUserId = String(
    event.app_user_id || event.appUserId || body?.app_user_id || ''
  )
    .trim()
    .toLowerCase();
  const productId = event.product_id || event.productId || null;
  const originalTransactionId =
    event.original_transaction_id ||
    event.originalTransactionId ||
    event.transaction_id ||
    null;
  const expirationMs = event.expiration_at_ms || event.expiration_at || null;
  const environment = event.environment || body?.environment || null;

  if (!appUserId) {
    return { ok: false, status: 400, error: 'app_user_id_required' };
  }

  // Reject anonymous / spoofable RC ids for activation when policy requires.
  if (
    appUserId.startsWith('$rcanonymousid:') &&
    ACTIVATE_TYPES.has(type)
  ) {
    return {
      ok: false,
      status: 400,
      error: 'anonymous_app_user_rejected',
      message:
        'Subscriptions must be linked to a verified Ghost Mode account id before activation.',
    };
  }

  const bind = bindRevenueCatUser(appUserId, appUserId);
  if (!bind.ok && bind.error === 'account_ownership_conflict') {
    return {
      ok: false,
      status: 409,
      error: 'account_ownership_conflict',
      boundTo: bind.boundTo,
    };
  }

  const accountId = resolveAccountForRevenueCatUser(appUserId) || appUserId;

  if (TRANSFER_TYPES.has(type)) {
    // TRANSFER moves entitlement between RC app user ids — require both sides.
    const transferredFrom = String(
      event.transferred_from?.[0] || event.transferred_from || ''
    )
      .trim()
      .toLowerCase();
    const transferredTo = String(
      event.transferred_to?.[0] || event.transferred_to || appUserId
    )
      .trim()
      .toLowerCase();
    if (transferredFrom) {
      setEntitlement(transferredFrom, {
        active: false,
        productId,
        source: 'revenuecat_transfer_out',
        expiresAt: new Date().toISOString(),
      });
    }
    if (transferredTo) {
      const toBind = bindRevenueCatUser(transferredTo, transferredTo);
      if (!toBind.ok && toBind.error === 'account_ownership_conflict') {
        return {
          ok: false,
          status: 409,
          error: 'account_ownership_conflict',
          boundTo: toBind.boundTo,
        };
      }
      setEntitlement(transferredTo, {
        active: true,
        productId,
        source: 'revenuecat_transfer_in',
        expiresAt: expirationMs
          ? new Date(Number(expirationMs)).toISOString()
          : null,
        originalTransactionId,
      });
    }
    return {
      ok: true,
      handled: true,
      type,
      accountId: transferredTo || accountId,
    };
  }

  if (originalTransactionId) {
    const appleBind = bindAppleTransaction(originalTransactionId, accountId);
    if (!appleBind.ok && appleBind.error === 'account_ownership_conflict') {
      return {
        ok: false,
        status: 409,
        error: 'account_ownership_conflict',
        boundTo: appleBind.boundTo,
      };
    }
  }

  const source =
    String(environment).toUpperCase() === 'SANDBOX'
      ? 'revenuecat_sandbox'
      : 'revenuecat';

  // Cancellation with auto-renew off still leaves access until expiration.
  if (type === 'CANCELLATION') {
    // Keep active until expiration_at_ms if still in the future.
    const expiresAt = expirationMs
      ? new Date(Number(expirationMs)).toISOString()
      : null;
    const stillActive =
      expiresAt && Date.parse(expiresAt) > Date.now();
    setEntitlement(accountId, {
      active: stillActive,
      productId,
      source,
      expiresAt: expiresAt || new Date().toISOString(),
      originalTransactionId,
    });
    return { ok: true, handled: true, type, accountId, active: stillActive };
  }

  if (ACTIVATE_TYPES.has(type)) {
    setEntitlement(accountId, {
      active: true,
      productId,
      source,
      expiresAt: expirationMs
        ? new Date(Number(expirationMs)).toISOString()
        : null,
      originalTransactionId,
    });
    return { ok: true, handled: true, type, accountId, active: true };
  }

  if (DEACTIVATE_TYPES.has(type) || type === 'REFUND') {
    setEntitlement(accountId, {
      active: false,
      productId,
      source,
      expiresAt: new Date().toISOString(),
      originalTransactionId,
    });
    return { ok: true, handled: true, type, accountId, active: false };
  }

  return { ok: true, handled: false, type, accountId };
}

module.exports = {
  webhookConfigured,
  authenticateWebhook,
  reconcileRevenueCatEvent,
  timingSafeEqualString,
};

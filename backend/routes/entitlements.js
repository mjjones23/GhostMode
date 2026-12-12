const express = require('express');
const { getEntitlement } = require('../entitlementStore');
const { FREE_LIMIT, WINDOW_MS } = require('../quotaConfig');
const { handleAppStoreNotification, assnEnabled } = require('../appleNotifications');
const {
  resolveVerifiedAccount,
  isFirebaseAuthConfigured,
  requiresFirebaseIdentity,
} = require('../firebaseAuth');
const {
  authenticateWebhook,
  reconcileRevenueCatEvent,
  webhookConfigured,
} = require('../revenueCatWebhook');

const router = express.Router();

const PRO_LIMIT = Number.parseInt(process.env.AI_PRO_MESSAGE_LIMIT || '200', 10) || 200;
const PRO_VOICE_STT_LIMIT =
  Number.parseInt(process.env.VOICE_PRO_STT_PER_DAY || '80', 10) || 80;
const FREE_VOICE_STT_LIMIT =
  Number.parseInt(process.env.VOICE_FREE_STT_PER_DAY || '0', 10) || 0;

/**
 * GET /entitlements
 * Prefer Authorization Bearer Firebase ID token when required/configured.
 */
router.get('/entitlements', async (req, res) => {
  let accountId = req.query.accountId;

  if (requiresFirebaseIdentity() || (isFirebaseAuthConfigured() && req.get('Authorization'))) {
    const verified = await resolveVerifiedAccount(req, {
      requireFirebase: requiresFirebaseIdentity(),
    });
    if (!verified.ok) {
      return res.status(verified.status).json({ error: verified.error });
    }
    accountId = verified.accountId;
  }

  const status = getEntitlement(accountId);
  if (!status.ok) return res.status(400).json(status);

  return res.json({
    ok: true,
    ...status,
    quotas: {
      free: { limit: FREE_LIMIT, windowMs: WINDOW_MS },
      pro: { limit: PRO_LIMIT, windowMs: WINDOW_MS },
      voice: {
        freeSttPerDay: FREE_VOICE_STT_LIMIT,
        proSttPerDay: PRO_VOICE_STT_LIMIT,
      },
    },
    firebaseAuthConfigured: isFirebaseAuthConfigured(),
  });
});

/**
 * POST /entitlements/sync
 * Client acknowledges a StoreKit/RevenueCat activation.
 * Does NOT grant Pro — ASSN V2 / RevenueCat webhooks remain source of truth.
 * Requires verified Firebase identity when enforcement demands it.
 */
router.post('/entitlements/sync', async (req, res) => {
  const verified = await resolveVerifiedAccount(req, {
    requireFirebase: requiresFirebaseIdentity() || isFirebaseAuthConfigured(),
  });
  if (!verified.ok) {
    return res.status(verified.status).json({
      error: verified.error,
      message:
        'Sign in with a verified account before syncing subscription status.',
    });
  }

  const productId = String(req.body?.productId || '').trim().slice(0, 80) || null;
  const expiresAt = req.body?.expiresAt || null;
  const source = String(req.body?.source || 'client_sync').slice(0, 40);

  // Read-only reconciliation view — never activate from the client.
  const current = getEntitlement(verified.accountId);

  return res.json({
    ok: true,
    ...current,
    clientClaim: {
      productId,
      expiresAt,
      source: `client_${source}`,
      accepted: false,
      note: 'Client claims do not activate Pro. Wait for App Store / RevenueCat server notification.',
    },
    note: assnEnabled()
      ? 'Pending App Store Server Notification reconciliation.'
      : 'ASSN not enabled; server webhook / ASSN remains required to activate Pro.',
  });
});

/**
 * POST /entitlements/app-store-notifications
 * App Store Server Notifications V2 — cryptographically verified.
 */
router.post('/entitlements/app-store-notifications', async (req, res) => {
  const result = await handleAppStoreNotification(req.body || {});
  if (!result.ok) {
    return res.status(result.status || 400).json(result);
  }
  return res.json(result);
});

/**
 * POST /entitlements/revenuecat-webhook
 * Authenticated RevenueCat → server entitlement sync.
 */
router.post('/entitlements/revenuecat-webhook', (req, res) => {
  if (!webhookConfigured()) {
    return res.status(503).json({
      error: 'webhook_disabled',
      message: 'RevenueCat webhook secret is not configured.',
    });
  }

  const auth = authenticateWebhook(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  const result = reconcileRevenueCatEvent(req.body || {});
  if (!result.ok) {
    return res.status(result.status || 400).json(result);
  }
  return res.json(result);
});

module.exports = router;

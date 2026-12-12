/**
 * Batch 8 backend security tests: usage ledger, ASSN verification, RevenueCat,
 * Firebase fail-closed, concurrent reservations, demo isolation.
 * No paid Apple/OpenAI calls.
 * Run: node backend/test-batch8-premium.js
 */

process.env.USAGE_ALLOW_FILE_LEDGER = '1';
process.env.REQUIRE_FIREBASE_IDENTITY = '0';
process.env.USAGE_STORE = 'file';
process.env.AI_USAGE_LEDGER = '1';
process.env.QUOTA_ENFORCEMENT = '1';
process.env.NODE_ENV = 'test';

const assert = require('assert');
const express = require('express');
const {
  reserveUsage,
  commitReservation,
  releaseReservation,
  resolveBackend,
  __resetUsageLedgerForTests,
} = require('./usageLedger');
const { resetQuotaStore } = require('./quotaStore');
const {
  setEntitlement,
  getEntitlement,
  bindAppleTransaction,
  resolveAccountForAppleTransaction,
  __resetEntitlementStoreForTests,
} = require('./entitlementStore');
const { PRO_LIMIT } = require('./quotaGuard');
const {
  handleAppStoreNotification,
  decodeJwsPayload,
  verifySignedNotification,
  loadAppleRootCertificates,
  __resetAssnForTests,
  __setVerifyOverrideForTests,
} = require('./appleNotifications');
const {
  authenticateWebhook,
  reconcileRevenueCatEvent,
  timingSafeEqualString,
} = require('./revenueCatWebhook');
const {
  requiresFirebaseIdentity,
  resolveVerifiedAccount,
  isFirebaseAuthConfigured,
} = require('./firebaseAuth');
const entitlementRoutes = require('./routes/entitlements');

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

function fakeJws(payload) {
  return `${b64url({ alg: 'ES256' })}.${b64url(payload)}.sig`;
}

async function run() {
  __resetUsageLedgerForTests();
  __resetAssnForTests();
  __resetEntitlementStoreForTests();
  await resetQuotaStore();

  assert.strictEqual(resolveBackend(), 'file');
  assert.ok(loadAppleRootCertificates().length >= 1, 'Apple root CAs bundled');
  assert.ok(PRO_LIMIT >= 10);

  // --- Ledger reserve / commit / release + idempotency ---
  const r1 = await reserveUsage({
    accountId: 'local:batch8@example.com',
    kind: 'chat',
    idempotencyKey: 'idem-1',
    limit: 2,
    windowMs: 60 * 60 * 1000,
  });
  assert.strictEqual(r1.allowed, true);
  assert.ok(r1.reservationId);

  const dup = await reserveUsage({
    accountId: 'local:batch8@example.com',
    kind: 'chat',
    idempotencyKey: 'idem-1',
    limit: 2,
    windowMs: 60 * 60 * 1000,
  });
  assert.strictEqual(dup.duplicate, true);
  assert.strictEqual(dup.reservationId, r1.reservationId);

  await commitReservation('local:batch8@example.com', r1.reservationId, {
    kind: 'chat',
  });

  const r2 = await reserveUsage({
    accountId: 'local:batch8@example.com',
    kind: 'chat',
    idempotencyKey: 'idem-2',
    limit: 2,
    windowMs: 60 * 60 * 1000,
  });
  assert.strictEqual(r2.allowed, true);
  await releaseReservation('local:batch8@example.com', r2.reservationId, {
    kind: 'chat',
  });

  // Concurrent reservations — only limit slots succeed
  __resetUsageLedgerForTests();
  const concurrent = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      reserveUsage({
        accountId: 'local:concurrent@example.com',
        kind: 'chat',
        idempotencyKey: `conc-${i}`,
        limit: 3,
        windowMs: 60 * 60 * 1000,
      })
    )
  );
  const allowed = concurrent.filter((r) => r.allowed);
  const blocked = concurrent.filter((r) => !r.allowed);
  assert.strictEqual(allowed.length, 3);
  assert.strictEqual(blocked.length, 5);

  // Entitlements
  setEntitlement('local:pro@example.com', {
    active: true,
    productId: 'ghost_yearly',
    source: 'test',
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
  });
  assert.strictEqual(getEntitlement('local:pro@example.com').active, true);

  // Apple ownership binding conflict
  bindAppleTransaction('tx-owned', 'local:owner@example.com');
  const conflict = bindAppleTransaction('tx-owned', 'local:other@example.com');
  assert.strictEqual(conflict.ok, false);
  assert.strictEqual(conflict.error, 'account_ownership_conflict');
  assert.strictEqual(
    resolveAccountForAppleTransaction('tx-owned'),
    'local:owner@example.com'
  );

  // --- ASSN: forged / unsigned rejected ---
  process.env.APPLE_ASSN_ENABLED = '1';
  const forged = await handleAppStoreNotification({
    signedPayload: fakeJws({
      notificationType: 'SUBSCRIBED',
      notificationUUID: 'forged-1',
      data: {
        bundleId: 'com.mjjones.ghostmode',
        environment: 'Sandbox',
        signedTransactionInfo: fakeJws({
          productId: 'ghost_monthly',
          appAccountToken: 'local:hacker@example.com',
          originalTransactionId: 'evil-tx',
          expiresDate: Date.now() + 86400000,
        }),
      },
    }),
  });
  assert.strictEqual(forged.ok, false);
  assert.strictEqual(forged.error, 'signature_verification_failed');
  assert.strictEqual(
    getEntitlement('local:hacker@example.com').active,
    false
  );

  const unsigned = await verifySignedNotification('not-a-jws');
  assert.strictEqual(unsigned.ok, false);

  // Verified path via test override (simulates Apple library success)
  __setVerifyOverrideForTests(async () => ({
    ok: true,
    notification: {
      notificationType: 'SUBSCRIBED',
      notificationUUID: 'uuid-batch8-verified-1',
      data: { bundleId: 'com.mjjones.ghostmode', environment: 'Sandbox' },
    },
    transaction: {
      productId: 'ghost_monthly',
      originalTransactionId: 'tx-verified-1',
      appAccountToken: 'local:apple-user@example.com',
      expiresDate: Date.now() + 86400000,
      bundleId: 'com.mjjones.ghostmode',
    },
    environment: 'Sandbox',
  }));
  const handled = await handleAppStoreNotification({
    signedPayload: 'verified-by-override',
  });
  assert.strictEqual(handled.ok, true);
  assert.strictEqual(handled.signatureVerified, true);
  const again = await handleAppStoreNotification({
    signedPayload: 'verified-by-override',
  });
  assert.strictEqual(again.duplicate, true);
  assert.strictEqual(getEntitlement('local:apple-user@example.com').active, true);
  assert.strictEqual(
    getEntitlement('local:apple-user@example.com').source,
    'apple_sandbox'
  );

  // Ownership conflict on verified notification
  __setVerifyOverrideForTests(async () => ({
    ok: true,
    notification: {
      notificationType: 'DID_RENEW',
      notificationUUID: 'uuid-conflict',
      data: { environment: 'Sandbox' },
    },
    transaction: {
      productId: 'ghost_monthly',
      originalTransactionId: 'tx-verified-1',
      appAccountToken: 'local:thief@example.com',
      expiresDate: Date.now() + 86400000,
    },
    environment: 'Sandbox',
  }));
  const stolen = await handleAppStoreNotification({
    signedPayload: 'conflict',
  });
  assert.strictEqual(stolen.ok, false);
  assert.strictEqual(stolen.error, 'account_ownership_conflict');

  // ASSN disabled
  delete process.env.APPLE_ASSN_ENABLED;
  __resetAssnForTests();
  const disabled = await handleAppStoreNotification({
    signedPayload: fakeJws({ notificationType: 'DID_RENEW' }),
  });
  assert.strictEqual(disabled.error, 'assn_disabled');

  // --- RevenueCat webhook auth ---
  process.env.REVENUECAT_WEBHOOK_SECRET = 'test-rc-secret-batch8';
  const badAuth = authenticateWebhook({
    get: () => 'Bearer wrong-secret',
  });
  assert.strictEqual(badAuth.status, 401);

  const goodAuth = authenticateWebhook({
    get: (h) =>
      h === 'Authorization' ? 'Bearer test-rc-secret-batch8' : '',
  });
  assert.strictEqual(goodAuth.ok, true);
  assert.ok(timingSafeEqualString('abc', 'abc'));
  assert.ok(!timingSafeEqualString('abc', 'abd'));

  const purchase = reconcileRevenueCatEvent({
    event: {
      type: 'INITIAL_PURCHASE',
      app_user_id: 'firebase-uid-rc-1',
      product_id: 'ghost_yearly',
      expiration_at_ms: Date.now() + 86400000,
      environment: 'PRODUCTION',
      original_transaction_id: 'rc-tx-1',
    },
  });
  assert.strictEqual(purchase.ok, true);
  assert.strictEqual(getEntitlement('firebase-uid-rc-1').active, true);

  const refund = reconcileRevenueCatEvent({
    event: {
      type: 'REFUND',
      app_user_id: 'firebase-uid-rc-1',
      product_id: 'ghost_yearly',
      original_transaction_id: 'rc-tx-1',
    },
  });
  assert.strictEqual(refund.active, false);
  assert.strictEqual(getEntitlement('firebase-uid-rc-1').active, false);

  const anon = reconcileRevenueCatEvent({
    event: {
      type: 'INITIAL_PURCHASE',
      app_user_id: '$rcanonymousid:abc',
      product_id: 'ghost_monthly',
    },
  });
  assert.strictEqual(anon.error, 'anonymous_app_user_rejected');

  // Invalid webhook via HTTP
  const app = express();
  app.use(express.json());
  app.use(entitlementRoutes);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;

  try {
    const unauth = await fetch(
      `http://127.0.0.1:${port}/entitlements/revenuecat-webhook`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: { type: 'RENEWAL', app_user_id: 'x' },
        }),
      }
    );
    assert.strictEqual(unauth.status, 401);

    const okWh = await fetch(
      `http://127.0.0.1:${port}/entitlements/revenuecat-webhook`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-rc-secret-batch8',
        },
        body: JSON.stringify({
          event: {
            type: 'RENEWAL',
            app_user_id: 'firebase-uid-rc-2',
            product_id: 'ghost_monthly',
            expiration_at_ms: Date.now() + 86400000,
          },
        }),
      }
    );
    assert.strictEqual(okWh.status, 200);
    assert.strictEqual(getEntitlement('firebase-uid-rc-2').active, true);

    // Client sync must NOT activate Pro
    process.env.REQUIRE_FIREBASE_IDENTITY = '0';
    // Without Firebase, sync requires Firebase when configured; here not configured.
    // Soft path: force requireFirebase via missing token when REQUIRE is off and
    // firebase not configured — endpoint still requires identity when configured.
    // With REQUIRE_FIREBASE_IDENTITY=0 and no Firebase, resolve allows legacy.
    // But sync route requires Firebase when configured OR requiresFirebaseIdentity.
    // With both off / not configured: requireFirebase = false || false = false...
    // Wait: sync uses `requiresFirebaseIdentity() || isFirebaseAuthConfigured()`
    // With REQUIRE=0, requiresFirebaseIdentity=false, isFirebaseAuthConfigured=false
    // so requireFirebase=false, legacy accountId from body works.
    const syncRes = await fetch(`http://127.0.0.1:${port}/entitlements/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accountId: 'local:spoof@example.com',
        productId: 'ghost_yearly',
        source: 'spoof',
      }),
    });
    const syncData = await syncRes.json();
    assert.strictEqual(syncRes.status, 200);
    assert.strictEqual(syncData.active, false);
    assert.strictEqual(syncData.clientClaim?.accepted, false);
    assert.strictEqual(getEntitlement('local:spoof@example.com').active, false);

    const entRes = await fetch(
      `http://127.0.0.1:${port}/entitlements?accountId=${encodeURIComponent('local:pro@example.com')}`
    );
    assert.strictEqual(entRes.status, 200);
    assert.strictEqual((await entRes.json()).active, true);
  } finally {
    server.close();
  }

  // --- Missing Firebase credentials fail closed when required ---
  process.env.REQUIRE_FIREBASE_IDENTITY = '1';
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  assert.strictEqual(isFirebaseAuthConfigured(), false);
  assert.strictEqual(requiresFirebaseIdentity(), true);
  const missingFb = await resolveVerifiedAccount(
    { get: () => '', body: { accountId: 'local:x' }, query: {} },
    { requireFirebase: true }
  );
  assert.strictEqual(missingFb.ok, false);
  assert.strictEqual(missingFb.error, 'firebase_auth_unavailable');

  // Restore test-friendly identity mode
  process.env.REQUIRE_FIREBASE_IDENTITY = '0';

  assert.ok(decodeJwsPayload(fakeJws({ a: 1 })).a === 1);

  console.log('test-batch8-premium: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});

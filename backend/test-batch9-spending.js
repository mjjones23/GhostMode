/**
 * Batch 9 spending ceilings, concurrent reservations, staging-related failure handling.
 * No paid API calls.
 */
process.env.USAGE_ALLOW_FILE_LEDGER = '1';
process.env.REQUIRE_FIREBASE_IDENTITY = '0';
process.env.USAGE_STORE = 'file';
process.env.AI_USAGE_LEDGER = '1';
process.env.QUOTA_ENFORCEMENT = '1';
process.env.NODE_ENV = 'test';
process.env.AI_ACCOUNT_DAILY_SPEND_UNITS = '5';
process.env.AI_ACCOUNT_MONTHLY_SPEND_UNITS = '100';
process.env.AI_GLOBAL_DAILY_CEILING = '1000';
process.env.AI_GLOBAL_MONTHLY_CEILING = '5000';
process.env.VOICE_MAX_STT_PER_DAY = '3';
process.env.VOICE_MAX_TTS_PER_DAY = '3';
process.env.AI_STALE_RESERVATION_MS = '300000';

// Re-require after env so spendingConfig picks up values — spendingConfig reads at load.
delete require.cache[require.resolve('./spendingConfig')];
delete require.cache[require.resolve('./usageLedger')];
delete require.cache[require.resolve('./requestGuards')];

const assert = require('assert');
const {
  reserveUsage,
  commitReservation,
  releaseReservation,
  __resetUsageLedgerForTests,
} = require('./usageLedger');
const { spendingConfig, RECOMMENDED_LIMITS } = require('./spendingConfig');
const {
  guardChatPayload,
  trimMessagesForModel,
} = require('./requestGuards');
const { __resetVoiceRateLimitForTests } = require('./voiceRateLimit');

async function run() {
  __resetUsageLedgerForTests();
  __resetVoiceRateLimitForTests();

  assert.strictEqual(spendingConfig.accountDailyUnits, 5);
  assert.strictEqual(RECOMMENDED_LIMITS.pricingUsd.monthly, 4.99);
  assert.strictEqual(RECOMMENDED_LIMITS.pricingUsd.annual, 39.99);
  assert.strictEqual(RECOMMENDED_LIMITS.freeMessagesPerWindow, 10);
  assert.strictEqual(RECOMMENDED_LIMITS.proMessagesPerWindow, 40);
  assert.strictEqual(RECOMMENDED_LIMITS.globalDailyUnitsStaging, 100);
  assert.strictEqual(RECOMMENDED_LIMITS.globalMonthlyUnitsStaging, 1000);
  assert.strictEqual(RECOMMENDED_LIMITS.estimatedUsdPerDayStaging, 2);
  assert.strictEqual(RECOMMENDED_LIMITS.estimatedUsdPerMonthStaging, 20);

  // Rolling window still works under spend ceilings
  const a1 = await reserveUsage({
    accountId: 'local:spend@example.com',
    kind: 'chat',
    idempotencyKey: 's1',
    limit: 10,
    windowMs: 60 * 60 * 1000,
  });
  assert.strictEqual(a1.allowed, true);
  await commitReservation('local:spend@example.com', a1.reservationId, {
    kind: 'chat',
  });

  // Hit account daily spend ceiling (5 units)
  for (let i = 2; i <= 5; i += 1) {
    const r = await reserveUsage({
      accountId: 'local:spend@example.com',
      kind: 'chat',
      idempotencyKey: `s${i}`,
      limit: 10,
      windowMs: 60 * 60 * 1000,
    });
    assert.strictEqual(r.allowed, true, `expected allow ${i}`);
    await commitReservation('local:spend@example.com', r.reservationId, {
      kind: 'chat',
    });
  }

  const blocked = await reserveUsage({
    accountId: 'local:spend@example.com',
    kind: 'chat',
    idempotencyKey: 's-block',
    limit: 10,
    windowMs: 60 * 60 * 1000,
  });
  assert.strictEqual(blocked.allowed, false);
  assert.strictEqual(blocked.status.error, 'account_daily_spend_ceiling');

  // Account switching does not share the first account's remaining quota
  const other = await reserveUsage({
    accountId: 'local:other-spend@example.com',
    kind: 'chat',
    idempotencyKey: 'other-1',
    limit: 10,
    windowMs: 60 * 60 * 1000,
  });
  assert.strictEqual(other.allowed, true);

  // Concurrent reservations honor limit
  __resetUsageLedgerForTests();
  const concurrent = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      reserveUsage({
        accountId: 'local:conc-spend@example.com',
        kind: 'chat',
        idempotencyKey: `c-${i}`,
        limit: 2,
        windowMs: 60 * 60 * 1000,
      })
    )
  );
  assert.strictEqual(concurrent.filter((r) => r.allowed).length, 2);

  // Release restores spend slot
  __resetUsageLedgerForTests();
  const held = await reserveUsage({
    accountId: 'local:release@example.com',
    kind: 'chat',
    idempotencyKey: 'hold-1',
    limit: 10,
    windowMs: 60 * 60 * 1000,
  });
  assert.strictEqual(held.allowed, true);
  await releaseReservation('local:release@example.com', held.reservationId, {
    kind: 'chat',
  });
  // After release, can reserve again under daily ceiling of 5
  for (let i = 0; i < 5; i += 1) {
    const r = await reserveUsage({
      accountId: 'local:release@example.com',
      kind: 'chat',
      idempotencyKey: `after-release-${i}`,
      limit: 10,
      windowMs: 60 * 60 * 1000,
    });
    assert.strictEqual(r.allowed, true);
    await commitReservation('local:release@example.com', r.reservationId, {
      kind: 'chat',
    });
  }

  // Voice STT budget separate
  __resetUsageLedgerForTests();
  for (let i = 0; i < 3; i += 1) {
    const r = await reserveUsage({
      accountId: 'local:voice@example.com',
      kind: 'stt',
      idempotencyKey: `stt-${i}`,
      limit: 100,
      windowMs: 24 * 60 * 60 * 1000,
    });
    assert.strictEqual(r.allowed, true);
    await commitReservation('local:voice@example.com', r.reservationId, {
      kind: 'stt',
    });
  }
  const sttBlocked = await reserveUsage({
    accountId: 'local:voice@example.com',
    kind: 'stt',
    idempotencyKey: 'stt-block',
    limit: 100,
    windowMs: 24 * 60 * 60 * 1000,
  });
  assert.strictEqual(sttBlocked.allowed, false);
  assert.strictEqual(sttBlocked.status.error, 'voice_stt_daily_budget');

  // Idempotent retry does not double-charge
  __resetUsageLedgerForTests();
  const first = await reserveUsage({
    accountId: 'local:idem@example.com',
    kind: 'chat',
    idempotencyKey: 'same-key',
    limit: 10,
    windowMs: 60 * 60 * 1000,
  });
  const again = await reserveUsage({
    accountId: 'local:idem@example.com',
    kind: 'chat',
    idempotencyKey: 'same-key',
    limit: 10,
    windowMs: 60 * 60 * 1000,
  });
  assert.strictEqual(again.duplicate, true);
  assert.strictEqual(again.reservationId, first.reservationId);

  // Request guards
  __resetVoiceRateLimitForTests();
  const long = 'x'.repeat(spendingConfig.maxUserMessageChars + 10);
  const tooLong = guardChatPayload({
    body: { messages: [{ role: 'user', content: long }], accountId: 'a' },
    ghostVerified: { accountId: 'a' },
    ip: '1.1.1.1',
  });
  assert.strictEqual(tooLong.ok, false);
  assert.strictEqual(tooLong.error, 'message_too_long');

  const trimmed = trimMessagesForModel(
    Array.from({ length: 30 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      content: `m${i}`,
    }))
  );
  assert.ok(trimmed.length <= spendingConfig.maxContextMessages);

  // Metering unavailable fail-closed when file ledger disallowed
  process.env.USAGE_ALLOW_FILE_LEDGER = '0';
  process.env.USAGE_STORE = 'firestore';
  delete require.cache[require.resolve('./usageLedger')];
  const ledgerStrict = require('./usageLedger');
  // Without Firebase Admin, firestore backend is unavailable
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const unavailable = await ledgerStrict.reserveUsage({
    accountId: 'local:failclosed@example.com',
    kind: 'chat',
    idempotencyKey: 'fc-1',
    limit: 10,
    windowMs: 60 * 60 * 1000,
  });
  assert.strictEqual(unavailable.ok, false);
  assert.strictEqual(unavailable.failClosed, true);

  console.log('test-batch9-spending: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});

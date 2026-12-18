/**
 * Transactional AI usage ledger (Batch 8–9).
 *
 * Backends:
 * 1) Firestore (default when Firebase Admin is configured) — atomic transactions
 * 2) File JSON — USAGE_ALLOW_FILE_LEDGER=1 / NODE_ENV=test only
 *
 * Tracks rolling window quotas plus per-account and global daily/monthly
 * spending units, with idempotency, concurrency protection, and stale release.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('./quotaConfig');
const { normalizeAccountId } = require('./quotaStore');
const { getAdmin, isFirebaseAuthConfigured } = require('./firebaseAuth');
const {
  spendingConfig,
  costUnitsForKind,
  monthKey,
  dayKey,
} = require('./spendingConfig');

const storeDir = process.env.USAGE_DATA_DIR
  ? path.resolve(process.env.USAGE_DATA_DIR)
  : DATA_DIR
    ? path.resolve(DATA_DIR)
    : path.join(__dirname, 'data');
const storePath = path.join(storeDir, 'usage-ledger.json');
const tmpPath = `${storePath}.tmp`;

const GLOBAL_DAILY_CEILING = spendingConfig.globalDailyUnits;
const TOKEN_CEILING_PER_RESERVE = spendingConfig.maxResponseTokens;

/** @type {Map<string, Promise<unknown>>} */
const locks = new Map();

function envBool(name, fallback) {
  const raw = process.env[name];
  if (raw == null || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).toLowerCase());
}

function fileLedgerAllowed() {
  return envBool('USAGE_ALLOW_FILE_LEDGER', false) || process.env.NODE_ENV === 'test';
}

function resolveBackend() {
  const forced = String(process.env.USAGE_STORE || '').trim().toLowerCase();
  if (forced === 'file') {
    if (!fileLedgerAllowed() && process.env.NODE_ENV === 'production') {
      return 'unavailable';
    }
    return 'file';
  }
  if (forced === 'firestore') {
    return isFirebaseAuthConfigured() ? 'firestore' : 'unavailable';
  }
  if (isFirebaseAuthConfigured()) return 'firestore';
  if (fileLedgerAllowed()) return 'file';
  return 'unavailable';
}

function ensureDir() {
  if (!fs.existsSync(storeDir)) fs.mkdirSync(storeDir, { recursive: true });
}

function emptyStore() {
  return { accounts: {}, idempotency: {}, global: {}, globalMonths: {} };
}

function readStore() {
  ensureDir();
  try {
    if (!fs.existsSync(storePath)) return emptyStore();
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    return {
      accounts: parsed.accounts && typeof parsed.accounts === 'object' ? parsed.accounts : {},
      idempotency:
        parsed.idempotency && typeof parsed.idempotency === 'object'
          ? parsed.idempotency
          : {},
      global: parsed.global && typeof parsed.global === 'object' ? parsed.global : {},
      globalMonths:
        parsed.globalMonths && typeof parsed.globalMonths === 'object'
          ? parsed.globalMonths
          : {},
    };
  } catch {
    return emptyStore();
  }
}

function writeStore(store) {
  ensureDir();
  fs.writeFileSync(
    tmpPath,
    JSON.stringify(
      {
        updatedAt: new Date().toISOString(),
        backend: 'file',
        accounts: store.accounts || {},
        idempotency: store.idempotency || {},
        global: store.global || {},
        globalMonths: store.globalMonths || {},
      },
      null,
      2
    ),
    'utf8'
  );
  fs.renameSync(tmpPath, storePath);
}

function withLock(key, task) {
  const previous = locks.get(key) || Promise.resolve();
  const run = previous.then(task, task);
  locks.set(
    key,
    run.then(
      () => undefined,
      () => undefined
    )
  );
  return run;
}

function pruneIdempotency(store, now) {
  const cutoff = now - 24 * 60 * 60 * 1000;
  for (const [key, row] of Object.entries(store.idempotency || {})) {
    if (!row?.at || row.at < cutoff) delete store.idempotency[key];
  }
}

function ensureAccountSpend(account) {
  account.spend = account.spend || { days: {}, months: {}, voiceDays: {} };
  account.spend.days = account.spend.days || {};
  account.spend.months = account.spend.months || {};
  account.spend.voiceDays = account.spend.voiceDays || {};
  return account;
}

function releaseStaleReservations(bucket, now) {
  const staleMs = spendingConfig.staleReservationMs;
  let releasedUnits = 0;
  let releasedVoice = { stt: 0, tts: 0 };
  if (!bucket?.reservations) return { releasedUnits, releasedVoice };
  for (const [rid, r] of Object.entries(bucket.reservations)) {
    if (r.state !== 'reserved') continue;
    if (now - (r.at || 0) < staleMs) continue;
    releasedUnits += Number(r.costUnits || 1);
    if (r.kind === 'stt') releasedVoice.stt += 1;
    if (r.kind === 'tts') releasedVoice.tts += 1;
    delete bucket.reservations[rid];
  }
  return { releasedUnits, releasedVoice };
}

function checkSpendCeilings({
  account,
  globalDay,
  globalMonth,
  kind,
  units,
  now,
}) {
  const dKey = dayKey(now);
  const mKey = monthKey(now);
  ensureAccountSpend(account);

  const accountDay = Number(account.spend.days[dKey]?.units || 0);
  const accountMonth = Number(account.spend.months[mKey]?.units || 0);
  const gDay = Number(globalDay?.units ?? globalDay?.count ?? 0);
  const gMonth = Number(globalMonth?.units || 0);

  if (
    spendingConfig.accountDailyUnits > 0 &&
    accountDay + units > spendingConfig.accountDailyUnits
  ) {
    return {
      blocked: true,
      error: 'account_daily_spend_ceiling',
      limit: spendingConfig.accountDailyUnits,
      used: accountDay,
    };
  }
  if (
    spendingConfig.accountMonthlyUnits > 0 &&
    accountMonth + units > spendingConfig.accountMonthlyUnits
  ) {
    return {
      blocked: true,
      error: 'account_monthly_spend_ceiling',
      limit: spendingConfig.accountMonthlyUnits,
      used: accountMonth,
    };
  }
  if (
    spendingConfig.globalDailyUnits > 0 &&
    gDay + units > spendingConfig.globalDailyUnits
  ) {
    return {
      blocked: true,
      error: 'global_cost_ceiling',
      limit: spendingConfig.globalDailyUnits,
      used: gDay,
      globalBlocked: true,
    };
  }
  if (
    spendingConfig.globalMonthlyUnits > 0 &&
    gMonth + units > spendingConfig.globalMonthlyUnits
  ) {
    return {
      blocked: true,
      error: 'global_monthly_spend_ceiling',
      limit: spendingConfig.globalMonthlyUnits,
      used: gMonth,
      globalBlocked: true,
    };
  }

  // Separate voice STT/TTS daily budgets
  if (kind === 'stt' || kind === 'tts') {
    const voice = account.spend.voiceDays[dKey] || { stt: 0, tts: 0 };
    const sttLimit = spendingConfig.voiceSttPerDay;
    const ttsLimit = spendingConfig.voiceTtsPerDay;
    if (kind === 'stt' && sttLimit > 0 && voice.stt + 1 > sttLimit) {
      return {
        blocked: true,
        error: 'voice_stt_daily_budget',
        limit: sttLimit,
        used: voice.stt,
      };
    }
    if (kind === 'tts' && ttsLimit > 0 && voice.tts + 1 > ttsLimit) {
      return {
        blocked: true,
        error: 'voice_tts_daily_budget',
        limit: ttsLimit,
        used: voice.tts,
      };
    }
  }

  return { blocked: false };
}

function applySpendIncrement(account, globalDay, globalMonth, kind, units, now) {
  const dKey = dayKey(now);
  const mKey = monthKey(now);
  ensureAccountSpend(account);
  account.spend.days[dKey] = {
    units: Number(account.spend.days[dKey]?.units || 0) + units,
  };
  account.spend.months[mKey] = {
    units: Number(account.spend.months[mKey]?.units || 0) + units,
  };
  if (kind === 'stt' || kind === 'tts') {
    const voice = account.spend.voiceDays[dKey] || { stt: 0, tts: 0 };
    if (kind === 'stt') voice.stt += 1;
    if (kind === 'tts') voice.tts += 1;
    account.spend.voiceDays[dKey] = voice;
  }
  globalDay.units = Number(globalDay.units || globalDay.count || 0) + units;
  globalDay.count = globalDay.units; // backward compatible field
  globalMonth.units = Number(globalMonth.units || 0) + units;
}

function applySpendDecrement(account, globalDay, globalMonth, kind, units, at) {
  const dKey = dayKey(at);
  const mKey = monthKey(at);
  ensureAccountSpend(account);
  if (account.spend.days[dKey]) {
    account.spend.days[dKey].units = Math.max(
      0,
      Number(account.spend.days[dKey].units || 0) - units
    );
  }
  if (account.spend.months[mKey]) {
    account.spend.months[mKey].units = Math.max(
      0,
      Number(account.spend.months[mKey].units || 0) - units
    );
  }
  if ((kind === 'stt' || kind === 'tts') && account.spend.voiceDays[dKey]) {
    const voice = account.spend.voiceDays[dKey];
    if (kind === 'stt') voice.stt = Math.max(0, (voice.stt || 0) - 1);
    if (kind === 'tts') voice.tts = Math.max(0, (voice.tts || 0) - 1);
  }
  if (globalDay) {
    const next = Math.max(0, Number(globalDay.units || globalDay.count || 0) - units);
    globalDay.units = next;
    globalDay.count = next;
  }
  if (globalMonth) {
    globalMonth.units = Math.max(0, Number(globalMonth.units || 0) - units);
  }
}

function buildStatus({
  effectiveLimit,
  effectiveWindow,
  used,
  remaining,
  oldest,
  allowed,
  spendError,
}) {
  const nextRestoreAt = used > 0 && oldest ? oldest + effectiveWindow : null;
  const resetsAt = remaining <= 0 && oldest ? oldest + effectiveWindow : null;
  return {
    limit: effectiveLimit,
    windowMs: effectiveWindow,
    used,
    remaining,
    resetsAt,
    resetsAtIso: resetsAt ? new Date(resetsAt).toISOString() : null,
    nextRestoreAt,
    nextRestoreAtIso: nextRestoreAt ? new Date(nextRestoreAt).toISOString() : null,
    allowed,
    tokenCeilingPerRequest: TOKEN_CEILING_PER_RESERVE,
    spendError: spendError || null,
  };
}

async function reserveFile({
  id,
  kind,
  key,
  effectiveLimit,
  effectiveWindow,
  units,
}) {
  return withLock(id, async () => {
    const now = Date.now();
    const store = readStore();
    pruneIdempotency(store, now);

    if (store.idempotency[key]) {
      return {
        ok: true,
        allowed: store.idempotency[key].allowed,
        duplicate: true,
        reservationId: store.idempotency[key].reservationId,
        status: store.idempotency[key].status,
        backend: 'file',
      };
    }

    const dKey = dayKey(now);
    const mKey = monthKey(now);
    store.global[dKey] = store.global[dKey] || { count: 0, units: 0 };
    store.globalMonths[mKey] = store.globalMonths[mKey] || { units: 0 };

    const account = ensureAccountSpend(store.accounts[id] || { kinds: {} });
    const bucket = account.kinds[kind] || { timestamps: [], reservations: {} };
    releaseStaleReservations(bucket, now);

    const spendCheck = checkSpendCeilings({
      account,
      globalDay: store.global[dKey],
      globalMonth: store.globalMonths[mKey],
      kind,
      units,
      now,
    });
    if (spendCheck.blocked) {
      const status = {
        error: spendCheck.error,
        limit: spendCheck.limit,
        used: spendCheck.used,
        remaining: 0,
        allowed: false,
      };
      store.idempotency[key] = {
        at: now,
        allowed: false,
        reservationId: null,
        status,
      };
      writeStore(store);
      return {
        ok: true,
        allowed: false,
        status,
        globalBlocked: Boolean(spendCheck.globalBlocked),
        backend: 'file',
      };
    }

    const cutoff = now - effectiveWindow;
    bucket.timestamps = (bucket.timestamps || []).filter((t) => t >= cutoff);
    const openReservations = Object.values(bucket.reservations || {}).filter(
      (r) => r.state === 'reserved' && r.at >= cutoff
    );
    const used = bucket.timestamps.length + openReservations.length;
    const remaining = Math.max(0, effectiveLimit - used);
    const oldest = bucket.timestamps[0] || openReservations[0]?.at || null;

    if (remaining <= 0) {
      const status = buildStatus({
        effectiveLimit,
        effectiveWindow,
        used,
        remaining: 0,
        oldest,
        allowed: false,
      });
      store.idempotency[key] = {
        at: now,
        allowed: false,
        reservationId: null,
        status,
      };
      writeStore(store);
      return { ok: true, allowed: false, status, backend: 'file' };
    }

    const reservationId = crypto.randomBytes(12).toString('hex');
    bucket.reservations = bucket.reservations || {};
    bucket.reservations[reservationId] = {
      state: 'reserved',
      at: now,
      kind,
      costUnits: units,
      idempotencyKey: key,
    };
    account.kinds[kind] = bucket;
    applySpendIncrement(
      account,
      store.global[dKey],
      store.globalMonths[mKey],
      kind,
      units,
      now
    );
    store.accounts[id] = account;

    const status = buildStatus({
      effectiveLimit,
      effectiveWindow,
      used: used + 1,
      remaining: remaining - 1,
      oldest,
      allowed: true,
    });
    store.idempotency[key] = {
      at: now,
      allowed: true,
      reservationId,
      status,
    };
    writeStore(store);

    return {
      ok: true,
      allowed: true,
      reservationId,
      status,
      backend: 'file',
      costUnits: units,
    };
  });
}

async function commitFile(id, reservationId, kind) {
  return withLock(id, async () => {
    const now = Date.now();
    const store = readStore();
    const account = store.accounts[id];
    if (!account) return { ok: false, error: 'not_found' };
    const k = kind || Object.keys(account.kinds || {})[0];
    const bucket = account.kinds?.[k];
    const reservation = bucket?.reservations?.[reservationId];
    if (!reservation) return { ok: false, error: 'not_found' };
    if (reservation.state === 'committed') return { ok: true, duplicate: true };
    if (reservation.state === 'released') return { ok: false, error: 'released' };

    reservation.state = 'committed';
    bucket.timestamps = [...(bucket.timestamps || []), reservation.at || now];
    delete bucket.reservations[reservationId];
    account.kinds[k] = bucket;
    store.accounts[id] = account;
    writeStore(store);
    return { ok: true, backend: 'file' };
  });
}

async function releaseFile(id, reservationId, kind) {
  return withLock(id, async () => {
    const store = readStore();
    const account = store.accounts[id];
    if (!account) return { ok: false, error: 'not_found' };
    const k = kind || Object.keys(account.kinds || {})[0];
    const bucket = account.kinds?.[k];
    const reservation = bucket?.reservations?.[reservationId];
    if (!reservation) return { ok: false, error: 'not_found' };
    if (reservation.state === 'released') return { ok: true, duplicate: true };
    if (reservation.state === 'committed') return { ok: false, error: 'committed' };

    const units = Number(reservation.costUnits || 1);
    const at = reservation.at || Date.now();
    const dKey = dayKey(at);
    const mKey = monthKey(at);
    store.global[dKey] = store.global[dKey] || { count: 0, units: 0 };
    store.globalMonths[mKey] = store.globalMonths[mKey] || { units: 0 };
    applySpendDecrement(
      account,
      store.global[dKey],
      store.globalMonths[mKey],
      reservation.kind || k,
      units,
      at
    );

    reservation.state = 'released';
    delete bucket.reservations[reservationId];
    account.kinds[k] = bucket;
    store.accounts[id] = account;
    writeStore(store);
    return { ok: true, backend: 'file' };
  });
}

function firestoreRefs(admin) {
  const db = admin.firestore();
  return {
    db,
    accountDoc: (accountId) => db.collection('ai_usage_ledger').doc(accountId),
    idemDoc: (key) =>
      db.collection('ai_usage_idempotency').doc(encodeURIComponent(key).slice(0, 700)),
    globalDoc: (day) => db.collection('ai_usage_global').doc(day),
    globalMonthDoc: (month) => db.collection('ai_usage_global_months').doc(month),
  };
}

async function reserveFirestore({
  id,
  kind,
  key,
  effectiveLimit,
  effectiveWindow,
  units,
}) {
  const loaded = getAdmin();
  if (!loaded.ok) {
    return {
      ok: false,
      error: 'firestore_unavailable',
      allowed: false,
      failClosed: true,
    };
  }
  const { db, accountDoc, idemDoc, globalDoc, globalMonthDoc } = firestoreRefs(
    loaded.admin
  );
  const now = Date.now();
  const dKey = dayKey(now);
  const mKey = monthKey(now);

  try {
    return await db.runTransaction(async (tx) => {
      const idemRef = idemDoc(key);
      const idemSnap = await tx.get(idemRef);
      if (idemSnap.exists) {
        const row = idemSnap.data() || {};
        return {
          ok: true,
          allowed: Boolean(row.allowed),
          duplicate: true,
          reservationId: row.reservationId || null,
          status: row.status || null,
          backend: 'firestore',
        };
      }

      const globalRef = globalDoc(dKey);
      const globalMonthRef = globalMonthDoc(mKey);
      const globalSnap = await tx.get(globalRef);
      const globalMonthSnap = await tx.get(globalMonthRef);
      const globalDay = globalSnap.exists
        ? globalSnap.data()
        : { count: 0, units: 0 };
      const globalMonth = globalMonthSnap.exists
        ? globalMonthSnap.data()
        : { units: 0 };

      const accRef = accountDoc(id);
      const accSnap = await tx.get(accRef);
      const account = ensureAccountSpend(
        accSnap.exists ? accSnap.data() : { kinds: {} }
      );
      const bucket = account.kinds?.[kind] || { timestamps: [], reservations: {} };
      releaseStaleReservations(bucket, now);

      const spendCheck = checkSpendCeilings({
        account,
        globalDay,
        globalMonth,
        kind,
        units,
        now,
      });
      if (spendCheck.blocked) {
        const status = {
          error: spendCheck.error,
          limit: spendCheck.limit,
          used: spendCheck.used,
          remaining: 0,
          allowed: false,
        };
        tx.set(idemRef, {
          at: now,
          allowed: false,
          reservationId: null,
          status,
          accountId: id,
        });
        return {
          ok: true,
          allowed: false,
          status,
          globalBlocked: Boolean(spendCheck.globalBlocked),
          backend: 'firestore',
        };
      }

      const cutoff = now - effectiveWindow;
      bucket.timestamps = (bucket.timestamps || []).filter((t) => t >= cutoff);
      const openReservations = Object.values(bucket.reservations || {}).filter(
        (r) => r.state === 'reserved' && r.at >= cutoff
      );
      const used = bucket.timestamps.length + openReservations.length;
      const remaining = Math.max(0, effectiveLimit - used);
      const oldest = bucket.timestamps[0] || openReservations[0]?.at || null;

      if (remaining <= 0) {
        const status = buildStatus({
          effectiveLimit,
          effectiveWindow,
          used,
          remaining: 0,
          oldest,
          allowed: false,
        });
        tx.set(idemRef, {
          at: now,
          allowed: false,
          reservationId: null,
          status,
          accountId: id,
        });
        return { ok: true, allowed: false, status, backend: 'firestore' };
      }

      const reservationId = crypto.randomBytes(12).toString('hex');
      bucket.reservations = bucket.reservations || {};
      bucket.reservations[reservationId] = {
        state: 'reserved',
        at: now,
        kind,
        costUnits: units,
        idempotencyKey: key,
      };
      account.kinds = account.kinds || {};
      account.kinds[kind] = bucket;
      account.updatedAt = now;
      applySpendIncrement(account, globalDay, globalMonth, kind, units, now);

      const status = buildStatus({
        effectiveLimit,
        effectiveWindow,
        used: used + 1,
        remaining: remaining - 1,
        oldest,
        allowed: true,
      });

      tx.set(accRef, account, { merge: true });
      tx.set(globalRef, { ...globalDay, updatedAt: now }, { merge: true });
      tx.set(globalMonthRef, { ...globalMonth, updatedAt: now }, { merge: true });
      tx.set(idemRef, {
        at: now,
        allowed: true,
        reservationId,
        status,
        accountId: id,
        kind,
        costUnits: units,
      });

      return {
        ok: true,
        allowed: true,
        reservationId,
        status,
        backend: 'firestore',
        costUnits: units,
      };
    });
  } catch (error) {
    return {
      ok: false,
      error: 'firestore_transaction_failed',
      detail: error?.message || 'transaction_failed',
      allowed: false,
      failClosed: true,
    };
  }
}

async function commitFirestore(id, reservationId, kind) {
  const loaded = getAdmin();
  if (!loaded.ok) {
    return { ok: false, error: 'firestore_unavailable', failClosed: true };
  }
  const { db, accountDoc } = firestoreRefs(loaded.admin);
  const now = Date.now();
  try {
    return await db.runTransaction(async (tx) => {
      const accRef = accountDoc(id);
      const accSnap = await tx.get(accRef);
      if (!accSnap.exists) return { ok: false, error: 'not_found' };
      const account = accSnap.data() || { kinds: {} };
      const k = kind || Object.keys(account.kinds || {})[0];
      const bucket = account.kinds?.[k];
      const reservation = bucket?.reservations?.[reservationId];
      if (!reservation) return { ok: false, error: 'not_found' };
      if (reservation.state === 'committed') return { ok: true, duplicate: true };
      if (reservation.state === 'released') return { ok: false, error: 'released' };

      reservation.state = 'committed';
      bucket.timestamps = [...(bucket.timestamps || []), reservation.at || now];
      delete bucket.reservations[reservationId];
      account.kinds[k] = bucket;
      account.updatedAt = now;
      tx.set(accRef, account, { merge: true });
      return { ok: true, backend: 'firestore' };
    });
  } catch (error) {
    return {
      ok: false,
      error: 'firestore_transaction_failed',
      detail: error?.message,
      failClosed: true,
    };
  }
}

async function releaseFirestore(id, reservationId, kind) {
  const loaded = getAdmin();
  if (!loaded.ok) {
    return { ok: false, error: 'firestore_unavailable', failClosed: true };
  }
  const { db, accountDoc, globalDoc, globalMonthDoc } = firestoreRefs(
    loaded.admin
  );
  try {
    return await db.runTransaction(async (tx) => {
      const accRef = accountDoc(id);
      const accSnap = await tx.get(accRef);
      if (!accSnap.exists) return { ok: false, error: 'not_found' };
      const account = ensureAccountSpend(accSnap.data() || { kinds: {} });
      const k = kind || Object.keys(account.kinds || {})[0];
      const bucket = account.kinds?.[k];
      const reservation = bucket?.reservations?.[reservationId];
      if (!reservation) return { ok: false, error: 'not_found' };
      if (reservation.state === 'released') return { ok: true, duplicate: true };
      if (reservation.state === 'committed') return { ok: false, error: 'committed' };

      const units = Number(reservation.costUnits || 1);
      const at = reservation.at || Date.now();
      const dKey = dayKey(at);
      const mKey = monthKey(at);
      const globalRef = globalDoc(dKey);
      const globalMonthRef = globalMonthDoc(mKey);
      const globalSnap = await tx.get(globalRef);
      const globalMonthSnap = await tx.get(globalMonthRef);
      const globalDay = globalSnap.exists
        ? globalSnap.data()
        : { count: 0, units: 0 };
      const globalMonth = globalMonthSnap.exists
        ? globalMonthSnap.data()
        : { units: 0 };

      applySpendDecrement(
        account,
        globalDay,
        globalMonth,
        reservation.kind || k,
        units,
        at
      );

      reservation.state = 'released';
      delete bucket.reservations[reservationId];
      account.kinds[k] = bucket;
      account.updatedAt = Date.now();
      tx.set(accRef, account, { merge: true });
      tx.set(globalRef, { ...globalDay, updatedAt: Date.now() }, { merge: true });
      tx.set(
        globalMonthRef,
        { ...globalMonth, updatedAt: Date.now() },
        { merge: true }
      );
      return { ok: true, backend: 'firestore' };
    });
  } catch (error) {
    return {
      ok: false,
      error: 'firestore_transaction_failed',
      detail: error?.message,
      failClosed: true,
    };
  }
}

async function reserveUsage({
  accountId,
  kind,
  idempotencyKey,
  limit,
  windowMs,
  costUnits,
} = {}) {
  const id = normalizeAccountId(accountId);
  if (!id) return { ok: false, error: 'accountId_required', allowed: false };

  const key =
    String(idempotencyKey || '').trim() ||
    `auto:${kind}:${id}:${crypto.randomBytes(8).toString('hex')}`;

  const effectiveLimit = Number.isFinite(limit) && limit > 0 ? limit : 10;
  const effectiveWindow =
    Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 5 * 60 * 60 * 1000;
  const units =
    Number.isFinite(costUnits) && costUnits > 0
      ? costUnits
      : costUnitsForKind(kind);

  const backend = resolveBackend();
  if (backend === 'unavailable') {
    return {
      ok: false,
      allowed: false,
      error: 'usage_store_unavailable',
      failClosed: spendingConfig.failClosedOnMeteringError,
      message:
        'Usage accounting is unavailable. Configure Firestore (Firebase Admin) or set USAGE_ALLOW_FILE_LEDGER=1 for single-instance development only.',
    };
  }

  if (backend === 'firestore') {
    return reserveFirestore({
      id,
      kind,
      key,
      effectiveLimit,
      effectiveWindow,
      units,
    });
  }

  return reserveFile({
    id,
    kind,
    key,
    effectiveLimit,
    effectiveWindow,
    units,
  });
}

async function commitReservation(accountId, reservationId, { kind } = {}) {
  const id = normalizeAccountId(accountId);
  if (!id || !reservationId) return { ok: false };

  const backend = resolveBackend();
  if (backend === 'firestore') return commitFirestore(id, reservationId, kind);
  if (backend === 'file') return commitFile(id, reservationId, kind);
  return { ok: false, error: 'usage_store_unavailable', failClosed: true };
}

async function releaseReservation(accountId, reservationId, { kind } = {}) {
  const id = normalizeAccountId(accountId);
  if (!id || !reservationId) return { ok: false };

  const backend = resolveBackend();
  if (backend === 'firestore') return releaseFirestore(id, reservationId, kind);
  if (backend === 'file') return releaseFile(id, reservationId, kind);
  return { ok: false, error: 'usage_store_unavailable', failClosed: true };
}

function __resetUsageLedgerForTests() {
  try {
    if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
  } catch {
    // ignore
  }
}

module.exports = {
  reserveUsage,
  commitReservation,
  releaseReservation,
  GLOBAL_DAILY_CEILING,
  TOKEN_CEILING_PER_RESERVE,
  resolveBackend,
  storePath,
  spendingConfig,
  __resetUsageLedgerForTests,
};

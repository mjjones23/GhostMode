/**
 * Transactional AI usage ledger (Batch 8 hardened).
 *
 * Backends:
 * 1) Firestore (default when Firebase Admin is configured) — atomic transactions
 * 2) File JSON — only for isolated development / explicit single-instance
 *    (USAGE_ALLOW_FILE_LEDGER=1). A shared volume alone is NOT distributed-safe.
 *
 * Provides reserve → commit/release with idempotency, concurrency protection,
 * and a global daily spending ceiling.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('./quotaConfig');
const { normalizeAccountId } = require('./quotaStore');
const { getAdmin, isFirebaseAuthConfigured } = require('./firebaseAuth');

const storeDir = process.env.USAGE_DATA_DIR
  ? path.resolve(process.env.USAGE_DATA_DIR)
  : DATA_DIR
    ? path.resolve(DATA_DIR)
    : path.join(__dirname, 'data');
const storePath = path.join(storeDir, 'usage-ledger.json');
const tmpPath = `${storePath}.tmp`;

const GLOBAL_DAILY_CEILING = Number.parseInt(
  process.env.AI_GLOBAL_DAILY_CEILING || '50000',
  10
) || 50000;

const TOKEN_CEILING_PER_RESERVE = Number.parseInt(
  process.env.AI_TOKEN_CEILING_PER_REQUEST || '8000',
  10
) || 8000;

/** @type {Map<string, Promise<unknown>>} */
const locks = new Map();

function envBool(name, fallback) {
  const raw = process.env[name];
  if (raw == null || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).toLowerCase());
}

function dayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function fileLedgerAllowed() {
  return envBool('USAGE_ALLOW_FILE_LEDGER', false) || process.env.NODE_ENV === 'test';
}

/**
 * Resolve storage backend.
 * firestore | file | unavailable
 */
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

function readStore() {
  ensureDir();
  try {
    if (!fs.existsSync(storePath)) {
      return { accounts: {}, idempotency: {}, global: {} };
    }
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    return {
      accounts: parsed.accounts && typeof parsed.accounts === 'object' ? parsed.accounts : {},
      idempotency:
        parsed.idempotency && typeof parsed.idempotency === 'object'
          ? parsed.idempotency
          : {},
      global: parsed.global && typeof parsed.global === 'object' ? parsed.global : {},
    };
  } catch {
    return { accounts: {}, idempotency: {}, global: {} };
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

function buildStatus({
  effectiveLimit,
  effectiveWindow,
  used,
  remaining,
  oldest,
  allowed,
}) {
  const resetsAt = remaining <= 0 && oldest ? oldest + effectiveWindow : null;
  return {
    limit: effectiveLimit,
    windowMs: effectiveWindow,
    used,
    remaining,
    resetsAt,
    resetsAtIso: resetsAt ? new Date(resetsAt).toISOString() : null,
    allowed,
    tokenCeilingPerRequest: TOKEN_CEILING_PER_RESERVE,
  };
}

async function reserveFile({
  id,
  kind,
  key,
  effectiveLimit,
  effectiveWindow,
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

    const gKey = dayKey(now);
    store.global[gKey] = store.global[gKey] || { count: 0 };
    if (store.global[gKey].count >= GLOBAL_DAILY_CEILING) {
      const status = {
        error: 'global_cost_ceiling',
        limit: GLOBAL_DAILY_CEILING,
        used: store.global[gKey].count,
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
      return { ok: true, allowed: false, status, globalBlocked: true, backend: 'file' };
    }

    const account = store.accounts[id] || { kinds: {} };
    const bucket = account.kinds[kind] || { timestamps: [], reservations: {} };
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
      idempotencyKey: key,
    };
    account.kinds[kind] = bucket;
    store.accounts[id] = account;
    store.global[gKey].count += 1;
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

    reservation.state = 'released';
    delete bucket.reservations[reservationId];
    const gKey = dayKey(reservation.at || Date.now());
    if (store.global[gKey]?.count > 0) store.global[gKey].count -= 1;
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
  };
}

async function reserveFirestore({
  id,
  kind,
  key,
  effectiveLimit,
  effectiveWindow,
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
  const { db, accountDoc, idemDoc, globalDoc } = firestoreRefs(loaded.admin);
  const now = Date.now();
  const gKey = dayKey(now);

  try {
    const result = await db.runTransaction(async (tx) => {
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

      const globalRef = globalDoc(gKey);
      const globalSnap = await tx.get(globalRef);
      const globalCount = Number(globalSnap.data()?.count || 0);
      if (globalCount >= GLOBAL_DAILY_CEILING) {
        const status = {
          error: 'global_cost_ceiling',
          limit: GLOBAL_DAILY_CEILING,
          used: globalCount,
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
          globalBlocked: true,
          backend: 'firestore',
        };
      }

      const accRef = accountDoc(id);
      const accSnap = await tx.get(accRef);
      const account = accSnap.exists ? accSnap.data() : { kinds: {} };
      const bucket = account.kinds?.[kind] || { timestamps: [], reservations: {} };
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
        idempotencyKey: key,
      };
      account.kinds = account.kinds || {};
      account.kinds[kind] = bucket;
      account.updatedAt = now;

      const status = buildStatus({
        effectiveLimit,
        effectiveWindow,
        used: used + 1,
        remaining: remaining - 1,
        oldest,
        allowed: true,
      });

      tx.set(accRef, account, { merge: true });
      tx.set(
        globalRef,
        { count: globalCount + 1, updatedAt: now },
        { merge: true }
      );
      tx.set(idemRef, {
        at: now,
        allowed: true,
        reservationId,
        status,
        accountId: id,
        kind,
      });

      return {
        ok: true,
        allowed: true,
        reservationId,
        status,
        backend: 'firestore',
      };
    });
    return result;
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
  const { db, accountDoc, globalDoc } = firestoreRefs(loaded.admin);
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
      if (reservation.state === 'released') return { ok: true, duplicate: true };
      if (reservation.state === 'committed') return { ok: false, error: 'committed' };

      const gKey = dayKey(reservation.at || Date.now());
      const globalRef = globalDoc(gKey);
      const globalSnap = await tx.get(globalRef);
      const globalCount = Number(globalSnap.data()?.count || 0);

      reservation.state = 'released';
      delete bucket.reservations[reservationId];
      account.kinds[k] = bucket;
      account.updatedAt = Date.now();
      tx.set(accRef, account, { merge: true });
      if (globalCount > 0) {
        tx.set(
          globalRef,
          { count: globalCount - 1, updatedAt: Date.now() },
          { merge: true }
        );
      }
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

/**
 * Reserve one unit of usage. Idempotent for the same key.
 * kind: 'chat' | 'stt' | 'tts' | 'daily_plan' | 'voice_turn'
 */
async function reserveUsage({
  accountId,
  kind,
  idempotencyKey,
  limit,
  windowMs,
} = {}) {
  const id = normalizeAccountId(accountId);
  if (!id) return { ok: false, error: 'accountId_required', allowed: false };

  const key =
    String(idempotencyKey || '').trim() ||
    `auto:${kind}:${id}:${crypto.randomBytes(8).toString('hex')}`;

  const effectiveLimit = Number.isFinite(limit) && limit > 0 ? limit : 10;
  const effectiveWindow =
    Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 5 * 60 * 60 * 1000;

  const backend = resolveBackend();
  if (backend === 'unavailable') {
    return {
      ok: false,
      allowed: false,
      error: 'usage_store_unavailable',
      failClosed: true,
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
    });
  }

  return reserveFile({
    id,
    kind,
    key,
    effectiveLimit,
    effectiveWindow,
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
  __resetUsageLedgerForTests,
};

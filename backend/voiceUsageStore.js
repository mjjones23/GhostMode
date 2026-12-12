/**
 * Persistent, atomic voice usage metering (Batch 7 → Batch 8).
 * Only server-side recordServerVoiceUsage() after real STT/TTS/chat ops
 * affects billable counters. Client-reported events are advisory and ignored
 * for enforcement.
 *
 * Storage: backend/data/voice-usage.json (or VOICE_USAGE_DATA_DIR / QUOTA_DATA_DIR).
 * Limitation: single-node file store — multi-instance Railway needs a shared
 * volume or Redis before enabling VOICE_USAGE_ENFORCEMENT in production.
 */

const fs = require('fs');
const path = require('path');
const { normalizeAccountId } = require('./quotaStore');
const { DATA_DIR } = require('./quotaConfig');

const VOICE_USAGE_LIMITS = {
  maxSessionsPerDay:
    Number.parseInt(process.env.VOICE_MAX_SESSIONS_PER_DAY || '20', 10) || 20,
  maxTurnsPerSession:
    Number.parseInt(process.env.VOICE_MAX_TURNS_PER_SESSION || '40', 10) || 40,
  maxSessionDurationMs:
    Number.parseInt(process.env.VOICE_MAX_SESSION_MS || String(20 * 60 * 1000), 10) ||
    20 * 60 * 1000,
  maxAudioBytes:
    Number.parseInt(process.env.VOICE_MAX_AUDIO_BYTES || String(2 * 1024 * 1024), 10) ||
    2 * 1024 * 1024,
  maxSttPerDay:
    Number.parseInt(process.env.VOICE_MAX_STT_PER_DAY || '80', 10) || 80,
  maxTtsPerDay:
    Number.parseInt(process.env.VOICE_MAX_TTS_PER_DAY || '80', 10) || 80,
  maxConcurrentSessionsPerAccount:
    Number.parseInt(process.env.VOICE_MAX_CONCURRENT_SESSIONS || '1', 10) || 1,
  enforceLimits: ['1', 'true', 'yes', 'on'].includes(
    String(process.env.VOICE_USAGE_ENFORCEMENT || '').toLowerCase()
  ),
};

const storeDir = process.env.VOICE_USAGE_DATA_DIR
  ? path.resolve(process.env.VOICE_USAGE_DATA_DIR)
  : DATA_DIR
    ? path.resolve(DATA_DIR)
    : path.join(__dirname, 'data');
const storePath = path.join(storeDir, 'voice-usage.json');
const tmpPath = `${storePath}.tmp`;

/** @type {Map<string, Promise<unknown>>} */
const accountLocks = new Map();

function dayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function ensureDir() {
  if (!fs.existsSync(storeDir)) {
    fs.mkdirSync(storeDir, { recursive: true });
  }
}

function readStoreSync() {
  ensureDir();
  try {
    if (!fs.existsSync(storePath)) return { accounts: {} };
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { accounts: {} };
    }
    return {
      accounts:
        parsed.accounts && typeof parsed.accounts === 'object'
          ? parsed.accounts
          : {},
    };
  } catch {
    return { accounts: {} };
  }
}

function writeStoreSync(store) {
  ensureDir();
  const payload = JSON.stringify(
    {
      updatedAt: new Date().toISOString(),
      accounts: store.accounts || {},
      note: 'Server-authoritative voice usage. Do not trust client counters.',
    },
    null,
    2
  );
  fs.writeFileSync(tmpPath, payload, 'utf8');
  fs.renameSync(tmpPath, storePath);
}

function emptyBucket(now = Date.now()) {
  return {
    sessions: 0,
    turns: 0,
    stt: 0,
    tts: 0,
    chat: 0,
    sttBytes: 0,
    ttsChars: 0,
    dayKey: dayKey(now),
    updatedAt: now,
  };
}

function withAccountLock(accountId, task) {
  const id = accountId || 'anonymous';
  const previous = accountLocks.get(id) || Promise.resolve();
  const run = previous.then(task, task);
  accountLocks.set(
    id,
    run.then(
      () => undefined,
      () => undefined
    )
  );
  return run;
}

function getBucketFromStore(store, accountId, now = Date.now()) {
  const id = normalizeAccountId(accountId) || 'anonymous';
  let bucket = store.accounts[id];
  if (!bucket || bucket.dayKey !== dayKey(now)) {
    bucket = emptyBucket(now);
    store.accounts[id] = bucket;
  }
  return { id, bucket };
}

function statusFromBucket(accountId, bucket) {
  return {
    accountScoped: Boolean(normalizeAccountId(accountId)),
    sessions: bucket.sessions || 0,
    turns: bucket.turns || 0,
    stt: bucket.stt || 0,
    tts: bucket.tts || 0,
    chat: bucket.chat || 0,
    sttBytes: bucket.sttBytes || 0,
    ttsChars: bucket.ttsChars || 0,
    limits: { ...VOICE_USAGE_LIMITS },
    enforcementActive: VOICE_USAGE_LIMITS.enforceLimits,
    updatedAt: bucket.updatedAt,
    storage: {
      durable: true,
      path: 'voice-usage.json',
      multiInstanceSafe: Boolean(
        process.env.VOICE_USAGE_DATA_DIR || process.env.QUOTA_DATA_DIR
      ),
      limitation:
        'File-backed single-node store. Mount a shared volume before multi-instance enforcement.',
    },
  };
}

function getVoiceUsageStatus(accountId) {
  const store = readStoreSync();
  const { id, bucket } = getBucketFromStore(store, accountId);
  return statusFromBucket(id, bucket);
}

/**
 * Record billable/server operations only. Atomic per account.
 */
async function recordServerVoiceUsage(accountId, type, meta = {}) {
  return withAccountLock(normalizeAccountId(accountId) || 'anonymous', async () => {
    const store = readStoreSync();
    const { id, bucket } = getBucketFromStore(store, accountId);
    const eventType = String(type || '').slice(0, 40);

    if (eventType === 'session_start') bucket.sessions += 1;
    if (eventType === 'turn') bucket.turns += 1;
    if (eventType === 'stt') {
      bucket.stt += 1;
      if (Number.isFinite(meta.bytes)) {
        bucket.sttBytes += Math.max(0, meta.bytes);
      }
    }
    if (eventType === 'tts') {
      bucket.tts += 1;
      if (Number.isFinite(meta.chars)) {
        bucket.ttsChars += Math.max(0, meta.chars);
      }
    }
    if (eventType === 'chat_response') bucket.chat += 1;

    bucket.updatedAt = Date.now();
    store.accounts[id] = bucket;
    writeStoreSync(store);
    return statusFromBucket(id, bucket);
  });
}

/** @deprecated Name kept for callers — aliases server recorder. */
function recordVoiceUsageEvent(accountId, type, meta = {}) {
  // Fire-and-forget sync wrapper for existing call sites that expect sync.
  // Prefer await recordServerVoiceUsage in new code.
  const store = readStoreSync();
  const { id, bucket } = getBucketFromStore(store, accountId);
  const eventType = String(type || '').slice(0, 40);
  if (eventType === 'session_start') bucket.sessions += 1;
  if (eventType === 'turn') bucket.turns += 1;
  if (eventType === 'stt') {
    bucket.stt += 1;
    if (Number.isFinite(meta.bytes)) bucket.sttBytes += Math.max(0, meta.bytes);
  }
  if (eventType === 'tts') {
    bucket.tts += 1;
    if (Number.isFinite(meta.chars)) bucket.ttsChars += Math.max(0, meta.chars);
  }
  if (eventType === 'chat_response') bucket.chat += 1;
  bucket.updatedAt = Date.now();
  store.accounts[id] = bucket;
  writeStoreSync(store);
  return statusFromBucket(id, bucket);
}

function wouldExceedVoiceLimits(accountId, eventType) {
  if (!VOICE_USAGE_LIMITS.enforceLimits) {
    return { blocked: false };
  }
  const store = readStoreSync();
  const { bucket } = getBucketFromStore(store, accountId);
  if (
    eventType === 'session_start' &&
    bucket.sessions >= VOICE_USAGE_LIMITS.maxSessionsPerDay
  ) {
    return { blocked: true, reason: 'max_sessions_per_day' };
  }
  if (eventType === 'stt' && bucket.stt >= VOICE_USAGE_LIMITS.maxSttPerDay) {
    return { blocked: true, reason: 'max_stt_per_day' };
  }
  if (eventType === 'tts' && bucket.tts >= VOICE_USAGE_LIMITS.maxTtsPerDay) {
    return { blocked: true, reason: 'max_tts_per_day' };
  }
  return { blocked: false };
}

function __resetVoiceUsageForTests() {
  try {
    if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
  } catch {
    // ignore
  }
}

module.exports = {
  VOICE_USAGE_LIMITS,
  recordVoiceUsageEvent,
  recordServerVoiceUsage,
  getVoiceUsageStatus,
  wouldExceedVoiceLimits,
  __resetVoiceUsageForTests,
  storePath,
};

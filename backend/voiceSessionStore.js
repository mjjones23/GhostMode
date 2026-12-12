/**
 * Short-lived voice session registry (Batch 7).
 * In-memory sessions + signed tokens (voiceAuth). No audio retention.
 * Limitation: multi-instance requires sticky sessions or shared session store.
 */

const crypto = require('crypto');
const { normalizeAccountId } = require('./quotaStore');
const { VOICE_USAGE_LIMITS } = require('./voiceUsageStore');

/** @type {Map<string, object>} */
const sessions = new Map();

function countActiveSessionsForAccount(accountId) {
  const id = normalizeAccountId(accountId);
  if (!id) return 0;
  let count = 0;
  const now = Date.now();
  for (const session of sessions.values()) {
    if (session.ended || now > session.expiresAt) continue;
    if (session.accountId === id) count += 1;
  }
  return count;
}

function createVoiceSession({ accountId, personalityId, mode = 'turn_based' } = {}) {
  const normalized = normalizeAccountId(accountId);
  const active = countActiveSessionsForAccount(normalized);
  if (
    normalized &&
    active >= VOICE_USAGE_LIMITS.maxConcurrentSessionsPerAccount
  ) {
    return { error: 'concurrent_session_limit', active };
  }

  const id = crypto.randomBytes(16).toString('hex');
  const now = Date.now();
  const session = {
    id,
    accountId: normalized,
    personalityId: personalityId || 'balanced',
    mode: 'turn_based', // hands-free / realtime not activated
    createdAt: now,
    expiresAt: now + VOICE_USAGE_LIMITS.maxSessionDurationMs,
    turns: 0,
    ended: false,
    abortRequested: false,
  };
  sessions.set(id, session);
  return { ...session };
}

function getVoiceSession(sessionId) {
  const id = String(sessionId || '').trim();
  if (!id) return null;
  const session = sessions.get(id);
  if (!session) return null;
  if (session.ended || Date.now() > session.expiresAt) {
    session.ended = true;
    return { ...session, expired: true };
  }
  return { ...session };
}

function touchVoiceSession(sessionId) {
  const session = sessions.get(String(sessionId || '').trim());
  if (!session || session.ended) return null;
  if (Date.now() > session.expiresAt) {
    session.ended = true;
    return null;
  }
  if (session.turns >= VOICE_USAGE_LIMITS.maxTurnsPerSession) {
    return { limitReached: true, ...session };
  }
  session.turns += 1;
  return { ...session };
}

function requestAbortVoiceSession(sessionId) {
  const session = sessions.get(String(sessionId || '').trim());
  if (!session) return { ok: false };
  session.abortRequested = true;
  return { ok: true };
}

function endVoiceSession(sessionId, { accountId } = {}) {
  const session = sessions.get(String(sessionId || '').trim());
  if (!session) return { ok: false, error: 'not_found' };
  const normalized = normalizeAccountId(accountId);
  // Prefer token-derived accountId; only enforce when both present.
  if (session.accountId && normalized && session.accountId !== normalized) {
    return { ok: false, error: 'forbidden' };
  }
  session.ended = true;
  const durationMs = Math.max(0, Date.now() - session.createdAt);
  return { ok: true, session: { ...session }, durationMs };
}

function endAllSessionsForAccount(accountId) {
  const id = normalizeAccountId(accountId);
  if (!id) return 0;
  let ended = 0;
  for (const session of sessions.values()) {
    if (session.accountId === id && !session.ended) {
      session.ended = true;
      ended += 1;
    }
  }
  return ended;
}

function __resetVoiceSessionsForTests() {
  sessions.clear();
}

module.exports = {
  createVoiceSession,
  getVoiceSession,
  touchVoiceSession,
  requestAbortVoiceSession,
  endVoiceSession,
  endAllSessionsForAccount,
  countActiveSessionsForAccount,
  __resetVoiceSessionsForTests,
};

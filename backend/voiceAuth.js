/**
 * Voice session authentication.
 *
 * Identity for STT/TTS/chat metering comes from a server-minted session token.
 * Client-supplied accountId in later requests is ignored for authorization.
 *
 * Session start still accepts a claimed accountId for bucket association
 * (same pattern as /chat quota today). Costly operations require the
 * signed session token and bind usage to the session's accountId.
 *
 * Set VOICE_AUTH_SECRET (or GHOST_BACKEND_SECRET) in production.
 */

const crypto = require('crypto');
const { normalizeAccountId } = require('./quotaStore');
const { getVoiceSession } = require('./voiceSessionStore');

function getAuthSecret() {
  const secret = String(
    process.env.VOICE_AUTH_SECRET ||
      process.env.GHOST_BACKEND_SECRET ||
      ''
  ).trim();
  if (secret) return secret;
  // Dev fallback — still signs tokens so clients cannot forge arbitrary sessions.
  return 'ghostmode-dev-voice-auth-not-for-production';
}

function mintSessionToken(session) {
  const payload = {
    sid: session.id,
    aid: session.accountId || null,
    exp: session.expiresAt,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

function parseSessionToken(token) {
  const raw = String(token || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto
    .createHmac('sha256', getAuthSecret())
    .update(body)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload?.sid || !payload?.exp) return null;
    if (Date.now() > Number(payload.exp)) return null;
    return {
      sessionId: String(payload.sid),
      accountId: normalizeAccountId(payload.aid),
      expiresAt: Number(payload.exp),
    };
  } catch {
    return null;
  }
}

/**
 * Resolve the authenticated voice session from headers.
 * Accepts: Authorization: Bearer <token> OR X-Ghost-Voice-Session: <token>
 */
function resolveAuthenticatedVoiceSession(req) {
  const bearer = String(req.get('Authorization') || '')
    .replace(/^Bearer\s+/i, '')
    .trim();
  const headerToken = String(req.get('X-Ghost-Voice-Session') || '').trim();
  const token = bearer || headerToken || String(req.body?.sessionToken || '').trim();
  if (!token) {
    return { ok: false, status: 401, error: 'session_token_required' };
  }

  const parsed = parseSessionToken(token);
  if (!parsed) {
    return { ok: false, status: 401, error: 'session_token_invalid' };
  }

  const session = getVoiceSession(parsed.sessionId);
  if (!session || session.expired || session.ended) {
    return { ok: false, status: 401, error: 'session_expired' };
  }

  // Token account must match session record.
  if (
    session.accountId &&
    parsed.accountId &&
    session.accountId !== parsed.accountId
  ) {
    return { ok: false, status: 403, error: 'forbidden' };
  }

  return {
    ok: true,
    session,
    accountId: session.accountId || parsed.accountId || null,
    token,
  };
}

module.exports = {
  mintSessionToken,
  parseSessionToken,
  resolveAuthenticatedVoiceSession,
  getAuthSecret,
};

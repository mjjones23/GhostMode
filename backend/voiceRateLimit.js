/**
 * Simple in-memory rate limit for voice endpoints (Batch 7).
 * Does not trust client account ids for privilege — only for bucket keys.
 */

const buckets = new Map();

function takeToken(key, { limit = 30, windowMs = 60 * 1000 } = {}) {
  const id = String(key || 'anon').slice(0, 160);
  const now = Date.now();
  let entry = buckets.get(id);
  if (!entry || now - entry.windowStart >= windowMs) {
    entry = { windowStart: now, count: 0 };
    buckets.set(id, entry);
  }
  entry.count += 1;
  if (entry.count > limit) {
    return {
      allowed: false,
      retryAfterMs: Math.max(0, entry.windowStart + windowMs - now),
    };
  }
  return { allowed: true, remaining: Math.max(0, limit - entry.count) };
}

function __resetVoiceRateLimitForTests() {
  buckets.clear();
}

module.exports = {
  takeToken,
  __resetVoiceRateLimitForTests,
};

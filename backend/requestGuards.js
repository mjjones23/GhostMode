/**
 * Request size / frequency guards for billable AI endpoints (Batch 9).
 * Never trusts client-declared privilege; only validates payload shape/size.
 */

const { spendingConfig } = require('./spendingConfig');
const { takeToken } = require('./voiceRateLimit');

function guardChatPayload(req) {
  const messages = req.body?.messages;
  const userMessage = String(req.body?.userMessage || '').trim();
  const lastUser =
    Array.isArray(messages) &&
    [...messages].reverse().find((m) => m?.role === 'user');
  const text = userMessage || String(lastUser?.content || '').trim();

  if (text.length > spendingConfig.maxUserMessageChars) {
    return {
      ok: false,
      status: 400,
      error: 'message_too_long',
      message: 'Message is too long. Please shorten it and try again.',
      maxChars: spendingConfig.maxUserMessageChars,
    };
  }

  if (Array.isArray(messages) && messages.length > spendingConfig.maxContextMessages + 2) {
    // Trim is done by callers; reject pathological oversize arrays.
    if (messages.length > spendingConfig.maxContextMessages * 3) {
      return {
        ok: false,
        status: 400,
        error: 'context_too_large',
        message: 'Conversation context is too large for this request.',
        maxMessages: spendingConfig.maxContextMessages,
      };
    }
  }

  const accountKey =
    req.ghostVerified?.accountId ||
    String(req.body?.accountId || req.ip || 'anon').slice(0, 120);
  const rate = takeToken(`ai:chat:${accountKey}`, {
    limit: spendingConfig.maxRequestsPerMinute,
    windowMs: 60 * 1000,
  });
  if (!rate.allowed) {
    return {
      ok: false,
      status: 429,
      error: 'rate_limited',
      message: 'Too many AI requests. Please wait a moment.',
      retryAfterMs: rate.retryAfterMs,
    };
  }

  return {
    ok: true,
    maxResponseTokens: spendingConfig.maxResponseTokens,
    maxContextMessages: spendingConfig.maxContextMessages,
  };
}

function guardAudioUpload(req, file) {
  const size = Number(file?.size || 0);
  if (size > spendingConfig.maxAudioBytes) {
    return {
      ok: false,
      status: 413,
      error: 'audio_too_large',
      message: 'Audio recording is too large.',
      maxBytes: spendingConfig.maxAudioBytes,
    };
  }

  const claimedDuration = Number(req.body?.durationMs || req.body?.duration || 0);
  if (
    Number.isFinite(claimedDuration) &&
    claimedDuration > spendingConfig.maxAudioDurationMs
  ) {
    return {
      ok: false,
      status: 400,
      error: 'audio_too_long',
      message: 'Audio recording exceeds the maximum duration.',
      maxDurationMs: spendingConfig.maxAudioDurationMs,
    };
  }

  const accountKey =
    req.ghostVerified?.accountId ||
    String(req.body?.accountId || req.ip || 'anon').slice(0, 120);
  const rate = takeToken(`ai:voice:${accountKey}`, {
    limit: spendingConfig.maxRequestsPerMinute,
    windowMs: 60 * 1000,
  });
  if (!rate.allowed) {
    return {
      ok: false,
      status: 429,
      error: 'rate_limited',
      message: 'Too many voice requests. Please wait a moment.',
      retryAfterMs: rate.retryAfterMs,
    };
  }

  return { ok: true };
}

function trimMessagesForModel(messages) {
  if (!Array.isArray(messages)) return [];
  const max = spendingConfig.maxContextMessages;
  if (messages.length <= max) return messages;
  return messages.slice(-max);
}

module.exports = {
  guardChatPayload,
  guardAudioUpload,
  trimMessagesForModel,
  spendingConfig,
};

import { getAuthHeaders } from './authTokenService';
import { detectCrisis, CRISIS_REPLY } from '../utils/crisisSafety';
import { getMockReply } from '../utils/mockCoach';
import { getCoachApiUrl, isCoachApiConfigured } from '../config/api';
import { sanitizeCoachContextPayload } from '../utils/coachContext';
import { sanitizeCoachMemoryList } from '../utils/coachMemory';
import { parseQuotaExceededResponse } from '../utils/aiQuota';

const REQUEST_TIMEOUT_MS = 12000;
const HEALTH_TIMEOUT_MS = 5000;
const STATIC_WELCOME_IDS = new Set(['welcome', 'starter']);

const OFFLINE_USER_MESSAGE =
  "Couldn't reach Ghost Mode AI. Check your connection or try again later.";
const NOT_CONFIGURED_MESSAGE =
  'Coach backend URL is not configured for this build.';

function buildApiMessages(chatHistory) {
  const mapped = chatHistory
    .filter(
      (message) =>
        (message.sender === 'user' || message.sender === 'ai') &&
        !STATIC_WELCOME_IDS.has(message.id)
    )
    .map((message) => ({
      role: message.sender === 'user' ? 'user' : 'assistant',
      content: String(message.text || '').trim(),
    }))
    .filter((message) => message.content);

  return mapped.slice(-12);
}

function getLatestUserText(chatHistory) {
  for (let index = chatHistory.length - 1; index >= 0; index -= 1) {
    const message = chatHistory[index];
    if (message.sender === 'user') {
      return String(message.text || '').trim();
    }
  }
  return '';
}

async function postChat(
  messages,
  userMessage,
  personalizationContext = null,
  savedMemories = null,
  quotaOptions = null,
  extra = null
) {
  const baseUrl = getCoachApiUrl();
  if (!baseUrl) {
    return {
      ok: false,
      status: 0,
      data: {},
      error: NOT_CONFIGURED_MESSAGE,
    };
  }

  const requestBody = { messages, userMessage };
  if (personalizationContext) {
    requestBody.context = personalizationContext;
  }
  if (savedMemories?.length) {
    requestBody.memories = savedMemories;
  }
  if (quotaOptions?.enforceQuota) {
    requestBody.enforceQuota = true;
    if (quotaOptions.accountId) {
      requestBody.accountId = quotaOptions.accountId;
    }
  }
  if (extra?.personalityId) {
    requestBody.personalityId = extra.personalityId;
  }
  if (extra?.channel) {
    requestBody.channel = extra.channel;
  }

  // Counts, key names, and lengths only — never message, memory, or journal text.
  console.log('[AI Coach] request sent to backend:', {
    messageCount: messages.length,
    latestUserChars: String(userMessage || '').length,
    hasContext: Boolean(personalizationContext),
    contextKeys: personalizationContext ? Object.keys(personalizationContext) : [],
    memoryCount: savedMemories?.length || 0,
    enforceQuota: Boolean(quotaOptions?.enforceQuota),
    personalityId: extra?.personalityId || null,
    channel: extra?.channel || 'text',
  });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const authHeaders = await getAuthHeaders();
  const headers = { 'Content-Type': 'application/json', ...authHeaders };
  if (quotaOptions?.proBypassSecret) {
    headers['X-Ghost-Pro-Bypass'] = quotaOptions.proBypassSecret;
  }

  const send = (requestHeaders) =>
    fetch(`${baseUrl}/chat`, {
      method: 'POST',
      headers: requestHeaders,
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });

  try {
    let response = await send(headers);
    if (response.status === 401 && authHeaders.Authorization) {
      const refreshed = await getAuthHeaders({ forceRefresh: true });
      if (refreshed.Authorization) {
        response = await send({ ...headers, ...refreshed });
      }
    }

    let data = {};
    try {
      data = await response.json();
    } catch {
      data = {};
    }

    return { ok: response.ok, status: response.status, data };
  } catch (error) {
    const aborted = error?.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      data: {},
      error: aborted
        ? 'Ghost Mode AI took too long to respond.'
        : OFFLINE_USER_MESSAGE,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Checks whether the Ghost Mode backend is reachable.
 * Health returns mode: openai | mock depending on OPENAI_API_KEY on the server.
 * Never returns or logs API keys.
 */
export async function checkBackendStatus() {
  if (!isCoachApiConfigured()) {
    return {
      connected: false,
      mode: 'offline',
      openaiConfigured: false,
      error: NOT_CONFIGURED_MESSAGE,
    };
  }

  const baseUrl = getCoachApiUrl();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);

  try {
    const response = await fetch(`${baseUrl}/health`, {
      signal: controller.signal,
    });

    let data = {};
    try {
      data = await response.json();
    } catch {
      data = {};
    }

    const connected = Boolean(response.ok && data.ok);

    return {
      connected,
      mode: connected ? data.mode || 'mock' : 'offline',
      openaiConfigured: Boolean(data.openaiConfigured),
      quotaEnforcement: Boolean(data.quotaEnforcement),
      error: connected ? null : OFFLINE_USER_MESSAGE,
    };
  } catch (error) {
    const aborted = error?.name === 'AbortError';
    return {
      connected: false,
      mode: 'offline',
      openaiConfigured: false,
      error: aborted
        ? 'Ghost Mode AI health check timed out.'
        : OFFLINE_USER_MESSAGE,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function fetchAiQuotaStatus(accountId) {
  if (!isCoachApiConfigured() || !accountId) {
    return { ok: false, error: NOT_CONFIGURED_MESSAGE };
  }

  const baseUrl = getCoachApiUrl();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);

  try {
    const authHeaders = await getAuthHeaders();
    let response = await fetch(
      `${baseUrl}/quota?accountId=${encodeURIComponent(accountId)}`,
      { signal: controller.signal, headers: authHeaders }
    );
    if (response.status === 401 && authHeaders.Authorization) {
      const refreshed = await getAuthHeaders({ forceRefresh: true });
      if (refreshed.Authorization) {
        response = await fetch(
          `${baseUrl}/quota?accountId=${encodeURIComponent(accountId)}`,
          { signal: controller.signal, headers: refreshed }
        );
      }
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { ok: false, error: data.error || OFFLINE_USER_MESSAGE };
    }
    return { ok: true, ...data };
  } catch {
    return { ok: false, error: OFFLINE_USER_MESSAGE };
  } finally {
    clearTimeout(timeoutId);
  }
}

function fallbackReply(userText) {
  try {
    return getMockReply(userText);
  } catch {
    return "I'm here with you. Take a slow breath — you don't have to text them tonight.";
  }
}

/**
 * Gets a coach reply: tries POST /chat on the backend first,
 * then falls back to in-app mock replies. Never throws.
 * Never sends or exposes OpenAI API keys from the mobile app.
 *
 * personalizationContext is only included when the caller already checked
 * the user opt-in and built a sanitized payload (or null).
 * savedMemories is only included when memory is enabled and the list was sanitized.
 */
export async function fetchCoachReply({
  userText,
  chatHistory = [],
  personalizationContext = null,
  savedMemories = null,
  accountId = null,
  enforceQuota = false,
  proBypassSecret = null,
  personalityId = null,
  channel = 'text',
} = {}) {
  const trimmedFromArg = String(userText || '').trim();
  const trimmedFromHistory = getLatestUserText(chatHistory);
  const trimmed = trimmedFromArg || trimmedFromHistory;
  const safeContext = sanitizeCoachContextPayload(personalizationContext);
  const safeMemories = sanitizeCoachMemoryList(savedMemories);

  if (!trimmed) {
    return {
      reply: fallbackReply(''),
      crisis: false,
      source: 'mock',
      mode: 'mock',
      contextUsed: false,
      memoriesUsed: false,
    };
  }

  const crisis = detectCrisis(trimmed);
  console.log('[AI Coach] reply requested:', {
    chars: trimmed.length,
    crisis,
  });

  if (crisis) {
    return {
      reply: CRISIS_REPLY,
      crisis: true,
      source: 'local',
      mode: 'mock',
      contextUsed: false,
      memoriesUsed: false,
    };
  }

  if (!isCoachApiConfigured()) {
    return {
      reply: fallbackReply(trimmed),
      crisis: false,
      source: 'mock',
      mode: 'mock',
      contextUsed: false,
      memoriesUsed: false,
      error: NOT_CONFIGURED_MESSAGE,
    };
  }

  const messages = buildApiMessages(chatHistory);
  const memoriesForRequest = safeMemories.length ? safeMemories : null;

  try {
    const { ok, status, data, error } = await postChat(
      messages,
      trimmed,
      safeContext,
      memoriesForRequest,
      {
        enforceQuota,
        accountId,
        proBypassSecret,
      },
      {
        personalityId: personalityId || undefined,
        channel: channel === 'voice' ? 'voice' : 'text',
      }
    );

    if (enforceQuota && (status === 401 || status === 403)) {
      return {
        reply: null,
        crisis: false,
        source: 'backend',
        mode: 'auth',
        contextUsed: false,
        memoriesUsed: false,
        error:
          data.message ||
          'Sign in is required before AI coaching can apply your message allowance.',
      };
    }

    const quotaBlocked = parseQuotaExceededResponse(data, status);
    if (quotaBlocked) {
      return {
        reply: null,
        crisis: false,
        source: 'backend',
        mode: 'quota',
        contextUsed: false,
        memoriesUsed: false,
        quotaExceeded: quotaBlocked,
      };
    }

    if (ok && typeof data.reply === 'string' && data.reply.trim()) {
      return {
        reply: data.reply.trim(),
        crisis: Boolean(data.crisis),
        source: data.source === 'backend' ? 'backend' : 'server',
        mode: data.mode || 'mock',
        contextUsed: Boolean(data.contextUsed) || Boolean(safeContext),
        memoriesUsed: Boolean(memoriesForRequest),
        quota: data.quota || null,
      };
    }

    if (enforceQuota) {
      return {
        reply: null,
        crisis: false,
        source: 'backend',
        mode: 'error',
        contextUsed: false,
        memoriesUsed: false,
        error: error || data.message || OFFLINE_USER_MESSAGE,
      };
    }

    return {
      reply: fallbackReply(trimmed),
      crisis: false,
      source: 'mock',
      mode: 'mock',
      contextUsed: false,
      memoriesUsed: false,
      error: error || OFFLINE_USER_MESSAGE,
    };
  } catch {
    // Backend offline or unreachable — use in-app mock below.
  }

  return {
    reply: fallbackReply(trimmed),
    crisis: false,
    source: 'mock',
    mode: 'mock',
    contextUsed: false,
    memoriesUsed: false,
    error: OFFLINE_USER_MESSAGE,
  };
}

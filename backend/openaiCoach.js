const OpenAI = require('openai');
const { COACH_SYSTEM_PROMPT } = require('./coachPrompt');
const { formatContextForPrompt } = require('./coachContext');
const { formatMemoriesForPrompt } = require('./coachMemory');
const {
  getPersonalityOverlay,
  sanitizePersonalityId,
} = require('./coachPersonalities');
const { spendingConfig } = require('./spendingConfig');

let openaiClient = null;

function getOpenAIClient() {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return null;

  if (!openaiClient) {
    openaiClient = new OpenAI({ apiKey });
  }

  return openaiClient;
}

function isOpenAIConfigured() {
  return Boolean(getOpenAIClient());
}

function sanitizeMessages(messages) {
  return messages
    .filter(
      (message) =>
        message &&
        (message.role === 'user' || message.role === 'assistant') &&
        typeof message.content === 'string' &&
        message.content.trim()
    )
    .slice(-(spendingConfig.maxContextMessages || 12))
    .map((message) => ({
      role: message.role,
      content: message.content
        .trim()
        .slice(0, spendingConfig.maxUserMessageChars || 4000),
    }));
}

function buildOpenAIMessages(messages, latestUserText) {
  const trimmedLatest = String(latestUserText || '').trim();
  let sanitized = sanitizeMessages(messages);

  if (trimmedLatest) {
    const last = sanitized[sanitized.length - 1];

    if (!last || last.role !== 'user' || last.content !== trimmedLatest) {
      sanitized.push({ role: 'user', content: trimmedLatest });
    }
  }

  if (sanitized.length === 0 && trimmedLatest) {
    sanitized = [{ role: 'user', content: trimmedLatest }];
  }

  return sanitized;
}

/**
 * Calls OpenAI for a coach reply. Throws if the API fails or key is missing.
 * @param {object|null} personalizationContext - already sanitized opt-in context
 * @param {Array<{text: string}>|null} savedMemories - sanitized user-approved notes
 */
async function generateOpenAIReply(
  messages,
  latestUserText,
  personalizationContext = null,
  savedMemories = null,
  personalityId = null
) {
  const openai = getOpenAIClient();

  if (!openai) {
    throw new Error('OPENAI_API_KEY is not configured');
  }

  const sanitized = buildOpenAIMessages(messages, latestUserText);

  if (sanitized.length === 0) {
    throw new Error('No valid messages to send to OpenAI');
  }

  const safePersonalityId = sanitizePersonalityId(personalityId);
  const openaiMessages = [
    { role: 'system', content: COACH_SYSTEM_PROMPT },
    { role: 'system', content: getPersonalityOverlay(safePersonalityId) },
  ];

  const contextBlock = formatContextForPrompt(personalizationContext);
  if (contextBlock) {
    openaiMessages.push({ role: 'system', content: contextBlock });
  }

  const memoryBlock = formatMemoriesForPrompt(savedMemories);
  if (memoryBlock) {
    openaiMessages.push({ role: 'system', content: memoryBlock });
  }

  openaiMessages.push(...sanitized);

  const latest = sanitized[sanitized.length - 1];
  console.log('[AI Coach] OpenAI request:', {
    messageCount: sanitized.length,
    latestUserChars: latest?.role === 'user' ? latest.content.length : 0,
    hasContext: Boolean(contextBlock),
    hasMemories: Boolean(memoryBlock),
    personalityId: safePersonalityId,
  });

  const maxTokens = Math.min(
    spendingConfig.maxResponseTokens || 500,
    Number.parseInt(process.env.OPENAI_MAX_TOKENS || '500', 10) || 500
  );

  const completion = await openai.chat.completions.create({
    model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    messages: openaiMessages,
    max_tokens: maxTokens,
    temperature: 0.78,
  });

  const reply = completion.choices[0]?.message?.content?.trim();

  if (!reply) {
    throw new Error('OpenAI returned an empty reply');
  }

  return reply;
}

module.exports = {
  generateOpenAIReply,
  isOpenAIConfigured,
  getOpenAIClient,
  sanitizeMessages,
  buildOpenAIMessages,
};

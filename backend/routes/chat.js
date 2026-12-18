const express = require('express');
const { detectCrisis, CRISIS_REPLY } = require('../crisisSafety');
const { getMockReply } = require('../mockCoach');
const { generateOpenAIReply, isOpenAIConfigured } = require('../openaiCoach');
const { sanitizeCoachContext } = require('../coachContext');
const { memoriesAllowedForPrompt } = require('../coachMemory');
const { enforceAiQuota } = require('../quotaGuard');
const { sanitizePersonalityId } = require('../coachPersonalities');
const { recordServerVoiceUsage } = require('../voiceUsageStore');
const {
  guardChatPayload,
  trimMessagesForModel,
} = require('../requestGuards');

const router = express.Router();

function crisisResponse() {
  return {
    reply: CRISIS_REPLY,
    crisis: true,
    source: 'backend',
    mode: 'mock',
  };
}

function failureCategory(error) {
  const status = Number(error?.status);
  if (Number.isInteger(status) && status >= 100 && status <= 599) {
    return `status ${status}`;
  }
  return 'provider error';
}

function mockResponse(userText, category, personalityId = 'balanced') {
  console.log('[AI Coach] mock fallback used: yes —', category);

  return {
    reply: getMockReply(userText),
    crisis: false,
    source: 'backend',
    mode: 'mock',
    personalityId,
  };
}

router.post('/chat', async (req, res) => {
  try {
    const {
      messages,
      userMessage: userMessageField,
      context: rawContext,
      memories: rawMemories,
      accountId,
      enforceQuota,
      personalityId: rawPersonalityId,
      channel,
    } = req.body;

    const personalityId = sanitizePersonalityId(rawPersonalityId);

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'messages array is required' });
    }

    const lastUser = [...messages].reverse().find((message) => message.role === 'user');

    if (!lastUser || typeof lastUser.content !== 'string') {
      return res.status(400).json({ error: 'last user message is required' });
    }

    const userText = String(userMessageField || lastUser.content).trim();
    const personalizationContext = sanitizeCoachContext(rawContext);
    const crisis = detectCrisis(userText);

    // Length and flags only. Never log message text, memories, or context values.
    console.log('[AI Coach] message received:', {
      chars: userText.length,
      messageCount: messages.length,
      crisis,
      context: personalizationContext ? 'present' : 'none',
      quotaRequested: Boolean(enforceQuota),
      personalityId,
      channel: channel === 'voice' ? 'voice' : 'text',
    });

    if (!userText) {
      return res.status(400).json({ error: 'user message is required' });
    }

    // Crisis always wins — context, memories, quota, and spend ceilings do not apply.
    if (crisis) {
      console.log('[AI Coach] saved memories: ignored for crisis');
      return res.json(crisisResponse());
    }

    const guard = guardChatPayload(req);
    if (!guard.ok) {
      return res.status(guard.status).json({
        error: guard.error,
        message: guard.message,
        retryAfterMs: guard.retryAfterMs,
      });
    }

    const headerIdempotency =
      typeof req.get === 'function' ? req.get('X-Idempotency-Key') : null;
    const quota = await enforceAiQuota(req, res, {
      accountId,
      // Client opts in when free-period flags say enforcement is on.
      skip: enforceQuota !== true,
      kind: channel === 'voice' ? 'voice_turn' : 'chat',
      idempotencyKey: req.body?.idempotencyKey || headerIdempotency,
    });
    if (!quota.allowed) {
      return undefined;
    }

    const trimmedMessages = trimMessagesForModel(messages);

    const savedMemories = memoriesAllowedForPrompt(
      userText,
      rawMemories,
      detectCrisis
    );
    console.log(
      '[AI Coach] saved memories:',
      savedMemories ? savedMemories.length : 0
    );

    const finishOk = async () => {
      if (typeof quota.commit === 'function') {
        await quota.commit();
      }
    };
    const finishProviderAttempted = async () => {
      // Provider was called — keep the charge even if the reply falls back.
      if (typeof quota.commit === 'function') {
        await quota.commit();
      }
    };
    const finishRelease = async () => {
      if (typeof quota.release === 'function') {
        await quota.release();
      }
    };

    if (isOpenAIConfigured()) {
      console.log('[AI Coach] OpenAI called: attempting');

      try {
        const reply = await generateOpenAIReply(
          trimmedMessages,
          userText,
          personalizationContext,
          savedMemories,
          personalityId
        );

        if (detectCrisis(reply)) {
          // Crisis guidance is non-billable — release the reservation.
          await finishRelease();
          return res.json(crisisResponse());
        }

        console.log('[AI Coach] OpenAI called: yes');
        console.log('[AI Coach] mock fallback used: no');

        if (channel === 'voice') {
          await recordServerVoiceUsage(quota.accountId || accountId, 'chat_response', {
            mode: 'openai',
            personalityId,
          });
        }

        await finishOk();
        return res.json({
          reply,
          crisis: false,
          source: 'backend',
          mode: 'openai',
          personalityId,
          contextUsed: Boolean(personalizationContext),
          quota: quota.status
            ? {
                remaining: quota.status.remaining,
                limit: quota.status.limit,
                resetsAt: quota.status.resetsAt,
                nextRestoreAt: quota.status.nextRestoreAt || null,
                pro: Boolean(quota.pro),
                serverTime: Date.now(),
              }
            : undefined,
        });
      } catch (error) {
        console.log('[AI Coach] OpenAI called: yes (failed)');
        await finishProviderAttempted();
        return res.json(
          mockResponse(userText, failureCategory(error), personalityId)
        );
      }
    }

    // Mock replies still deliver a coach message — commit reserved quota so
    // staging/mock enforcement matches free/pro limits (do not release).
    console.log('[AI Coach] OpenAI called: no (key missing)');
    await finishOk();
    return res.json({
      ...mockResponse(userText, 'openai not configured', personalityId),
      quota: quota.status
        ? {
            remaining: quota.status.remaining,
            limit: quota.status.limit,
            resetsAt: quota.status.resetsAt,
            nextRestoreAt: quota.status.nextRestoreAt || null,
            pro: Boolean(quota.pro),
            serverTime: Date.now(),
          }
        : undefined,
    });
  } catch {
    try {
      const lastUser = [...(req.body?.messages || [])]
        .reverse()
        .find((message) => message.role === 'user');
      const userText = String(req.body?.userMessage || lastUser?.content || '').trim();
      const personalityId = sanitizePersonalityId(req.body?.personalityId);

      console.log('[AI Coach] OpenAI called: no (handler error)');
      return res.json(mockResponse(userText, 'handler error', personalityId));
    } catch {
      return res.status(500).json({
        error: 'Could not generate a coach reply. Try again in a moment.',
      });
    }
  }
});

module.exports = router;

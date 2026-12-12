const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const multer = require('multer');
const { detectCrisis, CRISIS_REPLY } = require('../crisisSafety');
const { normalizeAccountId } = require('../quotaStore');
const { sanitizePersonalityId } = require('../coachPersonalities');
const {
  createVoiceSession,
  getVoiceSession,
  touchVoiceSession,
  endVoiceSession,
  requestAbortVoiceSession,
} = require('../voiceSessionStore');
const {
  recordServerVoiceUsage,
  getVoiceUsageStatus,
  wouldExceedVoiceLimits,
  VOICE_USAGE_LIMITS,
} = require('../voiceUsageStore');
const { takeToken } = require('../voiceRateLimit');
const {
  mintSessionToken,
  resolveAuthenticatedVoiceSession,
} = require('../voiceAuth');
const {
  resolveVerifiedAccount,
  isFirebaseAuthConfigured,
} = require('../firebaseAuth');
const {
  isVoiceAiConfigured,
  transcribeAudioFile,
  synthesizeSpeech,
  sanitizeTtsVoice,
  OPENAI_TTS_VOICES,
  DEFAULT_TTS_VOICE,
} = require('../openaiVoice');
const { guardAudioUpload } = require('../requestGuards');
const { enforceAiQuota } = require('../quotaGuard');

const router = express.Router();

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      const dir = path.join(os.tmpdir(), 'ghostmode-voice');
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '') || '.m4a';
      cb(null, `upload-${Date.now()}-${Math.random().toString(16).slice(2)}${ext}`);
    },
  }),
  limits: {
    fileSize: VOICE_USAGE_LIMITS.maxAudioBytes,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const name = String(file.originalname || '').toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();
    const okMime =
      !mime ||
      mime.startsWith('audio/') ||
      mime === 'application/octet-stream';
    const okExt = /\.(m4a|mp3|mp4|wav|webm|mpeg|mpga|ogg|flac|aac)$/.test(name) || !name;
    if (okMime && okExt) return cb(null, true);
    return cb(new Error('unsupported_audio_type'));
  },
});

function clientIp(req) {
  return String(req.ip || req.headers['x-forwarded-for'] || 'unknown').slice(0, 80);
}

function requireRateLimit(req, res, bucketSuffix, limit = 40) {
  const auth = resolveAuthenticatedVoiceSession(req);
  const accountKey =
    (auth.ok && auth.accountId) ||
    normalizeAccountId(req.body?.accountId) ||
    clientIp(req);
  const result = takeToken(`voice:${bucketSuffix}:${accountKey}`, { limit });
  if (!result.allowed) {
    res.status(429).json({
      error: 'rate_limited',
      message: 'Too many voice requests. Please wait a moment.',
      retryAfterMs: result.retryAfterMs,
    });
    return false;
  }
  return true;
}

function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // best-effort
  }
}

/**
 * POST /voice/session/start
 */
router.post('/voice/session/start', async (req, res) => {
  if (!requireRateLimit(req, res, 'session-start', 20)) return;

  let accountId = normalizeAccountId(req.body?.accountId);
  // When Firebase Admin is configured OR quota enforcement requires identity,
  // require a verified ID token and ignore body UID.
  const { requiresFirebaseIdentity } = require('../firebaseAuth');
  if (isFirebaseAuthConfigured() || requiresFirebaseIdentity()) {
    const verified = await resolveVerifiedAccount(req, { requireFirebase: true });
    if (!verified.ok) {
      return res.status(verified.status).json({
        error: verified.error,
        message:
          'A verified Firebase ID token is required to start voice sessions when cloud auth or quota enforcement is configured.',
      });
    }
    accountId = verified.accountId;
  }

  const personalityId = sanitizePersonalityId(req.body?.personalityId);

  const exceed = wouldExceedVoiceLimits(accountId, 'session_start');
  if (exceed.blocked) {
    return res.status(429).json({
      error: 'voice_usage_limit',
      reason: exceed.reason,
      message: 'Voice session limit reached for this period (server cost protection).',
      usage: getVoiceUsageStatus(accountId),
    });
  }

  const session = createVoiceSession({
    accountId,
    personalityId,
    mode: 'turn_based',
  });
  if (session.error) {
    return res.status(409).json({
      error: session.error,
      message: 'An active voice session already exists for this account. End it first.',
      active: session.active,
    });
  }

  const sessionToken = mintSessionToken(session);
  recordServerVoiceUsage(accountId, 'session_start', {
    channel: 'voice',
    personalityId,
  });

  return res.json({
    ok: true,
    sessionId: session.id,
    sessionToken,
    expiresAt: session.expiresAt,
    maxDurationMs: VOICE_USAGE_LIMITS.maxSessionDurationMs,
    maxTurns: VOICE_USAGE_LIMITS.maxTurnsPerSession,
    mode: 'turn_based',
    personalityId,
    realtimeAvailable: false,
    handsFreeAvailable: false,
    sttConfigured: isVoiceAiConfigured(),
    ttsConfigured: isVoiceAiConfigured(),
    ttsVoices: OPENAI_TTS_VOICES,
    defaultTtsVoice: DEFAULT_TTS_VOICE,
    privacy:
      'Audio is sent only during an active voice session you start. Ghost Mode does not keep raw recordings by default. This is an AI coach, not a human therapist.',
  });
});

/**
 * POST /voice/session/end
 * Auth: session token preferred; accountId alone is insufficient to end others' sessions.
 */
router.post('/voice/session/end', (req, res) => {
  if (!requireRateLimit(req, res, 'session-end', 40)) return;

  const auth = resolveAuthenticatedVoiceSession(req);
  let sessionId = auth.ok ? auth.session.id : String(req.body?.sessionId || '').trim();
  let accountId = auth.ok ? auth.accountId : null;

  if (!auth.ok) {
    // Allow end with sessionId only when token missing but session has no account
    // (anonymous local). Never allow ending another account via body accountId alone.
    const session = getVoiceSession(sessionId);
    if (!session || session.expired) {
      return res.status(auth.status || 401).json({ error: auth.error || 'session_expired' });
    }
    if (session.accountId) {
      return res.status(401).json({
        error: 'session_token_required',
        message: 'Provide the session token to end this voice session.',
      });
    }
    accountId = null;
  }

  const result = endVoiceSession(sessionId, { accountId });
  if (!result.ok) {
    return res.status(result.error === 'forbidden' ? 403 : 404).json({
      error: result.error || 'not_found',
    });
  }

  return res.json({
    ok: true,
    durationMs: result.durationMs,
    turns: result.session.turns,
    usage: getVoiceUsageStatus(accountId),
  });
});

/**
 * POST /voice/session/abort — cancel in-flight work for this session.
 */
router.post('/voice/session/abort', (req, res) => {
  const auth = resolveAuthenticatedVoiceSession(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }
  requestAbortVoiceSession(auth.session.id);
  return res.json({ ok: true });
});

/**
 * POST /voice/usage/event
 * Client telemetry only — does NOT increment billable STT/TTS/chat counters.
 */
router.post('/voice/usage/event', (req, res) => {
  if (!requireRateLimit(req, res, 'usage', 60)) return;
  const accountId = normalizeAccountId(req.body?.accountId);
  const type = String(req.body?.type || '').trim().slice(0, 40);
  if (!type) {
    return res.status(400).json({ error: 'type_required' });
  }
  // Explicitly ignore client attempts to inflate billable meters.
  const billable = new Set(['stt', 'tts', 'chat_response', 'turn', 'session_start']);
  if (billable.has(type)) {
    return res.json({
      ok: true,
      accepted: false,
      reason: 'client_cannot_record_billable_usage',
      usage: getVoiceUsageStatus(accountId),
    });
  }
  return res.json({
    ok: true,
    accepted: true,
    usage: getVoiceUsageStatus(accountId),
  });
});

router.get('/voice/usage', (req, res) => {
  const accountId = normalizeAccountId(req.query?.accountId);
  return res.json({ ok: true, usage: getVoiceUsageStatus(accountId) });
});

/**
 * Realtime remains disabled until implemented and tested.
 */
router.post('/voice/realtime/session', (req, res) => {
  if (!requireRateLimit(req, res, 'realtime', 10)) return;
  return res.status(501).json({
    error: 'realtime_not_activated',
    message:
      'Realtime voice is not activated. Use turn-based voice coaching (mic → STT → chat → TTS).',
    fallback: 'turn_based',
  });
});

/**
 * POST /voice/transcribe — multipart field "audio"
 * Requires signed session token. Uses OpenAI Whisper when configured.
 */
router.post('/voice/transcribe', (req, res) => {
  upload.single('audio')(req, res, async (uploadError) => {
    const tempPath = req.file?.path;
    try {
      if (uploadError) {
        const tooLarge =
          uploadError instanceof multer.MulterError &&
          uploadError.code === 'LIMIT_FILE_SIZE';
        return res.status(tooLarge ? 413 : 400).json({
          error: tooLarge ? 'audio_too_large' : 'upload_failed',
          message: tooLarge
            ? 'Audio clip exceeds the maximum allowed size.'
            : uploadError.message || 'Upload failed.',
          maxBytes: VOICE_USAGE_LIMITS.maxAudioBytes,
        });
      }

      if (!requireRateLimit(req, res, 'stt', 30)) return;

      const auth = resolveAuthenticatedVoiceSession(req);
      if (!auth.ok) {
        return res.status(auth.status).json({
          error: auth.error,
          message: 'A valid voice session token is required for transcription.',
        });
      }

      const accountId = auth.accountId;
      const touched = touchVoiceSession(auth.session.id);
      if (!touched) {
        return res.status(401).json({ error: 'session_expired' });
      }
      if (touched.limitReached) {
        return res.status(429).json({
          error: 'voice_usage_limit',
          reason: 'max_turns_per_session',
        });
      }

      const exceed = wouldExceedVoiceLimits(accountId, 'stt');
      if (exceed.blocked) {
        return res.status(429).json({
          error: 'voice_usage_limit',
          reason: exceed.reason,
        });
      }

      if (!tempPath) {
        return res.status(400).json({ error: 'audio_required' });
      }

      const bytes = req.file.size || 0;
      if (bytes <= 0) {
        return res.status(400).json({ error: 'audio_empty' });
      }

      const audioGuard = guardAudioUpload(req, req.file);
      if (!audioGuard.ok) {
        return res.status(audioGuard.status).json({
          error: audioGuard.error,
          message: audioGuard.message,
          retryAfterMs: audioGuard.retryAfterMs,
        });
      }

      // Optional ledger reservation when client/server quota enforcement is on.
      const enforceQuota = req.body?.enforceQuota === true;
      let reservation = null;
      if (enforceQuota) {
        reservation = await enforceAiQuota(req, res, {
          accountId,
          skip: false,
          kind: 'stt',
          idempotencyKey: req.body?.idempotencyKey || req.get('X-Idempotency-Key'),
        });
        if (!reservation.allowed) return undefined;
      }

      if (!isVoiceAiConfigured()) {
        if (reservation?.release) await reservation.release();
        return res.status(503).json({
          error: 'stt_not_configured',
          message:
            'Speech-to-text requires OPENAI_API_KEY on the server. Keys never ship in the mobile app.',
          provider: null,
        });
      }

      if (auth.session.abortRequested) {
        if (reservation?.release) await reservation.release();
        return res.status(499).json({ error: 'aborted' });
      }

      try {
        const result = await transcribeAudioFile(tempPath, { language: 'en' });
        // Meter only after successful provider call.
        await recordServerVoiceUsage(accountId, 'stt', {
          channel: 'voice',
          bytes,
          mode: result.model,
        });
        await recordServerVoiceUsage(accountId, 'turn', { channel: 'voice' });
        if (reservation?.commit) await reservation.commit();

        const transcript = result.text;
        const crisis = detectCrisis(transcript);

        return res.json({
          ok: true,
          transcript,
          crisis,
          provider: result.provider,
          model: result.model,
        });
      } catch (sttError) {
        // Provider was attempted — keep spend reservation if present.
        if (reservation?.commit) await reservation.commit();
        throw sttError;
      }
    } catch (error) {
      const code = error?.code || error?.status;
      if (code === 'not_configured') {
        return res.status(503).json({
          error: 'stt_not_configured',
          message: 'Speech-to-text is not configured on the server.',
        });
      }
      console.log('[Voice] STT failed:', {
        code: code || 'provider_error',
        // never log transcript or file path contents
      });
      return res.status(502).json({
        error: 'stt_failed',
        message: 'Transcription failed. Please try again.',
      });
    } finally {
      safeUnlink(tempPath);
    }
  });
});

/**
 * POST /voice/speak — { text, voice } with session token
 */
router.post('/voice/speak', async (req, res) => {
  if (!requireRateLimit(req, res, 'tts', 40)) return;

  const auth = resolveAuthenticatedVoiceSession(req);
  if (!auth.ok) {
    return res.status(auth.status).json({
      error: auth.error,
      message: 'A valid voice session token is required for speech synthesis.',
    });
  }

  const text = String(req.body?.text || '').trim().slice(0, 500);
  if (!text) {
    return res.status(400).json({ error: 'text is required' });
  }

  if (detectCrisis(text)) {
    return res.json({
      crisis: true,
      transcriptSafety: CRISIS_REPLY,
      audioBase64: null,
      audioUrl: null,
      provider: 'crisis',
    });
  }

  const exceed = wouldExceedVoiceLimits(auth.accountId, 'tts');
  if (exceed.blocked) {
    return res.status(429).json({
      error: 'voice_usage_limit',
      reason: exceed.reason,
    });
  }

  if (!isVoiceAiConfigured()) {
    return res.status(503).json({
      error: 'tts_not_configured',
      message:
        'Server TTS requires OPENAI_API_KEY. The app may use on-device expo-speech as a fallback.',
      fallback: 'device_speech',
    });
  }

  try {
    if (auth.session.abortRequested) {
      return res.status(499).json({ error: 'aborted' });
    }

    const voice = sanitizeTtsVoice(req.body?.voice);
    const speech = await synthesizeSpeech(text, { voice });
    await recordServerVoiceUsage(auth.accountId, 'tts', {
      channel: 'voice',
      chars: text.length,
      mode: speech.model,
    });

    return res.json({
      ok: true,
      audioBase64: speech.buffer.toString('base64'),
      mimeType: speech.mimeType,
      voice: speech.voice,
      provider: speech.provider,
      model: speech.model,
      // audioUrl omitted — prefer inline base64; no persistent retention
      audioUrl: null,
    });
  } catch (error) {
    console.log('[Voice] TTS failed:', { code: error?.code || 'provider_error' });
    return res.status(502).json({
      error: 'tts_failed',
      message: 'Speech synthesis failed. On-device speech may still work.',
      fallback: 'device_speech',
    });
  }
});

router.get('/voice/status', (_req, res) => {
  res.json({
    ok: true,
    sttConfigured: isVoiceAiConfigured(),
    ttsConfigured: isVoiceAiConfigured(),
    sttProvider: isVoiceAiConfigured() ? 'openai' : null,
    ttsProvider: isVoiceAiConfigured() ? 'openai' : null,
    ttsVoices: OPENAI_TTS_VOICES,
    defaultTtsVoice: DEFAULT_TTS_VOICE,
    realtimeConfigured: false,
    realtimeActivated: false,
    handsFreeActivated: false,
    turnBasedFallback: true,
    maxSeconds: Number.parseInt(process.env.VOICE_MAX_SECONDS || '45', 10) || 45,
    maxAudioBytes: VOICE_USAGE_LIMITS.maxAudioBytes,
    maxSessionMs: VOICE_USAGE_LIMITS.maxSessionDurationMs,
    usageEnforcement: VOICE_USAGE_LIMITS.enforceLimits,
    privacyDefaults: {
      retainRawAudio: false,
      logTranscripts: false,
      memoryAutoEnable: false,
    },
  });
});

module.exports = router;

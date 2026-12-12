/**
 * Voice coaching session lifecycle (Batch 7 hardened).
 * Turn-based: mic → secure STT → personalized chat → TTS → playback.
 * Client usage counters are local UX only; billable meters are server-side.
 */

import { isVoiceCoachingEnabled, HANDS_FREE_VOICE_ENABLED } from '../config/voiceFlags';
import { getCoachApiUrl, isCoachApiConfigured } from '../config/api';
import { fetchCoachReply } from './aiService';
import {
  getMicrophonePermission,
  VOICE_MAX_SECONDS,
  VOICE_PRIVACY_NOTICE,
  transcribeVoiceClip,
  cancelActiveVoiceNetworkRequests,
} from './voiceCoachService';
import {
  duckMusicForVoiceCoach,
  restoreMusicAfterVoiceCoach,
} from './musicPlayerService';
import { stopAffirmationSpeech } from './affirmationSpeechService';
import { speakCoachReply, stopCoachSpeech } from './voiceSpeechService';
import { recordLocalVoiceUsage } from './voiceUsageService';
import { getSelectedCoachPersonalityId } from './coachPersonalityService';
import { loadCoachPersonalizationContext } from '../utils/coachContext';
import { loadCoachMemoriesForApi } from '../utils/storage';
import { detectCrisis, CRISIS_REPLY } from '../utils/crisisSafety';
import { clientShouldEnforceQuota } from '../utils/aiQuota';

let activeSession = null;

export function getActiveVoiceSession() {
  return activeSession ? { ...activeSession } : null;
}

export function getVoicePrivacyNotice() {
  return VOICE_PRIVACY_NOTICE;
}

export function getVoiceMaxSeconds() {
  return VOICE_MAX_SECONDS;
}

export function isHandsFreeVoiceSupported() {
  return HANDS_FREE_VOICE_ENABLED === true;
}

/** Best-effort delete of temporary mic recordings. */
async function deleteTemporaryAudio(uri) {
  if (!uri) return;
  try {
    // eslint-disable-next-line global-require, import/no-extraneous-dependencies
    const FileSystem = require('expo-file-system');
    if (FileSystem?.deleteAsync) {
      await FileSystem.deleteAsync(uri, { idempotent: true });
    }
  } catch {
    // OS reclaims cache paths.
  }
}

export async function startVoiceSession({
  accountId = null,
  isPremium = false,
} = {}) {
  if (!isVoiceCoachingEnabled()) {
    return { ok: false, error: 'Voice coaching is disabled.' };
  }

  await stopAffirmationSpeech();
  await stopCoachSpeech();
  await duckMusicForVoiceCoach({ mode: 'pause' });

  const personalityId = await getSelectedCoachPersonalityId();

  if (!isCoachApiConfigured()) {
    await restoreMusicAfterVoiceCoach().catch(() => {});
    return {
      ok: false,
      error:
        'Voice coaching requires the Ghost Mode backend. Text AI Coach still works offline with mock replies.',
    };
  }

  try {
    const { getAuthHeaders } = require('./authTokenService');
    const authHeaders = await getAuthHeaders();
    const response = await fetch(`${getCoachApiUrl()}/voice/session/start`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify({
        accountId: accountId || undefined,
        personalityId,
        mode: 'turn_based',
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.sessionId || !data.sessionToken) {
      await restoreMusicAfterVoiceCoach().catch(() => {});
      return {
        ok: false,
        error:
          data.message ||
          data.error ||
          'Could not start a secure voice session.',
      };
    }

    activeSession = {
      sessionId: data.sessionId,
      sessionToken: data.sessionToken,
      accountId: accountId || null,
      personalityId,
      mode: 'turn_based',
      startedAt: Date.now(),
      muted: false,
      transcriptVisible: true,
      turns: [],
      status: 'idle',
      isPremium: Boolean(isPremium),
      server: data,
      sttConfigured: Boolean(data.sttConfigured),
      ttsConfigured: Boolean(data.ttsConfigured),
    };

    // Local UX counter only — not billable.
    await recordLocalVoiceUsage('session_start');

    return {
      ok: true,
      session: getActiveVoiceSession(),
      privacy: getVoicePrivacyNotice(),
    };
  } catch {
    await restoreMusicAfterVoiceCoach().catch(() => {});
    return {
      ok: false,
      error: 'Could not reach the voice coaching backend.',
    };
  }
}

export async function endVoiceSession() {
  const session = activeSession;
  activeSession = null;
  cancelActiveVoiceNetworkRequests();
  await stopCoachSpeech();
  try {
    await restoreMusicAfterVoiceCoach();
  } catch {
    // ignore
  }

  if (session?.sessionToken && isCoachApiConfigured()) {
    try {
      await fetch(`${getCoachApiUrl()}/voice/session/end`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.sessionToken}`,
          'X-Ghost-Voice-Session': session.sessionToken,
        },
        body: JSON.stringify({
          sessionId: session.sessionId,
        }),
      });
    } catch {
      // ignore
    }
  }

  if (session) {
    await recordLocalVoiceUsage('session_end', {
      listenMs: Date.now() - session.startedAt,
    });
  }

  return { ok: true };
}

export async function teardownVoiceCoaching() {
  await endVoiceSession();
  return { ok: true };
}

export function setVoiceSessionMuted(muted) {
  if (!activeSession) return { ok: false };
  activeSession.muted = Boolean(muted);
  return { ok: true, muted: activeSession.muted };
}

export function setTranscriptVisible(visible) {
  if (!activeSession) return { ok: false };
  activeSession.transcriptVisible = Boolean(visible);
  return { ok: true, transcriptVisible: activeSession.transcriptVisible };
}

/**
 * Process a recorded clip: STT → coach → speak.
 * Does not accept typed text as a successful voice conversation.
 */
export async function processVoiceTurn({
  uri,
  voiceId = null,
  onStatus = null,
} = {}) {
  if (!activeSession) {
    return { ok: false, error: 'No active voice session.', voiceConversation: false };
  }
  if (activeSession.muted) {
    return {
      ok: false,
      error: 'Microphone is muted.',
      muted: true,
      voiceConversation: false,
    };
  }
  if (!uri) {
    return {
      ok: false,
      error: 'No recording to send.',
      voiceConversation: false,
    };
  }
  if (!activeSession.sessionToken) {
    return {
      ok: false,
      error: 'Voice session is not authenticated.',
      voiceConversation: false,
    };
  }

  onStatus?.('transcribing');
  let stt;
  try {
    stt = await transcribeVoiceClip({
      uri,
      sessionId: activeSession.sessionId,
      sessionToken: activeSession.sessionToken,
    });
  } finally {
    await deleteTemporaryAudio(uri);
  }

  // Local UX only — server already metered successful STT.
  if (stt.ok) {
    await recordLocalVoiceUsage('stt');
  }

  if (!stt.ok) {
    onStatus?.('idle');
    return {
      ok: false,
      error: stt.error || 'Transcription failed.',
      unavailable: Boolean(stt.unavailable),
      aborted: Boolean(stt.aborted),
      retryable: Boolean(stt.retryable),
      voiceConversation: false,
      suggestTextCoach: Boolean(stt.unavailable),
    };
  }

  const userText = stt.transcript;
  if (!userText) {
    onStatus?.('idle');
    return {
      ok: false,
      error: 'No speech detected. Try again.',
      voiceConversation: false,
    };
  }

  if (stt.crisis || detectCrisis(userText)) {
    const turn = {
      id: `turn-${Date.now()}`,
      userText,
      coachText: CRISIS_REPLY,
      crisis: true,
      at: Date.now(),
      sttProvider: stt.provider,
    };
    activeSession.turns.push(turn);
    onStatus?.('idle');
    return {
      ok: true,
      turn,
      crisis: true,
      spoke: false,
      voiceConversation: true,
    };
  }

  onStatus?.('thinking');
  const [personalizationContext, savedMemories] = await Promise.all([
    loadCoachPersonalizationContext(),
    loadCoachMemoriesForApi(),
  ]);

  const history = activeSession.turns.flatMap((t) => [
    { id: `${t.id}-u`, sender: 'user', text: t.userText },
    { id: `${t.id}-a`, sender: 'ai', text: t.coachText },
  ]);
  history.push({ id: `u-${Date.now()}`, sender: 'user', text: userText });

  const result = await fetchCoachReply({
    userText,
    chatHistory: history,
    personalizationContext,
    savedMemories,
    accountId: activeSession.accountId,
    enforceQuota: clientShouldEnforceQuota(activeSession.isPremium),
    personalityId: activeSession.personalityId,
    channel: 'voice',
  });

  await recordLocalVoiceUsage('chat_response');

  if (result.quotaExceeded) {
    onStatus?.('idle');
    return {
      ok: false,
      quotaExceeded: result.quotaExceeded,
      voiceConversation: false,
    };
  }

  const coachText = result.reply || 'I am here with you.';
  const turn = {
    id: `turn-${Date.now()}`,
    userText,
    coachText,
    crisis: Boolean(result.crisis),
    at: Date.now(),
    sttProvider: stt.provider,
    mode: result.mode,
  };
  activeSession.turns.push(turn);

  if (result.crisis) {
    onStatus?.('idle');
    return {
      ok: true,
      turn,
      crisis: true,
      spoke: false,
      voiceConversation: true,
    };
  }

  onStatus?.('speaking');
  const speech = await speakCoachReply(coachText, {
    voiceId,
    sessionToken: activeSession.sessionToken,
    onDone: () => {
      if (activeSession) activeSession.status = 'idle';
      onStatus?.('idle');
    },
    onStopped: () => {
      if (activeSession) activeSession.status = 'idle';
      onStatus?.('idle');
    },
  });

  if (speech.ok) {
    await recordLocalVoiceUsage('tts');
    await recordLocalVoiceUsage('turn');
  }

  return {
    ok: true,
    turn,
    spoke: Boolean(speech.ok),
    speech,
    voiceConversation: true,
    speechFallback: speech.provider === 'device',
  };
}

export async function interruptCoachSpeech() {
  cancelActiveVoiceNetworkRequests();
  if (activeSession?.sessionToken && isCoachApiConfigured()) {
    try {
      await fetch(`${getCoachApiUrl()}/voice/session/abort`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${activeSession.sessionToken}`,
          'X-Ghost-Voice-Session': activeSession.sessionToken,
        },
      });
    } catch {
      // ignore
    }
  }
  await stopCoachSpeech();
  if (activeSession) activeSession.status = 'idle';
  return { ok: true };
}

export async function ensureMicrophoneReady() {
  return getMicrophonePermission();
}

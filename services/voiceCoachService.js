/**
 * Voice AI Coach network + privacy helpers (Batch 2 + Batch 7 hardened).
 * STT/TTS credentials never leave the backend.
 */

import { AudioModule, requestRecordingPermissionsAsync } from 'expo-audio';
import { getCoachApiUrl, isCoachApiConfigured } from '../config/api';
import {
  isVoiceCoachingEnabled,
  VOICE_COACH_ENABLED,
} from '../config/featureFlags';
import { detectCrisis } from '../utils/crisisSafety';
import { sanitizeServerTtsVoice } from '../content/coachVoices';

export const VOICE_MAX_SECONDS = 45;

export const VOICE_PRIVACY_NOTICE =
  'When you send a voice clip, audio is transmitted to Ghost Mode servers (and OpenAI) only for transcription and coaching during your active session. We do not keep raw recordings by default. Temporary files are deleted after processing. Do not record others without consent. Crisis language shows safety resources instead of coaching. Ghost Mode is an AI recovery coach — not a human therapist.';

export { VOICE_COACH_ENABLED };

/** @type {AbortController | null} */
let activeTranscribeAbort = null;

export function cancelActiveVoiceNetworkRequests() {
  try {
    activeTranscribeAbort?.abort();
  } catch {
    // ignore
  }
  activeTranscribeAbort = null;
}

export async function getMicrophonePermission() {
  const current = await AudioModule.getRecordingPermissionsAsync();
  if (current.granted) {
    return {
      granted: true,
      status: current.status,
      canAskAgain: current.canAskAgain,
    };
  }
  const requested = await requestRecordingPermissionsAsync();
  return {
    granted: Boolean(requested.granted),
    status: requested.status,
    canAskAgain: requested.canAskAgain,
  };
}

export async function transcribeVoiceClip({
  uri,
  sessionId,
  sessionToken,
} = {}) {
  if (!isVoiceCoachingEnabled()) {
    return { ok: false, error: 'Voice coaching is not enabled.' };
  }
  if (!uri) return { ok: false, error: 'Missing recording.' };
  if (!sessionToken) {
    return {
      ok: false,
      unavailable: true,
      error: 'Voice session token missing. Start a new voice session.',
    };
  }
  if (!isCoachApiConfigured()) {
    return {
      ok: false,
      unavailable: true,
      error: 'Voice transcription needs the Ghost Mode backend URL.',
    };
  }

  const baseUrl = getCoachApiUrl();
  const form = new FormData();
  form.append('audio', {
    uri,
    name: 'voice.m4a',
    type: 'audio/m4a',
  });
  if (sessionId) form.append('sessionId', String(sessionId));

  cancelActiveVoiceNetworkRequests();
  const controller = new AbortController();
  activeTranscribeAbort = controller;
  const timeoutId = setTimeout(() => controller.abort(), 45000);

  try {
    const response = await fetch(`${baseUrl}/voice/transcribe`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sessionToken}`,
        'X-Ghost-Voice-Session': sessionToken,
      },
      body: form,
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        unavailable: response.status === 503,
        retryable: response.status === 502 || response.status === 429,
        error: data.message || data.error || 'Transcription failed.',
        status: response.status,
        // Explicit: failures are not successful voice turns.
        voiceConversation: false,
      };
    }
    const transcript = String(data.transcript || '').trim();
    if (!transcript) {
      return {
        ok: false,
        error: 'No speech detected. Try again.',
        voiceConversation: false,
      };
    }
    return {
      ok: true,
      transcript,
      crisis: detectCrisis(transcript) || Boolean(data.crisis),
      provider: data.provider || 'openai',
      model: data.model || null,
      voiceConversation: true,
    };
  } catch (error) {
    const aborted = error?.name === 'AbortError';
    return {
      ok: false,
      unavailable: !aborted,
      aborted,
      error: aborted
        ? 'Transcription cancelled.'
        : 'Could not reach voice transcription.',
      voiceConversation: false,
    };
  } finally {
    clearTimeout(timeoutId);
    if (activeTranscribeAbort === controller) activeTranscribeAbort = null;
  }
}

export async function requestCoachSpeechAudio(
  text,
  { sessionToken, voice = null } = {}
) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return { ok: false, error: 'Nothing to speak.' };
  if (!sessionToken) {
    return {
      ok: false,
      unavailable: true,
      error: 'Voice session token missing.',
      fallback: 'device_speech',
    };
  }
  if (!isCoachApiConfigured()) {
    return {
      ok: false,
      unavailable: true,
      error: 'TTS backend unavailable.',
      fallback: 'device_speech',
    };
  }

  const baseUrl = getCoachApiUrl();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(`${baseUrl}/voice/speak`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
        'X-Ghost-Voice-Session': sessionToken,
      },
      body: JSON.stringify({
        text: trimmed.slice(0, 500),
        voice: sanitizeServerTtsVoice(voice),
      }),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (data.crisis) {
      return { ok: false, crisis: true, error: 'crisis' };
    }
    if (!response.ok) {
      return {
        ok: false,
        unavailable: response.status === 503,
        error: data.message || 'Text-to-speech failed.',
        fallback: data.fallback || 'device_speech',
      };
    }
    if (data.audioBase64) {
      return {
        ok: true,
        audioBase64: data.audioBase64,
        mimeType: data.mimeType || 'audio/mpeg',
        voice: data.voice,
        provider: data.provider || 'openai',
      };
    }
    if (data.audioUrl) {
      return {
        ok: true,
        audioUrl: data.audioUrl,
        provider: data.provider || 'openai',
      };
    }
    return {
      ok: false,
      unavailable: true,
      error: 'No audio returned.',
      fallback: 'device_speech',
    };
  } catch {
    return {
      ok: false,
      unavailable: true,
      error: 'TTS request failed.',
      fallback: 'device_speech',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export function getVoiceCoachClientStatus() {
  return {
    enabled: isVoiceCoachingEnabled(),
    flagDefault: VOICE_COACH_ENABLED,
    maxSeconds: VOICE_MAX_SECONDS,
    backendConfigured: isCoachApiConfigured(),
  };
}

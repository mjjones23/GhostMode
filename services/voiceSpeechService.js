/**
 * Spoken coach replies — prefer server OpenAI TTS when configured,
 * otherwise on-device expo-speech (clearly synthesized).
 * Selected voice affects server TTS and device speech independently of personality.
 */

import * as Speech from 'expo-speech';
import { createAudioPlayer } from 'expo-audio';
import { requestCoachSpeechAudio } from './voiceCoachService';
import { stopAffirmationSpeech } from './affirmationSpeechService';
import {
  listServerTtsVoices,
  sanitizeServerTtsVoice,
  DEFAULT_SERVER_TTS_VOICE,
} from '../content/coachVoices';

let activePlayer = null;
let speaking = false;

export function isCoachSpeaking() {
  return speaking;
}

export async function stopCoachSpeech() {
  speaking = false;
  try {
    await Speech.stop();
  } catch {
    // ignore
  }
  try {
    activePlayer?.pause?.();
    activePlayer?.remove?.();
  } catch {
    // ignore
  }
  activePlayer = null;
  return { ok: true };
}

export async function listAvailableCoachVoices() {
  const server = listServerTtsVoices().map((v) => ({
    identifier: v.id,
    name: v.label,
    language: 'en',
    quality: 'Enhanced',
    provider: 'openai',
    description: v.description,
  }));

  let device = [];
  try {
    const voices = await Speech.getAvailableVoicesAsync();
    device = (voices || [])
      .filter(
        (v) => v && v.language && String(v.language).toLowerCase().startsWith('en')
      )
      .slice(0, 6)
      .map((v) => ({
        identifier: `device:${v.identifier}`,
        name: `${v.name || v.identifier} (on-device)`,
        language: v.language,
        quality: v.quality,
        provider: 'device',
        deviceVoiceId: v.identifier,
      }));
  } catch {
    device = [];
  }

  return [...server, ...device];
}

function resolveVoiceSelection(voiceId) {
  const raw = String(voiceId || '').trim();
  if (raw.startsWith('device:')) {
    return {
      serverVoice: DEFAULT_SERVER_TTS_VOICE,
      deviceVoice: raw.slice('device:'.length),
      preferDevice: true,
    };
  }
  if (raw) {
    return {
      serverVoice: sanitizeServerTtsVoice(raw),
      deviceVoice: null,
      preferDevice: false,
    };
  }
  return {
    serverVoice: DEFAULT_SERVER_TTS_VOICE,
    deviceVoice: null,
    preferDevice: false,
  };
}

function playBase64Audio(audioBase64, mimeType = 'audio/mpeg') {
  const uri = `data:${mimeType};base64,${audioBase64}`;
  activePlayer = createAudioPlayer(uri);
  activePlayer.play();
  return activePlayer;
}

/**
 * Speak coach text. Stops affirmation TTS first to avoid overlap.
 * Usage for server TTS is metered on the backend after success — not here.
 */
export async function speakCoachReply(
  text,
  {
    voiceId = null,
    sessionToken = null,
    rate = 0.94,
    onStart = null,
    onDone = null,
    onStopped = null,
    onError = null,
  } = {}
) {
  const trimmed = String(text || '').trim().slice(0, 500);
  if (!trimmed) {
    return { ok: false, error: 'Nothing to speak.' };
  }

  await stopAffirmationSpeech();
  await stopCoachSpeech();

  const selection = resolveVoiceSelection(voiceId);

  if (!selection.preferDevice && sessionToken) {
    const remote = await requestCoachSpeechAudio(trimmed, {
      sessionToken,
      voice: selection.serverVoice,
    });
    if (remote.ok && (remote.audioBase64 || remote.audioUrl)) {
      try {
        speaking = true;
        onStart?.();
        if (remote.audioBase64) {
          playBase64Audio(remote.audioBase64, remote.mimeType);
        } else {
          activePlayer = createAudioPlayer(remote.audioUrl);
          activePlayer.play();
        }
        const started = Date.now();
        const poll = setInterval(() => {
          try {
            if (!speaking) {
              clearInterval(poll);
              return;
            }
            const playing = activePlayer?.playing;
            if (playing === false && Date.now() - started > 400) {
              clearInterval(poll);
              speaking = false;
              onDone?.();
            }
          } catch {
            clearInterval(poll);
            speaking = false;
            onDone?.();
          }
        }, 250);
        return {
          ok: true,
          provider: 'openai',
          speechKind: 'server_tts',
          voice: remote.voice || selection.serverVoice,
        };
      } catch {
        // fall through to device speech
      }
    }
  }

  return new Promise((resolve) => {
    try {
      speaking = true;
      onStart?.();
      Speech.speak(trimmed, {
        rate,
        pitch: 1.0,
        voice: selection.deviceVoice || undefined,
        onDone: () => {
          speaking = false;
          onDone?.();
          resolve({
            ok: true,
            provider: 'device',
            speechKind: 'synthesized_on_device',
            voice: selection.deviceVoice || 'system',
            disclaimer:
              'Spoken with on-device text-to-speech — not a human therapist.',
          });
        },
        onStopped: () => {
          speaking = false;
          onStopped?.();
          resolve({ ok: true, stopped: true, provider: 'device' });
        },
        onError: (error) => {
          speaking = false;
          onError?.(error);
          resolve({
            ok: false,
            error: 'On-device speech is unavailable on this device.',
          });
        },
      });
    } catch (error) {
      speaking = false;
      resolve({
        ok: false,
        error: error?.message || 'Speech failed.',
      });
    }
  });
}

export async function teardownVoiceSpeech() {
  return stopCoachSpeech();
}

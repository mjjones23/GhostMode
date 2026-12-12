/**
 * On-device spoken affirmations via expo-speech.
 * Clearly synthesized — never presented as a human studio recording.
 * No paid external TTS providers.
 */

import * as Speech from 'expo-speech';
import { getTrackById } from '../content/musicCatalog';
import { AFFIRMATION_DISCLAIMER } from '../content/affirmations';
import { isMusicHubEnabled } from '../config/musicFlags';

let speakingId = null;

function music() {
  // Lazy require avoids circular import with musicPlayerService.
  return require('./musicPlayerService');
}

export function getAffirmationDisclaimer() {
  return AFFIRMATION_DISCLAIMER;
}

export function getAffirmationSpeechState() {
  return {
    speakingId,
    speechKind: 'synthesized_on_device',
    disclaimer: AFFIRMATION_DISCLAIMER,
  };
}

export async function stopAffirmationSpeech() {
  try {
    await Speech.stop();
  } catch {
    // ignore
  }
  speakingId = null;
  await music().restoreMusicAfterVoiceCoach();
  return { ok: true };
}

/**
 * Speak an affirmation script. Ducks music while speaking.
 */
export async function speakAffirmation(affirmationId, { rate = 0.92 } = {}) {
  if (!isMusicHubEnabled()) {
    return { ok: false, error: 'Music Hub is disabled.' };
  }
  const track = getTrackById(affirmationId);
  if (!track || track.playbackMode !== 'tts' || !track.text) {
    return { ok: false, error: 'Affirmation not found.' };
  }
  if (track.speechKind !== 'synthesized_on_device') {
    return { ok: false, error: 'Unsupported speech kind.' };
  }

  await stopAffirmationSpeech();
  await music().duckMusicForVoiceCoach({ mode: 'duck' });
  speakingId = affirmationId;

  return new Promise((resolve) => {
    try {
      Speech.speak(track.text, {
        rate,
        pitch: 1.0,
        onDone: async () => {
          speakingId = null;
          await music().restoreMusicAfterVoiceCoach();
          resolve({
            ok: true,
            affirmationId,
            speechKind: 'synthesized_on_device',
            disclaimer: AFFIRMATION_DISCLAIMER,
          });
        },
        onStopped: async () => {
          speakingId = null;
          await music().restoreMusicAfterVoiceCoach();
          resolve({ ok: true, stopped: true, affirmationId });
        },
        onError: async () => {
          speakingId = null;
          await music().restoreMusicAfterVoiceCoach();
          resolve({
            ok: false,
            error: 'On-device speech is unavailable on this device.',
          });
        },
      });
    } catch (error) {
      speakingId = null;
      music()
        .restoreMusicAfterVoiceCoach()
        .finally(() => {
          resolve({
            ok: false,
            error: error?.message || 'Speech failed.',
          });
        });
    }
  });
}

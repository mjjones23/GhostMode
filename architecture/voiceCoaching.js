/**
 * Voice coaching + personalities architecture (Batch 7).
 *
 * Expo SDK 58 docs:
 * - Audio: https://docs.expo.dev/versions/v58.0.0/sdk/audio/
 * - Speech: https://docs.expo.dev/versions/v58.0.0/sdk/speech/
 *
 * Implementation choice (after SDK / OpenAI compatibility review):
 * - Turn-based production path: mic → signed session → multipart STT
 *   (OpenAI whisper-1 via openai.audio.transcriptions.create) → /chat
 *   → TTS (openai.audio.speech.create, tts-1) → playback; device expo-speech fallback.
 * - Realtime / hands-free remain disabled until implemented + device QA.
 * - Never put OpenAI API keys in the mobile bundle.
 *
 * Feature flags default OFF (config/voiceFlags.js).
 *
 * Usage metering: durable backend/data/voice-usage.json (atomic write).
 * Client cannot increment billable STT/TTS counters. Multi-instance requires
 * a shared volume (VOICE_USAGE_DATA_DIR / QUOTA_DATA_DIR) before enforcement.
 */

import {
  VOICE_COACHING_ENABLED,
  COACH_PERSONALITIES_ENABLED,
  isVoiceCoachingEnabled,
  isCoachPersonalitiesEnabled,
} from '../config/voiceFlags';
import {
  COACH_PERSONALITIES,
  DEFAULT_COACH_PERSONALITY_ID,
} from '../content/coachPersonalities';

export const VOICE_COACHING_DESIGN = {
  screen: 'VoiceCoach',
  mode: 'turn_based_with_realtime_stub',
  controls: [
    'push-to-talk',
    'hands-free-optional',
    'mute/unmute',
    'stop speaking / interrupt',
    'end conversation',
    'switch to text',
    'transcript visibility',
    'voice selection (device voices)',
    'personality selection',
  ],
  privacy: [
    'Mic permission only when starting a session',
    'Clear disclosure before audio leaves the device',
    'No secret recording; stop on session end / logout',
    'No default raw audio retention',
    'Delete temporary clips after processing',
    'Never log transcript text',
    'Account-scoped prefs + usage counters',
    'Memory remains consent-based (never auto-on)',
  ],
  musicIntegration: [
    'duckMusicForVoiceCoach(pause) on session start',
    'stopAffirmationSpeech before coach speech',
    'restoreMusicAfterVoiceCoach on end / logout',
    'AppState inactive interrupts recording/speech',
  ],
  backend: [
    'POST /voice/session/start|end',
    'POST /voice/transcribe (stub without keys)',
    'POST /voice/speak (stub without keys)',
    'POST /voice/realtime/session (501 stub)',
    'POST /voice/usage/event + GET /voice/usage',
    'POST /chat accepts personalityId + channel=voice',
  ],
  batch8Prep: [
    'Local + server usage counters',
    'Configurable VOICE_* limit env vars',
    'VOICE_USAGE_ENFORCEMENT off by default',
  ],
  physicalDeviceNotes: [
    'Microphone + expo-speech require a physical iPhone for confidence',
    'Silent mode mutes expo-speech on iOS devices',
    'Background interruption / Bluetooth / call handling needs device QA',
    'Server STT/TTS not live until keys + deploy (out of Batch 7 scope)',
  ],
};

export function getVoiceCoachingFeatureStatus() {
  return {
    voiceFlagDefault: VOICE_COACHING_ENABLED,
    personalitiesFlagDefault: COACH_PERSONALITIES_ENABLED,
    voiceRuntime: isVoiceCoachingEnabled(),
    personalitiesRuntime: isCoachPersonalitiesEnabled(),
    defaultPersonality: DEFAULT_COACH_PERSONALITY_ID,
    personalityCount: COACH_PERSONALITIES.length,
    design: VOICE_COACHING_DESIGN,
  };
}

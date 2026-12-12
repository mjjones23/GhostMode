/**
 * Music & Voice architecture (Batch 2 + Batch 6).
 *
 * Expo SDK 58: use `expo-audio` for playback/recording.
 * Docs: https://docs.expo.dev/versions/v58.0.0/sdk/audio/
 *
 * Music Hub ships ORIGINAL synthetic ambient AAC (.m4a) loops/beds.
 * Spoken affirmations use on-device expo-speech (synthesized — clearly labeled).
 * Server Voice STT/TTS adapters stay inactive without keys.
 *
 * Background playback / lock-screen controls require a native EAS build with
 * expo-audio `enableBackgroundPlayback: true` (configured in app.config.js).
 * Expo Go may not fully support lock-screen media controls.
 * Music ducks/pauses during Voice Coach to avoid competing sessions.
 */

import {
  MUSIC_PLAYER_ENABLED,
  VOICE_COACH_ENABLED,
  isMusicHubEnabled,
  isVoiceCoachingEnabled,
} from '../config/featureFlags';
import { getVoiceCoachingFeatureStatus } from './voiceCoaching';
import {
  MUSIC_CATEGORIES,
  MUSIC_HUB_GROUPS,
  MUSIC_TRACKS,
  PENDING_AUDIO_ASSETS,
} from '../content/musicCatalog';

export const REQUIRED_NATIVE_MODULES = {
  audioPlayback: 'expo-audio',
  audioRecording: 'expo-audio',
};

export const AUDIO_ASSET_ROOT = {
  music: 'assets/audio/music',
  ambient: 'assets/audio/ambient',
  voicePrompts: 'assets/audio/voice-prompts',
};

export const MUSIC_CATALOG = MUSIC_TRACKS;

export const MUSIC_PLAYER_DESIGN = {
  screen: 'MusicHub',
  nowPlaying: 'NowPlaying',
  hubGroups: MUSIC_HUB_GROUPS.map((g) => g.id),
  categories: MUSIC_CATEGORIES.map((c) => c.id),
  controls: [
    'play/pause/resume',
    'next/previous',
    'seek',
    'repeat',
    'shuffle',
    'volume',
    'favorites',
    'recent',
    'sleep-timer',
    'fade-out',
    'mini-player',
  ],
  rules: [
    'Only original|licensed local sources',
    'Never auto-play without explicit user action',
    'Pause on SOS / Crisis Lock via pauseForSafety()',
    'Account-scoped favorites/history',
    'Pro-gated Motivation tracks only when PREMIUM_ENABLED',
    'Spoken affirmations listed in PENDING_AUDIO_ASSETS until licensed/original voice exists',
  ],
  pendingAssets: PENDING_AUDIO_ASSETS.map((a) => a.id),
  nativeBuildNotes: [
    'enableBackgroundPlayback requires EAS/dev client rebuild',
    'Lock-screen controls need interruptionMode doNotMix + native build',
    'Not verified on physical iPhone in Batch 6 automated tests',
  ],
};

export const VOICE_PIPELINE_DESIGN = {
  screen: 'VoiceCoach',
  steps: [
    'Request mic permission only when starting a session',
    'Record with useAudioRecorder (push-to-talk)',
    'POST /voice/transcribe (server key; stubbed without activation)',
    'Existing /chat coach pipeline + personality overlay',
    'POST /voice/speak when configured, else expo-speech on-device',
    'Realtime credential mint stubbed at POST /voice/realtime/session',
  ],
  crisisHandling: [
    'detectCrisis on transcript',
    'Skip coaching TTS on crisis',
    'Show 988 safety copy',
  ],
  seeAlso: 'architecture/voiceCoaching.js',
};

export function getMediaFeatureStatus() {
  return {
    musicEnabled: isMusicHubEnabled(),
    musicFlagDefault: MUSIC_PLAYER_ENABLED,
    voiceEnabled: isVoiceCoachingEnabled(),
    voiceFlagDefault: VOICE_COACH_ENABLED,
    voiceCoaching: getVoiceCoachingFeatureStatus(),
    catalogCount: MUSIC_CATALOG.length,
    categories: MUSIC_CATEGORIES.length,
    hubGroups: MUSIC_HUB_GROUPS.length,
    pendingAssets: PENDING_AUDIO_ASSETS.length,
    modules: {
      ...REQUIRED_NATIVE_MODULES,
      speech: 'expo-speech',
    },
    originalAudioOnly: MUSIC_CATALOG.every(
      (track) => track.license === 'original' || track.license === 'licensed'
    ),
  };
}

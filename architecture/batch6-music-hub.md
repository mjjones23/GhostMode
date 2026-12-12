# Batch 6 — Music, Motivation, and Relaxation Hub

## Feature flag

- `MUSIC_HUB_ENABLED = false` in `config/musicFlags.js` (default)
- Runtime gate: `isMusicHubEnabled()`
- Dev-only overrides: `EXPO_PUBLIC_MUSIC_HUB_DEV=1` or `globalThis.__GHOSTMODE_MUSIC_HUB_DEV_OVERRIDE__ = true`
- Tests: `__setMusicFlagOverridesForTests({ MUSIC_HUB_ENABLED: true })`
- Cloud / premium / AI quota / AI daily plan flags remain **false**

## Audio library

- Expo SDK 58 `expo-audio` (`createAudioPlayer`, `setAudioModeAsync`)
- `app.config.js` sets `enableBackgroundPlayback: true` for the next **EAS / development client** build
- Expo Go may not expose full background + lock-screen controls

## Content

- Playable instrumentals/ambience: original synthetic AAC (`.m4a`) under `assets/audio/ambient/`
  - Relaxation: seamless ~60–90s loops for continuous 10–30 minute sessions
  - Motivation/music: ~3–3.5 minute beds (may loop)
- Spoken affirmations: on-device `expo-speech` (synthesized — clearly labeled)
- Manifest: `content/audioAssetManifest.js` + `assets/audio/ambient/generated-meta.json`
- Pending optional upgrades (not misrepresented as finished studio content):
  - Studio voice affirmation recordings
  - Field-recorded nature libraries

## Privacy

- Favorites / recent / volume / shuffle / repeat scoped via `@ghostmode/a/{scope}/music_preferences`
- Listening history never uploaded (`uploadListeningHistoryConsent` defaults false)
- Player tears down on logout

## Recovery integration

- Optional `AudioRecommendCard` on Home plan, Mood, Journal, and Coach welcome state
- Cards navigate to Music Hub — never auto-play

## Manual iPhone testing still required

1. Background playback after EAS build
2. Lock-screen / Control Center controls
3. Phone call interruption resume behavior
4. Bluetooth / headphone disconnect
5. Sleep timer + fade-out on device
6. Account A favorites invisible to account B

/**
 * Shared Music Hub player (expo-audio).
 * - Only plays catalog tracks with license original|licensed and a local source
 * - Never auto-starts without an explicit play* call
 * - Single session; cleaned up on stop
 *
 * Background playback / lock-screen controls require a native build with
 * expo-audio enableBackgroundPlayback (see architecture/batch6-music-hub.md).
 * Not verified on physical devices in this Batch.
 */

import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { getTrackById, getPlayableTracks } from '../content/musicCatalog';
import { isMusicHubEnabled } from '../config/musicFlags';
import {
  clampVolume,
  getMusicPreferences,
  recordRecentlyPlayed,
  updateMusicPreferences,
} from '../utils/musicPreferences';
import {
  computeFadeVolumeMultiplier,
  remainingSleepMs,
  sleepTimerEndsAt,
} from '../utils/sleepTimer';

let player = null;
let currentTrackId = null;
let queue = [];
let queueIndex = 0;
let shuffle = false;
let repeatMode = 'off';
let volume = 0.85;
let userVolume = 0.85;
let sleepEndsAt = null;
let fadeOutEnabled = true;
let sleepCheckTimer = null;
let fadeTickTimer = null;
let progressTimer = null;
let audioModeReady = false;
let lastError = null;
let ducked = false;
let volumeBeforeDuck = 0.85;
let duckMode = null; // 'duck' | 'pause' | null
let pausedForVoice = false;

const listeners = new Set();

function emit() {
  const snapshot = buildStatus();
  listeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch {
      // listener errors must not break playback
    }
  });
}

function buildStatus() {
  let currentTime = 0;
  let duration = 0;
  let playing = false;
  try {
    if (player) {
      currentTime = Number(player.currentTime) || 0;
      duration = Number(player.duration) || 0;
      playing = Boolean(player.playing);
    }
  } catch {
    // ignore
  }
  return {
    trackId: currentTrackId,
    playing,
    currentTime,
    duration,
    volume: userVolume,
    effectiveVolume: volume,
    shuffle,
    repeatMode,
    sleepEndsAt,
    fadeOutEnabled,
    queue: [...queue],
    queueIndex,
    error: lastError,
    hasPlayer: Boolean(player),
    hubEnabled: isMusicHubEnabled(),
    ducked,
    duckMode,
  };
}

export function subscribeMusicPlayer(listener) {
  listeners.add(listener);
  try {
    listener(buildStatus());
  } catch {
    // ignore
  }
  return () => listeners.delete(listener);
}

export function getMusicPlayerState() {
  return buildStatus();
}

async function ensureAudioMode() {
  if (audioModeReady) return;
  await setAudioModeAsync({
    playsInSilentMode: true,
    // Background requires native config plugin; safe to request at runtime.
    shouldPlayInBackground: true,
    interruptionMode: 'doNotMix',
  });
  audioModeReady = true;
}

function assertAuthorized(track) {
  if (!isMusicHubEnabled()) {
    return { ok: false, error: 'Music Hub is disabled.' };
  }
  if (!track) return { ok: false, error: 'Track not found.' };
  if (track.license !== 'original' && track.license !== 'licensed') {
    return { ok: false, error: 'Track is not authorized for playback.' };
  }
  if (track.source == null) {
    return { ok: false, error: 'Audio asset is missing.' };
  }
  if (track.remoteUrl || track.youtubeUrl || track.spotifyUrl) {
    return { ok: false, error: 'Streaming URLs are not allowed.' };
  }
  return { ok: true };
}

function clearSleepTimers() {
  if (sleepCheckTimer) {
    clearInterval(sleepCheckTimer);
    sleepCheckTimer = null;
  }
  if (fadeTickTimer) {
    clearInterval(fadeTickTimer);
    fadeTickTimer = null;
  }
}

function clearProgressTimer() {
  if (progressTimer) {
    clearInterval(progressTimer);
    progressTimer = null;
  }
}

function applyVolume(next) {
  volume = clampVolume(next);
  if (player) {
    try {
      player.volume = volume;
    } catch {
      // ignore
    }
  }
}

function startProgressPolling() {
  clearProgressTimer();
  progressTimer = setInterval(() => {
    emit();
    maybeAdvanceOnEnded();
  }, 500);
}

function maybeAdvanceOnEnded() {
  if (!player || !currentTrackId) return;
  try {
    const duration = Number(player.duration) || 0;
    const currentTime = Number(player.currentTime) || 0;
    const playing = Boolean(player.playing);
    if (duration > 0 && !playing && currentTime >= duration - 0.35) {
      // Track finished
      if (repeatMode === 'one') {
        seekTo(0).then(() => resumePlayback());
        return;
      }
      playNext({ fromEnded: true });
    }
  } catch {
    // ignore
  }
}

async function hydratePrefs() {
  try {
    const prefs = await getMusicPreferences();
    shuffle = Boolean(prefs.shuffle);
    repeatMode = prefs.repeatMode || 'off';
    userVolume = clampVolume(prefs.volume);
    fadeOutEnabled = prefs.fadeOutEnabled !== false;
    applyVolume(userVolume);
  } catch {
    // prefs are optional
  }
}

function releasePlayer() {
  clearProgressTimer();
  if (player) {
    try {
      player.pause();
    } catch {
      // ignore
    }
    try {
      if (typeof player.remove === 'function') player.remove();
      else if (typeof player.release === 'function') player.release();
    } catch {
      // ignore cleanup errors
    }
  }
  player = null;
}

/**
 * Play a track, optionally replacing the queue.
 * Explicit user action required — never call from passive recommendation UI.
 */
export async function playTrack(
  trackId,
  { loop, queue: nextQueue, startIndex } = {}
) {
  lastError = null;
  const track = getTrackById(trackId);

  // Spoken affirmations are TTS — not file playback.
  if (track?.playbackMode === 'tts') {
    try {
      const speech = require('./affirmationSpeechService');
      return speech.speakAffirmation(trackId);
    } catch (error) {
      lastError = error?.message || 'Affirmation speech unavailable.';
      emit();
      return { ok: false, error: lastError };
    }
  }

  const allowed = assertAuthorized(track);
  if (!allowed.ok) {
    lastError = allowed.error;
    emit();
    return allowed;
  }

  await ensureAudioMode();
  await hydratePrefs();

  if (Array.isArray(nextQueue) && nextQueue.length) {
    queue = nextQueue.map(String);
    queueIndex = Math.max(
      0,
      queue.indexOf(String(trackId)) >= 0
        ? queue.indexOf(String(trackId))
        : Number(startIndex) || 0
    );
  } else if (!queue.length) {
    queue = [String(trackId)];
    queueIndex = 0;
  } else {
    const idx = queue.indexOf(String(trackId));
    if (idx >= 0) queueIndex = idx;
    else {
      queue = [...queue, String(trackId)];
      queueIndex = queue.length - 1;
    }
  }

  if (player && currentTrackId === trackId) {
    player.play();
    startProgressPolling();
    emit();
    return { ok: true, trackId, resumed: true };
  }

  releasePlayer();
  try {
    player = createAudioPlayer(track.source, { updateInterval: 500 });
    // Seamless ambient loops stay looping; "repeat one" forces loop even for music.
    const preferLoop = track.loop !== false;
    player.loop =
      typeof loop === 'boolean'
        ? loop
        : repeatMode === 'one' || (preferLoop && repeatMode !== 'off');
    if (preferLoop && repeatMode === 'off') {
      // Continuous relaxation: keep seamless loop on unless user chose no-repeat.
      player.loop = true;
    }
    applyVolume(userVolume);
    currentTrackId = trackId;
    ducked = false;
    duckMode = null;
    pausedForVoice = false;
    player.play();
    startProgressPolling();
    try {
      await recordRecentlyPlayed(trackId);
    } catch {
      // history must never block playback
    }
    emit();
    return { ok: true, trackId, resumed: false, loop: Boolean(player.loop) };
  } catch (error) {
    releasePlayer();
    currentTrackId = null;
    lastError = error?.message || 'Playback failed.';
    emit();
    return { ok: false, error: lastError };
  }
}

export async function playCategoryPlaylist(categoryId, startTrackId = null) {
  const tracks = getPlayableTracks().filter((t) => t.categoryId === categoryId);
  if (!tracks.length) {
    return { ok: false, error: 'No playable tracks in this playlist.' };
  }
  const ids = tracks.map((t) => t.id);
  const start = startTrackId && ids.includes(startTrackId) ? startTrackId : ids[0];
  return playTrack(start, { queue: ids });
}

export async function pausePlayback() {
  if (!player) return { ok: true, paused: false };
  player.pause();
  emit();
  return { ok: true, paused: true };
}

export async function resumePlayback() {
  if (!isMusicHubEnabled()) {
    return { ok: false, error: 'Music Hub is disabled.' };
  }
  if (!player) return { ok: false, error: 'Nothing to resume.' };
  player.play();
  startProgressPolling();
  emit();
  return { ok: true };
}

export async function stopPlayback() {
  clearSleepTimers();
  sleepEndsAt = null;
  releasePlayer();
  currentTrackId = null;
  lastError = null;
  emit();
  return { ok: true };
}

/** Full cleanup for logout / account switch. */
export async function teardownMusicPlayer() {
  await stopPlayback();
  queue = [];
  queueIndex = 0;
  audioModeReady = false;
  emit();
  return { ok: true };
}

export async function playNext({ fromEnded = false } = {}) {
  if (!queue.length) {
    const all = getPlayableTracks().map((t) => t.id);
    if (!all.length) return { ok: false, error: 'Empty queue.' };
    queue = all;
    queueIndex = 0;
  }

  if (shuffle) {
    const remaining = queue.filter((_, i) => i !== queueIndex);
    const pick =
      remaining[Math.floor(Math.random() * Math.max(1, remaining.length))] ||
      queue[queueIndex];
    return playTrack(pick, { queue });
  }

  let nextIndex = queueIndex + 1;
  if (nextIndex >= queue.length) {
    if (repeatMode === 'all' || (!fromEnded && repeatMode !== 'off')) {
      nextIndex = 0;
    } else if (fromEnded && repeatMode === 'off') {
      await pausePlayback();
      return { ok: true, ended: true };
    } else {
      nextIndex = 0;
    }
  }
  queueIndex = nextIndex;
  return playTrack(queue[queueIndex], { queue });
}

export async function playPrevious() {
  if (!queue.length || !player) {
    return { ok: false, error: 'Nothing in queue.' };
  }
  try {
    if ((Number(player.currentTime) || 0) > 3) {
      await seekTo(0);
      return { ok: true, restarted: true };
    }
  } catch {
    // fall through
  }
  queueIndex = queueIndex <= 0 ? queue.length - 1 : queueIndex - 1;
  return playTrack(queue[queueIndex], { queue });
}

export async function seekTo(seconds) {
  if (!player) return { ok: false, error: 'Nothing to seek.' };
  const target = Math.max(0, Number(seconds) || 0);
  try {
    if (typeof player.seekTo === 'function') {
      await player.seekTo(target);
    } else if ('currentTime' in player) {
      player.currentTime = target;
    } else {
      return { ok: false, error: 'Seeking is not supported on this build.' };
    }
    emit();
    return { ok: true, seconds: target };
  } catch (error) {
    return { ok: false, error: error?.message || 'Seek failed.' };
  }
}

export async function setVolume(nextVolume) {
  userVolume = clampVolume(nextVolume);
  applyVolume(userVolume);
  try {
    await updateMusicPreferences({ volume: userVolume });
  } catch {
    // ignore
  }
  emit();
  return { ok: true, volume: userVolume };
}

export async function setShuffle(enabled) {
  shuffle = Boolean(enabled);
  try {
    await updateMusicPreferences({ shuffle });
  } catch {
    // ignore
  }
  emit();
  return { ok: true, shuffle };
}

export async function setRepeatMode(mode) {
  repeatMode = ['off', 'one', 'all'].includes(mode) ? mode : 'off';
  if (player) {
    player.loop = repeatMode === 'one';
  }
  try {
    await updateMusicPreferences({ repeatMode });
  } catch {
    // ignore
  }
  emit();
  return { ok: true, repeatMode };
}

export async function setSleepTimer(minutes, { fadeOut = true } = {}) {
  clearSleepTimers();
  fadeOutEnabled = fadeOut !== false;
  sleepEndsAt = sleepTimerEndsAt(minutes);
  if (!sleepEndsAt) {
    applyVolume(userVolume);
    emit();
    return { ok: true, cleared: true };
  }

  try {
    await updateMusicPreferences({
      sleepTimerMinutes: minutes,
      fadeOutEnabled,
    });
  } catch {
    // ignore
  }

  sleepCheckTimer = setInterval(async () => {
    const remaining = remainingSleepMs(sleepEndsAt);
    if (remaining == null) return;
    if (remaining <= 0) {
      clearSleepTimers();
      sleepEndsAt = null;
      await pausePlayback();
      applyVolume(userVolume);
      emit();
      return;
    }
    const multiplier = computeFadeVolumeMultiplier(
      remaining,
      30000,
      fadeOutEnabled
    );
    applyVolume(userVolume * multiplier);
    emit();
  }, 1000);

  emit();
  return { ok: true, sleepEndsAt };
}

export async function clearSleepTimer() {
  return setSleepTimer(null);
}

/** Crisis / SOS should call this. */
export async function pauseForSafety() {
  return pausePlayback();
}

/**
 * Lower or pause music during Voice Coach / TTS so sessions do not compete.
 * @param {{ mode?: 'duck' | 'pause', duckLevel?: number }} options
 */
export async function duckMusicForVoiceCoach({
  mode = 'duck',
  duckLevel = 0.18,
} = {}) {
  if (!player || !currentTrackId) {
    return { ok: true, skipped: true };
  }
  if (!ducked) {
    volumeBeforeDuck = userVolume;
  }
  ducked = true;
  duckMode = mode === 'pause' ? 'pause' : 'duck';
  if (duckMode === 'pause') {
    if (player.playing) {
      player.pause();
      pausedForVoice = true;
    }
  } else {
    applyVolume(Math.min(userVolume, duckLevel));
  }
  emit();
  return { ok: true, duckMode };
}

/** Restore music after Voice Coach / TTS finishes. */
export async function restoreMusicAfterVoiceCoach() {
  if (!ducked) return { ok: true, skipped: true };
  ducked = false;
  const wasPause = duckMode === 'pause';
  duckMode = null;
  applyVolume(volumeBeforeDuck || userVolume);
  if (wasPause && pausedForVoice && player) {
    try {
      player.play();
    } catch {
      // ignore
    }
  }
  pausedForVoice = false;
  emit();
  return { ok: true };
}

/** Test helper — reset module state without native audio. */
export function __resetMusicPlayerForTests() {
  clearSleepTimers();
  clearProgressTimer();
  player = null;
  currentTrackId = null;
  queue = [];
  queueIndex = 0;
  shuffle = false;
  repeatMode = 'off';
  volume = 0.85;
  userVolume = 0.85;
  sleepEndsAt = null;
  fadeOutEnabled = true;
  audioModeReady = false;
  lastError = null;
  ducked = false;
  volumeBeforeDuck = 0.85;
  duckMode = null;
  pausedForVoice = false;
  listeners.clear();
}

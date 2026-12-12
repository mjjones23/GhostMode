/**
 * Account-scoped Music Hub preferences (favorites, recent, player prefs).
 * Never uploads listening history — local device only.
 */

import {
  loadMusicPreferences,
  saveMusicPreferences,
} from './storage';

const DEFAULT_PREFS = {
  favorites: [],
  recentlyPlayed: [],
  volume: 0.85,
  repeatMode: 'off', // off | one | all
  shuffle: false,
  sleepTimerMinutes: null,
  fadeOutEnabled: true,
  /** Explicit consent required before any future cloud upload of history. */
  uploadListeningHistoryConsent: false,
};

const MAX_RECENT = 30;

function normalizePrefs(raw) {
  const base = raw && typeof raw === 'object' ? raw : {};
  return {
    ...DEFAULT_PREFS,
    ...base,
    favorites: Array.isArray(base.favorites)
      ? base.favorites.map(String).filter(Boolean)
      : [],
    recentlyPlayed: Array.isArray(base.recentlyPlayed)
      ? base.recentlyPlayed
          .filter((e) => e && e.trackId)
          .map((e) => ({
            trackId: String(e.trackId),
            playedAt: e.playedAt || null,
          }))
      : [],
    volume: clampVolume(base.volume),
    repeatMode: ['off', 'one', 'all'].includes(base.repeatMode)
      ? base.repeatMode
      : 'off',
    shuffle: Boolean(base.shuffle),
    sleepTimerMinutes: normalizeSleepMinutes(base.sleepTimerMinutes),
    fadeOutEnabled: base.fadeOutEnabled !== false,
    uploadListeningHistoryConsent: Boolean(base.uploadListeningHistoryConsent),
  };
}

export function clampVolume(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_PREFS.volume;
  return Math.max(0, Math.min(1, n));
}

export const SLEEP_TIMER_OPTIONS = [5, 10, 15, 30, 45, 60];

export function normalizeSleepMinutes(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return SLEEP_TIMER_OPTIONS.includes(n) ? n : null;
}

export async function getMusicPreferences() {
  const raw = await loadMusicPreferences();
  return normalizePrefs(raw);
}

export async function updateMusicPreferences(patch = {}) {
  const current = await getMusicPreferences();
  const next = normalizePrefs({ ...current, ...patch });
  await saveMusicPreferences(next);
  return next;
}

export async function toggleFavoriteTrack(trackId) {
  const id = String(trackId || '');
  if (!id) return getMusicPreferences();
  const prefs = await getMusicPreferences();
  const has = prefs.favorites.includes(id);
  const favorites = has
    ? prefs.favorites.filter((f) => f !== id)
    : [id, ...prefs.favorites];
  return updateMusicPreferences({ favorites });
}

export async function isFavoriteTrack(trackId) {
  const prefs = await getMusicPreferences();
  return prefs.favorites.includes(String(trackId || ''));
}

export async function recordRecentlyPlayed(trackId) {
  const id = String(trackId || '');
  if (!id) return getMusicPreferences();
  const prefs = await getMusicPreferences();
  const entry = { trackId: id, playedAt: new Date().toISOString() };
  const recentlyPlayed = [
    entry,
    ...prefs.recentlyPlayed.filter((e) => e.trackId !== id),
  ].slice(0, MAX_RECENT);
  return updateMusicPreferences({ recentlyPlayed });
}

export async function clearListeningHistory() {
  return updateMusicPreferences({ recentlyPlayed: [] });
}

export function __normalizeMusicPreferencesForTests(raw) {
  return normalizePrefs(raw);
}

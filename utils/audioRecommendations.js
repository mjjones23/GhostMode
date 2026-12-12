/**
 * Optional audio recommendations for recovery surfaces.
 * Never starts playback — callers navigate or show a Listen affordance only.
 */

import {
  getTrackById,
  MUSIC_TRACKS,
  getPlayableTracks,
} from '../content/musicCatalog';
import { normalizeMoodId } from '../content/dailyCheckInContent';
import { isMusicHubEnabled } from '../config/musicFlags';

const MOOD_TO_TAGS = {
  hurting: ['sleep', 'relax', 'rain'],
  anxious: ['meditation', 'ocean', 'rain'],
  'missing them': ['piano', 'ambient', 'ocean'],
  missing_them: ['piano', 'ambient', 'ocean'],
  angry: ['workout', 'focus', 'forest'],
  healing: ['uplift', 'growth', 'ambient'],
  hopeful: ['uplift', 'confidence', 'growth'],
  okay: ['focus', 'ambient'],
  better: ['uplift', 'motivation'],
  strong: ['confidence', 'workout', 'growth'],
  struggling: ['rain', 'sleep', 'meditation'],
};

const ACTIVITY_TO_TAGS = {
  breathe: ['meditation', 'relax'],
  journal: ['focus', 'piano', 'ambient'],
  move: ['workout', 'motivation'],
  ground: ['forest', 'ocean', 'rain'],
  sleep: ['sleep', 'rain', 'ocean'],
  hobby: ['uplift', 'ambient'],
  mindfulness: ['meditation', 'ambient'],
  urge: ['rain', 'meditation', 'focus'],
};

function scoreTrack(track, tags = []) {
  const trackTags = Array.isArray(track.tags) ? track.tags : [];
  let score = 0;
  tags.forEach((tag) => {
    if (trackTags.includes(tag) || track.categoryId === tag) score += 2;
  });
  return score;
}

export function recommendTracksForMood(moodId, { limit = 3 } = {}) {
  if (!isMusicHubEnabled()) return [];
  const mood = normalizeMoodId(moodId) || String(moodId || '');
  const tags = MOOD_TO_TAGS[mood] || ['relax', 'ambient'];
  return rankByTags(tags, limit);
}

export function recommendTracksForPlanActivity(activity, { limit = 2 } = {}) {
  if (!isMusicHubEnabled()) return [];
  const category = String(activity?.category || activity?.id || '').toLowerCase();
  const title = String(activity?.title || '').toLowerCase();
  let tags = ['relax'];
  Object.keys(ACTIVITY_TO_TAGS).forEach((key) => {
    if (category.includes(key) || title.includes(key)) {
      tags = ACTIVITY_TO_TAGS[key];
    }
  });
  return rankByTags(tags, limit);
}

export function recommendTracksForCoachIntent(intent, { limit = 2 } = {}) {
  if (!isMusicHubEnabled()) return [];
  const text = String(intent || '').toLowerCase();
  if (text.includes('sleep') || text.includes('night')) {
    return rankByTags(['sleep', 'rain', 'ocean'], limit);
  }
  if (text.includes('focus') || text.includes('journal')) {
    return rankByTags(['focus', 'piano'], limit);
  }
  if (text.includes('workout') || text.includes('energy')) {
    return rankByTags(['workout', 'motivation'], limit);
  }
  if (text.includes('anxious') || text.includes('calm')) {
    return rankByTags(['meditation', 'ocean', 'rain'], limit);
  }
  return rankByTags(['ambient', 'relax'], limit);
}

function rankByTags(tags, limit) {
  return getPlayableTracks()
    .map((track) => ({ track, score: scoreTrack(track, tags) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((row) => row.track);
}

export function getRecommendationCard(tracks) {
  const list = (Array.isArray(tracks) ? tracks : [])
    .map((t) => (typeof t === 'string' ? getTrackById(t) : t))
    .filter(Boolean);
  if (!list.length) return null;
  return {
    title: 'Optional sound',
    subtitle: 'Tap to open Music Hub — nothing plays automatically.',
    tracks: list.map((t) => ({
      id: t.id,
      title: t.title,
      categoryId: t.categoryId,
    })),
  };
}

/** Safe catalog snapshot for tests / debugging. */
export function __recommendationCatalogSize() {
  return MUSIC_TRACKS.length;
}

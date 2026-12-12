/**
 * Structured recovery challenges (30 / 60 / 90 days).
 * Compassionate — never deletes prior accomplishments on restart.
 */

import { daysBetween, toDateKey } from './dateMath';
import {
  loadAchievementsState,
  saveAchievementsState,
} from './storage';

export const RECOVERY_CHALLENGES = [
  {
    id: 'challenge_30',
    days: 30,
    title: '30-Day Steady',
    subtitle: 'One month of choosing yourself',
    focus: 'Stabilize routines and stay in no-contact.',
  },
  {
    id: 'challenge_60',
    days: 60,
    title: '60-Day Rebuild',
    subtitle: 'Two months of forward motion',
    focus: 'Rebuild confidence and healthier habits.',
  },
  {
    id: 'challenge_90',
    days: 90,
    title: '90-Day Foundation',
    subtitle: 'A season of recovery',
    focus: 'Lock in growth beyond the hardest weeks.',
  },
];

function normalizeChallenges(state) {
  const base = state && typeof state === 'object' ? state : {};
  const challenges =
    base.challenges && typeof base.challenges === 'object' ? base.challenges : {};
  return { ...base, challenges };
}

export function getChallengeMeta(challengeId) {
  return RECOVERY_CHALLENGES.find((c) => c.id === challengeId) || null;
}

export async function getActiveRecoveryChallenges(todayKey = toDateKey()) {
  const state = normalizeChallenges(await loadAchievementsState());
  return Object.values(state.challenges)
    .filter((c) => c && c.status === 'active')
    .map((c) => enrichChallenge(c, todayKey));
}

function enrichChallenge(challenge, todayKey) {
  const meta = getChallengeMeta(challenge.id) || {};
  const startKey = challenge.startedOn;
  const dayNumber =
    startKey && todayKey ? Math.max(1, daysBetween(startKey, todayKey) + 1) : 1;
  const target = Number(challenge.targetDays || meta.days || 30);
  const progressDays = Math.min(dayNumber, target);
  const complete = dayNumber >= target;
  return {
    ...meta,
    ...challenge,
    dayNumber: progressDays,
    targetDays: target,
    percent: Math.min(100, Math.round((progressDays / target) * 100)),
    complete,
  };
}

/** Start a challenge. Duplicate active challenge of same id is ignored. */
export async function startRecoveryChallenge(challengeId, todayKey = toDateKey()) {
  const meta = getChallengeMeta(challengeId);
  if (!meta) return { ok: false, error: 'Unknown challenge.' };

  const state = normalizeChallenges(await loadAchievementsState());
  const existing = state.challenges[challengeId];
  if (existing?.status === 'active') {
    return { ok: true, alreadyActive: true, challenge: enrichChallenge(existing, todayKey) };
  }

  const entry = {
    id: challengeId,
    status: 'active',
    startedOn: todayKey,
    targetDays: meta.days,
    completedOn: null,
    history: Array.isArray(existing?.history) ? existing.history : [],
  };
  state.challenges[challengeId] = entry;
  await saveAchievementsState(state);
  return { ok: true, challenge: enrichChallenge(entry, todayKey) };
}

/**
 * Compassionate restart: archives the previous run into history, starts fresh.
 * Never deletes unlocks or past streak achievements.
 */
export async function restartRecoveryChallenge(challengeId, todayKey = toDateKey()) {
  const meta = getChallengeMeta(challengeId);
  if (!meta) return { ok: false, error: 'Unknown challenge.' };

  const state = normalizeChallenges(await loadAchievementsState());
  const existing = state.challenges[challengeId];
  const history = Array.isArray(existing?.history) ? [...existing.history] : [];
  if (existing?.startedOn) {
    history.push({
      startedOn: existing.startedOn,
      endedOn: todayKey,
      status: existing.status || 'restarted',
      dayReached: existing.dayNumber || null,
    });
  }

  const entry = {
    id: challengeId,
    status: 'active',
    startedOn: todayKey,
    targetDays: meta.days,
    completedOn: null,
    history,
  };
  state.challenges[challengeId] = entry;
  await saveAchievementsState(state);
  return { ok: true, challenge: enrichChallenge(entry, todayKey), preservedHistory: true };
}

/** Mark completed challenges when streak/challenge day target is met. */
export async function evaluateRecoveryChallenges(todayKey = toDateKey()) {
  const state = normalizeChallenges(await loadAchievementsState());
  let changed = false;
  const newlyCompleted = [];

  Object.keys(state.challenges).forEach((id) => {
    const entry = state.challenges[id];
    if (!entry || entry.status !== 'active') return;
    const enriched = enrichChallenge(entry, todayKey);
    if (enriched.complete) {
      state.challenges[id] = {
        ...entry,
        status: 'completed',
        completedOn: todayKey,
      };
      newlyCompleted.push(id);
      changed = true;
    }
  });

  if (changed) await saveAchievementsState(state);
  return { ok: true, newlyCompleted, changed };
}

/** Full challenge list for Achievements UI (available / active / completed). */
export async function listRecoveryChallengeViews(todayKey = toDateKey()) {
  await evaluateRecoveryChallenges(todayKey);
  const state = normalizeChallenges(await loadAchievementsState());
  return RECOVERY_CHALLENGES.map((meta) => {
    const entry = state.challenges[meta.id];
    if (!entry) {
      return {
        ...meta,
        status: 'available',
        dayNumber: 0,
        targetDays: meta.days,
        percent: 0,
        complete: false,
        history: [],
      };
    }
    return enrichChallenge(entry, todayKey);
  });
}

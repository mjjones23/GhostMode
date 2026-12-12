/**
 * Sleep timer + optional gradual fade-out helpers (pure logic for tests).
 */

import { SLEEP_TIMER_OPTIONS, normalizeSleepMinutes } from './musicPreferences';

export { SLEEP_TIMER_OPTIONS, normalizeSleepMinutes };

/**
 * Compute volume multiplier during a fade window.
 * @param {number} remainingMs milliseconds until timer fires
 * @param {number} fadeWindowMs length of fade (e.g. 30000)
 * @param {boolean} fadeEnabled
 */
export function computeFadeVolumeMultiplier(
  remainingMs,
  fadeWindowMs = 30000,
  fadeEnabled = true
) {
  if (!fadeEnabled) return 1;
  const remaining = Math.max(0, Number(remainingMs) || 0);
  const window = Math.max(1, Number(fadeWindowMs) || 30000);
  if (remaining >= window) return 1;
  return Math.max(0, Math.min(1, remaining / window));
}

export function sleepTimerEndsAt(minutes, nowMs = Date.now()) {
  const mins = normalizeSleepMinutes(minutes);
  if (!mins) return null;
  return nowMs + mins * 60 * 1000;
}

export function remainingSleepMs(endsAtMs, nowMs = Date.now()) {
  if (!endsAtMs) return null;
  return Math.max(0, endsAtMs - nowMs);
}

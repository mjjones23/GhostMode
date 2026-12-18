/**
 * Music Hub feature flags (Batch 6).
 * Keep the hub OFF by default until native audio UX is reviewed on device.
 *
 * Development-only override (never production):
 *   globalThis.__GHOSTMODE_MUSIC_HUB_DEV_OVERRIDE__ = true
 * Tests: __setMusicFlagOverridesForTests({ MUSIC_HUB_ENABLED: true })
 */

import { isPublicFlagEnabled, isStagingAppEnv } from './publicEnv';

/** Master switch for Music Hub UI + playback. */
export const MUSIC_HUB_ENABLED = false;

/**
 * @deprecated Use isMusicHubEnabled(). Kept for Batch 2 call sites.
 * Always mirrors the production constant (false) — runtime gate uses isMusicHubEnabled().
 */
export const MUSIC_PLAYER_ENABLED = MUSIC_HUB_ENABLED;

/** @type {null | { MUSIC_HUB_ENABLED?: boolean }} */
let testOverrides = null;

export function __setMusicFlagOverridesForTests(overrides) {
  testOverrides = overrides ? { ...overrides } : null;
}

export function __clearMusicFlagOverridesForTests() {
  testOverrides = null;
}

function readDevOverride() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.__GHOSTMODE_MUSIC_HUB_DEV_OVERRIDE__ === true) {
      return true;
    }
  } catch {
    // ignore
  }
  try {
    if (
      typeof process !== 'undefined' &&
      process.env &&
      process.env.EXPO_PUBLIC_MUSIC_HUB_DEV === '1'
    ) {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function isMusicHubEnabled() {
  if (testOverrides && typeof testOverrides.MUSIC_HUB_ENABLED === 'boolean') {
    return testOverrides.MUSIC_HUB_ENABLED;
  }
  if (MUSIC_HUB_ENABLED) return true;
  if (
    isStagingAppEnv() &&
    isPublicFlagEnabled(process.env.EXPO_PUBLIC_MUSIC_HUB_ENABLED)
  ) {
    return true;
  }
  // Development-only testing override — never flips production defaults.
  if (typeof __DEV__ !== 'undefined' && __DEV__ && readDevOverride()) {
    return true;
  }
  if (typeof __DEV__ === 'undefined' && readDevOverride()) {
    // Node test / tooling without RN __DEV__
    return true;
  }
  return false;
}

export function getMusicRuntimeFlags() {
  return {
    MUSIC_HUB_ENABLED: isMusicHubEnabled(),
    productionDefault: MUSIC_HUB_ENABLED === false,
  };
}

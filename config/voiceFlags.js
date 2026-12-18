/**
 * Voice coaching + personality feature flags (Batch 7).
 * Defaults OFF — do not flip for App Store / Railway without explicit approval.
 *
 * Dev overrides (never production defaults):
 *   EXPO_PUBLIC_VOICE_COACHING_DEV=1
 *   EXPO_PUBLIC_COACH_PERSONALITIES_DEV=1
 *   globalThis.__GHOSTMODE_VOICE_COACHING_DEV_OVERRIDE__ = true
 * Tests: __setVoiceFlagOverridesForTests({ ... })
 */

import { isPublicFlagEnabled, isStagingAppEnv } from './publicEnv';

export const VOICE_COACHING_ENABLED = false;
export const COACH_PERSONALITIES_ENABLED = false;

/**
 * Hands-free continuous listening is not activated until device QA passes.
 * Keep false so the UI does not show a nonfunctional control.
 */
export const HANDS_FREE_VOICE_ENABLED = false;

/**
 * OpenAI Realtime streaming is not activated in Batch 7.
 */
export const VOICE_REALTIME_ENABLED = false;

/**
 * @deprecated Prefer isVoiceCoachingEnabled(). Kept for Batch 2 call sites.
 * Mirrors the production constant (false).
 */
export const VOICE_COACH_ENABLED = VOICE_COACHING_ENABLED;

/** @type {null | { VOICE_COACHING_ENABLED?: boolean, COACH_PERSONALITIES_ENABLED?: boolean }} */
let testOverrides = null;

export function __setVoiceFlagOverridesForTests(overrides) {
  testOverrides = overrides ? { ...overrides } : null;
}

export function __clearVoiceFlagOverridesForTests() {
  testOverrides = null;
}

function readDevOverride(envKey, globalKey) {
  try {
    if (typeof globalThis !== 'undefined' && globalThis[globalKey] === true) {
      return true;
    }
  } catch {
    // ignore
  }
  try {
    if (typeof process !== 'undefined' && process.env && process.env[envKey] === '1') {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

function allowDevOverride() {
  if (typeof __DEV__ !== 'undefined' && __DEV__) return true;
  if (typeof __DEV__ === 'undefined') return true; // Node tests/tooling
  return false;
}

export function isVoiceCoachingEnabled() {
  if (
    testOverrides &&
    typeof testOverrides.VOICE_COACHING_ENABLED === 'boolean'
  ) {
    return testOverrides.VOICE_COACHING_ENABLED;
  }
  if (VOICE_COACHING_ENABLED) return true;
  if (
    isStagingAppEnv() &&
    isPublicFlagEnabled(process.env.EXPO_PUBLIC_VOICE_COACHING_ENABLED)
  ) {
    return true;
  }
  if (
    allowDevOverride() &&
    readDevOverride(
      'EXPO_PUBLIC_VOICE_COACHING_DEV',
      '__GHOSTMODE_VOICE_COACHING_DEV_OVERRIDE__'
    )
  ) {
    return true;
  }
  return false;
}

export function isCoachPersonalitiesEnabled() {
  if (
    testOverrides &&
    typeof testOverrides.COACH_PERSONALITIES_ENABLED === 'boolean'
  ) {
    return testOverrides.COACH_PERSONALITIES_ENABLED;
  }
  if (COACH_PERSONALITIES_ENABLED) return true;
  if (
    isStagingAppEnv() &&
    isPublicFlagEnabled(process.env.EXPO_PUBLIC_COACH_PERSONALITIES_ENABLED)
  ) {
    return true;
  }
  if (
    allowDevOverride() &&
    readDevOverride(
      'EXPO_PUBLIC_COACH_PERSONALITIES_DEV',
      '__GHOSTMODE_COACH_PERSONALITIES_DEV_OVERRIDE__'
    )
  ) {
    return true;
  }
  return false;
}

export function getVoiceRuntimeFlags() {
  return {
    VOICE_COACHING_ENABLED: isVoiceCoachingEnabled(),
    COACH_PERSONALITIES_ENABLED: isCoachPersonalitiesEnabled(),
    HANDS_FREE_VOICE_ENABLED,
    VOICE_REALTIME_ENABLED,
    productionDefaults:
      VOICE_COACHING_ENABLED === false &&
      COACH_PERSONALITIES_ENABLED === false &&
      HANDS_FREE_VOICE_ENABLED === false &&
      VOICE_REALTIME_ENABLED === false,
  };
}

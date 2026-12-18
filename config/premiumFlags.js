import { isPublicFlagEnabled, isStagingAppEnv } from './publicEnv';

/**
 * Ghost Mode Premium feature flag.
 *
 * false = every feature is free (v1.1 temporary free period).
 * true  = restore subscription gating / paywalls.
 *
 * Keep RevenueCat, product IDs, and purchasesService intact either way.
 * Production defaults stay false until Batch 8 is explicitly activated.
 */
export const PREMIUM_ENABLED = false;

/**
 * When true (and PREMIUM_ENABLED), free accounts are limited to
 * FREE_AI_QUOTA (10 messages / rolling 5 hours). Server enforces.
 * Keep false during the temporary free period.
 */
export const AI_QUOTA_ENABLED = false;

/** @type {null | { PREMIUM_ENABLED?: boolean, AI_QUOTA_ENABLED?: boolean }} */
let testOverrides = null;

export function __setPremiumFlagOverridesForTests(overrides) {
  testOverrides = overrides ? { ...overrides } : null;
}

export function __clearPremiumFlagOverridesForTests() {
  testOverrides = null;
}

function allowDevOverride() {
  if (typeof __DEV__ !== 'undefined' && __DEV__) return true;
  if (typeof __DEV__ === 'undefined') return true;
  return false;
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
    if (typeof process !== 'undefined' && process.env?.[envKey] === '1') {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

/** Runtime premium gate (production constant false unless overridden in tests/dev). */
export function isPremiumFeaturesEnabled() {
  if (testOverrides && typeof testOverrides.PREMIUM_ENABLED === 'boolean') {
    return testOverrides.PREMIUM_ENABLED;
  }
  if (PREMIUM_ENABLED) return true;
  // Staging can show the paywall without flipping the production constant.
  // Demo purchases still cannot charge or grant a production entitlement.
  if (
    isStagingAppEnv() &&
    isPublicFlagEnabled(process.env.EXPO_PUBLIC_PREMIUM_ENABLED)
  ) {
    return true;
  }
  if (
    allowDevOverride() &&
    readDevOverride(
      'EXPO_PUBLIC_PREMIUM_DEV',
      '__GHOSTMODE_PREMIUM_DEV_OVERRIDE__'
    )
  ) {
    return true;
  }
  return false;
}

export function isAiQuotaEnabled() {
  if (testOverrides && typeof testOverrides.AI_QUOTA_ENABLED === 'boolean') {
    return testOverrides.AI_QUOTA_ENABLED;
  }
  if (AI_QUOTA_ENABLED) return true;
  // Staging builds may enable client quota opt-in without flipping production.
  if (
    String(process.env.EXPO_PUBLIC_APP_ENV || '')
      .trim()
      .toLowerCase() === 'staging' &&
    ['1', 'true', 'yes', 'on'].includes(
      String(process.env.EXPO_PUBLIC_AI_QUOTA_ENABLED || '')
        .trim()
        .toLowerCase()
    )
  ) {
    return true;
  }
  if (
    allowDevOverride() &&
    readDevOverride(
      'EXPO_PUBLIC_AI_QUOTA_DEV',
      '__GHOSTMODE_AI_QUOTA_DEV_OVERRIDE__'
    )
  ) {
    return true;
  }
  return false;
}

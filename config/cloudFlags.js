import { isPublicFlagEnabled, isStagingAppEnv } from './publicEnv';

/**
 * Cloud auth / sync / migration flags (Batch 2–4).
 * Keep all production-facing switches OFF until Firebase + rules are reviewed.
 *
 * Tests may temporarily override via __setCloudFlagOverridesForTests only.
 * Overrides never change the exported constants used by production imports.
 */

/** When true, authService may use Firebase if configured. */
export const CLOUD_AUTH_ENABLED = false;

/** When true, account-linked cloud sync may run after sign-in. */
export const CLOUD_SYNC_ENABLED = false;

/**
 * When true, local→cloud migration helpers may write remotely.
 * Must stay false in production until explicitly activated.
 */
export const CLOUD_MIGRATION_ENABLED = false;

/** Schema version for account-linked payloads. */
export const CLOUD_DATA_SCHEMA_VERSION = 1;

/** @type {null | { CLOUD_AUTH_ENABLED?: boolean, CLOUD_SYNC_ENABLED?: boolean, CLOUD_MIGRATION_ENABLED?: boolean }} */
let testOverrides = null;

/** Test-only: enable cloud features inside isolated automated tests. */
export function __setCloudFlagOverridesForTests(overrides) {
  testOverrides = overrides ? { ...overrides } : null;
}

export function __clearCloudFlagOverridesForTests() {
  testOverrides = null;
}

export function isCloudAuthEnabled() {
  if (testOverrides && typeof testOverrides.CLOUD_AUTH_ENABLED === 'boolean') {
    return testOverrides.CLOUD_AUTH_ENABLED;
  }
  // Static env access so EAS inlines the staging opt-in. Production constant stays false.
  if (
    isStagingAppEnv() &&
    isPublicFlagEnabled(process.env.EXPO_PUBLIC_CLOUD_AUTH_ENABLED)
  ) {
    return true;
  }
  return CLOUD_AUTH_ENABLED;
}

export function isCloudSyncEnabled() {
  if (testOverrides && typeof testOverrides.CLOUD_SYNC_ENABLED === 'boolean') {
    return testOverrides.CLOUD_SYNC_ENABLED;
  }
  if (
    isStagingAppEnv() &&
    isPublicFlagEnabled(process.env.EXPO_PUBLIC_CLOUD_SYNC_ENABLED)
  ) {
    return true;
  }
  return CLOUD_SYNC_ENABLED;
}

export function isCloudMigrationEnabled() {
  if (testOverrides && typeof testOverrides.CLOUD_MIGRATION_ENABLED === 'boolean') {
    return testOverrides.CLOUD_MIGRATION_ENABLED;
  }
  if (
    isStagingAppEnv() &&
    isPublicFlagEnabled(process.env.EXPO_PUBLIC_CLOUD_MIGRATION_ENABLED)
  ) {
    return true;
  }
  return CLOUD_MIGRATION_ENABLED;
}

export function getCloudRuntimeFlags() {
  return {
    CLOUD_AUTH_ENABLED: isCloudAuthEnabled(),
    CLOUD_SYNC_ENABLED: isCloudSyncEnabled(),
    CLOUD_MIGRATION_ENABLED: isCloudMigrationEnabled(),
    CLOUD_DATA_SCHEMA_VERSION,
    productionDefaults:
      !CLOUD_AUTH_ENABLED && !CLOUD_SYNC_ENABLED && !CLOUD_MIGRATION_ENABLED,
  };
}

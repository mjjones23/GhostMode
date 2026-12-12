/**
 * Ghost Mode 2.0 feature flags (client).
 * Flip these carefully — do not deploy production changes from this branch alone.
 */

export {
  PREMIUM_ENABLED,
  AI_QUOTA_ENABLED,
  isPremiumFeaturesEnabled,
  isAiQuotaEnabled,
  __setPremiumFlagOverridesForTests,
  __clearPremiumFlagOverridesForTests,
} from './premiumFlags';
export {
  CLOUD_AUTH_ENABLED,
  CLOUD_SYNC_ENABLED,
  CLOUD_MIGRATION_ENABLED,
} from './cloudFlags';

/**
 * When true, daily plans may request optional AI ranking from the backend.
 * Catalog/rule fallback always remains available.
 */
export const AI_DAILY_PLAN_ENABLED = false;

/**
 * Music Hub (Batch 6). Default OFF — see config/musicFlags.js.
 * Runtime gate: isMusicHubEnabled(). Dev override only via
 * EXPO_PUBLIC_MUSIC_HUB_DEV=1 or globalThis.__GHOSTMODE_MUSIC_HUB_DEV_OVERRIDE__.
 */
export {
  MUSIC_HUB_ENABLED,
  MUSIC_PLAYER_ENABLED,
  isMusicHubEnabled,
  getMusicRuntimeFlags,
  __setMusicFlagOverridesForTests,
  __clearMusicFlagOverridesForTests,
} from './musicFlags';

/**
 * Voice coaching + personalities (Batch 7). Defaults OFF.
 * Runtime: isVoiceCoachingEnabled() / isCoachPersonalitiesEnabled().
 */
export {
  VOICE_COACHING_ENABLED,
  COACH_PERSONALITIES_ENABLED,
  VOICE_COACH_ENABLED,
  HANDS_FREE_VOICE_ENABLED,
  VOICE_REALTIME_ENABLED,
  isVoiceCoachingEnabled,
  isCoachPersonalitiesEnabled,
  getVoiceRuntimeFlags,
  __setVoiceFlagOverridesForTests,
  __clearVoiceFlagOverridesForTests,
} from './voiceFlags';

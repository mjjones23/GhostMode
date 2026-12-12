import { PREMIUM_ENABLED } from '../config/premiumFlags';

/**
 * Historical free-tier history caps (Batch 2).
 * Batch 8/9 policy: previously saved journals and mood logs must remain
 * fully readable without a subscription. Do not truncate saved history.
 */
export const FREE_HISTORY_LIMIT = null;

export function limitHistoryForFree(items, _isPremium, _limit = FREE_HISTORY_LIMIT) {
  // Always return the full saved list — never hide recovery history behind Pro.
  if (!Array.isArray(items)) return items;
  return items;
}

export function getHiddenHistoryCount(_items, _isPremium, _limit = FREE_HISTORY_LIMIT) {
  return 0;
}

export const PREMIUM_FEATURES = {
  AI_COACH: 'ai_coach',
  PROGRESS_INSIGHTS: 'progress_insights',
  UNLIMITED_JOURNAL: 'unlimited_journal',
  UNLIMITED_MOOD: 'unlimited_mood',
  DAILY_REMINDERS: 'daily_reminders',
};

/** @deprecated Kept for import compatibility; premium gating uses entitlementService. */
export { PREMIUM_ENABLED };

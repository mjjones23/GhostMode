/**
 * Centralized Free vs Pro entitlement checks (Batch 8).
 * Screens should prefer this module over ad-hoc premium branching.
 *
 * Crisis support, saved journals/history access for reading, account deletion,
 * and privacy controls are never gated here.
 */

import {
  ENTITLEMENTS,
  FREE_AI_QUOTA,
  PRO_AI_QUOTA,
  PRO_PRICING,
  hasEntitlement as hasEntitlementRow,
  shouldEnforceAiQuota,
  getAiQuotaForTier,
  PREMIUM_ENABLED,
  AI_QUOTA_ENABLED,
} from '../config/proEntitlements';
import { PREMIUM_ENABLED as FLAG_PREMIUM } from '../config/premiumFlags';

export {
  ENTITLEMENTS,
  FREE_AI_QUOTA,
  PRO_AI_QUOTA,
  PRO_PRICING,
  shouldEnforceAiQuota,
  getAiQuotaForTier,
  PREMIUM_ENABLED,
  AI_QUOTA_ENABLED,
};

/** Features that must remain available regardless of subscription. */
export const ALWAYS_FREE_CAPABILITIES = [
  'CRISIS_SOS',
  'JOURNAL_WRITE',
  'MOOD_CHECKIN',
  'STREAK_TRACKER',
  'ACCOUNT_DELETE',
  'PRIVACY_CONTROLS',
  'READ_SAVED_HISTORY',
];

export function hasEntitlement(entitlementKey, isPro) {
  if (ALWAYS_FREE_CAPABILITIES.includes(entitlementKey)) {
    return true;
  }
  return hasEntitlementRow(entitlementKey, isPro);
}

export function requireEntitlement(entitlementKey, isPro) {
  const allowed = hasEntitlement(entitlementKey, isPro);
  return {
    allowed,
    entitlementKey,
    premiumEnabled: FLAG_PREMIUM,
    upgradeSuggested: FLAG_PREMIUM && !allowed,
  };
}

export function getFreeFeatureList() {
  return [
    'Journaling',
    'Mood tracking',
    'No-contact streaks',
    'Achievements and challenges',
    'Basic recovery plans',
    'Basic AI Coach',
    'Selected relaxation sounds',
    'Crisis support (always free)',
  ];
}

export function getProFeatureList() {
  return [
    `Higher AI messaging limits (${PRO_AI_QUOTA.limit} / ${PRO_AI_QUOTA.windowLabel})`,
    'AI voice coaching',
    'All coaching personalities',
    'Advanced personalized AI recovery plans',
    'Full music and relaxation library',
    'Advanced progress insights',
    'Unlimited journal & mood history',
    'Daily healing reminders',
  ];
}

export function getSubscriptionPlans() {
  return {
    free: { id: 'free', priceUsd: 0, priceLabel: 'Free', detail: '$0' },
    monthly: { ...PRO_PRICING.monthly },
    annual: { ...PRO_PRICING.yearly },
  };
}

export function calculateAnnualSavingsPercent(monthlyUsd, yearlyUsd) {
  const m = Number(monthlyUsd);
  const y = Number(yearlyUsd);
  if (!Number.isFinite(m) || !Number.isFinite(y) || m <= 0) return null;
  const fullYear = m * 12;
  if (fullYear <= y) return 0;
  return Math.round(((fullYear - y) / fullYear) * 100);
}

import { FREE_AI_QUOTA, PRO_AI_QUOTA } from '../config/proEntitlements';
import {
  isAiQuotaEnabled,
  isPremiumFeaturesEnabled,
} from '../config/premiumFlags';

export function formatQuotaResetTime(resetsAt) {
  if (!resetsAt) return null;
  const date = new Date(typeof resetsAt === 'number' ? resetsAt : resetsAt);
  if (Number.isNaN(date.getTime())) return null;

  return date.toLocaleString(undefined, {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function buildQuotaLimitCopy(quota) {
  const resetLabel = formatQuotaResetTime(quota?.resetsAt || quota?.resetsAtIso);
  const pro = Boolean(quota?.pro);
  const limit = quota?.limit || (pro ? PRO_AI_QUOTA.limit : FREE_AI_QUOTA.limit);
  return {
    title: pro ? 'Pro AI limit reached' : 'Free AI limit reached',
    body: resetLabel
      ? `You've used your ${limit} AI Coach messages for this window. Your limit resets around ${resetLabel}. Journaling, mood check-ins, streaks, and crisis support stay available.`
      : `You've used your AI Coach messages for now. Free recovery tools stay available, and you can upgrade to Ghost Mode Pro for a higher allowance — not unlimited until costs are validated.`,
    resetLabel,
    upgradeLabel: 'See Ghost Mode Pro',
    freeToolsLabel: 'Use free recovery tools',
  };
}

export function clientShouldEnforceQuota(_isPro) {
  // Free and Pro both use server windows when flags are on; limits differ by tier.
  if (!isAiQuotaEnabled() || !isPremiumFeaturesEnabled()) return false;
  return true;
}

export function parseQuotaExceededResponse(data, status) {
  if (status !== 429 && data?.error !== 'ai_quota_exceeded') return null;
  return {
    error: 'ai_quota_exceeded',
    limit: data?.limit ?? FREE_AI_QUOTA.limit,
    used: data?.used ?? FREE_AI_QUOTA.limit,
    remaining: 0,
    windowMs: data?.windowMs ?? FREE_AI_QUOTA.windowMs,
    resetsAt: data?.resetsAt ?? null,
    resetsAtIso: data?.resetsAtIso ?? null,
    message: data?.message || 'Free AI limit reached.',
  };
}

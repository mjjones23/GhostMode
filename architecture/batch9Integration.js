/**
 * Batch 9 — Full integration map, release blockers, activation sequence.
 * Production feature flags remain OFF. No live service activation from this file.
 */

export const INTEGRATED_SYSTEMS = [
  'Account authentication (local + optional Firebase)',
  'Cloud sync / offline queue (flagged OFF)',
  'Consent-based AI Coach memory',
  'Personalized daily recovery plans',
  'Mood tracking and journaling (full history free)',
  'Weekly and monthly progress insights',
  'Achievements, challenges, multi-year streaks',
  'Music and relaxation hub + spoken affirmations',
  'AI voice coaching with music duck/pause',
  'Five selectable coaching personalities',
  'Free / Pro subscription wiring (RevenueCat + ASSN)',
  'Server-side AI usage limits (ledger + quota)',
];

export const BATCH9_FIXES = [
  'VoiceCoach navigates to Coach tab (was invalid AICoach route)',
  'ForgotPassword added to ROOT_SCREENS',
  'Journal/mood history no longer truncated for Free users',
  'Removed misleading Free history paywall copy',
  'RevenueCat docs bundle ID aligned to com.mjjones.ghostmode',
  'Shared typography/spacing + 44pt back control touch target',
  'Staging EAS profile isolated (APP_ENV=staging; production host blocked)',
  'Per-account/global daily+monthly spend ceilings + voice budgets',
  'Request guards: context, tokens, audio size/duration, rate limits',
  'Draft Privacy Policy and Terms reflecting AI/voice/cloud/billing',
];

export const PRODUCTION_FLAGS_OFF = {
  PREMIUM_ENABLED: false,
  AI_QUOTA_ENABLED: false,
  CLOUD_AUTH_ENABLED: false,
  CLOUD_SYNC_ENABLED: false,
  CLOUD_MIGRATION_ENABLED: false,
  MUSIC_HUB_ENABLED: false,
  VOICE_COACHING_ENABLED: false,
  COACH_PERSONALITIES_ENABLED: false,
  AI_DAILY_PLAN_ENABLED: false,
  USE_DEMO_PURCHASES_DEFAULT: true,
};

export const PRICING = {
  free: 0,
  monthlyUsd: 4.99,
  yearlyUsd: 39.99,
  freeAiLimit: 10,
  freeAiWindowHours: 5,
  proAiLimit: 200,
  proAiWindowHours: 5,
};

export const SECURITY_FINDINGS = [
  {
    id: 'S1',
    severity: 'info',
    finding:
      'Client entitlement sync does not grant Pro; ASSN/RevenueCat webhooks remain authoritative.',
  },
  {
    id: 'S2',
    severity: 'info',
    finding:
      'Billable routes fail closed when Firebase identity is required but Admin is unavailable.',
  },
  {
    id: 'S3',
    severity: 'medium',
    finding:
      'Legal Privacy/Terms still placeholder — counsel review required before store marketing of Pro.',
  },
  {
    id: 'S4',
    severity: 'medium',
    finding:
      'eas preview historically points at production Railway — use staging profile for v2 QA.',
  },
  {
    id: 'S5',
    severity: 'low',
    finding:
      'Legacy server/ tree remains for old scripts; canonical API is backend/.',
  },
  {
    id: 'S6',
    severity: 'info',
    finding:
      'Crisis SOS remains free and non-billable; quota paywall must not interrupt crisis copy.',
  },
];

export const RELEASE_BLOCKERS = [
  'Staging Railway + Firebase project not provisioned from this branch',
  'App Store Connect products / ASSN not activated (intentional)',
  'RevenueCat sandbox not connected to a native staging build',
  'Counsel-reviewed Privacy Policy and Terms',
  'Physical iPhone QA checklist incomplete',
  'OpenAI staging budget + metering validation',
  'Production feature flags must stay OFF in App Store binary until go-live',
];

export const ACTIVATION_SEQUENCE = [
  'Provision staging Railway + Firebase (no prod changes)',
  'EAS staging iOS build with staging API URL',
  'Enable cloud auth on staging → account QA',
  'Enable cloud sync → conflict/offline QA',
  'Sandbox RevenueCat + PREMIUM_ENABLED on staging build only',
  'AI_QUOTA_ENABLED + Firebase identity + ledger metering',
  'Music hub QA → Voice coaching QA',
  'AI daily plan optional',
  'ASSN sandbox verify → APPLE_ASSN_ENABLED',
  'Cost review → adjust Pro limits if needed',
  'Legal + device sign-off → TestFlight external → App Store',
];

export const EXTERNAL_CONFIG_REMAINING = [
  'Firebase staging project + service account on Railway',
  'Railway staging env vars (see docs/BATCH9_RELEASE_SETUP.md)',
  'OpenAI staging key with hard budget',
  'RevenueCat products/offerings/premium entitlement',
  'Apple products ghost_monthly / ghost_yearly + ASSN URL',
  'EAS secrets for staging profile (API URL + Firebase + STAGING_FIREBASE_PROJECT_ID)',
  'Counsel review of draft Privacy/Terms',
  'Product approval of recommended Pro limits (see BATCH9_COST_ANALYSIS.md)',
];

export const RECOMMENDED_USAGE_LIMITS_PENDING_APPROVAL = {
  free: '10 messages / 5 hours (keep)',
  proWindow: '40 messages / 5 hours (recommend lowering from 200)',
  accountDailyUnits: '20–40',
  accountMonthlyUnits: '150–300',
  pricingUsd: { monthly: 4.99, annual: 39.99 },
  note: 'Not auto-applied. See docs/BATCH9_COST_ANALYSIS.md and docs/BATCH10_CHECKLIST.md.',
};

export function getBatch9ReleaseStatus() {
  return {
    batch: 9,
    name: 'Full Integration, Security, Performance and Release Preparation',
    integrated: INTEGRATED_SYSTEMS,
    fixes: BATCH9_FIXES,
    flags: PRODUCTION_FLAGS_OFF,
    pricing: PRICING,
    security: SECURITY_FINDINGS,
    blockers: RELEASE_BLOCKERS,
    activationSequence: ACTIVATION_SEQUENCE,
    externalConfig: EXTERNAL_CONFIG_REMAINING,
    docs: [
      'docs/BATCH9_RELEASE_SETUP.md',
      'docs/BATCH9_DEVICE_QA.md',
      'docs/BATCH9_COST_ANALYSIS.md',
      'docs/BATCH8_APP_STORE_SETUP.md',
    ],
  };
}

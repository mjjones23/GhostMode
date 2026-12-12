/**
 * Batch 10 — Live configuration, testing, and release preparation status.
 * Feature flags remain OFF. No production deployment from this module.
 */

export const BATCH10_BASE_COMMIT = '13e47d72';

export const PROVISIONAL_STAGING = {
  pricingUsd: { free: 0, monthly: 4.99, annual: 39.99 },
  freeAi: { limit: 10, windowHours: 5 },
  proAi: { limit: 40, windowHours: 5 },
  accountDailyUnits: 40,
  accountMonthlyUnits: 300,
  globalDailyUnits: 5000,
  globalMonthlyUnits: 100000,
  voiceSttPerDay: 30,
  voiceTtsPerDay: 30,
  usdPerSpendUnit: 0.02,
  approvedForProduction: false,
};

export const SPEND_UNIT_EXPLAINER =
  '1 spend unit ≈ one text coach reply ≈ $0.02 estimated OpenAI cost. Voice turns default to 2 units. Windows limit burst rate; account daily/monthly units limit cost.';

export const FIRST_MANUAL_STEP = {
  id: 'firebase_staging_project',
  title: 'Create or designate a Firebase staging project',
  why:
    'Railway Admin JSON, EAS web config, and staging identity verification all depend on a non-production Firebase project before any deploy or build.',
};

export const AUTOMATABLE = [
  'In-repo docs, checklists, provisional limit defaults, automated tests',
  'Staging isolation code (block production Railway host when APP_ENV=staging)',
  'Spend ceiling / quota security code paths',
];

export const MANUAL_ONLY = [
  'Firebase / Railway / OpenAI / RevenueCat / App Store Connect consoles',
  'Pasting secrets into Railway or EAS (never git)',
  'Physical iPhone sandbox purchases and mic/background audio',
  'Counsel-reviewed legal publication',
  'Approving production commercial limits',
];

export function getBatch10Status() {
  return {
    batch: 10,
    baseCommit: BATCH10_BASE_COMMIT,
    provisionalStaging: PROVISIONAL_STAGING,
    spendUnitExplainer: SPEND_UNIT_EXPLAINER,
    firstManualStep: FIRST_MANUAL_STEP,
    automatable: AUTOMATABLE,
    manualOnly: MANUAL_ONLY,
    docs: [
      'docs/BATCH10_CHECKLIST.md',
      'docs/BATCH10_RELEASE_READINESS.md',
      'docs/BATCH10_STAGING_ENV.md',
      'docs/BATCH10_DEVICE_QA.md',
      'docs/BATCH9_RELEASE_SETUP.md',
    ],
  };
}

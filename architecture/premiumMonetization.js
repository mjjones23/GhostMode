/**
 * Batch 8 — Pro subscriptions, AI usage limits, cost protection.
 *
 * Flags (production defaults OFF):
 *   PREMIUM_ENABLED, AI_QUOTA_ENABLED
 *   VOICE_USAGE_ENFORCEMENT, VOICE_COACHING_ENABLED, COACH_PERSONALITIES_ENABLED
 *   MUSIC_HUB_ENABLED, CLOUD_*, AI_DAILY_PLAN_ENABLED
 *
 * StoreKit path: react-native-purchases (RevenueCat) — requires EAS/dev build.
 * Never simulates successful purchases when USE_DEMO_PURCHASES or keys missing.
 *
 * Server identity: Firebase ID tokens via firebase-admin when enforcement is on
 * (fail closed if Admin unavailable). Client sync never grants Pro.
 *
 * Usage: Firestore transactional ledger (default when Admin configured);
 * file ledger only with USAGE_ALLOW_FILE_LEDGER=1 (not distributed-safe).
 *
 * Apple ASSN V2: @apple/app-store-server-library SignedDataVerifier + bundled roots.
 */

export const APP_STORE_CONNECT_CHECKLIST = [
  'Create subscription group "Ghost Mode Pro"',
  'Products: ghost_monthly ($4.99), ghost_yearly ($39.99)',
  'Paid Applications Agreement + banking + tax',
  'App Privacy + subscription disclosure in App Store listing',
  'Sandbox testers for TestFlight / StoreKit testing',
  'Record numeric App Apple ID → APPLE_APP_APPLE_ID (Production ASSN)',
  'ASSN V2 URL → /entitlements/app-store-notifications',
  'RevenueCat: map products → entitlement "premium"',
  'EXPO_PUBLIC_REVENUECAT_IOS_API_KEY (public SDK key only)',
  'Server: REVENUECAT_WEBHOOK_SECRET, FIREBASE_SERVICE_ACCOUNT_JSON',
  'Server: USAGE_STORE=firestore (do not rely on shared volume alone)',
  'Server: APPLE_ASSN_ENABLED=1 only after sandbox notification verified',
  'Server: VOICE_AUTH_SECRET; keep production feature flags OFF until launch',
];

export const LEGACY_ABUSE_RESIDUALS = [
  'With REQUIRE_FIREBASE_IDENTITY=0 (local/tests only), legacy accountId claims can associate quota — never use that mode in production.',
  'File-backed usage ledger is single-process only; USAGE_ALLOW_FILE_LEDGER must stay off for multi-instance Railway.',
  'ASSN online OCSP checks need outbound network; disable only for offline unit tests via APPLE_ASSN_ONLINE_CHECKS=0.',
  'Client-reported StoreKit status is informational; Pro activates only via verified ASSN or authenticated RevenueCat webhooks.',
];

export const ESTIMATED_COST_NOTES = {
  freeMessagesPerWindow: 10,
  freeWindowHours: 5,
  proMessagesPerWindow: 200,
  globalDailyCeilingDefault: 50000,
  note:
    'Worst-case costs depend on model pricing; validate with live metering before promising unlimited Pro AI.',
};

export function getPremiumArchitectureStatus({
  premiumEnabled = false,
  aiQuotaEnabled = false,
} = {}) {
  return {
    premiumEnabled,
    aiQuotaEnabled,
    storeKitLibrary: 'react-native-purchases',
    appleVerifyLibrary: '@apple/app-store-server-library',
    usageStoreDefault: 'firestore_when_admin_configured',
    demoPurchasesDefault: true,
    clientSyncGrantsPro: false,
    checklist: APP_STORE_CONNECT_CHECKLIST,
    residuals: LEGACY_ABUSE_RESIDUALS,
    costs: ESTIMATED_COST_NOTES,
  };
}

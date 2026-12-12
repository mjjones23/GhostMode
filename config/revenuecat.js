/**
 * RevenueCat setup for Ghost Mode (Apple subscriptions)
 *
 * ─── LATER: add your real RevenueCat API keys ───
 * 1. Create a project at https://app.revenuecat.com
 * 2. Add an iOS app linked to bundle ID: com.mjjones.ghostmode
 * 3. Copy the **Public app-specific API key** (Apple) from:
 *    RevenueCat dashboard → Project → API keys
 * 4. Put it in a root `.env` file (recommended):
 *      EXPO_PUBLIC_REVENUECAT_IOS_API_KEY=appl_xxxxxxxx
 *    Optional Android key for later:
 *      EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY=goog_xxxxxxxx
 * 5. Create matching products in App Store Connect:
 *      ghost_monthly, ghost_yearly
 * 6. Map those products to a "premium" entitlement in RevenueCat
 * 7. Install react-native-purchases and set USE_DEMO_PURCHASES = false
 *
 * Do NOT paste secret API keys here. Only public SDK keys belong in the app.
 */

/**
 * Placeholder shown in docs and .env.example — not used at runtime unless copied into .env.
 * Replace with your real public key from RevenueCat → Project → API keys (Apple).
 */
export const REVENUECAT_PLACEHOLDER_IOS_API_KEY = 'appl_your_revenuecat_public_key_here';

/** Public RevenueCat SDK key for iOS — empty until you add .env (see above). */
export const REVENUECAT_IOS_API_KEY =
  process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY || '';

/** Public RevenueCat SDK key for Android — optional for now. */
export const REVENUECAT_ANDROID_API_KEY =
  process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY || '';

/**
 * Entitlement identifier in RevenueCat (must match dashboard).
 * Users with this entitlement are treated as Premium subscribers.
 */
export const REVENUECAT_ENTITLEMENT_ID = 'premium';

/**
 * App Store / Google Play product IDs.
 * These must match exactly what you create in App Store Connect later.
 */
export const PRODUCT_IDS = {
  MONTHLY: 'ghost_monthly',
  YEARLY: 'ghost_yearly',
};

/**
 * When true, purchases stay catalog-only (no App Store charge, no Pro unlock).
 * Production / release builds force this OFF for StoreKit when keys exist, but
 * demo mode still cannot unlock Pro (see purchasesService).
 * Never enable demo success in production — purchasesService rejects unlocks.
 */
function readDemoPurchasesFlag() {
  // Explicit env wins for sandbox/dev tooling.
  const env = process.env.EXPO_PUBLIC_USE_DEMO_PURCHASES;
  if (env === '0' || env === 'false') return false;
  if (env === '1' || env === 'true') return true;
  // Default: demo catalog only until live StoreKit is deliberately enabled.
  return true;
}

export const USE_DEMO_PURCHASES = readDemoPurchasesFlag();

/**
 * Paywall plan metadata shown in the UI.
 * When RevenueCat is live, prices can be replaced with live `package.product.priceString`.
 */
export const PAYWALL_PLANS = [
  {
    id: 'monthly',
    productId: PRODUCT_IDS.MONTHLY,
    revenueCatPackageType: 'MONTHLY',
    name: 'Monthly',
    priceLabel: '$4.99/month',
    detail: 'Cancel anytime',
    badge: null,
  },
  {
    id: 'yearly',
    productId: PRODUCT_IDS.YEARLY,
    revenueCatPackageType: 'ANNUAL',
    name: 'Yearly',
    priceLabel: '$39.99/year',
    detail: 'Save ~33% vs monthly',
    badge: 'Best value',
  },
];

export const DEFAULT_PAYWALL_PLAN_ID = 'yearly';

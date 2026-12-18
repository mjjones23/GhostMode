/**
 * Ghost Mode purchases — RevenueCat / StoreKit-compatible (Batch 8).
 *
 * Uses react-native-purchases when a native build + public API key are present.
 * Expo Go / missing native module → unavailable (no fake success).
 * USE_DEMO_PURCHASES / missing keys → never simulate a successful purchase.
 *
 * Production rule: only StoreKit/RevenueCat customerInfo can mark premium.
 */

import { Linking, Platform } from 'react-native';
import {
  PAYWALL_PLANS,
  PRODUCT_IDS,
  REVENUECAT_ANDROID_API_KEY,
  REVENUECAT_ENTITLEMENT_ID,
  REVENUECAT_IOS_API_KEY,
  REVENUECAT_PLACEHOLDER_IOS_API_KEY,
  USE_DEMO_PURCHASES,
} from '../config/revenuecat';
import {
  PREMIUM_ENABLED,
  isPremiumFeaturesEnabled,
} from '../config/premiumFlags';
import { getCoachApiUrl, isCoachApiConfigured } from '../config/api';
import { getAuthHeaders } from './authTokenService';

let configured = false;
let cachedPremiumActive = false;
let cachedProductId = null;
let cachedExpiration = null;
let PurchasesModule = null;
let nativeAvailable = null;

function getApiKeyForPlatform() {
  if (Platform.OS === 'ios') return REVENUECAT_IOS_API_KEY;
  if (Platform.OS === 'android') return REVENUECAT_ANDROID_API_KEY;
  return '';
}

export function hasRevenueCatApiKey() {
  const key = getApiKeyForPlatform();
  return Boolean(key) && key !== REVENUECAT_PLACEHOLDER_IOS_API_KEY;
}

/** Live StoreKit path: premium flag on, demo off, real public key. */
export function canUseStoreKitPurchases() {
  return (
    isPremiumFeaturesEnabled() &&
    hasRevenueCatApiKey() &&
    !USE_DEMO_PURCHASES
  );
}

export function isLivePurchasesEnabled() {
  return canUseStoreKitPurchases();
}

function loadPurchasesModule() {
  if (nativeAvailable === false) return null;
  if (PurchasesModule) return PurchasesModule;
  try {
    // eslint-disable-next-line global-require, import/no-extraneous-dependencies
    PurchasesModule = require('react-native-purchases').default;
    nativeAvailable = true;
    return PurchasesModule;
  } catch {
    nativeAvailable = false;
    PurchasesModule = null;
    return null;
  }
}

function findPlan({ planId, productId, packageIdentifier }) {
  if (planId) {
    return PAYWALL_PLANS.find((plan) => plan.id === planId) ?? null;
  }
  if (productId) {
    return PAYWALL_PLANS.find((plan) => plan.productId === productId) ?? null;
  }
  if (packageIdentifier) {
    return (
      PAYWALL_PLANS.find((plan) => plan.revenueCatPackageType === packageIdentifier) ??
      null
    );
  }
  return null;
}

function applyCustomerInfo(customerInfo) {
  const entitlement = customerInfo?.entitlements?.active?.[REVENUECAT_ENTITLEMENT_ID];
  cachedPremiumActive = Boolean(entitlement);
  cachedProductId = entitlement?.productIdentifier || null;
  cachedExpiration = entitlement?.expirationDate || null;
  return cachedPremiumActive;
}

export async function configurePurchases({ appUserId = null } = {}) {
  if (configured) {
    return {
      ready: true,
      mode: getPurchasesMode(),
      nativeAvailable: nativeAvailable !== false,
    };
  }

  const apiKey = getApiKeyForPlatform();
  const Purchases = loadPurchasesModule();

  if (canUseStoreKitPurchases() && Purchases && apiKey) {
    try {
      Purchases.configure({
        apiKey,
        appUserID: appUserId || undefined,
      });
      const customerInfo = await Purchases.getCustomerInfo();
      applyCustomerInfo(customerInfo);
      configured = true;
      return { ready: true, mode: 'live', nativeAvailable: true };
    } catch (error) {
      configured = true;
      return {
        ready: false,
        mode: 'configure_failed',
        nativeAvailable: true,
        error: error?.message || 'configure_failed',
      };
    }
  }

  configured = true;
  return {
    ready: true,
    mode: getPurchasesMode(),
    nativeAvailable: Boolean(Purchases),
  };
}

function getPurchasesMode() {
  if (!isPremiumFeaturesEnabled()) return 'premium_flag_off';
  if (USE_DEMO_PURCHASES) return 'demo_catalog_only';
  if (!hasRevenueCatApiKey()) return 'missing_api_key';
  if (nativeAvailable === false) return 'native_module_unavailable';
  return canUseStoreKitPurchases() ? 'live' : 'unavailable';
}

export async function getOfferings() {
  await configurePurchases();
  const Purchases = loadPurchasesModule();

  if (canUseStoreKitPurchases() && Purchases) {
    try {
      const offerings = await Purchases.getOfferings();
      const current = offerings.current;
      if (!current?.availablePackages?.length) {
        return { identifier: null, demo: false, packages: [], localized: false };
      }
      return {
        identifier: current.identifier,
        demo: false,
        localized: true,
        packages: current.availablePackages.map((pkg) => {
          const plan = findPlan({ productId: pkg.product.identifier });
          return {
            identifier: pkg.identifier,
            productId: pkg.product.identifier,
            planId: plan?.id ?? null,
            priceString: pkg.product.priceString,
            price: pkg.product.price,
            currencyCode: pkg.product.currencyCode,
            plan,
            revenueCatPackage: pkg,
          };
        }),
      };
    } catch {
      // fall through to catalog
    }
  }

  // Catalog-only — proposed prices, not a successful purchase path.
  return {
    identifier: 'ghost_mode_default',
    demo: true,
    localized: false,
    packages: PAYWALL_PLANS.map((plan) => ({
      identifier: plan.revenueCatPackageType,
      productId: plan.productId,
      planId: plan.id,
      priceString: plan.priceLabel,
      price: plan.id === 'monthly' ? 4.99 : 39.99,
      currencyCode: 'USD',
      plan,
    })),
  };
}

/**
 * Starts a subscription purchase.
 * Never returns success for demo / catalog-only / Expo Go.
 */
export async function purchasePackage({ planId, productId, packageIdentifier } = {}) {
  const plan = findPlan({ planId, productId, packageIdentifier });
  if (!plan) {
    return { success: false, error: 'invalid_package' };
  }

  await configurePurchases();

  // Demo / catalog mode can never unlock Pro or charge a card.
  if (USE_DEMO_PURCHASES || !canUseStoreKitPurchases()) {
    cachedPremiumActive = false;
    cachedProductId = null;
    cachedExpiration = null;
    return {
      success: false,
      demo: true,
      unavailable: true,
      plan,
      productId: plan.productId,
      message:
        'In-app purchases are prepared but not activated. No charge was made and Pro was not unlocked.',
    };
  }

  if (!isPremiumFeaturesEnabled()) {
    return {
      success: false,
      error: 'premium_disabled',
      message: 'Subscriptions are not enabled in this build. No charge was made.',
    };
  }

  const Purchases = loadPurchasesModule();
  if (!Purchases) {
    return {
      success: false,
      error: 'native_module_unavailable',
      message:
        'StoreKit purchases require a development or production build. Expo Go cannot complete purchases.',
    };
  }

  try {
    const offerings = await Purchases.getOfferings();
    const pkg = offerings.current?.availablePackages?.find(
      (item) => item.product.identifier === plan.productId
    );
    if (!pkg) {
      return { success: false, error: 'product_not_found', plan };
    }

    const { customerInfo } = await Purchases.purchasePackage(pkg);
    const active = applyCustomerInfo(customerInfo);
    if (active) {
      await syncPurchaseToServer({
        productId: cachedProductId,
        expiresAt: cachedExpiration,
        source: 'storekit',
      });
    }
    return {
      success: active,
      demo: false,
      plan,
      productId: plan.productId,
      expiresAt: cachedExpiration,
    };
  } catch (error) {
    const cancelled =
      error?.userCancelled === true ||
      String(error?.code || '').includes('PURCHASE_CANCELLED');
    return {
      success: false,
      cancelled,
      error: cancelled ? 'cancelled' : error?.code || 'purchase_failed',
      message: cancelled
        ? 'Purchase cancelled.'
        : 'Purchase could not be completed. Please try again.',
      plan,
    };
  }
}

export async function restorePurchases() {
  await configurePurchases();

  if (
    !isPremiumFeaturesEnabled() ||
    USE_DEMO_PURCHASES ||
    !canUseStoreKitPurchases()
  ) {
    return {
      restored: false,
      demo: true,
      title: 'Restore unavailable',
      message:
        'Purchase restoration will work after App Store products and RevenueCat are connected. No subscription was changed.',
    };
  }

  const Purchases = loadPurchasesModule();
  if (!Purchases) {
    return {
      restored: false,
      title: 'Restore unavailable',
      message: 'A native App Store build is required to restore purchases.',
    };
  }

  try {
    const customerInfo = await Purchases.restorePurchases();
    const active = applyCustomerInfo(customerInfo);
    if (active) {
      await syncPurchaseToServer({
        productId: cachedProductId,
        expiresAt: cachedExpiration,
        source: 'restore',
      });
    }
    return {
      restored: active,
      demo: false,
      title: active ? 'Premium restored' : 'No subscription found',
      message: active
        ? 'Your Ghost Mode Pro subscription is active again.'
        : 'We could not find an active Ghost Mode Pro subscription for this Apple ID.',
    };
  } catch {
    return {
      restored: false,
      title: 'Restore failed',
      message: 'Could not restore purchases right now. Please try again later.',
    };
  }
}

export async function checkPremiumStatus() {
  await configurePurchases();

  if (!canUseStoreKitPurchases()) {
    return {
      isPremium: false,
      source: 'none',
      entitlementId: REVENUECAT_ENTITLEMENT_ID,
      productIds: PRODUCT_IDS,
      livePurchases: false,
      restoreSupported: false,
      expirationDate: null,
      productId: null,
    };
  }

  const Purchases = loadPurchasesModule();
  if (Purchases) {
    try {
      const customerInfo = await Purchases.getCustomerInfo();
      applyCustomerInfo(customerInfo);
    } catch {
      // keep cache
    }
  }

  return {
    isPremium: cachedPremiumActive,
    source: cachedPremiumActive ? 'subscription' : 'none',
    entitlementId: REVENUECAT_ENTITLEMENT_ID,
    productIds: PRODUCT_IDS,
    livePurchases: true,
    restoreSupported: true,
    expirationDate: cachedExpiration,
    productId: cachedProductId,
  };
}

export async function verifyServerEntitlement(accountId) {
  try {
    if (!isCoachApiConfigured() || !accountId) {
      return { ok: false, active: false, reason: 'unavailable' };
    }
    const baseUrl = getCoachApiUrl();
    const headers = {
      'Content-Type': 'application/json',
      ...(await getAuthHeaders()),
    };
    const response = await fetch(
      `${baseUrl}/entitlements?accountId=${encodeURIComponent(accountId)}`,
      { headers }
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { ok: false, active: false, reason: data.error || 'request_failed' };
    }
    return {
      ok: true,
      active: Boolean(data.active),
      productId: data.productId || null,
      source: data.source || 'server',
      expiresAt: data.expiresAt || null,
      quotas: data.quotas || null,
    };
  } catch {
    return { ok: false, active: false, reason: 'network_error' };
  }
}

async function syncPurchaseToServer({ productId, expiresAt, source }) {
  if (!isCoachApiConfigured()) return { ok: false };
  try {
    const headers = {
      'Content-Type': 'application/json',
      ...(await getAuthHeaders()),
    };
    const response = await fetch(`${getCoachApiUrl()}/entitlements/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        productId,
        expiresAt,
        source,
      }),
    });
    return { ok: response.ok };
  } catch {
    return { ok: false };
  }
}

export async function openManageSubscriptions() {
  if (Platform.OS === 'ios') {
    await Linking.openURL('https://apps.apple.com/account/subscriptions');
    return { ok: true };
  }
  if (Platform.OS === 'android') {
    await Linking.openURL('https://play.google.com/store/account/subscriptions');
    return { ok: true };
  }
  return { ok: false };
}

export function __resetPurchasesCacheForTests() {
  configured = false;
  cachedPremiumActive = false;
  cachedProductId = null;
  cachedExpiration = null;
  PurchasesModule = null;
  nativeAvailable = null;
}

export { PRODUCT_IDS, REVENUECAT_ENTITLEMENT_ID, USE_DEMO_PURCHASES, PAYWALL_PLANS };

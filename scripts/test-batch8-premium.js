/**
 * Batch 8 client + config tests (mocked purchases, no StoreKit charges).
 * Run: node scripts/test-batch8-premium.js
 */
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const Module = require('module');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const babel = require(path.join(ROOT, 'node_modules/@babel/core'));
const cjsPlugin = require.resolve(
  path.join(ROOT, 'node_modules/@babel/plugin-transform-modules-commonjs')
);

const store = new Map();
const AsyncStorageMock = {
  getItem: async (k) => (store.has(k) ? store.get(k) : null),
  setItem: async (k, v) => void store.set(k, String(v)),
  removeItem: async (k) => void store.delete(k),
  multiRemove: async (ks) => ks.forEach((k) => store.delete(k)),
};

const mocks = {
  '@react-native-async-storage/async-storage': {
    __esModule: true,
    default: AsyncStorageMock,
  },
  'expo-constants': {
    __esModule: true,
    default: { expoConfig: { extra: { coachApiUrl: '' } } },
  },
  'expo-crypto': {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    digestStringAsync: async (_alg, value) => `hash:${value}`,
  },
  'react-native': {
    Platform: { OS: 'ios', select: (o) => o.ios || o.default },
    Linking: { openURL: async () => {} },
  },
  'react-native-purchases': {
    default: {
      configure: () => {
        throw new Error('should not configure in demo tests');
      },
    },
  },
};

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (mocks[request]) return mocks[request];
  return origLoad.call(this, request, parent, isMain);
};

const cache = new Map();
function clearModuleCache() {
  cache.clear();
  Object.keys(require.cache).forEach((key) => {
    if (key.startsWith(ROOT)) delete require.cache[key];
  });
}

function loadAppModule(relPath) {
  const normalized = relPath.replace(/\\/g, '/');
  if (cache.has(normalized)) return cache.get(normalized);
  const fullPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const { code } = babel.transformSync(source, {
    filename: fullPath,
    plugins: [cjsPlugin],
    babelrc: false,
    configFile: false,
  });
  const mod = { exports: {} };
  cache.set(normalized, mod.exports);
  const compiled = new Function(
    'require',
    'module',
    'exports',
    '__dirname',
    '__filename',
    code
  );
  const localRequire = (request) => {
    if (mocks[request]) return mocks[request];
    if (request.startsWith('.')) {
      let resolved = path.resolve(path.dirname(fullPath), request);
      if (!resolved.endsWith('.js') && !resolved.endsWith('.json')) {
        resolved = `${resolved}.js`;
      }
      if (fs.existsSync(resolved)) {
        return loadAppModule(path.relative(ROOT, resolved));
      }
    }
    return require(request);
  };
  compiled(localRequire, mod, mod.exports, path.dirname(fullPath), fullPath);
  return mod.exports;
}

async function run() {
  store.clear();
  clearModuleCache();

  const premiumFlags = loadAppModule('config/premiumFlags.js');
  assert.strictEqual(premiumFlags.PREMIUM_ENABLED, false);
  assert.strictEqual(premiumFlags.AI_QUOTA_ENABLED, false);
  assert.strictEqual(premiumFlags.isPremiumFeaturesEnabled(), false);

  const entitlements = loadAppModule('config/proEntitlements.js');
  assert.strictEqual(entitlements.FREE_AI_QUOTA.limit, 10);
  assert.strictEqual(entitlements.FREE_AI_QUOTA.windowMs, 5 * 60 * 60 * 1000);
  assert.strictEqual(entitlements.PRO_PRICING.monthly.priceUsd, 4.99);
  assert.strictEqual(entitlements.PRO_PRICING.yearly.priceUsd, 39.99);
  assert.strictEqual(entitlements.hasEntitlement('VOICE_COACH', false), true); // flag off
  assert.strictEqual(entitlements.hasEntitlement('CRISIS_SOS', false), true);

  premiumFlags.__setPremiumFlagOverridesForTests({
    PREMIUM_ENABLED: true,
    AI_QUOTA_ENABLED: true,
  });
  clearModuleCache();
  // Re-apply after cache clear
  const premiumFlags2 = loadAppModule('config/premiumFlags.js');
  premiumFlags2.__setPremiumFlagOverridesForTests({
    PREMIUM_ENABLED: true,
    AI_QUOTA_ENABLED: true,
  });
  const entitlements2 = loadAppModule('config/proEntitlements.js');
  assert.strictEqual(entitlements2.hasEntitlement('VOICE_COACH', false), false);
  assert.strictEqual(entitlements2.hasEntitlement('VOICE_COACH', true), true);
  assert.strictEqual(entitlements2.hasEntitlement('JOURNAL_WRITE', false), true);
  assert.strictEqual(entitlements2.shouldEnforceAiQuota(false), true);

  const entitlementService = loadAppModule('services/entitlementService.js');
  assert.strictEqual(
    entitlementService.hasEntitlement('CRISIS_SOS', false),
    true
  );
  assert.ok(entitlementService.getFreeFeatureList().length >= 5);
  assert.ok(entitlementService.getProFeatureList().length >= 5);
  assert.strictEqual(
    entitlementService.calculateAnnualSavingsPercent(4.99, 39.99),
    33
  );

  const purchases = loadAppModule('services/purchasesService.js');
  purchases.__resetPurchasesCacheForTests();
  const purchase = await purchases.purchasePackage({ planId: 'monthly' });
  assert.strictEqual(purchase.success, false);
  assert.ok(purchase.demo || purchase.unavailable || purchase.error);
  // Demo purchases must never report premium
  const demoStatus = await purchases.checkPremiumStatus();
  assert.strictEqual(demoStatus.isPremium, false);

  const restore = await purchases.restorePurchases();
  assert.strictEqual(restore.restored, false);

  // Free essentials remain entitled without Pro
  assert.strictEqual(entitlements2.hasEntitlement('JOURNAL_WRITE', false), true);
  assert.strictEqual(
    entitlements2.hasEntitlement('JOURNAL_HISTORY_UNLIMITED', false),
    true
  );
  assert.strictEqual(entitlements2.hasEntitlement('CRISIS_SOS', false), true);
  assert.strictEqual(entitlements2.hasEntitlement('STREAK_TRACKER', false), true);

  const offerings = await purchases.getOfferings();
  assert.ok(offerings.packages.length >= 2);

  const aiQuota = loadAppModule('utils/aiQuota.js');
  assert.strictEqual(aiQuota.clientShouldEnforceQuota(false), true);
  const copy = aiQuota.buildQuotaLimitCopy({
    limit: 10,
    resetsAt: Date.now() + 3600000,
  });
  assert.ok(copy.body.includes('Journaling') || copy.body.includes('resets'));

  // Other production flags stay off
  const feature = loadAppModule('config/featureFlags.js');
  assert.strictEqual(feature.AI_DAILY_PLAN_ENABLED, false);
  const voice = loadAppModule('config/voiceFlags.js');
  assert.strictEqual(voice.VOICE_COACHING_ENABLED, false);
  const music = loadAppModule('config/musicFlags.js');
  assert.strictEqual(music.MUSIC_HUB_ENABLED, false);
  const cloud = loadAppModule('config/cloudFlags.js');
  assert.strictEqual(cloud.CLOUD_AUTH_ENABLED, false);

  premiumFlags2.__clearPremiumFlagOverridesForTests();

  const arch = loadAppModule('architecture/premiumMonetization.js');
  const status = arch.getPremiumArchitectureStatus();
  assert.ok(status.checklist.length > 5);

  // Backend suite
  const backend = spawnSync(process.execPath, ['backend/test-batch8-premium.js'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (backend.status !== 0) {
    console.error(backend.stdout, backend.stderr);
    throw new Error('backend/test-batch8-premium failed');
  }

  console.log('test-batch8-premium: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});

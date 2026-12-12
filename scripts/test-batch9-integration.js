/**
 * Batch 9 integration tests: navigation wiring, flags OFF, history policy,
 * music/voice architecture, subscriptions/quota config, release status.
 * No paid API calls or real purchases.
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
    StyleSheet: { create: (s) => s },
    Pressable: 'Pressable',
    Text: 'Text',
  },
  'react-native-purchases': {
    default: {
      configure: () => {
        throw new Error('should not configure in batch9 tests');
      },
    },
  },
  '@expo/vector-icons': { Ionicons: 'Ionicons' },
  '@react-navigation/native': {
    useNavigation: () => ({ navigate: () => {}, getParent: () => null }),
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
      if (fs.existsSync(resolved) && resolved.endsWith('.json')) {
        return require(resolved);
      }
      if (!resolved.endsWith('.js') && !resolved.endsWith('.json')) {
        resolved = `${resolved}.js`;
      }
      if (fs.existsSync(resolved)) {
        if (resolved.endsWith('.json')) return require(resolved);
        return loadAppModule(path.relative(ROOT, resolved));
      }
    }
    return require(request);
  };
  compiled(localRequire, mod, mod.exports, path.dirname(fullPath), fullPath);
  return mod.exports;
}

function assertFileContains(rel, snippet) {
  const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  assert.ok(
    text.includes(snippet),
    `${rel} should include ${JSON.stringify(snippet)}`
  );
}

function assertFileNotContains(rel, snippet) {
  const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  assert.ok(
    !text.includes(snippet),
    `${rel} should not include ${JSON.stringify(snippet)}`
  );
}

async function run() {
  store.clear();
  clearModuleCache();

  // --- Production flags OFF ---
  const feature = loadAppModule('config/featureFlags.js');
  assert.strictEqual(feature.PREMIUM_ENABLED, false);
  assert.strictEqual(feature.AI_QUOTA_ENABLED, false);
  assert.strictEqual(feature.AI_DAILY_PLAN_ENABLED, false);
  assert.strictEqual(feature.CLOUD_AUTH_ENABLED, false);
  assert.strictEqual(feature.CLOUD_SYNC_ENABLED, false);
  assert.strictEqual(feature.CLOUD_MIGRATION_ENABLED, false);
  assert.strictEqual(feature.MUSIC_HUB_ENABLED, false);
  const voice = loadAppModule('config/voiceFlags.js');
  assert.strictEqual(voice.VOICE_COACHING_ENABLED, false);
  assert.strictEqual(voice.COACH_PERSONALITIES_ENABLED, false);

  // --- Navigation wiring ---
  const nav = loadAppModule('navigation/navigationHelpers.js');
  assert.ok(nav.ROOT_SCREENS.has('ForgotPassword'));
  assert.ok(nav.ROOT_SCREENS.has('Paywall'));
  assert.ok(nav.ROOT_SCREENS.has('VoiceCoach'));
  assert.ok(nav.ROOT_SCREENS.has('MusicHub'));
  assert.ok(nav.TAB_SCREENS.has('Coach'));
  assert.ok(!nav.TAB_SCREENS.has('AICoach'));
  assertFileNotContains('screens/VoiceCoachScreen.js', "'AICoach'");
  assertFileContains('screens/VoiceCoachScreen.js', "'Coach'");

  // --- History never hidden ---
  const premium = loadAppModule('utils/premium.js');
  const items = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
  assert.deepStrictEqual(premium.limitHistoryForFree(items, false), items);
  assert.strictEqual(premium.getHiddenHistoryCount(items, false), 0);
  assertFileNotContains(
    'screens/JournalScreen.js',
    'Free plan shows your latest'
  );
  assertFileNotContains(
    'screens/MoodTrackerScreen.js',
    'Free plan shows your latest'
  );

  // --- Entitlements / crisis ---
  const entitlements = loadAppModule('config/proEntitlements.js');
  assert.strictEqual(entitlements.FREE_AI_QUOTA.limit, 10);
  assert.strictEqual(entitlements.PRO_AI_QUOTA.limit, 40);
  assert.strictEqual(entitlements.PRO_PRICING.monthly.priceUsd, 4.99);
  assert.strictEqual(entitlements.PRO_PRICING.yearly.priceUsd, 39.99);
  assert.strictEqual(entitlements.hasEntitlement('CRISIS_SOS', false), true);
  assert.strictEqual(
    entitlements.hasEntitlement('JOURNAL_HISTORY_UNLIMITED', false),
    true
  );

  // --- Purchases never fake success ---
  const purchases = loadAppModule('services/purchasesService.js');
  purchases.__resetPurchasesCacheForTests();
  const purchase = await purchases.purchasePackage({ planId: 'monthly' });
  assert.strictEqual(purchase.success, false);
  const status = await purchases.checkPremiumStatus();
  assert.strictEqual(status.isPremium, false);

  // --- Music / voice architecture (file-level; avoid requiring binary audio assets) ---
  assertFileContains('architecture/musicVoice.js', 'Pause on SOS');
  assertFileContains('architecture/musicVoice.js', 'duck');
  assertFileContains('services/musicPlayerService.js', 'duckMusicForVoiceCoach');
  assertFileContains('services/voiceSessionService.js', 'duckMusicForVoiceCoach');
  assert.strictEqual(voice.isVoiceCoachingEnabled(), false);
  const music = loadAppModule('config/musicFlags.js');
  assert.strictEqual(music.isMusicHubEnabled(), false);

  // --- Design tokens ---
  const screenCommon = loadAppModule('utils/screenCommon.js');
  assert.strictEqual(screenCommon.GhostSpacing.minTouchTarget, 44);
  assert.ok(screenCommon.GhostTypography.title.fontSize >= 20);

  // --- Staging isolation ---
  const stagingGuard = loadAppModule('config/stagingGuard.js');
  assert.strictEqual(
    stagingGuard.validateCoachApiUrlForEnv(
      'https://ghostmode-backend-production.up.railway.app'
    ).ok,
    true
  ); // non-staging env allows (appEnv unspecified)
  process.env.EXPO_PUBLIC_APP_ENV = 'staging';
  clearModuleCache();
  const stagingGuard2 = loadAppModule('config/stagingGuard.js');
  assert.strictEqual(
    stagingGuard2.validateCoachApiUrlForEnv(
      'https://ghostmode-backend-production.up.railway.app'
    ).ok,
    false
  );
  assert.strictEqual(
    stagingGuard2.validateCoachApiUrlForEnv('').reason,
    'staging_api_url_missing'
  );
  assert.strictEqual(
    stagingGuard2.validateCoachApiUrlForEnv(
      'https://ghostmode-staging.example.com'
    ).ok,
    true
  );
  assert.strictEqual(
    stagingGuard2.validateFirebaseProjectForEnv('prod-project').ok,
    false
  );
  // Unapproved allowlist must fail even if project matches allowlist.
  process.env.EXPO_PUBLIC_STAGING_FIREBASE_PROJECT_ID = 'ghost-mode-ai-staging';
  clearModuleCache();
  const stagingGuard3 = loadAppModule('config/stagingGuard.js');
  assert.strictEqual(
    stagingGuard3.validateFirebaseProjectForEnv('ghost-mode-ai-staging').ok,
    false
  );
  assert.strictEqual(
    stagingGuard3.validateFirebaseProjectForEnv('ghost-mode-ai-staging').reason,
    'staging_firebase_allowlist_not_approved'
  );
  // Approved exclusive staging project.
  process.env.EXPO_PUBLIC_STAGING_FIREBASE_PROJECT_ID = 'ghost-mode-ai-dev';
  clearModuleCache();
  const stagingGuard4 = loadAppModule('config/stagingGuard.js');
  assert.strictEqual(
    stagingGuard4.APPROVED_STAGING_FIREBASE_PROJECT_ID,
    'ghost-mode-ai-dev'
  );
  assert.strictEqual(
    stagingGuard4.validateFirebaseProjectForEnv('ghost-mode-ai-dev').ok,
    true
  );
  assert.strictEqual(
    stagingGuard4.validateFirebaseProjectForEnv('other-project').ok,
    false
  );
  delete process.env.EXPO_PUBLIC_APP_ENV;
  delete process.env.EXPO_PUBLIC_STAGING_FIREBASE_PROJECT_ID;
  clearModuleCache();

  // --- Legal drafts ---
  const legal = loadAppModule('content/legalDocuments.js');
  assert.strictEqual(legal.LEGAL_DOCUMENTS_ARE_DRAFTS, true);
  assert.ok(/DRAFT/i.test(legal.LEGAL_DOCUMENTS.privacy.highlight));
  assert.ok(/DRAFT/i.test(legal.LEGAL_DOCUMENTS.terms.highlight));
  assert.ok(
    legal.LEGAL_DOCUMENTS.privacy.sections.some((s) =>
      /microphone|voice/i.test(s.title + s.body)
    )
  );

  // --- Expo / EAS config ---
  const appConfig = loadAppModule('app.config.js');
  const expo = appConfig.default?.expo || appConfig.expo;
  assert.strictEqual(expo.ios.bundleIdentifier, 'com.mjjones.ghostmode');
  // react-native-purchases has no Expo config plugin — must NOT be listed.
  assert.ok(
    !(expo.plugins || []).some(
      (p) => p === 'react-native-purchases' || p?.[0] === 'react-native-purchases'
    ),
    'react-native-purchases must not be an Expo config plugin entry'
  );
  const eas = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8')
  );
  assert.ok(eas.build.staging, 'staging EAS profile required');
  assert.strictEqual(eas.build.staging.env.EXPO_PUBLIC_APP_ENV, 'staging');
  assert.strictEqual(
    eas.build.staging.env.EXPO_PUBLIC_USE_DEMO_PURCHASES,
    'true'
  );
  assert.ok(
    !eas.build.staging.env.EXPO_PUBLIC_COACH_API_URL ||
      !String(eas.build.staging.env.EXPO_PUBLIC_COACH_API_URL).includes(
        'production'
      )
  );
  assert.ok(eas.build.production, 'production profile preserved');
  assert.ok(
    String(eas.build.production.env.EXPO_PUBLIC_COACH_API_URL).includes(
      'ghostmode-backend-production'
    ),
    'production profile left pointing at production API'
  );
  assert.strictEqual(
    eas.submit.production.ios.bundleIdentifier,
    'com.mjjones.ghostmode'
  );

  // --- Docs present ---
  for (const doc of [
    'docs/BATCH9_RELEASE_SETUP.md',
    'docs/BATCH9_DEVICE_QA.md',
    'docs/BATCH9_COST_ANALYSIS.md',
    'docs/BATCH10_CHECKLIST.md',
    'docs/BATCH8_APP_STORE_SETUP.md',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, doc)), doc);
  }

  // Backend spending suite
  const spending = spawnSync(
    process.execPath,
    ['backend/test-batch9-spending.js'],
    { cwd: ROOT, encoding: 'utf8' }
  );
  if (spending.status !== 0) {
    console.error(spending.stdout, spending.stderr);
    throw new Error('backend/test-batch9-spending failed');
  }

  // --- Release status object ---
  const batch9 = loadAppModule('architecture/batch9Integration.js');
  const release = batch9.getBatch9ReleaseStatus();
  assert.strictEqual(release.batch, 9);
  assert.ok(release.integrated.length >= 10);
  assert.ok(release.blockers.length >= 3);
  assert.ok(release.activationSequence.length >= 5);
  assert.strictEqual(release.flags.PREMIUM_ENABLED, false);
  assert.strictEqual(release.pricing.monthlyUsd, 4.99);

  // --- Dependency compatibility (package engines / purchases) ---
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.dependencies['react-native-purchases']);
  assert.ok(pkg.dependencies.expo);
  assert.ok(pkg.scripts['test:batch9']);

  const backendPkg = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'backend/package.json'), 'utf8')
  );
  assert.ok(backendPkg.dependencies['@apple/app-store-server-library']);
  assert.ok(backendPkg.dependencies['firebase-admin']);

  // --- Backend Batch 8 security still green ---
  const backend = spawnSync(
    process.execPath,
    ['backend/test-batch8-premium.js'],
    { cwd: ROOT, encoding: 'utf8' }
  );
  if (backend.status !== 0) {
    console.error(backend.stdout, backend.stderr);
    throw new Error('backend/test-batch8-premium failed under Batch 9');
  }

  console.log('test-batch9-integration: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});

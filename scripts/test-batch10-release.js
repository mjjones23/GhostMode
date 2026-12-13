/**
 * Batch 10 release-prep tests: provisional limits, staging isolation, docs, flags OFF.
 * No paid API calls, purchases, or credential access.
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

const mocks = {
  'expo-constants': {
    __esModule: true,
    default: { expoConfig: { extra: { coachApiUrl: '', appEnv: 'unspecified' } } },
  },
  'react-native': {
    Platform: { OS: 'ios', select: (o) => o.ios || o.default },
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

async function run() {
  clearModuleCache();

  const feature = loadAppModule('config/featureFlags.js');
  assert.strictEqual(feature.PREMIUM_ENABLED, false);
  assert.strictEqual(feature.AI_QUOTA_ENABLED, false);
  assert.strictEqual(feature.CLOUD_AUTH_ENABLED, false);
  assert.strictEqual(feature.MUSIC_HUB_ENABLED, false);

  const entitlements = loadAppModule('config/proEntitlements.js');
  assert.strictEqual(entitlements.FREE_AI_QUOTA.limit, 10);
  assert.strictEqual(entitlements.PRO_AI_QUOTA.limit, 40);
  assert.strictEqual(entitlements.PRO_PRICING.monthly.priceUsd, 4.99);
  assert.strictEqual(entitlements.PRO_PRICING.yearly.priceUsd, 39.99);

  const batch10 = loadAppModule('architecture/batch10Release.js');
  const status = batch10.getBatch10Status();
  assert.strictEqual(status.batch, 10);
  assert.strictEqual(status.baseCommit, '13e47d72');
  assert.strictEqual(status.provisionalStaging.proAi.limit, 40);
  assert.strictEqual(status.provisionalStaging.freeAi.limit, 10);
  assert.strictEqual(status.provisionalStaging.globalDailyUnits, 100);
  assert.strictEqual(status.provisionalStaging.globalMonthlyUnits, 1000);
  assert.strictEqual(status.provisionalStaging.estimatedUsdPerDay, 2);
  assert.strictEqual(status.provisionalStaging.estimatedUsdPerMonth, 20);
  assert.strictEqual(status.provisionalStaging.paidApiAccessEnabled, false);
  assert.strictEqual(status.provisionalStaging.approvedForProduction, false);
  assert.ok(status.spendUnitExplainer.includes('$0.02'));
  assert.strictEqual(
    status.firstManualStep.id,
    'railway_staging_environment'
  );
  assert.strictEqual(
    status.approvedStagingFirebaseProjectId,
    'ghost-mode-ai-dev'
  );

  process.env.EXPO_PUBLIC_APP_ENV = 'staging';
  process.env.EXPO_PUBLIC_STAGING_FIREBASE_PROJECT_ID = 'ghost-mode-ai-dev';
  clearModuleCache();
  const staging = loadAppModule('config/stagingGuard.js');
  assert.strictEqual(
    staging.validateCoachApiUrlForEnv(
      'https://ghostmode-backend-production.up.railway.app'
    ).ok,
    false
  );
  assert.strictEqual(
    staging.validateFirebaseProjectForEnv('ghost-mode-ai-dev').ok,
    true
  );
  assert.strictEqual(
    staging.APPROVED_STAGING_FIREBASE_PROJECT_ID,
    'ghost-mode-ai-dev'
  );
  delete process.env.EXPO_PUBLIC_APP_ENV;
  delete process.env.EXPO_PUBLIC_STAGING_FIREBASE_PROJECT_ID;
  clearModuleCache();

  const eas = JSON.parse(fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8'));
  assert.strictEqual(eas.build.staging.env.EXPO_PUBLIC_APP_ENV, 'staging');
  assert.ok(
    String(eas.build.production.env.EXPO_PUBLIC_COACH_API_URL).includes(
      'ghostmode-backend-production'
    )
  );

  for (const doc of [
    'docs/BATCH10_CHECKLIST.md',
    'docs/BATCH10_RELEASE_READINESS.md',
    'docs/BATCH10_STAGING_ENV.md',
    'docs/BATCH10_STAGING_PROVISIONING.md',
    'docs/BATCH10_DEVICE_QA.md',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, doc)), doc);
  }

  // Expo config must resolve (RevenueCat is autolinked, not a config plugin).
  const appConfig = loadAppModule('app.config.js');
  const expo = appConfig.default?.expo || appConfig.expo;
  assert.ok(
    !(expo.plugins || []).some(
      (p) => p === 'react-native-purchases' || p?.[0] === 'react-native-purchases'
    )
  );
  assert.strictEqual(expo.ios.bundleIdentifier, 'com.mjjones.ghostmode');
  assert.strictEqual(expo.name, 'Ghost Mode');

  process.env.EXPO_PUBLIC_APP_ENV = 'staging';
  clearModuleCache();
  const stagingAppConfig = loadAppModule('app.config.js');
  const stagingExpo = stagingAppConfig.default?.expo || stagingAppConfig.expo;
  assert.strictEqual(stagingExpo.name, 'Ghost Mode Staging');
  assert.strictEqual(
    stagingExpo.ios.bundleIdentifier,
    'com.mjjones.ghostmode.staging'
  );
  assert.strictEqual(stagingExpo.android.package, 'com.ghostmode.app.staging');
  delete process.env.EXPO_PUBLIC_APP_ENV;
  clearModuleCache();

  assert.strictEqual(eas.build.staging.env.EXPO_PUBLIC_USE_DEMO_PURCHASES, 'true');
  assert.strictEqual(eas.build.staging.environment, 'preview');
  assert.ok(
    String(eas.build.staging.env.EXPO_PUBLIC_COACH_API_URL).includes(
      'ghostmode-backend-staging'
    )
  );
  assert.ok(
    !String(eas.build.staging.env.EXPO_PUBLIC_COACH_API_URL).includes(
      'ghostmode-backend-production'
    )
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.dependencies['react-native-purchases']);

  // .env must not be tracked
  const trackedEnv = spawnSync('git', ['ls-files', '.env', 'backend/.env'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.strictEqual(String(trackedEnv.stdout || '').trim(), '');

  const legal = loadAppModule('content/legalDocuments.js');
  assert.strictEqual(legal.LEGAL_DOCUMENTS_ARE_DRAFTS, true);

  console.log('test-batch10-release: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});

/**
 * Batch 11 — staging cloud auth, quota fail-closed, local progress linking.
 * Does not print credentials or call paid APIs.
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
  getItem: async (key) => (store.has(key) ? store.get(key) : null),
  setItem: async (key, value) => {
    store.set(key, String(value));
  },
  removeItem: async (key) => {
    store.delete(key);
  },
};

const mocks = {
  'expo-constants': {
    __esModule: true,
    default: { expoConfig: { extra: { firebase: {} } } },
  },
  '@react-native-async-storage/async-storage': {
    __esModule: true,
    default: AsyncStorageMock,
  },
  'react-native': {
    Platform: { OS: 'ios', select: (spec) => spec.ios || spec.default },
  },
  expo: {},
  'expo-crypto': {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    digestStringAsync: async () => 'hash',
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

function clearStagingEnv() {
  [
    'EXPO_PUBLIC_APP_ENV',
    'EXPO_PUBLIC_CLOUD_AUTH_ENABLED',
    'EXPO_PUBLIC_CLOUD_SYNC_ENABLED',
    'EXPO_PUBLIC_AI_QUOTA_ENABLED',
    'EXPO_PUBLIC_PREMIUM_ENABLED',
    'EXPO_PUBLIC_MUSIC_HUB_ENABLED',
    'EXPO_PUBLIC_VOICE_COACHING_ENABLED',
    'EXPO_PUBLIC_COACH_PERSONALITIES_ENABLED',
    'EXPO_PUBLIC_FIREBASE_API_KEY',
    'EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN',
    'EXPO_PUBLIC_FIREBASE_PROJECT_ID',
    'EXPO_PUBLIC_FIREBASE_APP_ID',
    'EXPO_PUBLIC_STAGING_FIREBASE_PROJECT_ID',
    'EAS_BUILD',
  ].forEach((key) => {
    delete process.env[key];
  });
}

function scanTrackedSecrets() {
  const listed = spawnSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(listed.status, 0);
  const files = String(listed.stdout || '')
    .split(/\r?\n/)
    .filter(Boolean);
  const patterns = [
    /BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY/,
    /"type"\s*:\s*"service_account"/,
    /sk-[A-Za-z0-9]{20,}/,
  ];
  files.forEach((rel) => {
    if (rel === '.env' || rel === 'backend/.env') {
      assert.fail(`${rel} is tracked`);
    }
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) return;
    let text = '';
    try {
      text = fs.readFileSync(full, 'utf8');
    } catch {
      return;
    }
    patterns.forEach((pattern) => {
      assert.ok(!pattern.test(text), `secret pattern in ${rel}`);
    });
  });
}

async function run() {
  const cloudSource = fs.readFileSync(path.join(ROOT, 'config/cloudFlags.js'), 'utf8');
  assert.ok(cloudSource.includes('process.env.EXPO_PUBLIC_CLOUD_AUTH_ENABLED'));
  assert.ok(!cloudSource.includes('process.env[name]'));

  const aiSource = fs.readFileSync(path.join(ROOT, 'services/aiService.js'), 'utf8');
  assert.ok(aiSource.includes('getAuthHeaders'));
  assert.ok(aiSource.includes('forceRefresh: true'));
  assert.ok(aiSource.includes('if (enforceQuota)'));

  clearStagingEnv();
  clearModuleCache();
  const flags = loadAppModule('config/cloudFlags.js');
  const premium = loadAppModule('config/premiumFlags.js');
  const music = loadAppModule('config/musicFlags.js');
  const voice = loadAppModule('config/voiceFlags.js');
  const firebase = loadAppModule('config/firebaseConfig.js');
  assert.strictEqual(flags.CLOUD_AUTH_ENABLED, false);
  assert.strictEqual(flags.CLOUD_SYNC_ENABLED, false);
  assert.strictEqual(flags.isCloudAuthEnabled(), false);
  assert.strictEqual(flags.isCloudSyncEnabled(), false);
  assert.strictEqual(premium.PREMIUM_ENABLED, false);
  assert.strictEqual(premium.isPremiumFeaturesEnabled(), false);
  assert.strictEqual(premium.isAiQuotaEnabled(), false);
  assert.strictEqual(music.MUSIC_HUB_ENABLED, false);
  assert.strictEqual(music.isMusicHubEnabled(), false);
  assert.strictEqual(voice.VOICE_COACHING_ENABLED, false);
  assert.strictEqual(voice.isVoiceCoachingEnabled(), false);
  assert.strictEqual(firebase.isFirebaseConfigured(), false);

  process.env.EXPO_PUBLIC_APP_ENV = 'staging';
  process.env.EXPO_PUBLIC_CLOUD_AUTH_ENABLED = 'true';
  process.env.EXPO_PUBLIC_AI_QUOTA_ENABLED = 'true';
  process.env.EXPO_PUBLIC_MUSIC_HUB_ENABLED = 'true';
  process.env.EXPO_PUBLIC_VOICE_COACHING_ENABLED = 'true';
  process.env.EXPO_PUBLIC_COACH_PERSONALITIES_ENABLED = 'true';
  process.env.EXPO_PUBLIC_STAGING_FIREBASE_PROJECT_ID = 'ghost-mode-ai-dev';
  process.env.EXPO_PUBLIC_FIREBASE_API_KEY = 'test-public-key';
  process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN = 'ghost-mode-ai-dev.firebaseapp.com';
  process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID = 'ghost-mode-ai-dev';
  process.env.EXPO_PUBLIC_FIREBASE_APP_ID = '1:test:web:test';
  clearModuleCache();

  const stagingFlags = loadAppModule('config/cloudFlags.js');
  const stagingPremium = loadAppModule('config/premiumFlags.js');
  const stagingMusic = loadAppModule('config/musicFlags.js');
  const stagingVoice = loadAppModule('config/voiceFlags.js');
  const stagingFirebase = loadAppModule('config/firebaseConfig.js');
  const aiQuota = loadAppModule('utils/aiQuota.js');
  const auth = loadAppModule('utils/authService.js');
  assert.strictEqual(stagingFlags.CLOUD_AUTH_ENABLED, false);
  assert.strictEqual(stagingFlags.isCloudAuthEnabled(), true);
  assert.strictEqual(stagingFlags.isCloudSyncEnabled(), false);
  assert.strictEqual(stagingPremium.PREMIUM_ENABLED, false);
  assert.strictEqual(stagingPremium.isPremiumFeaturesEnabled(), false);
  assert.strictEqual(stagingPremium.isAiQuotaEnabled(), true);
  assert.strictEqual(aiQuota.clientShouldEnforceQuota(false), true);
  assert.strictEqual(stagingMusic.MUSIC_HUB_ENABLED, false);
  assert.strictEqual(stagingMusic.isMusicHubEnabled(), true);
  assert.strictEqual(stagingVoice.isVoiceCoachingEnabled(), true);
  assert.strictEqual(stagingVoice.isCoachPersonalitiesEnabled(), true);
  assert.strictEqual(stagingVoice.HANDS_FREE_VOICE_ENABLED, false);
  assert.strictEqual(stagingFirebase.isFirebaseConfigured(), true);
  assert.strictEqual(stagingFirebase.getAuthMode(), 'firebase');
  assert.ok(!String(stagingFirebase.firebaseConfig.apiKey).includes('AIza'));

  delete process.env.EXPO_PUBLIC_FIREBASE_APP_ID;
  clearModuleCache();
  const missingApp = loadAppModule('config/firebaseConfig.js');
  assert.strictEqual(missingApp.isFirebaseConfigured(), false);

  const authFresh = loadAppModule('utils/authService.js');
  assert.strictEqual(
    authFresh.resolveCloudLoginFailure({
      cloudCode: 'auth/invalid-credential',
      localPasswordOk: true,
    }),
    'link-local'
  );
  assert.strictEqual(
    authFresh.resolveCloudLoginFailure({
      cloudCode: 'auth/wrong-password',
      localPasswordOk: false,
    }),
    'deny'
  );
  assert.strictEqual(
    authFresh.resolveCloudLoginFailure({
      cloudCode: 'auth/network-request-failed',
      localPasswordOk: true,
    }),
    'local-offline'
  );
  assert.strictEqual(
    auth.resolveCloudLoginFailure({
      cloudCode: 'auth/user-disabled',
      localPasswordOk: true,
    }),
    'deny'
  );

  store.clear();
  const scope = loadAppModule('utils/accountScope.js');
  await AsyncStorageMock.setItem(
    '@ghostmode/a/local:person@example.com/journal',
    '{"entries":[1]}'
  );
  const copied = await scope.copyScopedRecoveryData({
    fromScopeId: 'local:person@example.com',
    toScopeId: 'firebaseUid1',
    signedInEmail: 'person@example.com',
    logicalKeys: ['@ghostmode/journal'],
    consent: true,
  });
  assert.strictEqual(copied.ok, true);
  assert.strictEqual(copied.copied, 1);
  assert.strictEqual(copied.sourcePreserved, true);
  assert.strictEqual(
    await AsyncStorageMock.getItem('@ghostmode/a/local:person@example.com/journal'),
    '{"entries":[1]}'
  );
  const foreign = await scope.copyScopedRecoveryData({
    fromScopeId: 'local:person@example.com',
    toScopeId: 'firebaseUid2',
    signedInEmail: 'other@example.com',
    logicalKeys: ['@ghostmode/journal'],
    consent: true,
  });
  assert.strictEqual(foreign.ok, false);
  const noConsent = await scope.copyScopedRecoveryData({
    fromScopeId: 'local:person@example.com',
    toScopeId: 'firebaseUid3',
    signedInEmail: 'person@example.com',
    logicalKeys: ['@ghostmode/journal'],
    consent: false,
  });
  assert.strictEqual(noConsent.ok, false);

  const allowance = aiQuota.formatQuotaAllowance({
    pro: false,
    remaining: 7,
    limit: 10,
    nextRestoreAt: Date.now() + 60 * 60 * 1000,
  });
  assert.ok(allowance.includes('7 of 10'));
  assert.ok(allowance.startsWith('Free:'));
  assert.ok(
    fs.readFileSync(path.join(ROOT, 'backend/quotaStore.js'), 'utf8').includes('nextRestoreAt')
  );

  const eas = JSON.parse(fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8'));
  const stagingEnv = eas.build.staging.env;
  assert.strictEqual(stagingEnv.EXPO_PUBLIC_APP_ENV, 'staging');
  assert.strictEqual(stagingEnv.EXPO_PUBLIC_CLOUD_AUTH_ENABLED, 'true');
  assert.strictEqual(stagingEnv.EXPO_PUBLIC_AI_QUOTA_ENABLED, 'true');
  assert.strictEqual(stagingEnv.EXPO_PUBLIC_USE_DEMO_PURCHASES, 'true');
  assert.strictEqual(stagingEnv.EXPO_PUBLIC_MUSIC_HUB_ENABLED, 'true');
  assert.strictEqual(stagingEnv.EXPO_PUBLIC_VOICE_COACHING_ENABLED, 'true');
  assert.strictEqual(stagingEnv.EXPO_PUBLIC_COACH_PERSONALITIES_ENABLED, 'true');
  assert.ok(!stagingEnv.EXPO_PUBLIC_PREMIUM_ENABLED);
  assert.ok(!stagingEnv.EXPO_PUBLIC_CLOUD_SYNC_ENABLED);
  assert.strictEqual(
    stagingEnv.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
    'ghost-mode-ai-dev'
  );
  assert.ok(
    String(stagingEnv.EXPO_PUBLIC_COACH_API_URL).includes('ghostmode-backend-staging')
  );
  assert.ok(
    !String(stagingEnv.EXPO_PUBLIC_COACH_API_URL).includes('ghostmode-backend-production')
  );
  assert.strictEqual(eas.build.staging.ios.simulator, false);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.dependencies['react-native-purchases'], '11.1.1');

  process.env.EXPO_PUBLIC_APP_ENV = 'staging';
  process.env.EAS_BUILD = 'true';
  delete process.env.EXPO_PUBLIC_FIREBASE_API_KEY;
  delete process.env.EXPO_PUBLIC_FIREBASE_APP_ID;
  clearModuleCache();
  assert.throws(() => loadAppModule('app.config.js'), /Firebase client config/);

  scanTrackedSecrets();
  clearStagingEnv();
  console.log('test-batch11-iphone-qa: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});

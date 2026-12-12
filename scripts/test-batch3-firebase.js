/**
 * Batch 3 Firebase connection tests (no network / no live Auth).
 * Run: node scripts/test-batch3-firebase.js
 */
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const Module = require('module');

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
  'expo-crypto': {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    digestStringAsync: async (_alg, value) => `hash:${value}`,
  },
  'expo-constants': {
    __esModule: true,
    default: { expoConfig: { extra: { coachApiUrl: '' } } },
  },
};

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (mocks[request]) return mocks[request];
  return origLoad.call(this, request, parent, isMain);
};

const cache = new Map();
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
    if (request.startsWith('.')) {
      let resolved = path.resolve(path.dirname(fullPath), request);
      if (!resolved.endsWith('.js')) resolved = `${resolved}.js`;
      if (fs.existsSync(resolved)) {
        return loadAppModule(path.relative(ROOT, resolved));
      }
    }
    return require(request);
  };
  compiled(localRequire, mod, mod.exports, path.dirname(fullPath), fullPath);
  cache.set(normalized, mod.exports);
  return mod.exports;
}

async function run() {
  // Dependency present
  const pkg = require('../package.json');
  assert.ok(pkg.dependencies.firebase, 'firebase dependency missing');

  // SDK importable
  const firebaseAppSdk = require('firebase/app');
  assert.ok(typeof firebaseAppSdk.initializeApp === 'function');
  const firebaseAuth = require('firebase/auth');
  assert.ok(typeof firebaseAuth.initializeAuth === 'function');
  const firestore = require('firebase/firestore');
  assert.ok(typeof firestore.getFirestore === 'function');

  // RN persistence helper (official export or Ghost Mode AsyncStorage fallback)
  const { createReactNativeAuthPersistence } = loadAppModule(
    'utils/firebaseRnPersistence.js'
  );
  const persistence = createReactNativeAuthPersistence(AsyncStorageMock);
  assert.ok(persistence.persistence);
  assert.ok(
    persistence.source === 'firebase' || persistence.source === 'ghostmode-fallback'
  );

  const flags = loadAppModule('config/cloudFlags.js');
  assert.strictEqual(flags.CLOUD_AUTH_ENABLED, false);
  assert.strictEqual(flags.CLOUD_SYNC_ENABLED, false);
  assert.strictEqual(flags.CLOUD_MIGRATION_ENABLED, false);

  const cfg = loadAppModule('config/firebaseConfig.js');
  assert.strictEqual(cfg.isFirebaseConfigured(), false);
  assert.strictEqual(cfg.getAuthMode(), 'local');
  assert.strictEqual(cfg.USE_LOCAL_AUTH, true);

  const authService = loadAppModule('services/cloudAuthService.js');
  const status = authService.getCloudAuthStatus();
  assert.strictEqual(status.flagEnabled, false);
  assert.strictEqual(status.ready, false);
  assert.strictEqual(status.mode, 'local');
  assert.strictEqual(status.persistence, 'react-native-async-storage');

  const init = await authService.initCloudAuth();
  assert.strictEqual(init.ok, false);
  assert.strictEqual(init.reason, 'cloud_auth_inactive');

  // Local accounts still work
  store.clear();
  const localAuth = loadAppModule('utils/authService.js');
  const signup = await localAuth.signUpUser({
    name: 'Batch3',
    email: 'batch3@example.com',
    password: 'secret12',
  });
  assert.strictEqual(signup.ok, true);
  assert.strictEqual(signup.mode, 'local');
  assert.ok(String(signup.user.uid).startsWith('local:'));

  const firestoreSync = loadAppModule('services/firestoreSyncService.js');
  const fsStatus = firestoreSync.getFirestoreSyncStatus();
  assert.strictEqual(fsStatus.syncEnabled, false);
  assert.strictEqual(fsStatus.migrationEnabled, false);

  const upload = await firestoreSync.uploadAccountDataToFirestore('test-uid');
  assert.strictEqual(upload.skipped, true);

  // Rules + firebase.json exist
  assert.ok(fs.existsSync(path.join(ROOT, 'firestore.rules')));
  assert.ok(fs.existsSync(path.join(ROOT, 'firebase.json')));
  const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  assert.ok(rules.includes('request.auth.uid == uid'));
  assert.ok(rules.includes('passwordHash'));

  // .env is gitignored; .env.example has placeholders only
  const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.ok(gitignore.split(/\r?\n/).includes('.env'));
  const envExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
  assert.ok(envExample.includes('EXPO_PUBLIC_FIREBASE_API_KEY='));
  // Placeholders only — no live Firebase web API key material in example env.
  assert.ok(!/EXPO_PUBLIC_FIREBASE_API_KEY=\s*AIza/m.test(envExample));
  assert.ok(!/EXPO_PUBLIC_FIREBASE_APP_ID=\s*1:/m.test(envExample));

  console.log('test-batch3-firebase: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});

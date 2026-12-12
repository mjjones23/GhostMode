/**
 * Batch 4 — cloud auth / sync / migration / offline / security helpers.
 * Flags stay OFF in production modules; tests use isolated overrides only.
 *
 * Run: node scripts/test-batch4-cloud-accounts.js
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

function clearModuleCache() {
  cache.clear();
}

function applyTestFlags(overrides) {
  const flags = loadAppModule('config/cloudFlags.js');
  if (!overrides) flags.__clearCloudFlagOverridesForTests();
  else flags.__setCloudFlagOverridesForTests(overrides);
  return flags;
}

async function seedLocalSyntheticAccount() {
  store.clear();
  // Keep flag module cache so active test overrides remain on the same instance.
  const storage = loadAppModule('utils/storage.js');
  const signup = await storage.registerLocalUser({
    name: 'Batch4',
    email: 'batch4@example.com',
    password: 'secret12',
  });
  assert.strictEqual(signup.ok, true);
  await storage.saveJournalEntries([
    { id: 'j1', text: 'Day one', createdAt: '2026-01-01T12:00:00.000Z' },
    { id: 'j2', text: 'Day two', createdAt: '2026-01-02T12:00:00.000Z' },
  ]);
  await storage.saveMoodLogs([
    { id: 'm1', mood: 'okay', createdAt: '2026-01-01T12:00:00.000Z' },
  ]);
  await storage.saveNoContactStart('2026-01-01');
  await storage.saveMainGoal('heal');
  await storage.saveReasons([{ id: 'r1', text: 'For my peace', createdAt: '2026-01-01T12:00:00.000Z' }]);
  await storage.saveDailyPlans({ '2026-01-01': { completed: true } });
  await storage.saveAchievementsState({ unlocked: ['first-day'], version: 1 });
  await storage.saveCoachMemoryEnabled(true);
  await storage.saveCoachMemories([
    { id: 'mem1', text: 'I prefer short replies', createdAt: '2026-01-01T12:00:00.000Z' },
  ]);
  await storage.saveReminderSettings({ enabled: true, time: '09:00' });
  return storage;
}

async function run() {
  // --- Production flags remain disabled ---
  clearModuleCache();
  const flags = loadAppModule('config/cloudFlags.js');
  assert.strictEqual(flags.CLOUD_AUTH_ENABLED, false);
  assert.strictEqual(flags.CLOUD_SYNC_ENABLED, false);
  assert.strictEqual(flags.CLOUD_MIGRATION_ENABLED, false);
  const premium = loadAppModule('config/premiumFlags.js');
  assert.strictEqual(premium.PREMIUM_ENABLED, false);
  assert.strictEqual(premium.AI_QUOTA_ENABLED, false);

  // --- Auth error mapping / redaction ---
  const authErrors = loadAppModule('utils/authErrors.js');
  assert.ok(
    authErrors.mapAuthError({ code: 'auth/wrong-password' }).message.includes('Incorrect')
  );
  const redacted = authErrors.redactForLogs({
    email: 'a@b.com',
    password: 'secret',
    passwordHash: 'abc',
    apiKey: 'key',
    nested: { token: 't', ok: true },
  });
  assert.strictEqual(redacted.password, '[redacted]');
  assert.strictEqual(redacted.passwordHash, '[redacted]');
  assert.strictEqual(redacted.apiKey, '[redacted]');
  assert.strictEqual(redacted.nested.token, '[redacted]');
  assert.strictEqual(redacted.nested.ok, true);

  // --- Local auth still works (session persistence via AsyncStorage) ---
  await seedLocalSyntheticAccount();
  clearModuleCache();
  const authService = loadAppModule('utils/authService.js');
  const login = await authService.loginUser({
    email: 'batch4@example.com',
    password: 'secret12',
  });
  assert.strictEqual(login.ok, true);
  assert.strictEqual(login.mode, 'local');
  const current = await authService.getCurrentUser();
  assert.ok(String(current.uid).startsWith('local:'));
  await authService.logoutUser();
  assert.strictEqual(await authService.getCurrentUser(), null);

  // Password reset / verification inactive while cloud off
  const reset = await authService.sendPasswordResetEmail('batch4@example.com');
  assert.ok(reset.skipped || reset.ok === false);
  const verify = await authService.sendEmailVerification();
  assert.ok(verify.skipped || verify.ok === false);

  // --- Payload never includes credentials; memories respect consent ---
  await seedLocalSyntheticAccount();
  clearModuleCache();
  const migration = loadAppModule('utils/cloudMigration.js');
  const payloadOn = await migration.buildLocalCloudPayload();
  assert.strictEqual(payloadOn.data.coachMemories.length, 1);
  assert.ok(!payloadOn.data.password);
  assert.ok(!payloadOn.data.passwordHash);
  assert.ok(payloadOn.data.achievements);
  assert.ok(Array.isArray(payloadOn.data.reasons));

  const storage = loadAppModule('utils/storage.js');
  await storage.saveCoachMemoryEnabled(false);
  clearModuleCache();
  const migration2 = loadAppModule('utils/cloudMigration.js');
  const payloadOff = await migration2.buildLocalCloudPayload();
  assert.strictEqual(payloadOff.data.coachMemories.length, 0);

  // --- Ownership + dry-run ---
  const ownershipFail = migration2.verifyAccountOwnership({
    cloudUid: 'uid-a',
    signedInUid: 'uid-b',
  });
  assert.strictEqual(ownershipFail.ok, false);
  const ownershipOk = migration2.verifyAccountOwnership({
    localUid: 'local:batch4@example.com',
    cloudUid: 'firebase-uid-1',
    signedInUid: 'firebase-uid-1',
  });
  assert.strictEqual(ownershipOk.ok, true);

  const dry = await migration2.dryRunLocalToCloudMigration('firebase-uid-1');
  assert.strictEqual(dry.ok, true);
  assert.strictEqual(dry.wouldWrite, false);
  assert.ok(dry.counts.journal >= 1);

  // Migration blocked without consent / flags
  const blocked = await migration2.migrateLocalDataToCloud({
    accountId: 'firebase-uid-1',
    signedInUid: 'firebase-uid-1',
    uploader: async () => ({ ok: true }),
    consent: true,
  });
  assert.strictEqual(blocked.skipped, true);

  // --- Backup / rollback / verify (isolated flag override) ---
  clearModuleCache();
  applyTestFlags({
    CLOUD_SYNC_ENABLED: true,
    CLOUD_MIGRATION_ENABLED: true,
  });
  await seedLocalSyntheticAccount();
  const migrationLive = loadAppModule('utils/cloudMigration.js');
  const backup = await migrationLive.backupLocalMigrationSnapshot();
  assert.strictEqual(backup.ok, true);

  // Corrupt local journal then rollback
  const storage2 = loadAppModule('utils/storage.js');
  await storage2.saveJournalEntries([]);
  const rolled = await migrationLive.rollbackLocalMigrationFromBackup();
  assert.strictEqual(rolled.ok, true);
  const restoredJournal = await storage2.loadJournalEntries();
  assert.ok(restoredJournal.length >= 2);

  const noConsent = await migrationLive.migrateLocalDataToCloud({
    accountId: 'firebase-uid-1',
    signedInUid: 'firebase-uid-1',
    uploader: async () => ({ ok: true }),
    consent: false,
  });
  assert.ok(noConsent.error);

  let uploads = 0;
  const migrated = await migrationLive.migrateLocalDataToCloud({
    accountId: 'firebase-uid-1',
    signedInUid: 'firebase-uid-1',
    localUid: 'local:batch4@example.com',
    consent: true,
    uploader: async (id, body) => {
      uploads += 1;
      assert.strictEqual(id, 'firebase-uid-1');
      assert.ok(!body.data.password);
      return { written: true };
    },
  });
  assert.strictEqual(migrated.ok, true);
  assert.strictEqual(uploads, 1);
  assert.strictEqual(migrated.localDataPreserved, true);

  // Retry path
  let attempts = 0;
  const failThenOk = await migrationLive.migrateLocalDataToCloud({
    accountId: 'firebase-uid-1',
    signedInUid: 'firebase-uid-1',
    consent: true,
    maxRetries: 2,
    uploader: async () => {
      attempts += 1;
      if (attempts < 2) throw new Error('transient');
      return { written: true };
    },
  });
  assert.strictEqual(failThenOk.ok, true);
  assert.ok(attempts >= 2);

  // Merge / conflict helpers
  const mergedLocalWins = migrationLive.mergeCloudIntoLocal(
    [{ id: '1', text: 'local', updatedAt: '2026-01-02T00:00:00.000Z' }],
    [{ id: '1', text: 'cloud', updatedAt: '2026-01-01T00:00:00.000Z' }]
  );
  assert.strictEqual(mergedLocalWins[0].text, 'local');

  const mergedTs = migrationLive.mergeByTimestamp(
    [{ id: '1', text: 'local', updatedAt: '2026-01-01T00:00:00.000Z' }],
    [{ id: '1', text: 'cloud', updatedAt: '2026-01-03T00:00:00.000Z' }]
  );
  assert.strictEqual(mergedTs[0].text, 'cloud');

  // Simulated multi-device merge
  const deviceA = [{ id: 'j1', text: 'A', updatedAt: '2026-01-01T00:00:00.000Z' }];
  const deviceB = [
    { id: 'j1', text: 'B', updatedAt: '2026-01-02T00:00:00.000Z' },
    { id: 'j3', text: 'new', updatedAt: '2026-01-02T00:00:00.000Z' },
  ];
  const across = migrationLive.mergeByTimestamp(deviceA, deviceB);
  assert.strictEqual(across.find((x) => x.id === 'j1').text, 'B');
  assert.ok(across.find((x) => x.id === 'j3'));

  // --- Offline queue ---
  clearModuleCache();
  applyTestFlags({ CLOUD_SYNC_ENABLED: true });
  const queue = loadAppModule('services/offlineSyncQueue.js');
  await queue.clearOfflineSyncQueue();
  const enq = await queue.enqueueOfflineSyncOp({ type: 'upload', uid: 'firebase-uid-1' });
  assert.strictEqual(enq.ok, true);
  const flushed = await queue.flushOfflineSyncQueue({
    upload: async () => ({ ok: true }),
  });
  assert.strictEqual(flushed.processed, 1);
  assert.strictEqual(flushed.remaining, 0);

  // Failed write stays for retry
  await queue.enqueueOfflineSyncOp({ type: 'upload', uid: 'firebase-uid-2' });
  const failedFlush = await queue.flushOfflineSyncQueue({
    upload: async () => {
      throw new Error('offline');
    },
    maxAttempts: 3,
  });
  assert.strictEqual(failedFlush.failed, 1);
  assert.strictEqual(failedFlush.remaining, 1);

  // Account switch isolation: enqueue for one uid, then isolate to another drops foreign ops
  await queue.clearOfflineSyncQueue();
  await queue.enqueueOfflineSyncOp({ type: 'upload', uid: 'firebase-uid-1' });
  const isolated = await queue.isolateOfflineSyncQueueForUid('firebase-uid-2');
  assert.ok(isolated.removed >= 1);
  assert.strictEqual(isolated.kept, 0);

  // Enqueue for active uid only; flush must never run a different uid
  await queue.enqueueOfflineSyncOp({ type: 'upload', uid: 'firebase-uid-2' });
  let flushedForeign = 0;
  await queue.flushOfflineSyncQueue({
    activeUid: 'firebase-uid-2',
    upload: async (uid) => {
      assert.strictEqual(uid, 'firebase-uid-2');
      flushedForeign += 1;
      return { ok: true };
    },
  });
  assert.ok(flushedForeign >= 1);

  // Logout isolation clears the queue
  await queue.enqueueOfflineSyncOp({ type: 'upload', uid: 'firebase-uid-2' });
  await queue.isolateOfflineSyncQueueForUid(null);
  assert.strictEqual((await queue.getOfflineSyncQueue()).length, 0);

  // Queue inactive when sync flag off
  clearModuleCache();
  applyTestFlags(null);
  const queueOff = loadAppModule('services/offlineSyncQueue.js');
  const skippedQ = await queueOff.enqueueOfflineSyncOp({
    type: 'upload',
    uid: 'firebase-uid-1',
  });
  assert.strictEqual(skippedQ.skipped, true);

  // --- Firestore sync service gated ---
  clearModuleCache();
  applyTestFlags(null);
  const sync = loadAppModule('services/firestoreSyncService.js');
  const uploadSkipped = await sync.uploadAccountDataToFirestore('firebase-uid-1');
  assert.strictEqual(uploadSkipped.skipped, true);
  const downloadSkipped = await sync.downloadAccountDataFromFirestore('firebase-uid-1');
  assert.strictEqual(downloadSkipped.skipped, true);
  const deleteSkipped = await sync.deleteAccountCloudData('firebase-uid-1');
  assert.strictEqual(deleteSkipped.skipped, true);

  // local uids rejected via upload when flags on
  clearModuleCache();
  applyTestFlags({
    CLOUD_SYNC_ENABLED: true,
    CLOUD_MIGRATION_ENABLED: true,
  });
  const syncOn = loadAppModule('services/firestoreSyncService.js');
  const badUid = await syncOn.uploadAccountDataToFirestore('local:batch4@example.com');
  assert.ok(badUid.error);

  // --- Cloud auth status while inactive ---
  clearModuleCache();
  applyTestFlags(null);
  const cloudAuth = loadAppModule('services/cloudAuthService.js');
  const status = cloudAuth.getCloudAuthStatus();
  assert.strictEqual(status.flagEnabled, false);
  assert.strictEqual(status.ready, false);
  assert.strictEqual(status.productionFlag, false);

  // --- UI / docs / rules files exist ---
  assert.ok(fs.existsSync(path.join(ROOT, 'screens/ForgotPasswordScreen.js')));
  assert.ok(fs.existsSync(path.join(ROOT, 'architecture/appCheckExpo.md')));
  assert.ok(fs.existsSync(path.join(ROOT, 'services/offlineSyncQueue.js')));
  const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  assert.ok(rules.includes('noCredentialFields'));
  assert.ok(rules.includes('request.auth.uid == uid'));

  // App Check doc mentions Expo Go limitation
  const appCheck = fs.readFileSync(path.join(ROOT, 'architecture/appCheckExpo.md'), 'utf8');
  assert.ok(/Expo Go/i.test(appCheck));
  assert.ok(/App Check/i.test(appCheck));

  // Cleanup overrides + confirm production constants
  clearModuleCache();
  const flagsFinal = applyTestFlags(null);
  assert.strictEqual(flagsFinal.CLOUD_AUTH_ENABLED, false);
  assert.strictEqual(flagsFinal.CLOUD_SYNC_ENABLED, false);
  assert.strictEqual(flagsFinal.CLOUD_MIGRATION_ENABLED, false);

  console.log('test-batch4-cloud-accounts: ok');
}

run().catch((error) => {
  console.error(error);
  try {
    applyTestFlags(null);
  } catch {
    // ignore
  }
  process.exit(1);
});

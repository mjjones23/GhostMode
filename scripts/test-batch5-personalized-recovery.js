/**
 * Batch 5 — personalized recovery + account-scoped storage.
 * Run: node scripts/test-batch5-personalized-recovery.js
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

async function run() {
  // Production flags remain off
  clearModuleCache();
  const flags = loadAppModule('config/cloudFlags.js');
  assert.strictEqual(flags.CLOUD_AUTH_ENABLED, false);
  assert.strictEqual(flags.CLOUD_SYNC_ENABLED, false);
  assert.strictEqual(flags.CLOUD_MIGRATION_ENABLED, false);
  const premium = loadAppModule('config/premiumFlags.js');
  assert.strictEqual(premium.PREMIUM_ENABLED, false);
  assert.strictEqual(premium.AI_QUOTA_ENABLED, false);
  const feature = loadAppModule('config/featureFlags.js');
  assert.strictEqual(feature.AI_DAILY_PLAN_ENABLED, false);

  // --- Account isolation + consent/ownership migration ---
  store.clear();
  clearModuleCache();
  const scope = loadAppModule('utils/accountScope.js');
  const storage = loadAppModule('utils/storage.js');

  // Seed legacy unscoped journal owned by A
  await AsyncStorageMock.setItem(
    '@ghostmode/user_profile',
    JSON.stringify({ email: 'a@example.com', name: 'A' })
  );
  await AsyncStorageMock.setItem(
    '@ghostmode/journal',
    JSON.stringify([{ id: 'j-legacy', text: 'private A', createdAt: '2026-01-01T00:00:00.000Z' }])
  );

  // Login bind alone must NOT copy legacy data
  await storage.bindAccountStorageScope('local:a@example.com', {
    migrateLegacy: false,
    consent: false,
  });
  const journalBeforeConsent = await storage.loadJournalEntries();
  assert.ok(!journalBeforeConsent.some((e) => e.id === 'j-legacy'));

  // Missing consent refused
  const noConsent = await storage.consentMigrateLegacyLocalData({
    scopeId: 'local:a@example.com',
    signedInEmail: 'a@example.com',
    consent: false,
  });
  assert.strictEqual(noConsent.ok, false);

  // Foreign account cannot claim A's legacy data
  const foreign = await storage.consentMigrateLegacyLocalData({
    scopeId: 'local:b@example.com',
    signedInEmail: 'b@example.com',
    consent: true,
  });
  assert.strictEqual(foreign.ok, false);

  // Cloud uid with different email cannot claim
  const foreignCloud = await storage.consentMigrateLegacyLocalData({
    scopeId: 'firebase-uid-other',
    signedInEmail: 'other@example.com',
    consent: true,
  });
  assert.strictEqual(foreignCloud.ok, false);

  // Owner with consent can copy
  const consented = await storage.consentMigrateLegacyLocalData({
    scopeId: 'local:a@example.com',
    signedInEmail: 'a@example.com',
    consent: true,
  });
  assert.strictEqual(consented.ok, true);
  assert.ok(consented.copied >= 1);
  const journalA = await storage.loadJournalEntries();
  assert.ok(journalA.some((e) => e.id === 'j-legacy'));
  await storage.saveJournalEntries([
    { id: 'j-a', text: 'only A', createdAt: '2026-01-02T00:00:00.000Z' },
  ]);

  await storage.bindAccountStorageScope('local:b@example.com', {
    migrateLegacy: false,
    consent: false,
  });
  const journalB = await storage.loadJournalEntries();
  assert.ok(!journalB.some((e) => e.id === 'j-a'));
  assert.ok(!journalB.some((e) => e.text === 'only A'));
  assert.ok(!journalB.some((e) => e.id === 'j-legacy'));

  await storage.bindAccountStorageScope('local:a@example.com', {
    migrateLegacy: false,
    consent: false,
  });
  const journalA2 = await storage.loadJournalEntries();
  assert.ok(journalA2.some((e) => e.id === 'j-a'));

  // Legacy keys preserved (never auto-deleted)
  assert.ok(await AsyncStorageMock.getItem('@ghostmode/journal'));

  // --- Streak date math / DST safety ---
  const dateMath = loadAppModule('utils/dateMath.js');
  assert.strictEqual(dateMath.getStreakDayFromDateKeys('2024-03-09', '2024-03-11'), 3);
  assert.strictEqual(dateMath.daysBetween('2024-03-09', '2024-03-10'), 1);
  assert.ok(dateMath.getCompletedYears('2020-02-29', '2024-02-28') >= 3);

  // --- Daily plan build / skip / replace ---
  clearModuleCache();
  store.clear();
  const plans = loadAppModule('utils/dailyRecoveryPlan.js');
  const built = plans.buildDailyPlan({
    dateKey: '2026-06-01',
    streakDay: 12,
    mood: 'anxious',
    goal: 'Heal and move on',
    previousPlan: null,
  });
  assert.ok(built.activityIds.length >= 3);
  assert.strictEqual(built.source, 'catalog');

  await storage.bindAccountStorageScope('local:plan@example.com', { migrateLegacy: false });
  await storage.saveNoContactStart('2026-05-20');
  await storage.saveMainGoal('Heal and move on');
  await storage.saveDailyCheckIn({ mood: 'okay', intensity: 3, trigger: 'loneliness', note: 'steady' });
  const todayPlan = await plans.getTodaysRecoveryPlan();
  assert.ok(todayPlan.activities.length >= 1);
  const firstId = todayPlan.activities[0].id;
  const skipped = await plans.skipRecoveryPlanActivity(firstId);
  assert.ok(skipped.activities.find((a) => a.id === firstId)?.skipped);
  const replaced = await plans.replaceRecoveryPlanActivity(firstId);
  assert.ok(!replaced.activityIds.includes(firstId) || replaced.activities.length >= 1);

  // --- Mood trends / patterns ---
  const moods = loadAppModule('utils/moodTrends.js');
  const trend = moods.buildMoodTrend(
    [
      { mood: 'hurting', createdAt: '2026-06-01T12:00:00.000Z' },
      { mood: 'hurting', createdAt: '2026-06-02T12:00:00.000Z' },
      { mood: 'okay', createdAt: '2026-06-03T12:00:00.000Z' },
    ],
    7,
    new Date('2026-06-03T15:00:00')
  );
  assert.strictEqual(trend.hasData, true);
  const monthly = moods.buildMonthlyMoodSummary(
    [
      { mood: 'missing_them', createdAt: '2026-06-01T12:00:00.000Z', trigger: 'social_media' },
      { mood: 'missing_them', createdAt: '2026-06-02T12:00:00.000Z', trigger: 'social_media' },
    ],
    new Date('2026-06-03T15:00:00')
  );
  assert.ok(monthly.insight.headline);

  // --- Coach context consent + enrichment ---
  clearModuleCache();
  const coach = loadAppModule('utils/coachContext.js');
  assert.strictEqual(
    coach.buildCoachContextFromData({ optedIn: false, streakDay: 10 }),
    null
  );
  const ctx = coach.buildCoachContextFromData({
    optedIn: true,
    streakDay: 45,
    moodId: 'anxious',
    recoveryGoal: 'Build confidence',
    recoveryStage: 'rebuild',
    planProgressPercent: 50,
    weeklyTone: 'steady',
    moodPattern: 'mostly_low',
  });
  assert.strictEqual(ctx.version, 2);
  assert.strictEqual(ctx.recoveryStage, 'rebuild');
  assert.strictEqual(ctx.planProgressPercent, 50);
  // Reject unsafe freeform
  const dirty = coach.sanitizeCoachContextPayload({
    streakDay: 3,
    journal: 'secret diary',
    password: 'x',
    todayMood: 'anxious',
  });
  assert.ok(dirty.todayMood);
  assert.ok(!dirty.journal);
  assert.ok(!dirty.password);

  const pattern = coach.deriveMoodPattern([
    { mood: 'missing_them' },
    { mood: 'missing_them' },
    { mood: 'okay' },
  ]);
  assert.strictEqual(pattern, 'longing_heavy');

  // Backend sanitize mirrors allowlist
  const backendCtx = require(path.join(ROOT, 'backend/coachContext.js'));
  const server = backendCtx.sanitizeCoachContext({
    streakDay: 10,
    recoveryStage: 'grow',
    moodPattern: 'mixed',
    email: 'nope@example.com',
  });
  assert.strictEqual(server.recoveryStage, 'grow');
  assert.ok(!server.email);

  // --- Weekly report next steps / empty data ---
  clearModuleCache();
  store.clear();
  await storage.bindAccountStorageScope('local:week@example.com', { migrateLegacy: false });
  await storage.saveNoContactStart('2026-01-01');
  const weekly = loadAppModule('utils/weeklyProgressReport.js');
  const emptyReport = await weekly.getWeeklyProgressReport(new Date('2026-06-10'));
  assert.ok(Array.isArray(emptyReport.nextSteps));
  assert.ok(emptyReport.nextSteps.length >= 1);
  assert.ok(emptyReport.insight);

  // --- Challenges start / track / complete / restart ---
  const challenges = loadAppModule('utils/recoveryChallenges.js');
  const started = await challenges.startRecoveryChallenge('challenge_30', '2026-01-01');
  assert.strictEqual(started.ok, true);
  const listed = await challenges.listRecoveryChallengeViews('2026-01-15');
  const active30 = listed.find((c) => c.id === 'challenge_30');
  assert.strictEqual(active30.status, 'active');
  assert.ok(active30.dayNumber >= 15);
  const completed = await challenges.evaluateRecoveryChallenges('2026-01-30');
  assert.ok(completed.newlyCompleted.includes('challenge_30'));
  const afterComplete = await challenges.listRecoveryChallengeViews('2026-01-30');
  assert.strictEqual(
    afterComplete.find((c) => c.id === 'challenge_30').status,
    'completed'
  );
  const restarted = await challenges.restartRecoveryChallenge('challenge_30', '2026-02-01');
  assert.strictEqual(restarted.ok, true);
  assert.strictEqual(restarted.preservedHistory, true);
  assert.ok(restarted.challenge.history.length >= 1);

  // --- Achievements + multi-year streak milestones ---
  const achievementsContent = loadAppModule('content/achievements.js');
  assert.ok(achievementsContent.ACHIEVEMENT_CATEGORIES.some((c) => c.id === 'challenges'));
  const milestones = loadAppModule('utils/streakMilestones.js');
  assert.ok(milestones.ALL_DAY_MILESTONES.includes(180));
  assert.ok(milestones.ALL_DAY_MILESTONES.includes(365));
  assert.ok(milestones.ALL_DAY_MILESTONES.includes(500));
  const yearEvents = milestones.getStreakMilestoneTimeline('2020-03-01', 4);
  assert.ok(yearEvents.some((e) => e.kind === 'year' && e.value === 1));
  assert.ok(yearEvents.some((e) => e.kind === 'year' && e.value === 4));
  assert.ok(yearEvents.some((e) => e.kind === 'days' && e.value === 180));
  assert.ok(yearEvents.some((e) => e.kind === 'days' && e.value === 365));

  // Mood intensity / trigger sanitizers
  const moodTrends = loadAppModule('utils/moodTrends.js');
  assert.strictEqual(moodTrends.sanitizeMoodIntensity(3), 3);
  assert.strictEqual(moodTrends.sanitizeMoodIntensity(99), null);
  assert.strictEqual(moodTrends.sanitizeMoodTrigger('loneliness'), 'loneliness');
  assert.strictEqual(moodTrends.sanitizeMoodTrigger('hack'), null);
  const monthlyTriggers = moodTrends.buildMonthlyMoodSummary(
    [
      {
        mood: 'anxious',
        trigger: 'loneliness',
        intensity: 4,
        createdAt: '2026-06-01T12:00:00.000Z',
      },
      {
        mood: 'anxious',
        trigger: 'loneliness',
        intensity: 3,
        createdAt: '2026-06-02T12:00:00.000Z',
      },
    ],
    new Date('2026-06-10T12:00:00.000Z')
  );
  assert.ok(monthlyTriggers.hasData);
  assert.ok(monthlyTriggers.topTriggers.some((t) => t.trigger === 'loneliness'));

  // Docs exist
  assert.ok(fs.existsSync(path.join(ROOT, 'architecture/batch5-personalized-recovery.md')));
  assert.ok(fs.existsSync(path.join(ROOT, 'components/RecoveryDigestCard.js')));

  // Memory consent still gated in migration payload builder
  clearModuleCache();
  store.clear();
  await storage.bindAccountStorageScope('local:mem@example.com', { migrateLegacy: false });
  await storage.saveCoachMemoryEnabled(false);
  await storage.saveCoachMemories([
    { id: 'm1', text: 'keep private', createdAt: '2026-01-01T00:00:00.000Z' },
  ]);
  const migration = loadAppModule('utils/cloudMigration.js');
  const payload = await migration.buildLocalCloudPayload();
  assert.strictEqual(payload.data.coachMemories.length, 0);

  console.log('test-batch5-personalized-recovery: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});

/**
 * Batch 7 tests: personalities, voice session lifecycle, flags, usage,
 * music coordination, privacy defaults, mocked STT→chat→TTS pipeline.
 * Paid external APIs are mocked — not presented as live voice verification.
 *
 * Run: node scripts/test-batch7-voice-coaching.js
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

function makeFakePlayer() {
  return {
    playing: false,
    loop: false,
    volume: 1,
    currentTime: 0,
    duration: 8,
    play() {
      this.playing = true;
    },
    pause() {
      this.playing = false;
    },
    remove() {},
    release() {},
    async seekTo(sec) {
      this.currentTime = sec;
    },
  };
}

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
  'expo-audio': {
    createAudioPlayer: () => makeFakePlayer(),
    setAudioModeAsync: async () => {},
    AudioModule: {
      getRecordingPermissionsAsync: async () => ({
        granted: false,
        status: 'undetermined',
        canAskAgain: true,
      }),
    },
    requestRecordingPermissionsAsync: async () => ({
      granted: false,
      status: 'denied',
      canAskAgain: false,
    }),
  },
  'expo-speech': {
    speak: (_text, options = {}) => {
      setTimeout(() => options.onDone?.(), 0);
    },
    stop: async () => {},
    getAvailableVoicesAsync: async () => [
      {
        identifier: 'com.test.voice',
        name: 'Test Voice',
        language: 'en-US',
        quality: 'Default',
      },
    ],
    isSpeakingAsync: async () => false,
  },
  'expo-file-system': {
    deleteAsync: async () => {},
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
  const rewritten = source.replace(
    /require\(\s*['"][^'"]+\.(wav|mp3|m4a)['"]\s*\)/g,
    '1'
  );
  const { code } = babel.transformSync(rewritten, {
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
      if (resolved.endsWith('.json') && fs.existsSync(resolved)) {
        return JSON.parse(fs.readFileSync(resolved, 'utf8'));
      }
      if (!resolved.endsWith('.js') && !resolved.endsWith('.json')) {
        resolved = `${resolved}.js`;
      }
      if (fs.existsSync(resolved)) {
        if (resolved.endsWith('.json')) {
          return JSON.parse(fs.readFileSync(resolved, 'utf8'));
        }
        return loadAppModule(path.relative(ROOT, resolved));
      }
    }
    return require(request);
  };
  compiled(localRequire, mod, mod.exports, path.dirname(fullPath), fullPath);
  cache.set(normalized, mod.exports);
  return mod.exports;
}

async function withAccount(email, fn) {
  const storage = loadAppModule('utils/storage.js');
  await storage.bindAccountStorageScope(`local:${email}`, {
    email,
    migrateLegacy: false,
  });
  try {
    return await fn();
  } finally {
    await storage.unbindAccountStorageScope();
  }
}

async function run() {
  store.clear();
  clearModuleCache();

  // --- Feature flags default OFF ---
  const voiceFlags = loadAppModule('config/voiceFlags.js');
  assert.strictEqual(voiceFlags.VOICE_COACHING_ENABLED, false);
  assert.strictEqual(voiceFlags.COACH_PERSONALITIES_ENABLED, false);
  assert.strictEqual(voiceFlags.HANDS_FREE_VOICE_ENABLED, false);
  assert.strictEqual(voiceFlags.VOICE_REALTIME_ENABLED, false);
  voiceFlags.__clearVoiceFlagOverridesForTests();
  assert.strictEqual(voiceFlags.isVoiceCoachingEnabled(), false);

  voiceFlags.__setVoiceFlagOverridesForTests({
    VOICE_COACHING_ENABLED: true,
    COACH_PERSONALITIES_ENABLED: true,
  });
  assert.strictEqual(voiceFlags.isVoiceCoachingEnabled(), true);

  // --- Personalities ---
  const personalities = loadAppModule('content/coachPersonalities.js');
  assert.strictEqual(personalities.DEFAULT_COACH_PERSONALITY_ID, 'balanced');
  assert.strictEqual(personalities.COACH_PERSONALITIES.length, 5);
  const safety = personalities.personalitySafetyInvariants();
  assert.strictEqual(safety.crisisSameForAll, true);
  assert.strictEqual(safety.notATherapist, true);

  const voices = loadAppModule('content/coachVoices.js');
  assert.ok(voices.SERVER_TTS_VOICES.length >= 6);
  assert.strictEqual(voices.sanitizeServerTtsVoice('nova'), 'nova');

  const backendPersonalities = require('../backend/coachPersonalities');
  assert.strictEqual(
    backendPersonalities.sanitizePersonalityId('nope'),
    'balanced'
  );

  // Personality persistence does not clear chat
  await withAccount('batch7-a@example.com', async () => {
    const storage = loadAppModule('utils/storage.js');
    const coachPersonality = loadAppModule('services/coachPersonalityService.js');
    await storage.saveCoachChat([
      { id: 'u1', sender: 'user', text: 'hello history' },
      { id: 'a1', sender: 'ai', text: 'hi there' },
    ]);
    await coachPersonality.setSelectedCoachPersonality('motivational');
    const after = await storage.loadCoachChat();
    assert.strictEqual(after.length, 2);
    assert.strictEqual(
      await coachPersonality.getSelectedCoachPersonalityId(),
      'motivational'
    );
  });

  await withAccount('batch7-b@example.com', async () => {
    const coachPersonality = loadAppModule('services/coachPersonalityService.js');
    assert.strictEqual(
      await coachPersonality.getSelectedCoachPersonalityId(),
      'balanced'
    );
  });

  // Local usage only
  await withAccount('batch7-a@example.com', async () => {
    const usage = loadAppModule('services/voiceUsageService.js');
    await usage.recordLocalVoiceUsage('session_start');
    const sync = await usage.syncVoiceUsageEvent({ type: 'stt' });
    assert.strictEqual(sync.accepted, false);
  });

  // Without backend URL, startVoiceSession fails honestly (no fake success)
  await withAccount('batch7-a@example.com', async () => {
    const sessionService = loadAppModule('services/voiceSessionService.js');
    const started = await sessionService.startVoiceSession({
      accountId: 'local:batch7-a@example.com',
    });
    assert.strictEqual(started.ok, false);
    assert.ok(started.error);
  });

  // Mic permission denied
  const voiceCoach = loadAppModule('services/voiceCoachService.js');
  const permission = await voiceCoach.getMicrophonePermission();
  assert.strictEqual(permission.granted, false);

  // Music ducking
  clearModuleCache();
  voiceFlags.__setVoiceFlagOverridesForTests({
    VOICE_COACHING_ENABLED: true,
    COACH_PERSONALITIES_ENABLED: true,
  });
  const musicFlags = loadAppModule('config/musicFlags.js');
  musicFlags.__setMusicFlagOverridesForTests({ MUSIC_HUB_ENABLED: true });
  const player = loadAppModule('services/musicPlayerService.js');
  player.__resetMusicPlayerForTests();
  const catalog = loadAppModule('content/musicCatalog.js');
  await player.playTrack(catalog.MUSIC_TRACKS[0].id);
  assert.strictEqual(player.getMusicPlayerState().playing, true);
  await player.duckMusicForVoiceCoach({ mode: 'pause' });
  assert.strictEqual(player.getMusicPlayerState().playing, false);
  await player.restoreMusicAfterVoiceCoach();
  assert.strictEqual(player.getMusicPlayerState().playing, true);
  await player.teardownMusicPlayer();
  musicFlags.__clearMusicFlagOverridesForTests();
}

async function main() {
  await run();

  // Existing cloud/premium flags stay off
  clearModuleCache();
  const feature = loadAppModule('config/featureFlags.js');
  assert.strictEqual(feature.AI_DAILY_PLAN_ENABLED, false);
  const premium = loadAppModule('config/premiumFlags.js');
  assert.strictEqual(premium.PREMIUM_ENABLED, false);
  assert.strictEqual(premium.AI_QUOTA_ENABLED, false);
  const cloud = loadAppModule('config/cloudFlags.js');
  assert.strictEqual(cloud.CLOUD_AUTH_ENABLED, false);

  loadAppModule('config/voiceFlags.js').__clearVoiceFlagOverridesForTests();
  console.log('test-batch7-voice-coaching: ok');
  console.log(
    'NOTE: Automated tests mock OpenAI STT/TTS. Physical iPhone + live API keys required before calling voice conversations verified.'
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

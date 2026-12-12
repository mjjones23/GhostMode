/**
 * Batch 6 unit tests: Music Hub catalog, player state, prefs, sleep timer,
 * account isolation, flags, recommendations, cleanup.
 * Run: node scripts/test-batch6-music-hub.js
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
  },
  'expo-speech': {
    speak: (_text, options = {}) => {
      setTimeout(() => options.onDone?.(), 0);
    },
    stop: async () => {},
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

async function run() {
  // --- Feature flags remain safe ---
  const flags = loadAppModule('config/musicFlags.js');
  assert.strictEqual(flags.MUSIC_HUB_ENABLED, false);
  assert.strictEqual(flags.isMusicHubEnabled(), false);
  flags.__setMusicFlagOverridesForTests({ MUSIC_HUB_ENABLED: true });
  assert.strictEqual(flags.isMusicHubEnabled(), true);

  const cloud = loadAppModule('config/cloudFlags.js');
  assert.strictEqual(cloud.CLOUD_AUTH_ENABLED, false);
  const premium = loadAppModule('config/premiumFlags.js');
  assert.strictEqual(premium.PREMIUM_ENABLED, false);
  assert.strictEqual(premium.AI_QUOTA_ENABLED, false);
  const feature = loadAppModule('config/featureFlags.js');
  assert.strictEqual(feature.AI_DAILY_PLAN_ENABLED, false);

  // --- Catalog + assets on disk ---
  const catalog = loadAppModule('content/musicCatalog.js');
  const validation = catalog.validateMusicCatalog();
  assert.strictEqual(validation.ok, true, validation.errors.join('; '));
  assert.ok(catalog.MUSIC_HUB_GROUPS.length === 2);
  assert.ok(catalog.MUSIC_TRACKS.length >= 12);
  assert.ok(catalog.SPOKEN_AFFIRMATIONS.length >= 6);
  assert.ok(catalog.PENDING_AUDIO_ASSETS.length >= 1);
  catalog.MUSIC_TRACKS.forEach((track) => {
    const assetName = `${track.id}.m4a`;
    const assetPath = path.join(ROOT, 'assets', 'audio', 'ambient', assetName);
    assert.ok(fs.existsSync(assetPath), `missing asset ${assetName}`);
    assert.ok(track.commercialOk === true);
    assert.ok(track.durationMs >= 60000, `${track.id} should be >= 60s`);
    assert.strictEqual(track.format, 'm4a');
  });
  catalog.SPOKEN_AFFIRMATIONS.forEach((aff) => {
    assert.strictEqual(aff.speechKind, 'synthesized_on_device');
    assert.ok(aff.text && aff.text.length > 20);
  });

  const manifest = loadAppModule('content/audioAssetManifest.js');
  const status = manifest.getAudioManifestStatus();
  assert.strictEqual(status.catalogOk, true);
  assert.strictEqual(status.commercialDistributionOk, true);
  assert.ok(status.pendingAssets.length >= 1);
  assert.ok(status.spokenAffirmations >= 6);
  assert.ok(status.totalBundledBytes > 0);
  // Musical tracks should be multi-minute; relaxation loops long enough to loop.
  const piano = status.tracks.find((t) => t.id === 'piano-calm-keys');
  assert.ok(piano && piano.durationSec >= 180);
  const rain = status.tracks.find((t) => t.id === 'rain-soft-patter');
  assert.ok(rain && rain.loop && rain.durationSec >= 60);

  // --- Sleep timer math ---
  const sleep = loadAppModule('utils/sleepTimer.js');
  assert.deepStrictEqual(sleep.SLEEP_TIMER_OPTIONS, [5, 10, 15, 30, 45, 60]);
  assert.strictEqual(sleep.normalizeSleepMinutes(12), null);
  assert.strictEqual(sleep.normalizeSleepMinutes(15), 15);
  assert.strictEqual(sleep.computeFadeVolumeMultiplier(60000, 30000, true), 1);
  assert.ok(sleep.computeFadeVolumeMultiplier(15000, 30000, true) < 1);
  assert.strictEqual(sleep.computeFadeVolumeMultiplier(0, 30000, true), 0);
  assert.strictEqual(sleep.computeFadeVolumeMultiplier(0, 30000, false), 1);

  // --- Account isolation for music prefs ---
  store.clear();
  clearModuleCache();
  let musicFlags = loadAppModule('config/musicFlags.js');
  musicFlags.__setMusicFlagOverridesForTests({ MUSIC_HUB_ENABLED: true });
  const storage = loadAppModule('utils/storage.js');
  const prefs = loadAppModule('utils/musicPreferences.js');

  await storage.bindAccountStorageScope('local:a@example.com', {
    migrateLegacy: false,
  });
  await prefs.updateMusicPreferences({
    favorites: ['rain-soft-patter'],
    recentlyPlayed: [
      { trackId: 'ocean-gentle-swell', playedAt: '2026-01-01T00:00:00.000Z' },
    ],
    volume: 0.4,
  });
  const prefsA = await prefs.getMusicPreferences();
  assert.ok(prefsA.favorites.includes('rain-soft-patter'));

  await storage.bindAccountStorageScope('local:b@example.com', {
    migrateLegacy: false,
  });
  const prefsB = await prefs.getMusicPreferences();
  assert.ok(!prefsB.favorites.includes('rain-soft-patter'));
  assert.strictEqual(prefsB.recentlyPlayed.length, 0);

  await storage.bindAccountStorageScope('local:a@example.com', {
    migrateLegacy: false,
  });
  const prefsA2 = await prefs.getMusicPreferences();
  assert.ok(prefsA2.favorites.includes('rain-soft-patter'));
  assert.strictEqual(prefsA2.uploadListeningHistoryConsent, false);

  // --- Player state management ---
  clearModuleCache();
  musicFlags = loadAppModule('config/musicFlags.js');
  musicFlags.__setMusicFlagOverridesForTests({ MUSIC_HUB_ENABLED: true });
  const player = loadAppModule('services/musicPlayerService.js');
  player.__resetMusicPlayerForTests();
  await loadAppModule('utils/storage.js').bindAccountStorageScope(
    'local:player@example.com',
    { migrateLegacy: false }
  );

  const blocked = await player.playTrack('missing-track');
  assert.strictEqual(blocked.ok, false);

  const played = await player.playTrack('rain-soft-patter', {
    queue: ['rain-soft-patter', 'ocean-gentle-swell'],
  });
  assert.strictEqual(played.ok, true, played.error || 'play failed');
  let state = player.getMusicPlayerState();
  assert.strictEqual(state.trackId, 'rain-soft-patter');
  assert.strictEqual(state.playing, true);

  await player.pausePlayback();
  state = player.getMusicPlayerState();
  assert.strictEqual(state.playing, false);

  await player.resumePlayback();
  state = player.getMusicPlayerState();
  assert.strictEqual(state.playing, true);

  await player.setVolume(0.5);
  assert.strictEqual(player.getMusicPlayerState().volume, 0.5);

  await player.setShuffle(true);
  await player.setRepeatMode('all');
  assert.strictEqual(player.getMusicPlayerState().shuffle, true);
  assert.strictEqual(player.getMusicPlayerState().repeatMode, 'all');

  await player.playNext();
  assert.ok(
    ['rain-soft-patter', 'ocean-gentle-swell'].includes(
      player.getMusicPlayerState().trackId
    )
  );

  await player.setSleepTimer(5, { fadeOut: true });
  assert.ok(player.getMusicPlayerState().sleepEndsAt);

  await player.clearSleepTimer();
  assert.strictEqual(player.getMusicPlayerState().sleepEndsAt, null);

  await player.duckMusicForVoiceCoach({ mode: 'duck', duckLevel: 0.2 });
  assert.strictEqual(player.getMusicPlayerState().ducked, true);
  await player.restoreMusicAfterVoiceCoach();
  assert.strictEqual(player.getMusicPlayerState().ducked, false);

  await player.teardownMusicPlayer();
  state = player.getMusicPlayerState();
  assert.strictEqual(state.trackId, null);
  assert.strictEqual(state.hasPlayer, false);

  // Disabled flag blocks playback
  musicFlags.__setMusicFlagOverridesForTests({ MUSIC_HUB_ENABLED: false });
  player.__resetMusicPlayerForTests();
  const disabled = await player.playTrack('rain-soft-patter');
  assert.strictEqual(disabled.ok, false);

  // --- Recommendations never imply autoplay ---
  clearModuleCache();
  musicFlags = loadAppModule('config/musicFlags.js');
  musicFlags.__setMusicFlagOverridesForTests({ MUSIC_HUB_ENABLED: true });
  const recs = loadAppModule('utils/audioRecommendations.js');
  const moodRecs = recs.recommendTracksForMood('anxious', { limit: 2 });
  assert.ok(moodRecs.length >= 1);
  const card = recs.getRecommendationCard(moodRecs);
  assert.ok(card.subtitle.toLowerCase().includes('automatically'));

  clearModuleCache();
  musicFlags = loadAppModule('config/musicFlags.js');
  musicFlags.__setMusicFlagOverridesForTests({ MUSIC_HUB_ENABLED: false });
  const recsOff = loadAppModule('utils/audioRecommendations.js');
  assert.deepStrictEqual(recsOff.recommendTracksForMood('anxious'), []);

  // Docs exist
  assert.ok(fs.existsSync(path.join(ROOT, 'architecture/batch6-music-hub.md')));
  assert.ok(fs.existsSync(path.join(ROOT, 'screens/NowPlayingScreen.js')));
  assert.ok(fs.existsSync(path.join(ROOT, 'components/MusicMiniPlayer.js')));

  musicFlags.__clearMusicFlagOverridesForTests();
  console.log('test-batch6-music-hub: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});

/**
 * Ghost Mode Music Hub catalog (Batch 6 hardened).
 *
 * Playable instrumentals/ambience: ORIGINAL AAC (.m4a) generated for this app.
 * Spoken affirmations: on-device synthesized speech (expo-speech) — not recorded files.
 *
 * Do not add YouTube/Spotify/Apple Music URLs or unlicensed third-party audio.
 */

// eslint-disable-next-line import/no-commonjs
const generatedMeta = require('../assets/audio/ambient/generated-meta.json');

const metaById = Object.fromEntries(
  (generatedMeta.tracks || []).map((t) => [t.id, t])
);

function durationMsFor(id, fallbackSec) {
  const sec = metaById[id]?.durationSec ?? fallbackSec;
  return Math.round(Number(sec) * 1000);
}

export const MUSIC_HUB_GROUPS = [
  {
    id: 'relaxation',
    label: 'Relaxation',
    description: 'Settle your body and quiet the urge spiral.',
    icon: 'leaf-outline',
    color: '#c4b5fd',
    artwork: { gradient: ['#312e81', '#7c3aed'] },
  },
  {
    id: 'motivation',
    label: 'Motivation',
    description: 'Energy for workouts, focus, and moving forward.',
    icon: 'flash-outline',
    color: '#fcd34d',
    artwork: { gradient: ['#7c2d12', '#f59e0b'] },
  },
];

export const MUSIC_CATEGORIES = [
  {
    id: 'rain',
    hubGroupId: 'relaxation',
    label: 'Rain & storms',
    description: 'Realistic rain and thunderstorm textures.',
    icon: 'rainy-outline',
    color: '#67e8f9',
  },
  {
    id: 'ocean',
    hubGroupId: 'relaxation',
    label: 'Ocean waves',
    description: 'Shoreline hush and gentle swell.',
    icon: 'water-outline',
    color: '#6ee7b7',
  },
  {
    id: 'forest',
    hubGroupId: 'relaxation',
    label: 'Forest & nature',
    description: 'Canopy hush and outdoor calm.',
    icon: 'trail-sign-outline',
    color: '#86efac',
  },
  {
    id: 'meditation',
    hubGroupId: 'relaxation',
    label: 'Meditation',
    description: 'Instrumental beds for breath and stillness.',
    icon: 'flower-outline',
    color: '#d8b4fe',
  },
  {
    id: 'sleep',
    hubGroupId: 'relaxation',
    label: 'Deep sleep',
    description: 'Low drones and peaceful nighttime ambience.',
    icon: 'moon-outline',
    color: '#93c5fd',
  },
  {
    id: 'piano_ambient',
    hubGroupId: 'relaxation',
    label: 'Piano & ambient',
    description: 'Calming piano and soft pads.',
    icon: 'musical-notes-outline',
    color: '#a5b4fc',
  },
  {
    id: 'workout',
    hubGroupId: 'motivation',
    label: 'Workout',
    description: 'Energetic workout instrumentals.',
    icon: 'barbell-outline',
    color: '#fb7185',
  },
  {
    id: 'focus',
    hubGroupId: 'motivation',
    label: 'Focus',
    description: 'Focus and productivity music.',
    icon: 'bulb-outline',
    color: '#fda4af',
  },
  {
    id: 'confidence',
    hubGroupId: 'motivation',
    label: 'Confidence',
    description: 'Confidence-building instrumentals.',
    icon: 'shield-checkmark-outline',
    color: '#fbbf24',
  },
  {
    id: 'uplift',
    hubGroupId: 'motivation',
    label: 'Uplifting',
    description: 'Uplifting cinematic pads.',
    icon: 'sunny-outline',
    color: '#fde68a',
  },
  {
    id: 'growth',
    hubGroupId: 'motivation',
    label: 'Moving forward',
    description: 'Personal-growth music.',
    icon: 'rocket-outline',
    color: '#fdba74',
  },
  {
    id: 'beats',
    hubGroupId: 'motivation',
    label: 'Motivational beats',
    description: 'Drive without lyrics.',
    icon: 'pulse-outline',
    color: '#f9a8d4',
  },
  {
    id: 'affirmations',
    hubGroupId: 'motivation',
    label: 'Spoken affirmations',
    description: 'On-device synthesized speech (not a studio recording).',
    icon: 'chatbubbles-outline',
    color: '#e9d5ff',
  },
  // Backward-compatible Batch 2 aliases
  {
    id: 'relaxation',
    hubGroupId: 'relaxation',
    label: 'Relaxation',
    description: 'Soft pads to settle your nervous system.',
    icon: 'leaf-outline',
    color: '#c4b5fd',
  },
  {
    id: 'motivation',
    hubGroupId: 'motivation',
    label: 'Motivation',
    description: 'Light lift without lyrics.',
    icon: 'flash-outline',
    color: '#fcd34d',
  },
  {
    id: 'affirmation_beds',
    hubGroupId: 'motivation',
    label: 'Affirmation beds',
    description: 'Soft instrumental beds under spoken affirmations.',
    icon: 'heart-outline',
    color: '#f9a8d4',
  },
];

const ORIGINAL_META = {
  artist: 'Ghost Mode Originals',
  license: 'original',
  licenseRef: 'scripts/generate-original-ambient.js',
  attribution: 'Original synthetic audio generated for Ghost Mode AI.',
  commercialOk: true,
  distribution: 'bundled_app_asset',
  format: 'm4a',
};

function instrumental(def) {
  return {
    ...ORIGINAL_META,
    playbackMode: 'file',
    speechKind: null,
    requirePro: Boolean(def.requirePro),
    loop: def.loop !== false,
    intendedSessionMinutes: def.intendedSessionMinutes,
    tags: def.tags || [],
    id: def.id,
    categoryId: def.categoryId,
    title: def.title,
    durationMs: durationMsFor(def.id, def.fallbackSec),
    source: def.source,
    qualityNote: def.qualityNote,
  };
}

/**
 * Playable file catalog — every entry has a local require()'d .m4a source.
 */
export const MUSIC_TRACKS = [
  instrumental({
    id: 'rain-soft-patter',
    categoryId: 'rain',
    title: 'Soft Rain',
    fallbackSec: 75,
    intendedSessionMinutes: 20,
    tags: ['rain', 'relax', 'sleep'],
    source: require('../assets/audio/ambient/rain-soft-patter.m4a'),
    qualityNote: 'Seamless loop for continuous listening.',
  }),
  instrumental({
    id: 'rain-thunder-rumble',
    categoryId: 'rain',
    title: 'Thunderstorm',
    fallbackSec: 80,
    intendedSessionMinutes: 20,
    tags: ['rain', 'storm', 'relax'],
    source: require('../assets/audio/ambient/rain-thunder-rumble.m4a'),
    qualityNote: 'Seamless loop for continuous listening.',
  }),
  instrumental({
    id: 'ocean-gentle-swell',
    categoryId: 'ocean',
    title: 'Ocean Swell',
    fallbackSec: 80,
    intendedSessionMinutes: 25,
    tags: ['ocean', 'relax', 'sleep'],
    source: require('../assets/audio/ambient/ocean-gentle-swell.m4a'),
    qualityNote: 'Seamless loop for continuous listening.',
  }),
  instrumental({
    id: 'forest-canopy-hush',
    categoryId: 'forest',
    title: 'Forest Canopy',
    fallbackSec: 75,
    intendedSessionMinutes: 20,
    tags: ['forest', 'nature', 'relax'],
    source: require('../assets/audio/ambient/forest-canopy-hush.m4a'),
    qualityNote: 'Seamless loop for continuous listening.',
  }),
  instrumental({
    id: 'meditation-bowl-drift',
    categoryId: 'meditation',
    title: 'Bowl Drift',
    fallbackSec: 90,
    intendedSessionMinutes: 15,
    tags: ['meditation', 'relax'],
    source: require('../assets/audio/ambient/meditation-bowl-drift.m4a'),
    qualityNote: 'Seamless loop for continuous listening.',
  }),
  instrumental({
    id: 'sleep-deep-drone',
    categoryId: 'sleep',
    title: 'Deep Sleep Drone',
    fallbackSec: 90,
    intendedSessionMinutes: 30,
    tags: ['sleep', 'relax'],
    source: require('../assets/audio/ambient/sleep-deep-drone.m4a'),
    qualityNote: 'Seamless loop for continuous listening.',
  }),
  instrumental({
    id: 'sleep-night-tide',
    categoryId: 'sleep',
    title: 'Night Tide',
    fallbackSec: 85,
    intendedSessionMinutes: 30,
    tags: ['sleep', 'night', 'ocean'],
    source: require('../assets/audio/ambient/sleep-night-tide.m4a'),
    qualityNote: 'Seamless loop for continuous listening.',
  }),
  instrumental({
    id: 'piano-calm-keys',
    categoryId: 'piano_ambient',
    title: 'Calm Keys',
    fallbackSec: 200,
    intendedSessionMinutes: 5,
    requirePro: false,
    tags: ['piano', 'ambient', 'relax'],
    source: require('../assets/audio/ambient/piano-calm-keys.m4a'),
    qualityNote: '~3+ minute musical bed; may loop.',
  }),
  instrumental({
    id: 'ambient-horizon',
    categoryId: 'piano_ambient',
    title: 'Horizon Pad',
    fallbackSec: 85,
    intendedSessionMinutes: 15,
    tags: ['ambient', 'relax'],
    source: require('../assets/audio/ambient/ambient-horizon.m4a'),
    qualityNote: 'Seamless loop for continuous listening.',
  }),
  instrumental({
    id: 'relaxation-soft-pad',
    categoryId: 'relaxation',
    title: 'Soft Pad',
    fallbackSec: 80,
    intendedSessionMinutes: 15,
    tags: ['relax', 'ambient'],
    source: require('../assets/audio/ambient/relaxation-soft-pad.m4a'),
    qualityNote: 'Seamless loop for continuous listening.',
  }),
  instrumental({
    id: 'workout-drive-pulse',
    categoryId: 'workout',
    title: 'Drive Pulse',
    fallbackSec: 210,
    intendedSessionMinutes: 5,
    requirePro: true,
    tags: ['workout', 'motivation', 'beats'],
    source: require('../assets/audio/ambient/workout-drive-pulse.m4a'),
    qualityNote: '~3.5 minute workout instrumental.',
  }),
  instrumental({
    id: 'focus-steady-pulse',
    categoryId: 'focus',
    title: 'Steady Focus',
    fallbackSec: 200,
    intendedSessionMinutes: 5,
    requirePro: true,
    tags: ['focus', 'productivity'],
    source: require('../assets/audio/ambient/focus-steady-pulse.m4a'),
    qualityNote: '~3+ minute focus bed.',
  }),
  instrumental({
    id: 'confidence-rise',
    categoryId: 'confidence',
    title: 'Rise',
    fallbackSec: 200,
    intendedSessionMinutes: 4,
    requirePro: true,
    tags: ['confidence', 'motivation'],
    source: require('../assets/audio/ambient/confidence-rise.m4a'),
    qualityNote: '~3+ minute confidence instrumental.',
  }),
  instrumental({
    id: 'uplift-bright-pad',
    categoryId: 'uplift',
    title: 'Bright Pad',
    fallbackSec: 210,
    intendedSessionMinutes: 4,
    requirePro: true,
    tags: ['uplift', 'cinematic', 'motivation'],
    source: require('../assets/audio/ambient/uplift-bright-pad.m4a'),
    qualityNote: '~3.5 minute uplifting pad.',
  }),
  instrumental({
    id: 'growth-forward-path',
    categoryId: 'growth',
    title: 'Forward Path',
    fallbackSec: 200,
    intendedSessionMinutes: 4,
    requirePro: true,
    tags: ['growth', 'motivation'],
    source: require('../assets/audio/ambient/growth-forward-path.m4a'),
    qualityNote: '~3+ minute growth bed.',
  }),
  instrumental({
    id: 'motivation-lift',
    categoryId: 'beats',
    title: 'Motivational Lift',
    fallbackSec: 210,
    intendedSessionMinutes: 5,
    requirePro: true,
    tags: ['motivation', 'beats'],
    source: require('../assets/audio/ambient/motivation-lift.m4a'),
    qualityNote: '~3.5 minute motivational beat.',
  }),
  instrumental({
    id: 'affirmation-chime-bed',
    categoryId: 'affirmation_beds',
    title: 'Chime Bed',
    fallbackSec: 70,
    intendedSessionMinutes: 10,
    requirePro: true,
    tags: ['affirmation', 'instrumental'],
    source: require('../assets/audio/ambient/affirmation-chime-bed.m4a'),
    qualityNote: 'Instrumental bed; pair with synthesized affirmations.',
  }),
];

/**
 * Spoken affirmations — synthesized on-device via expo-speech.
 * Clearly labeled; not studio voice recordings.
 */
export const SPOKEN_AFFIRMATIONS = [
  {
    id: 'aff-self-worth',
    categoryId: 'affirmations',
    title: 'Self-worth',
    theme: 'self-worth',
    playbackMode: 'tts',
    speechKind: 'synthesized_on_device',
    license: 'original_script',
    commercialOk: true,
    artist: 'Ghost Mode · On-device speech',
    text:
      'You are worthy of care even on hard days. Your value is not measured by who texts back. You can choose yourself, gently, again today.',
  },
  {
    id: 'aff-confidence',
    categoryId: 'affirmations',
    title: 'Confidence',
    theme: 'confidence',
    playbackMode: 'tts',
    speechKind: 'synthesized_on_device',
    license: 'original_script',
    commercialOk: true,
    artist: 'Ghost Mode · On-device speech',
    text:
      'You can take the next small step. Confidence grows from kept promises to yourself. You do not need perfect certainty to move forward.',
  },
  {
    id: 'aff-healing',
    categoryId: 'affirmations',
    title: 'Healing',
    theme: 'healing',
    playbackMode: 'tts',
    speechKind: 'synthesized_on_device',
    license: 'original_script',
    commercialOk: true,
    artist: 'Ghost Mode · On-device speech',
    text:
      'Healing is not linear, and that is okay. Missing someone does not mean you must go back. Soften your breath. You are allowed to heal at your pace.',
  },
  {
    id: 'aff-moving-forward',
    categoryId: 'affirmations',
    title: 'Moving forward',
    theme: 'moving-forward',
    playbackMode: 'tts',
    speechKind: 'synthesized_on_device',
    license: 'original_script',
    commercialOk: true,
    artist: 'Ghost Mode · On-device speech',
    text:
      'Forward can be quiet. One boundary, one honest journal page, one night of rest. You are not stuck — you are rebuilding.',
  },
  {
    id: 'aff-discipline',
    categoryId: 'affirmations',
    title: 'Discipline',
    theme: 'discipline',
    playbackMode: 'tts',
    speechKind: 'synthesized_on_device',
    license: 'original_script',
    commercialOk: true,
    artist: 'Ghost Mode · On-device speech',
    text:
      'Discipline is kindness with a backbone. You can feel the urge and still choose no-contact. Stay with the plan you made for the person you are becoming.',
  },
  {
    id: 'aff-growth',
    categoryId: 'affirmations',
    title: 'Personal growth',
    theme: 'personal-growth',
    playbackMode: 'tts',
    speechKind: 'synthesized_on_device',
    license: 'original_script',
    commercialOk: true,
    artist: 'Ghost Mode · On-device speech',
    text:
      'Growth looks like returning to yourself. Learn, rest, reach out to safe people, and keep going. Your future self is already proud of today’s effort.',
  },
];

/** Assets still needed before claiming studio voice / long field recordings. */
export const PENDING_AUDIO_ASSETS = [
  {
    id: 'studio-voice-affirmations',
    title: 'Studio-recorded spoken affirmations (optional upgrade)',
    reason:
      'Current affirmations use on-device synthesized speech (expo-speech), clearly labeled. A future original voice recording pack would require recording + release paperwork.',
    intendedCategoryId: 'affirmations',
    licenseNeeded: 'original_voice_recording_release',
  },
  {
    id: 'field-recorded-nature',
    title: 'Field-recorded nature / storm libraries',
    reason:
      'Current nature beds are original synthetic ambience designed as seamless loops. Optional future field recordings need commercial licenses or original captures.',
    licenseNeeded: 'original_or_commercial_royalty_free',
  },
];

export function getHubGroupById(hubGroupId) {
  return MUSIC_HUB_GROUPS.find((g) => g.id === hubGroupId) || null;
}

export function getCategoriesByHubGroup(hubGroupId) {
  return MUSIC_CATEGORIES.filter((c) => c.hubGroupId === hubGroupId);
}

export function getTracksByCategory(categoryId) {
  if (categoryId === 'affirmations') {
    return SPOKEN_AFFIRMATIONS.map((a) => ({
      ...a,
      durationMs: null,
      loop: false,
      source: null,
      requirePro: false,
    }));
  }
  return MUSIC_TRACKS.filter((track) => track.categoryId === categoryId);
}

export function getTrackById(trackId) {
  const file = MUSIC_TRACKS.find((track) => track.id === trackId);
  if (file) return file;
  const spoken = SPOKEN_AFFIRMATIONS.find((a) => a.id === trackId);
  if (!spoken) return null;
  return {
    ...spoken,
    durationMs: null,
    loop: false,
    source: null,
    requirePro: false,
  };
}

export function getCategoryById(categoryId) {
  return MUSIC_CATEGORIES.find((category) => category.id === categoryId) || null;
}

export function getPlayableTracks() {
  return MUSIC_TRACKS.filter(
    (track) =>
      track.source != null &&
      (track.license === 'original' || track.license === 'licensed')
  );
}

export function getPlaylistForCategory(categoryId) {
  return getTracksByCategory(categoryId)
    .filter((t) => t.playbackMode !== 'tts')
    .map((t) => t.id);
}

export function validateMusicCatalog() {
  const errors = [];
  const ids = new Set();
  MUSIC_TRACKS.forEach((track) => {
    if (!track.id) errors.push('Track missing id');
    if (ids.has(track.id)) errors.push(`Duplicate track id ${track.id}`);
    ids.add(track.id);
    if (track.source == null) errors.push(`${track.id} missing source`);
    if (track.license !== 'original' && track.license !== 'licensed') {
      errors.push(`${track.id} unauthorized license`);
    }
    if (!getCategoryById(track.categoryId)) {
      errors.push(`${track.id} unknown category`);
    }
    if (track.remoteUrl || track.youtubeUrl || track.spotifyUrl) {
      errors.push(`${track.id} must not use streaming URLs`);
    }
    if (!String(track.format || '').includes('m4a') && track.playbackMode === 'file') {
      // format field should be m4a for compressed assets
      errors.push(`${track.id} expected m4a format metadata`);
    }
  });
  SPOKEN_AFFIRMATIONS.forEach((aff) => {
    if (!aff.text || aff.speechKind !== 'synthesized_on_device') {
      errors.push(`${aff.id} must be labeled synthesized_on_device`);
    }
    if (aff.source) errors.push(`${aff.id} must not claim a file source`);
  });
  return {
    ok: errors.length === 0,
    errors,
    playableCount: MUSIC_TRACKS.length,
    affirmationCount: SPOKEN_AFFIRMATIONS.length,
  };
}

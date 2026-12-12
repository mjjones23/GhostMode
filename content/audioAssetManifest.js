/**
 * Audio asset manifest — source, license, attribution, distribution permissions.
 * Batch 6 hardened: compressed AAC (.m4a) originals + on-device TTS affirmations.
 */

import {
  MUSIC_TRACKS,
  PENDING_AUDIO_ASSETS,
  SPOKEN_AFFIRMATIONS,
  validateMusicCatalog,
} from './musicCatalog';

export { PENDING_AUDIO_ASSETS };

const generatedMeta = require('../assets/audio/ambient/generated-meta.json');

export const AUDIO_ASSET_MANIFEST = MUSIC_TRACKS.map((track) => {
  const meta = (generatedMeta.tracks || []).find((t) => t.id === track.id) || {};
  return {
    id: track.id,
    title: track.title,
    categoryId: track.categoryId,
    artist: track.artist,
    license: track.license,
    licenseRef: track.licenseRef,
    attribution: track.attribution,
    commercialOk: track.commercialOk === true,
    distribution: track.distribution,
    durationMs: track.durationMs,
    durationSec: meta.durationSec ?? track.durationMs / 1000,
    sizeBytes: meta.sizeBytes ?? null,
    format: track.format || meta.format || 'm4a',
    bitrate: meta.bitrate || null,
    playbackMode: track.playbackMode,
    playable: track.source != null,
    loop: track.loop !== false,
    intendedSessionMinutes: track.intendedSessionMinutes ?? null,
    qualityNote: track.qualityNote || null,
    assetPath: `assets/audio/ambient/${track.id}.m4a`,
    sourceType: 'bundled_require',
  };
});

export const SPOKEN_AFFIRMATION_MANIFEST = SPOKEN_AFFIRMATIONS.map((aff) => ({
  id: aff.id,
  title: aff.title,
  theme: aff.theme,
  license: aff.license,
  commercialOk: aff.commercialOk === true,
  playbackMode: 'tts',
  speechKind: 'synthesized_on_device',
  playable: true,
  bundledAudioFile: false,
  note: 'Uses expo-speech on-device synthesis. Not a studio voice recording.',
}));

export function getAudioManifestStatus() {
  const catalog = validateMusicCatalog();
  const totalBytes = AUDIO_ASSET_MANIFEST.reduce(
    (sum, a) => sum + (Number(a.sizeBytes) || 0),
    0
  );
  return {
    playableAssets: AUDIO_ASSET_MANIFEST.filter((a) => a.playable).length,
    pendingAssetCount: PENDING_AUDIO_ASSETS.length,
    pendingAssets: PENDING_AUDIO_ASSETS,
    spokenAffirmations: SPOKEN_AFFIRMATION_MANIFEST.length,
    catalogOk: catalog.ok,
    catalogErrors: catalog.errors,
    totalBundledBytes: totalBytes,
    totalBundledMB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    commercialDistributionOk: AUDIO_ASSET_MANIFEST.every(
      (a) => a.commercialOk && (a.license === 'original' || a.license === 'licensed')
    ),
    tracks: AUDIO_ASSET_MANIFEST,
    affirmations: SPOKEN_AFFIRMATION_MANIFEST,
    notes: [
      'Instrumental/ambient tracks are Ghost Mode Originals compressed as AAC (.m4a).',
      'Relaxation beds are seamless loops for 10–30 minute continuous sessions.',
      'Motivational beds are ~3–3.5 minutes and may loop.',
      'Spoken affirmations use on-device synthesized speech (expo-speech), clearly labeled.',
      'No YouTube, Spotify, or Apple Music streams are used.',
    ],
  };
}

/**
 * Generates ORIGINAL high-quality ambient/music loops for Ghost Mode Music Hub,
 * then compresses to AAC (.m4a) for app-size efficiency.
 *
 * Relaxation: seamless loops (~60–90s) for continuous 10–30 min listening via player.loop
 * Music: longer beds (~180–240s) for 3–5 minute listening sessions (also loopable)
 *
 * Spoken affirmations are NOT baked into audio files — they use on-device TTS (expo-speech).
 *
 * Run: node scripts/generate-original-ambient.js
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const OUT_WAV = path.join(__dirname, '..', 'assets', 'audio', 'ambient', '_wav_build');
const OUT_M4A = path.join(__dirname, '..', 'assets', 'audio', 'ambient');
const SAMPLE_RATE = 22050;

function writeWav(filePath, samples) {
  const dataSize = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.floor(clamped * 30000), 44 + i * 2);
  }
  fs.writeFileSync(filePath, buffer);
}

function peakNormalize(samples, target = 0.72) {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    peak = Math.max(peak, Math.abs(samples[i]));
  }
  if (peak < 1e-8) return samples;
  const g = target / peak;
  for (let i = 0; i < samples.length; i += 1) samples[i] *= g;
  return samples;
}

/** Make start/end nearly identical for seamless looping. */
function makeSeamless(samples, crossfadeSec = 1.25) {
  const n = samples.length;
  const fade = Math.min(Math.floor(SAMPLE_RATE * crossfadeSec), Math.floor(n / 4));
  const out = new Float32Array(n);
  out.set(samples);
  for (let i = 0; i < fade; i += 1) {
    const t = i / fade;
    const a = out[i];
    const b = out[n - fade + i];
    out[i] = b * (1 - t) + a * t;
    out[n - fade + i] = a * (1 - t) + b * t;
  }
  // Force exact match at boundaries
  out[0] = out[n - 1] = (out[0] + out[n - 1]) * 0.5;
  return peakNormalize(out);
}

function softClip(x) {
  return Math.tanh(x * 1.15);
}

function lowpass(samples, alpha = 0.12) {
  const out = new Float32Array(samples.length);
  let y = 0;
  for (let i = 0; i < samples.length; i += 1) {
    y += alpha * (samples[i] - y);
    out[i] = y;
  }
  return out;
}

function highpass(samples, alpha = 0.995) {
  const out = new Float32Array(samples.length);
  let prevX = 0;
  let prevY = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i];
    const y = alpha * (prevY + x - prevX);
    out[i] = y;
    prevX = x;
    prevY = y;
  }
  return out;
}

function mixInto(target, source, gain = 1) {
  const n = Math.min(target.length, source.length);
  for (let i = 0; i < n; i += 1) target[i] += source[i] * gain;
  return target;
}

function alloc(seconds) {
  return new Float32Array(Math.floor(SAMPLE_RATE * seconds));
}

function rain(seconds = 75) {
  const samples = alloc(seconds);
  let lp = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const white = Math.random() * 2 - 1;
    lp = 0.86 * lp + 0.14 * white;
    const drop = Math.random() < 0.045 ? (Math.random() * 2 - 1) * 0.55 : 0;
    samples[i] = softClip(lp * 0.55 + drop * 0.35);
  }
  return makeSeamless(lowpass(samples, 0.22));
}

function thunderstorm(seconds = 80) {
  const base = rain(seconds);
  const samples = new Float32Array(base.length);
  samples.set(base);
  for (let boom = 0; boom < 6; boom += 1) {
    const start = Math.floor((0.12 + boom * 0.14) * samples.length);
    const len = Math.floor(SAMPLE_RATE * (1.6 + Math.random()));
    for (let i = 0; i < len && start + i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const env = Math.exp(-t * 1.7);
      samples[start + i] += Math.sin(2 * Math.PI * (32 + boom) * t) * 0.28 * env;
      samples[start + i] += (Math.random() * 2 - 1) * 0.08 * env;
    }
  }
  return makeSeamless(peakNormalize(samples, 0.7));
}

function ocean(seconds = 80) {
  const samples = alloc(seconds);
  let last = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / SAMPLE_RATE;
    const swell =
      0.55 +
      0.45 * ((Math.sin(2 * Math.PI * 0.07 * t) + Math.sin(2 * Math.PI * 0.11 * t + 1.2)) * 0.5);
    const white = Math.random() * 2 - 1;
    last = 0.975 * last + 0.025 * white;
    samples[i] = softClip(last * 0.85 * swell);
  }
  return makeSeamless(lowpass(samples, 0.18));
}

function forest(seconds = 75) {
  const samples = alloc(seconds);
  let last = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / SAMPLE_RATE;
    const white = Math.random() * 2 - 1;
    last = 0.94 * last + 0.06 * white;
    let chirp = 0;
    if (Math.random() < 0.0012) {
      const f = 1400 + Math.random() * 900;
      for (let k = 0; k < Math.floor(SAMPLE_RATE * 0.08) && i + k < samples.length; k += 1) {
        const env = Math.exp(-k / (SAMPLE_RATE * 0.03));
        samples[i + k] += Math.sin(2 * Math.PI * f * ((i + k) / SAMPLE_RATE)) * 0.05 * env;
      }
    }
    samples[i] += softClip(last * 0.22 + Math.sin(2 * Math.PI * 72 * t) * 0.03 + chirp);
  }
  return makeSeamless(peakNormalize(samples, 0.65));
}

function piano(seconds = 200) {
  const samples = alloc(seconds);
  const progression = [
    [261.63, 329.63, 392.0],
    [220.0, 261.63, 329.63],
    [174.61, 220.0, 261.63],
    [196.0, 246.94, 293.66],
  ];
  const chordLen = 4; // seconds per chord
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / SAMPLE_RATE;
    const chord = progression[Math.floor(t / chordLen) % progression.length];
    const local = t % chordLen;
    const env = Math.exp(-local * 0.55) * (0.55 + 0.45 * Math.cos((Math.PI * local) / chordLen));
    let v = 0;
    chord.forEach((f, idx) => {
      v += Math.sin(2 * Math.PI * f * t) * (0.12 - idx * 0.02) * env;
      v += Math.sin(2 * Math.PI * f * 2 * t) * 0.025 * env;
    });
    samples[i] = softClip(v);
  }
  return makeSeamless(peakNormalize(samples, 0.7), 2);
}

function meditation(seconds = 90) {
  const samples = alloc(seconds);
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / SAMPLE_RATE;
    const bowl =
      Math.sin(2 * Math.PI * 110 * t) * 0.12 +
      Math.sin(2 * Math.PI * 165 * t) * 0.07 +
      Math.sin(2 * Math.PI * 220 * t) * 0.04;
    const breath = 0.7 + 0.3 * Math.sin(2 * Math.PI * 0.08 * t);
    samples[i] = softClip(bowl * breath);
  }
  return makeSeamless(peakNormalize(samples, 0.68));
}

function deepSleep(seconds = 90) {
  const samples = alloc(seconds);
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / SAMPLE_RATE;
    samples[i] = softClip(
      Math.sin(2 * Math.PI * 55 * t) * 0.16 +
        Math.sin(2 * Math.PI * 82.5 * t) * 0.08 +
        Math.sin(2 * Math.PI * 0.05 * t) * 0.04
    );
  }
  return makeSeamless(lowpass(peakNormalize(samples, 0.62), 0.08));
}

function nighttime(seconds = 85) {
  const base = deepSleep(seconds);
  const night = ocean(seconds);
  const samples = new Float32Array(base.length);
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] = softClip(base[i] * 0.7 + night[i] * 0.35);
  }
  return makeSeamless(peakNormalize(samples, 0.65));
}

function softPad(seconds = 80) {
  const samples = alloc(seconds);
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / SAMPLE_RATE;
    samples[i] = softClip(
      Math.sin(2 * Math.PI * 174.61 * t) * 0.1 +
        Math.sin(2 * Math.PI * 220 * t) * 0.07 +
        Math.sin(2 * Math.PI * 261.63 * t) * 0.04
    );
  }
  return makeSeamless(peakNormalize(samples, 0.66));
}

function workout(seconds = 210) {
  const samples = alloc(seconds);
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / SAMPLE_RATE;
    const beat = Math.pow(Math.max(0, Math.sin(2 * Math.PI * 2.1 * t)), 8);
    const bass = Math.sin(2 * Math.PI * 55 * t) * beat * 0.35;
    const lead =
      Math.sin(2 * Math.PI * 220 * t) * 0.08 * (0.4 + 0.6 * beat) +
      Math.sin(2 * Math.PI * 330 * t) * 0.05 * beat;
    samples[i] = softClip(bass + lead);
  }
  return makeSeamless(peakNormalize(samples, 0.72), 1.5);
}

function focus(seconds = 200) {
  const samples = alloc(seconds);
  let noise = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / SAMPLE_RATE;
    noise = 0.98 * noise + 0.02 * (Math.random() * 2 - 1);
    const pulse = 0.5 + 0.5 * Math.sin(2 * Math.PI * 1.25 * t);
    samples[i] = softClip(
      Math.sin(2 * Math.PI * 196 * t) * 0.08 * pulse +
        Math.sin(2 * Math.PI * 246.94 * t) * 0.05 +
        noise * 0.04
    );
  }
  return makeSeamless(peakNormalize(samples, 0.68), 2);
}

function confidence(seconds = 200) {
  const samples = alloc(seconds);
  const notes = [196, 246.94, 293.66, 392];
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / SAMPLE_RATE;
    const idx = Math.floor(t * 0.5) % notes.length;
    const local = (t * 0.5) % 1;
    const env = Math.exp(-local * 2.2);
    const f = notes[idx];
    samples[i] = softClip(
      Math.sin(2 * Math.PI * f * t) * 0.12 * env +
        Math.sin(2 * Math.PI * f * 1.5 * t) * 0.04 * env
    );
  }
  return makeSeamless(peakNormalize(samples, 0.7), 2);
}

function uplift(seconds = 210) {
  const samples = alloc(seconds);
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / SAMPLE_RATE;
    const swell = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.05 * t);
    samples[i] = softClip(
      (Math.sin(2 * Math.PI * 293.66 * t) * 0.09 +
        Math.sin(2 * Math.PI * 349.23 * t) * 0.07 +
        Math.sin(2 * Math.PI * 440 * t) * 0.04) *
        swell
    );
  }
  return makeSeamless(peakNormalize(samples, 0.7), 2);
}

function growth(seconds = 200) {
  const samples = alloc(seconds);
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / SAMPLE_RATE;
    const rise = 0.45 + 0.55 * ((Math.sin(2 * Math.PI * 0.04 * t) + 1) * 0.5);
    samples[i] = softClip(
      Math.sin(2 * Math.PI * 146.83 * t) * 0.1 * rise +
        Math.sin(2 * Math.PI * 220 * t) * 0.07 * rise +
        Math.sin(2 * Math.PI * 293.66 * t) * 0.04
    );
  }
  return makeSeamless(peakNormalize(samples, 0.68), 2);
}

function motivationBeat(seconds = 210) {
  const samples = alloc(seconds);
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / SAMPLE_RATE;
    const kick = Math.pow(Math.max(0, Math.sin(2 * Math.PI * 1.9 * t)), 12);
    const hat = Math.random() < 0.04 && Math.sin(2 * Math.PI * 3.8 * t) > 0.7 ? 0.08 : 0;
    samples[i] = softClip(
      Math.sin(2 * Math.PI * 70 * t) * kick * 0.4 +
        Math.sin(2 * Math.PI * 261.63 * t) * 0.06 * (0.3 + kick) +
        hat
    );
  }
  return makeSeamless(highpass(peakNormalize(samples, 0.72), 0.996), 1.2);
}

function chimeBed(seconds = 70) {
  const samples = alloc(seconds);
  const tones = [523.25, 659.25, 783.99, 987.77];
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / SAMPLE_RATE;
    const idx = Math.floor(t / 2.5) % tones.length;
    const local = t % 2.5;
    const env = Math.exp(-local * 1.1);
    samples[i] = softClip(Math.sin(2 * Math.PI * tones[idx] * t) * 0.1 * env);
  }
  return makeSeamless(peakNormalize(samples, 0.6));
}

const TRACKS = {
  // Relaxation — seamless loops (continuous 10–30 min via player.loop)
  'rain-soft-patter': { build: () => rain(75), bitrate: '64k', kind: 'loop' },
  'rain-thunder-rumble': { build: () => thunderstorm(80), bitrate: '64k', kind: 'loop' },
  'ocean-gentle-swell': { build: () => ocean(80), bitrate: '64k', kind: 'loop' },
  'forest-canopy-hush': { build: () => forest(75), bitrate: '64k', kind: 'loop' },
  'piano-calm-keys': { build: () => piano(200), bitrate: '96k', kind: 'music' },
  'meditation-bowl-drift': { build: () => meditation(90), bitrate: '64k', kind: 'loop' },
  'sleep-deep-drone': { build: () => deepSleep(90), bitrate: '48k', kind: 'loop' },
  'sleep-night-tide': { build: () => nighttime(85), bitrate: '64k', kind: 'loop' },
  'relaxation-soft-pad': { build: () => softPad(80), bitrate: '64k', kind: 'loop' },
  'ambient-horizon': { build: () => softPad(85), bitrate: '64k', kind: 'loop' },
  // Motivation — longer beds (~3+ minutes)
  'workout-drive-pulse': { build: () => workout(210), bitrate: '96k', kind: 'music' },
  'focus-steady-pulse': { build: () => focus(200), bitrate: '80k', kind: 'music' },
  'confidence-rise': { build: () => confidence(200), bitrate: '80k', kind: 'music' },
  'uplift-bright-pad': { build: () => uplift(210), bitrate: '96k', kind: 'music' },
  'growth-forward-path': { build: () => growth(200), bitrate: '80k', kind: 'music' },
  'motivation-lift': { build: () => motivationBeat(210), bitrate: '96k', kind: 'music' },
  'affirmation-chime-bed': { build: () => chimeBed(70), bitrate: '64k', kind: 'loop' },
};

function encodeM4a(wavPath, m4aPath, bitrate) {
  const result = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-i',
      wavPath,
      '-c:a',
      'aac',
      '-b:a',
      bitrate,
      '-ac',
      '1',
      '-ar',
      String(SAMPLE_RATE),
      '-movflags',
      '+faststart',
      m4aPath,
    ],
    { encoding: 'utf8' }
  );
  if (result.status !== 0) {
    throw new Error(result.stderr || 'ffmpeg failed');
  }
}

function probeDurationSec(filePath) {
  const result = spawnSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', filePath],
    { encoding: 'utf8' }
  );
  const n = Number(String(result.stdout || '').trim());
  return Number.isFinite(n) ? n : null;
}

fs.mkdirSync(OUT_WAV, { recursive: true });
fs.mkdirSync(OUT_M4A, { recursive: true });

const meta = [];

for (const [id, spec] of Object.entries(TRACKS)) {
  const samples = spec.build();
  const wavPath = path.join(OUT_WAV, `${id}.wav`);
  const m4aPath = path.join(OUT_M4A, `${id}.m4a`);
  writeWav(wavPath, samples);
  encodeM4a(wavPath, m4aPath, spec.bitrate);
  const durationSec = probeDurationSec(m4aPath) || samples.length / SAMPLE_RATE;
  const sizeBytes = fs.statSync(m4aPath).size;
  meta.push({
    id,
    kind: spec.kind,
    durationSec: Number(durationSec.toFixed(2)),
    sizeBytes,
    format: 'm4a',
    bitrate: spec.bitrate,
  });
  console.log(
    `wrote ${id}.m4a  ${durationSec.toFixed(1)}s  ${(sizeBytes / 1024).toFixed(0)}KB`
  );
}

// Remove legacy short WAV playables from ambient root (keep m4a + .gitkeep)
for (const name of fs.readdirSync(OUT_M4A)) {
  if (name.endsWith('.wav')) {
    fs.unlinkSync(path.join(OUT_M4A, name));
    console.log('removed legacy', name);
  }
}

fs.writeFileSync(
  path.join(OUT_M4A, 'generated-meta.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), sampleRate: SAMPLE_RATE, tracks: meta }, null, 2)
);

console.log('generate-original-ambient: ok');

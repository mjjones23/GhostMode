/**
 * Push ghost-mode-ai-dev public Firebase web client config into EAS preview env.
 * Never prints secret Admin credentials. Firebase web apiKey is a public client id.
 *
 * Run: node scripts/configure-eas-staging-firebase.mjs
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const APP_ID = '1:479031882170:web:96018c9d8b37d9c259ad83';
const PROJECT = 'ghost-mode-ai-dev';

function strip(raw) {
  return String(raw || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter(
      (l) =>
        !l.startsWith('npm ') &&
        !l.includes('deprecated') &&
        !l.startsWith('>') &&
        !l.includes('eas-cli@') &&
        !l.includes('deprecated')
    )
    .join('\n')
    .trim();
}

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: 'utf8',
    shell: true,
    maxBuffer: 8 * 1024 * 1024,
    ...opts,
  });
  return res;
}

const sdkRes = run('npx', [
  '--yes',
  'firebase-tools@15.37.0',
  'apps:sdkconfig',
  'WEB',
  APP_ID,
  '--project',
  PROJECT,
  '--json',
]);
if (sdkRes.status !== 0) {
  console.log(JSON.stringify({ ok: false, step: 'sdkconfig', status: sdkRes.status }));
  process.exit(1);
}
const sdkJson = JSON.parse(strip(sdkRes.stdout));
const sdk = sdkJson.result?.sdkConfig || sdkJson.sdkConfig || sdkJson.result || {};
if (sdk.projectId !== PROJECT) {
  console.log(JSON.stringify({ ok: false, step: 'project_mismatch' }));
  process.exit(1);
}

const pairs = {
  EXPO_PUBLIC_FIREBASE_API_KEY: sdk.apiKey,
  EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: sdk.authDomain,
  EXPO_PUBLIC_FIREBASE_PROJECT_ID: sdk.projectId,
  EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET:
    sdk.storageBucket || `${PROJECT}.appspot.com`,
  EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: String(sdk.messagingSenderId || ''),
  EXPO_PUBLIC_FIREBASE_APP_ID: sdk.appId,
  EXPO_PUBLIC_STAGING_FIREBASE_PROJECT_ID: PROJECT,
  EXPO_PUBLIC_APP_ENV: 'staging',
  EXPO_PUBLIC_USE_DEMO_PURCHASES: 'true',
  EXPO_PUBLIC_COACH_API_URL:
    'https://ghostmode-backend-staging-ghostmode-staging.up.railway.app',
};

const results = [];
for (const [name, value] of Object.entries(pairs)) {
  if (!value) {
    results.push({ name, ok: false, reason: 'missing_value' });
    continue;
  }
  // Avoid argv exposure in process lists where possible: write value to temp file, pass via env file approach.
  // eas env:create requires --value; use short-lived child only.
  const child = run(
    'npx',
    [
      '--yes',
      'eas-cli@16',
      'env:create',
      'preview',
      '--name',
      name,
      '--value',
      String(value),
      '--visibility',
      'plaintext',
      '--scope',
      'project',
      '--force',
      '--non-interactive',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );
  results.push({
    name,
    ok: child.status === 0,
    status: child.status,
  });
}

console.log(
  JSON.stringify(
    {
      ok: results.every((r) => r.ok),
      environment: 'preview',
      project: PROJECT,
      configured: results.map((r) => ({ name: r.name, ok: r.ok })),
    },
    null,
    2
  )
);

process.exit(results.every((r) => r.ok) ? 0 : 1);

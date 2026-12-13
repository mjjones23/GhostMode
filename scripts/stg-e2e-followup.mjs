/**
 * Focused follow-up after main E2E: verify ledger docs + opaque global ceiling.
 * Credential-safe; boolean report only.
 */
import { spawnSync } from 'child_process';
import { createHash, randomBytes } from 'crypto';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const REPORT =
  'C:/Users/mealc/.cursor/projects/d-IT-PROJECTS-GhostMode/agent-tools/stg-e2e-followup.json';
const STAGING =
  'https://ghostmode-backend-staging-ghostmode-staging.up.railway.app';

function strip(raw) {
  return String(raw || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter(
      (l) =>
        !l.startsWith('npm ') &&
        !l.includes('deprecated') &&
        !l.startsWith('>')
    )
    .join('\n')
    .trim();
}

function railwayJson(args) {
  const pull = spawnSync(
    'npx',
    ['--yes', '@railway/cli@5.81.1', ...args],
    {
      cwd: ROOT,
      encoding: 'utf8',
      shell: true,
      maxBuffer: 10 * 1024 * 1024,
    }
  );
  if (pull.status !== 0) throw new Error('railway_failed');
  return JSON.parse(strip(pull.stdout));
}

async function api(pathname, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${STAGING}${pathname}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = JSON.parse(await res.text());
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

const report = { checks: {}, failed: [], meta: {} };
function check(name, ok, detail) {
  report.checks[name] = Boolean(ok);
  if (detail !== undefined) report.meta[name] = detail;
  if (!ok) report.failed.push(name);
}

try {
  // Wait for clean redeploy
  let healthy = false;
  for (let i = 0; i < 24; i += 1) {
    const h = await api('/health');
    if (
      h.status === 200 &&
      h.json?.firebaseAdminReady &&
      h.json?.globalDailySpendUnits === 100 &&
      h.json?.openaiConfigured === false
    ) {
      healthy = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  check('staging_clean_health', healthy);

  const vars = railwayJson([
    'variable',
    'list',
    '-e',
    'ghostmode-staging',
    '-s',
    'ghostmode-backend-staging',
    '--json',
  ]);
  check('pro_allowlist_cleared', !Object.prototype.hasOwnProperty.call(vars, 'GHOST_PRO_ACCOUNT_IDS'));
  check('openai_still_off', !vars.OPENAI_API_KEY);
  check('daily_restored_100', String(vars.AI_GLOBAL_DAILY_CEILING) === '100');

  const sa = JSON.parse(String(vars.FIREBASE_SERVICE_ACCOUNT_JSON || '{}'));
  const sdkPull = spawnSync(
    'npx',
    [
      '--yes',
      'firebase-tools@15.37.0',
      'apps:sdkconfig',
      'WEB',
      '1:479031882170:web:96018c9d8b37d9c259ad83',
      '--project',
      'ghost-mode-ai-dev',
      '--json',
    ],
    { cwd: ROOT, encoding: 'utf8', shell: true, maxBuffer: 5 * 1024 * 1024 }
  );
  const sdkJson = JSON.parse(strip(sdkPull.stdout));
  const sdk = sdkJson.result?.sdkConfig || sdkJson.sdkConfig || sdkJson.result || {};
  const webApiKey = String(sdk.apiKey || '');

  const require = createRequire(path.join(ROOT, 'backend/package.json'));
  const { initializeApp, cert, getApps, deleteApp } = require('firebase-admin/app');
  const { getAuth } = require('firebase-admin/auth');
  const { getFirestore } = require('firebase-admin/firestore');
  for (const app of getApps()) await deleteApp(app);
  const app = initializeApp({
    credential: cert(sa),
    projectId: 'ghost-mode-ai-dev',
  });
  const auth = getAuth(app);
  const db = getFirestore(app);

  const stamp = Date.now().toString(36);
  const user = await auth.createUser({
    email: `stg.ceil.${stamp}@ghostmode.invalid`,
    password: randomBytes(24).toString('base64url'),
    emailVerified: true,
  });
  const custom = await auth.createCustomToken(user.uid);
  const tokRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(webApiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: custom, returnSecureToken: true }),
    }
  );
  const tokJson = await tokRes.json();
  const token = tokJson.idToken;
  check('followup_token', Boolean(token));

  // Lower global ceiling only
  spawnSync(
    'npx',
    [
      '--yes',
      '@railway/cli@5.81.1',
      'variable',
      'set',
      'AI_GLOBAL_DAILY_CEILING=3',
      '-e',
      'ghostmode-staging',
      '-s',
      'ghostmode-backend-staging',
      '--skip-deploys',
    ],
    { cwd: ROOT, encoding: 'utf8', shell: true }
  );
  const sha = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: ROOT,
    encoding: 'utf8',
  }).stdout.trim();
  spawnSync(
    'npx',
    [
      '--yes',
      '@railway/cli@5.81.1',
      'redeploy',
      '-e',
      'ghostmode-staging',
      '-s',
      'ghostmode-backend-staging',
      '-y',
      '--commit',
      sha,
    ],
    { cwd: ROOT, encoding: 'utf8', shell: true }
  );

  let ceilingReady = false;
  for (let i = 0; i < 24; i += 1) {
    const h = await api('/health');
    if (h.status === 200 && h.json?.globalDailySpendUnits === 3) {
      ceilingReady = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  check('temp_ceiling_3_live', ceilingReady);

  let opaqueHit = false;
  let okCount = 0;
  for (let i = 1; i <= 6; i += 1) {
    const r = await api('/chat', {
      method: 'POST',
      token,
      body: {
        messages: [{ role: 'user', content: `ceil ${i}` }],
        enforceQuota: true,
        idempotencyKey: `ceil-${stamp}-${i}`,
      },
      headers: { 'X-Idempotency-Key': `ceil-${stamp}-${i}` },
    });
    if (r.status === 200) okCount += 1;
    if (r.json?.error === 'ai_temporarily_unavailable' && r.status === 503) {
      opaqueHit = true;
      break;
    }
    if (r.json?.error === 'ai_quota_exceeded') {
      // free limit shouldn't hit first at 3 global if fresh user unless free < 3
      report.meta.quotaBeforeGlobal = true;
      break;
    }
  }
  check('opaque_global_ceiling_503', opaqueHit, { okCount });

  const doc = await db
    .collection('ai_usage_ledger')
    .doc(String(user.uid).toLowerCase())
    .get();
  check('firestore_ledger_doc_lowercase', doc.exists);

  // Restore ceiling
  spawnSync(
    'npx',
    [
      '--yes',
      '@railway/cli@5.81.1',
      'variable',
      'set',
      'AI_GLOBAL_DAILY_CEILING=100',
      '-e',
      'ghostmode-staging',
      '-s',
      'ghostmode-backend-staging',
      '--skip-deploys',
    ],
    { cwd: ROOT, encoding: 'utf8', shell: true }
  );
  spawnSync(
    'npx',
    [
      '--yes',
      '@railway/cli@5.81.1',
      'redeploy',
      '-e',
      'ghostmode-staging',
      '-s',
      'ghostmode-backend-staging',
      '-y',
      '--commit',
      sha,
    ],
    { cwd: ROOT, encoding: 'utf8', shell: true }
  );
  let restored = false;
  for (let i = 0; i < 24; i += 1) {
    const h = await api('/health');
    if (h.status === 200 && h.json?.globalDailySpendUnits === 100) {
      restored = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  check('ceiling_restored_100', restored);

  await deleteApp(app);
} catch (e) {
  report.fatal = String(e.message || e).slice(0, 200);
  check('followup_fatal', false);
}

report.allCriticalPass = report.failed.length === 0 && !report.fatal;
fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
console.log(
  JSON.stringify({
    allCriticalPass: report.allCriticalPass,
    failed: report.failed,
    fatal: report.fatal || null,
  })
);
process.exit(report.allCriticalPass ? 0 : 1);

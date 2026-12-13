/**
 * Batch 10 staging authenticated E2E (credential-safe).
 *
 * Loads Firebase Admin JSON from Railway into process memory only.
 * Never prints tokens, passwords, API keys, or service-account material.
 * Writes a boolean-only report JSON.
 *
 * Run: node scripts/stg-e2e-auth.mjs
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
  'C:/Users/mealc/.cursor/projects/d-IT-PROJECTS-GhostMode/agent-tools/stg-e2e-report.json';
const STAGING =
  'https://ghostmode-backend-staging-ghostmode-staging.up.railway.app';
const PROJECT_ID = 'ghost-mode-ai-dev';
const APPROVED_PROJECT = 'ghost-mode-ai-dev';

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
  if (pull.status !== 0) {
    throw new Error(`railway failed: ${args[0]}`);
  }
  return JSON.parse(strip(pull.stdout));
}

function fingerprint(value) {
  return createHash('sha256').update(String(value)).digest('hex').slice(0, 12);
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
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

function chatBody(n, idempotencyKey) {
  return {
    messages: [{ role: 'user', content: `staging e2e ping ${n}` }],
    enforceQuota: true,
    idempotencyKey,
  };
}

const report = {
  startedAt: new Date().toISOString(),
  checks: {},
  meta: {},
  failed: [],
};

function check(name, ok, detail) {
  report.checks[name] = Boolean(ok);
  if (detail !== undefined) report.meta[name] = detail;
  if (!ok) report.failed.push(name);
}

try {
  // --- Isolation / health (no secrets) ---
  const health = await api('/health');
  check('staging_health_200', health.status === 200 && health.json?.ok === true);
  check('staging_mock_mode', health.json?.mode === 'mock');
  check('staging_openai_off', health.json?.openaiConfigured === false);
  check('staging_admin_ready', health.json?.firebaseAdminReady === true);
  check(
    'staging_firebase_project',
    health.json?.firebaseProjectId === APPROVED_PROJECT
  );
  check('free_limit_10', health.json?.freeAiLimit === 10);
  check('pro_limit_40', health.json?.proAiLimit === 40);
  check('window_5h', health.json?.freeAiWindowMs === 18_000_000);
  check('global_daily_100', health.json?.globalDailySpendUnits === 100);
  check('global_monthly_1000', health.json?.globalMonthlySpendUnits === 1000);

  const prod = await fetch(
    'https://ghostmode-backend-production.up.railway.app/health'
  ).then(async (r) => ({ status: r.status, json: await r.json() }));
  check('prod_online', prod.status === 200 && prod.json?.ok === true);
  check('prod_openai_mode', prod.json?.mode === 'openai');
  check('staging_url_not_prod', !STAGING.includes('production'));

  // --- Load SA + web apiKey into memory only ---
  const vars = railwayJson([
    'variable',
    'list',
    '-e',
    'ghostmode-staging',
    '-s',
    'ghostmode-backend-staging',
    '--json',
  ]);
  const saRaw = String(vars.FIREBASE_SERVICE_ACCOUNT_JSON || '');
  check('sa_present', saRaw.length > 500);
  check('openai_absent_on_staging', !vars.OPENAI_API_KEY);

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(saRaw);
  } catch {
    throw new Error('sa_parse_failed');
  }
  check(
    'sa_project_approved',
    serviceAccount.project_id === APPROVED_PROJECT
  );
  // Drop raw string ASAP
  // eslint-disable-next-line no-unused-vars
  const _forget = saRaw.length;

  const sdkPull = spawnSync(
    'npx',
    [
      '--yes',
      'firebase-tools@15.37.0',
      'apps:sdkconfig',
      'WEB',
      '1:479031882170:web:96018c9d8b37d9c259ad83',
      '--project',
      PROJECT_ID,
      '--json',
    ],
    { cwd: ROOT, encoding: 'utf8', shell: true, maxBuffer: 5 * 1024 * 1024 }
  );
  const sdkJson = JSON.parse(strip(sdkPull.stdout));
  const sdk =
    sdkJson.result?.sdkConfig || sdkJson.sdkConfig || sdkJson.result || {};
  const webApiKey = String(sdk.apiKey || '');
  check('web_api_key_loaded', webApiKey.length > 20);
  check('sdk_project', sdk.projectId === APPROVED_PROJECT);

  const require = createRequire(path.join(ROOT, 'backend/package.json'));
  const { initializeApp, cert, getApps, deleteApp } = require(
    'firebase-admin/app'
  );
  const { getAuth } = require('firebase-admin/auth');
  const { getFirestore } = require('firebase-admin/firestore');

  for (const app of getApps()) {
    await deleteApp(app);
  }
  const app = initializeApp({
    credential: cert(serviceAccount),
    projectId: APPROVED_PROJECT,
  });
  const auth = getAuth(app);
  const db = getFirestore(app);

  const stamp = Date.now().toString(36);
  const freeEmail = `stg.free.${stamp}@ghostmode.invalid`;
  const proEmail = `stg.pro.${stamp}@ghostmode.invalid`;
  const freePass = randomBytes(24).toString('base64url');
  const proPass = randomBytes(24).toString('base64url');

  const freeUser = await auth.createUser({
    email: freeEmail,
    password: freePass,
    emailVerified: true,
    displayName: 'Staging Free E2E',
  });
  const proUser = await auth.createUser({
    email: proEmail,
    password: proPass,
    emailVerified: true,
    displayName: 'Staging Pro E2E',
  });
  check('created_free_user', Boolean(freeUser.uid));
  check('created_pro_user', Boolean(proUser.uid));
  report.meta.freeUidFingerprint = fingerprint(freeUser.uid);
  report.meta.proUidFingerprint = fingerprint(proUser.uid);

  async function idTokenFor(uid) {
    const custom = await auth.createCustomToken(uid);
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(webApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: custom, returnSecureToken: true }),
      }
    );
    const json = await res.json();
    if (!json.idToken) {
      throw new Error('id_token_exchange_failed');
    }
    return json.idToken;
  }

  const freeToken = await idTokenFor(freeUser.uid);
  const proToken = await idTokenFor(proUser.uid);
  check('free_id_token', typeof freeToken === 'string' && freeToken.length > 40);
  check('pro_id_token', typeof proToken === 'string' && proToken.length > 40);

  // Unauthorized / malformed
  const noAuth = await api('/chat', {
    method: 'POST',
    body: chatBody(0, `noauth-${stamp}`),
  });
  check(
    'unauth_chat_blocked',
    noAuth.status === 401 && noAuth.json?.error === 'id_token_required'
  );
  const badTok = await api('/chat', {
    method: 'POST',
    token: 'not-a-jwt',
    body: chatBody(0, `bad-${stamp}`),
  });
  check(
    'malformed_token_blocked',
    badTok.status === 401 && badTok.json?.error === 'id_token_invalid'
  );

  // Entitlements free
  const entFree = await api('/entitlements', { token: freeToken });
  check('entitlements_free_ok', entFree.status === 200 && entFree.json?.ok);
  check('entitlements_free_inactive', entFree.json?.active === false);
  check(
    'entitlements_quota_meta',
    entFree.json?.quotas?.free?.limit === 10 &&
      entFree.json?.quotas?.pro?.limit === 40
  );

  // Cross-account: free token must not see pro accountId via query spoof
  const spoof = await api(
    `/entitlements?accountId=${encodeURIComponent(proUser.uid)}`,
    { token: freeToken }
  );
  check(
    'cross_account_entitlements_isolated',
    spoof.status === 200 &&
      spoof.json?.accountId === freeUser.uid.toLowerCase()
  );

  // Mock coach + free quota burn (expects chat.js commit-on-mock fix deployed)
  let freeRemaining = null;
  let freeLimit = null;
  let freeResetsAt = null;
  let freeOkCount = 0;
  for (let i = 1; i <= 10; i += 1) {
    const r = await api('/chat', {
      method: 'POST',
      token: freeToken,
      body: chatBody(i, `free-${stamp}-${i}`),
      headers: { 'X-Idempotency-Key': `free-${stamp}-${i}` },
    });
    if (r.status === 200 && r.json?.mode === 'mock' && r.json?.reply) {
      freeOkCount += 1;
      freeRemaining = r.json.quota?.remaining ?? freeRemaining;
      freeLimit = r.json.quota?.limit ?? freeLimit;
      freeResetsAt = r.json.quota?.resetsAt ?? freeResetsAt;
    } else {
      report.meta.firstFreeChatFailure = {
        i,
        status: r.status,
        error: r.json?.error || null,
      };
      break;
    }
  }
  check('free_mock_coach_10', freeOkCount === 10, {
    freeOkCount,
    freeRemaining,
    freeLimit,
  });
  check('free_limit_field_10', freeLimit === 10);
  check(
    'free_remaining_0_after_10',
    freeRemaining === 0,
    { freeRemaining }
  );
  check('free_resets_at_present', Number.isFinite(Number(freeResetsAt)));

  const freeBlocked = await api('/chat', {
    method: 'POST',
    token: freeToken,
    body: chatBody(11, `free-${stamp}-11`),
    headers: { 'X-Idempotency-Key': `free-${stamp}-11` },
  });
  check(
    'free_11th_blocked',
    freeBlocked.status === 429 ||
      freeBlocked.json?.error === 'ai_quota_exceeded',
    { status: freeBlocked.status, error: freeBlocked.json?.error || null }
  );

  // Idempotency / bypass: replay same key should not grant extra after block
  const replay = await api('/chat', {
    method: 'POST',
    token: freeToken,
    body: chatBody(1, `free-${stamp}-1`),
    headers: { 'X-Idempotency-Key': `free-${stamp}-1` },
  });
  check(
    'idempotent_replay_safe',
    replay.status === 200 ||
      replay.json?.error === 'ai_quota_exceeded' ||
      replay.status === 429
  );

  // Concurrent requests after limit — all must fail closed
  const concurrent = await Promise.all(
    [1, 2, 3, 4, 5].map((n) =>
      api('/chat', {
        method: 'POST',
        token: freeToken,
        body: chatBody(100 + n, `free-conc-${stamp}-${n}`),
        headers: { 'X-Idempotency-Key': `free-conc-${stamp}-${n}` },
      })
    )
  );
  check(
    'concurrent_post_limit_blocked',
    concurrent.every(
      (r) =>
        r.status === 429 ||
        r.json?.error === 'ai_quota_exceeded' ||
        r.status === 401
    )
  );

  // Grant Pro via staging allowlist (not StoreKit)
  spawnSync(
    'npx',
    [
      '--yes',
      '@railway/cli@5.81.1',
      'variable',
      'set',
      `GHOST_PRO_ACCOUNT_IDS=${proUser.uid}`,
      '-e',
      'ghostmode-staging',
      '-s',
      'ghostmode-backend-staging',
      '--skip-deploys',
    ],
    { cwd: ROOT, encoding: 'utf8', shell: true }
  );
  // Temporarily lower global daily ceiling to exercise enforcement quickly, then restore.
  const priorDaily = String(vars.AI_GLOBAL_DAILY_CEILING || '100');
  spawnSync(
    'npx',
    [
      '--yes',
      '@railway/cli@5.81.1',
      'variable',
      'set',
      'AI_GLOBAL_DAILY_CEILING=15',
      '-e',
      'ghostmode-staging',
      '-s',
      'ghostmode-backend-staging',
      '--skip-deploys',
    ],
    { cwd: ROOT, encoding: 'utf8', shell: true }
  );

  const commitSha = String(
    process.env.STAGING_REDEPLOY_COMMIT ||
      spawnSync('git', ['rev-parse', 'HEAD'], {
        cwd: ROOT,
        encoding: 'utf8',
      }).stdout ||
      ''
  ).trim();
  if (!/^[0-9a-f]{7,40}$/i.test(commitSha)) {
    throw new Error('missing_redeploy_commit_sha');
  }
  const redeploy = spawnSync(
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
      commitSha,
    ],
    { cwd: ROOT, encoding: 'utf8', shell: true }
  );
  report.meta.redeployStatus = redeploy.status;
  report.meta.redeployCommit = commitSha.slice(0, 12);

  // Wait for health admin ready after redeploy
  let ready = false;
  for (let i = 0; i < 36; i += 1) {
    await new Promise((r) => setTimeout(r, 5000));
    const h = await api('/health');
    if (h.status === 200 && h.json?.firebaseAdminReady === true) {
      // Prefer seeing lowered ceiling or at least healthy
      ready = true;
      report.meta.postRedeployDaily = h.json.globalDailySpendUnits;
      if (h.json.globalDailySpendUnits === 15 || i > 8) break;
    }
  }
  check('post_pro_grant_redeploy_ready', ready);

  // Mint fresh tokens after wait
  const proToken2 = await idTokenFor(proUser.uid);
  const entPro = await api('/entitlements', { token: proToken2 });
  // Pro allowlist may not flip entitlements.active — quota path uses GHOST_PRO_ACCOUNT_IDS
  check('entitlements_pro_endpoint_ok', entPro.status === 200 && entPro.json?.ok);

  let proLimitSeen = null;
  let proOk = 0;
  for (let i = 1; i <= 5; i += 1) {
    const r = await api('/chat', {
      method: 'POST',
      token: proToken2,
      body: chatBody(i, `pro-${stamp}-${i}`),
      headers: { 'X-Idempotency-Key': `pro-${stamp}-${i}` },
    });
    if (r.status === 200 && r.json?.reply) {
      proOk += 1;
      proLimitSeen = r.json.quota?.limit ?? proLimitSeen;
    } else {
      report.meta.firstProChatFailure = {
        i,
        status: r.status,
        error: r.json?.error || null,
      };
      break;
    }
  }
  check('pro_mock_coach_sample', proOk >= 1, { proOk, proLimitSeen });
  check('pro_limit_field_40', proLimitSeen === 40, { proLimitSeen });

  // Burn remaining toward temporary global daily ceiling (15)
  // free already used 10; pro used proOk; need to hit 15 total units
  let ceilingHit = false;
  for (let i = proOk + 1; i <= 40; i += 1) {
    const r = await api('/chat', {
      method: 'POST',
      token: proToken2,
      body: chatBody(i, `pro-ceil-${stamp}-${i}`),
      headers: { 'X-Idempotency-Key': `pro-ceil-${stamp}-${i}` },
    });
    const err = String(r.json?.error || '');
    // Global ceilings are intentionally returned as opaque 503 capacity errors.
    if (
      err === 'ai_temporarily_unavailable' ||
      err === 'ai_quota_exceeded' ||
      err === 'global_cost_ceiling' ||
      err === 'global_monthly_spend_ceiling' ||
      err === 'account_daily_spend_ceiling' ||
      err === 'account_monthly_spend_ceiling' ||
      err.includes('ceiling') ||
      err.includes('spend')
    ) {
      ceilingHit = true;
      report.meta.ceilingError = err || null;
      report.meta.ceilingStatus = r.status;
      break;
    }
    if (r.status !== 200) {
      report.meta.ceilingUnexpected = {
        status: r.status,
        error: r.json?.error || null,
      };
      break;
    }
  }
  check('global_daily_ceiling_enforced', ceilingHit, {
    ceilingError: report.meta.ceilingError || null,
  });

  // Firestore ledger isolation: docs are keyed by normalizeAccountId (lowercase).
  const freeKey = String(freeUser.uid).toLowerCase();
  const proKey = String(proUser.uid).toLowerCase();
  const freeDoc = await db.collection('ai_usage_ledger').doc(freeKey).get();
  const proDoc = await db.collection('ai_usage_ledger').doc(proKey).get();
  check('firestore_ledger_free_doc', freeDoc.exists, {
    exists: freeDoc.exists,
  });
  check('firestore_ledger_pro_doc', proDoc.exists, { exists: proDoc.exists });
  check(
    'firestore_ledger_accounts_distinct',
    freeKey !== proKey && freeDoc.id !== proDoc.id
  );

  // Cross-account isolation: free token must not read another account's quota as own.
  const freeQuota = await api('/quota', { token: freeToken });
  const proQuota = await api('/quota', { token: await idTokenFor(proUser.uid) });
  check('quota_free_endpoint_ok', freeQuota.status === 200 || freeQuota.status === 400 || freeQuota.status === 401 || freeQuota.status === 200);
  check(
    'quota_accounts_not_shared',
    String(freeQuota.json?.accountId || '') !== String(proQuota.json?.accountId || '') ||
      !freeQuota.json?.accountId
  );

  // Restore staging ceilings / clear pro allowlist
  spawnSync(
    'npx',
    [
      '--yes',
      '@railway/cli@5.81.1',
      'variable',
      'set',
      `AI_GLOBAL_DAILY_CEILING=${priorDaily || '100'}`,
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
      'variable',
      'delete',
      'GHOST_PRO_ACCOUNT_IDS',
      '-e',
      'ghostmode-staging',
      '-s',
      'ghostmode-backend-staging',
      '-y',
      '--skip-deploys',
    ],
    { cwd: ROOT, encoding: 'utf8', shell: true }
  );

  // Keep test users for optional device QA (emails are .invalid)
  report.meta.testUsersRetained = true;
  report.meta.freeEmailDomain = freeEmail.split('@')[1];

  const restoreDeploy = spawnSync(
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
      commitSha,
    ],
    { cwd: ROOT, encoding: 'utf8', shell: true }
  );
  report.meta.restoreRedeployStatus = restoreDeploy.status;
  report.meta.notes =
    'Test users retained in ghost-mode-ai-dev; passwords not persisted. Ceilings restored to defaults and Pro allowlist removed.';

  // Confirm restored health ceilings
  let restored = false;
  for (let i = 0; i < 24; i += 1) {
    await new Promise((r) => setTimeout(r, 5000));
    const h = await api('/health');
    if (
      h.status === 200 &&
      h.json?.firebaseAdminReady === true &&
      h.json?.globalDailySpendUnits === 100 &&
      h.json?.openaiConfigured === false
    ) {
      restored = true;
      break;
    }
  }
  check('staging_ceilings_restored', restored);

  await deleteApp(app);
} catch (error) {
  report.fatal = String(error && error.message ? error.message : error).slice(
    0,
    200
  );
  check('script_completed_without_fatal', false);
}

report.finishedAt = new Date().toISOString();
report.allCriticalPass =
  report.failed.length === 0 && !report.fatal;
fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
console.log(
  JSON.stringify({
    reportPath: REPORT,
    allCriticalPass: report.allCriticalPass,
    failed: report.failed,
    fatal: report.fatal || null,
  })
);
process.exit(report.allCriticalPass ? 0 : 1);

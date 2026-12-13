/**
 * Verify Firestore usage ledger + global docs exist (Admin SDK).
 * Boolean-only output; no UIDs/tokens printed.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const REPORT =
  'C:/Users/mealc/.cursor/projects/d-IT-PROJECTS-GhostMode/agent-tools/stg-ledger-verify.json';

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

const pull = spawnSync(
  'npx',
  [
    '--yes',
    '@railway/cli@5.81.1',
    'variable',
    'list',
    '-e',
    'ghostmode-staging',
    '-s',
    'ghostmode-backend-staging',
    '--json',
  ],
  { cwd: ROOT, encoding: 'utf8', shell: true, maxBuffer: 10 * 1024 * 1024 }
);
const vars = JSON.parse(strip(pull.stdout));
const sa = JSON.parse(String(vars.FIREBASE_SERVICE_ACCOUNT_JSON || '{}'));

const require = createRequire(path.join(ROOT, 'backend/package.json'));
const { initializeApp, cert, getApps, deleteApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
for (const app of getApps()) {
  // eslint-disable-next-line no-await-in-loop
  await deleteApp(app);
}
const app = initializeApp({
  credential: cert(sa),
  projectId: 'ghost-mode-ai-dev',
});
const db = getFirestore(app);

const now = new Date();
const day = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

const ledger = await db.collection('ai_usage_ledger').limit(5).get();
const globalDay = await db.collection('ai_usage_global').doc(day).get();
const globalMonth = await db.collection('ai_usage_global_months').doc(month).get();
const idem = await db.collection('ai_usage_idempotency').limit(5).get();

const report = {
  ledgerDocsSeen: ledger.size,
  idemDocsSeen: idem.size,
  globalDayExists: globalDay.exists,
  globalDayUnits: globalDay.exists
    ? Number(globalDay.data()?.units ?? globalDay.data()?.count ?? 0)
    : null,
  globalMonthExists: globalMonth.exists,
  globalMonthUnits: globalMonth.exists
    ? Number(globalMonth.data()?.units ?? 0)
    : null,
  dayKey: day,
  monthKey: month,
};
report.ok =
  report.ledgerDocsSeen > 0 &&
  report.globalDayExists &&
  report.globalDayUnits > 0;

fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await deleteApp(app);
process.exit(report.ok ? 0 : 1);

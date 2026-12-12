/**
 * Firestore security rules unit tests (emulator).
 * Run via:
 *   npx firebase emulators:exec --only firestore --project ghost-mode-ai-dev "node scripts/test-firestore-rules.js"
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} = require('@firebase/rules-unit-testing');
const {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
} = require('firebase/firestore');

const ROOT = path.join(__dirname, '..');
const PROJECT_ID = 'ghost-mode-ai-dev';
const OWNER_UID = 'owner-uid-1';
const OTHER_UID = 'other-uid-2';

async function run() {
  const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  const testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: '127.0.0.1',
      port: 8080,
    },
  });

  try {
    await testEnv.clearFirestore();

    // Seed owner profile with elevated privileges (bypasses rules).
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'users', OWNER_UID), {
        email: 'owner@example.com',
        displayName: 'Owner',
        plan: 'free',
      });
      await setDoc(doc(db, 'users', OWNER_UID, 'data', 'profile'), {
        theme: 'dark',
        goals: ['focus'],
      });
    });

    // 1) Unauthenticated read/write denied
    const unauth = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(unauth, 'users', OWNER_UID)));
    await assertFails(
      setDoc(doc(unauth, 'users', OWNER_UID), { email: 'hacker@example.com' })
    );
    await assertFails(
      getDoc(doc(unauth, 'users', OWNER_UID, 'data', 'profile'))
    );
    await assertFails(
      setDoc(doc(unauth, 'users', 'anon-uid'), { email: 'anon@example.com' })
    );

    // 2) Cross-account access denied
    const other = testEnv.authenticatedContext(OTHER_UID).firestore();
    await assertFails(getDoc(doc(other, 'users', OWNER_UID)));
    await assertFails(
      updateDoc(doc(other, 'users', OWNER_UID), { displayName: 'Hijacked' })
    );
    await assertFails(
      getDoc(doc(other, 'users', OWNER_UID, 'data', 'profile'))
    );
    await assertFails(
      setDoc(doc(other, 'users', OWNER_UID, 'data', 'stolen'), { ok: true })
    );
    await assertFails(deleteDoc(doc(other, 'users', OWNER_UID)));

    // 3) Owner can read/write own docs (without credential fields)
    const owner = testEnv.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(getDoc(doc(owner, 'users', OWNER_UID)));
    await assertSucceeds(
      updateDoc(doc(owner, 'users', OWNER_UID), { displayName: 'Owner Updated' })
    );
    await assertSucceeds(
      getDoc(doc(owner, 'users', OWNER_UID, 'data', 'profile'))
    );
    await assertSucceeds(
      setDoc(doc(owner, 'users', OWNER_UID, 'data', 'mood'), {
        score: 7,
        note: 'steady',
      })
    );
    await assertSucceeds(
      setDoc(doc(owner, 'users', OWNER_UID, 'data', 'achievements'), {
        state: { unlocked: ['day-1'] },
      })
    );
    await assertSucceeds(
      setDoc(doc(owner, 'users', OWNER_UID, 'data', 'reasons'), {
        items: [{ id: 'r1', text: 'for me' }],
      })
    );

    // 4) Owner cannot write credential fields
    await assertFails(
      setDoc(doc(owner, 'users', OWNER_UID), {
        email: 'owner@example.com',
        password: 'plaintext-secret',
      })
    );
    await assertFails(
      updateDoc(doc(owner, 'users', OWNER_UID), {
        passwordHash: 'hash-should-never-live-here',
      })
    );
    await assertFails(
      setDoc(doc(owner, 'users', OWNER_UID, 'data', 'secrets'), {
        apiKey: 'should-be-denied',
      })
    );

    // 5) Catch-all deny for unrelated paths
    await assertFails(getDoc(doc(owner, 'admin', 'config')));
    await assertFails(
      setDoc(doc(owner, 'shared', 'public'), { open: true })
    );

    // 6) Server usage-ledger collections are client-deny (Admin SDK only)
    for (const collection of [
      'ai_usage_ledger',
      'ai_usage_idempotency',
      'ai_usage_global',
      'ai_usage_global_months',
    ]) {
      await assertFails(getDoc(doc(owner, collection, 'acct-1')));
      await assertFails(
        setDoc(doc(owner, collection, 'acct-1'), { units: 1 })
      );
    }

    console.log('test-firestore-rules: ok');
  } finally {
    await testEnv.cleanup();
  }
}

run().catch((error) => {
  console.error('test-firestore-rules failed:', error);
  process.exit(1);
});

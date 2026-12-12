/**
 * Server-verified Pro entitlements (Batch 8 hardened).
 * Durable JSON file — mount a Railway volume for single-instance durability.
 * Live App Store ASSN / RevenueCat webhooks are the authority for activation.
 * Client sync must never grant Pro.
 */

const fs = require('fs');
const path = require('path');

const storeDir = process.env.ENTITLEMENT_DATA_DIR
  ? path.resolve(process.env.ENTITLEMENT_DATA_DIR)
  : path.join(__dirname, 'data');
const storePath = path.join(storeDir, 'entitlements.json');
const tmpPath = `${storePath}.tmp`;

function ensureDir() {
  if (!fs.existsSync(storeDir)) fs.mkdirSync(storeDir, { recursive: true });
}

function readStore() {
  ensureDir();
  try {
    if (!fs.existsSync(storePath)) {
      return { accounts: {}, appleBindings: {}, revenueCatBindings: {} };
    }
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    return {
      accounts:
        parsed?.accounts && typeof parsed.accounts === 'object'
          ? parsed.accounts
          : {},
      appleBindings:
        parsed?.appleBindings && typeof parsed.appleBindings === 'object'
          ? parsed.appleBindings
          : {},
      revenueCatBindings:
        parsed?.revenueCatBindings && typeof parsed.revenueCatBindings === 'object'
          ? parsed.revenueCatBindings
          : {},
    };
  } catch {
    return { accounts: {}, appleBindings: {}, revenueCatBindings: {} };
  }
}

function writeStore(store) {
  ensureDir();
  fs.writeFileSync(
    tmpPath,
    JSON.stringify(
      {
        updatedAt: new Date().toISOString(),
        accounts: store.accounts || {},
        appleBindings: store.appleBindings || {},
        revenueCatBindings: store.revenueCatBindings || {},
      },
      null,
      2
    ),
    'utf8'
  );
  fs.renameSync(tmpPath, storePath);
}

function normalizeAccountId(accountId) {
  const id = String(accountId || '')
    .trim()
    .toLowerCase()
    .slice(0, 120);
  if (!id || !/^[a-z0-9:@._+-]+$/i.test(id)) return null;
  return id;
}

function getEntitlement(accountId) {
  const id = normalizeAccountId(accountId);
  if (!id) return { ok: false, error: 'accountId is required' };
  const row = readStore().accounts[id] || null;
  const active =
    Boolean(row?.active) &&
    (!row.expiresAt || Date.parse(row.expiresAt) > Date.now());
  return {
    ok: true,
    accountId: id,
    active,
    productId: row?.productId || null,
    source: row?.source || null,
    expiresAt: row?.expiresAt || null,
    originalTransactionId: row?.originalTransactionId || null,
  };
}

function setEntitlement(
  accountId,
  { active, productId, source, expiresAt, originalTransactionId } = {}
) {
  const id = normalizeAccountId(accountId);
  if (!id) return { ok: false, error: 'accountId is required' };
  const store = readStore();
  const prev = store.accounts[id] || {};
  store.accounts[id] = {
    active: Boolean(active),
    productId: productId || prev.productId || null,
    source: source || 'manual',
    expiresAt: expiresAt || null,
    originalTransactionId:
      originalTransactionId || prev.originalTransactionId || null,
    updatedAt: new Date().toISOString(),
  };
  writeStore(store);
  return { ok: true, ...getEntitlement(id) };
}

/**
 * Bind Apple originalTransactionId → Ghost account. Rejects cross-account leaks.
 */
function bindAppleTransaction(originalTransactionId, accountId) {
  const tx = String(originalTransactionId || '').trim();
  const id = normalizeAccountId(accountId);
  if (!tx || !id) return { ok: false, error: 'invalid_binding' };
  const store = readStore();
  const existing = store.appleBindings[tx];
  if (existing && existing !== id) {
    return { ok: false, error: 'account_ownership_conflict', boundTo: existing };
  }
  store.appleBindings[tx] = id;
  writeStore(store);
  return { ok: true, accountId: id };
}

function resolveAccountForAppleTransaction(originalTransactionId) {
  const tx = String(originalTransactionId || '').trim();
  if (!tx) return null;
  return readStore().appleBindings[tx] || null;
}

/**
 * Bind RevenueCat app_user_id ↔ Ghost account (usually same Firebase UID).
 * Prevents transferring entitlements across accounts via spoofed webhooks.
 */
function bindRevenueCatUser(appUserId, accountId) {
  const rc = String(appUserId || '').trim().toLowerCase();
  const id = normalizeAccountId(accountId || appUserId);
  if (!rc || !id) return { ok: false, error: 'invalid_binding' };
  const store = readStore();
  const existing = store.revenueCatBindings[rc];
  if (existing && existing !== id) {
    return { ok: false, error: 'account_ownership_conflict', boundTo: existing };
  }
  store.revenueCatBindings[rc] = id;
  writeStore(store);
  return { ok: true, accountId: id };
}

function resolveAccountForRevenueCatUser(appUserId) {
  const rc = String(appUserId || '').trim().toLowerCase();
  if (!rc) return null;
  return readStore().revenueCatBindings[rc] || normalizeAccountId(rc);
}

function __resetEntitlementStoreForTests() {
  try {
    if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
  } catch {
    // ignore
  }
}

module.exports = {
  getEntitlement,
  setEntitlement,
  normalizeAccountId,
  bindAppleTransaction,
  resolveAccountForAppleTransaction,
  bindRevenueCatUser,
  resolveAccountForRevenueCatUser,
  storePath,
  __resetEntitlementStoreForTests,
};

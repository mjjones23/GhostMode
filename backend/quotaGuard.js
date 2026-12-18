const {
  QUOTA_ENFORCEMENT,
  PRO_ACCOUNT_IDS,
  PRO_BYPASS_SECRET,
  FREE_LIMIT,
  WINDOW_MS,
} = require('./quotaConfig');
const { getQuotaStatus, tryConsumeQuota, normalizeAccountId } = require('./quotaStore');
const { getEntitlement } = require('./entitlementStore');
const {
  reserveUsage,
  commitReservation,
  releaseReservation,
} = require('./usageLedger');
const {
  resolveVerifiedAccount,
  isFirebaseAuthConfigured,
  requiresFirebaseIdentity,
} = require('./firebaseAuth');

// Batch 10 provisional staging default: 40 / window (not approved production limit).
const PRO_LIMIT = Number.parseInt(process.env.AI_PRO_MESSAGE_LIMIT || '40', 10) || 40;
const USE_LEDGER = !['0', 'false', 'no', 'off'].includes(
  String(process.env.AI_USAGE_LEDGER || '1').toLowerCase()
);

function isProRequest(req, accountId) {
  const id = normalizeAccountId(accountId);
  if (id && PRO_ACCOUNT_IDS.has(id)) return true;

  if (PRO_BYPASS_SECRET) {
    const header = String(
      (typeof req.get === 'function' ? req.get('x-ghost-pro-bypass') : null) ||
        req.headers?.['x-ghost-pro-bypass'] ||
        ''
    ).trim();
    if (header && header === PRO_BYPASS_SECRET) return true;
  }

  if (id) {
    const entitlement = getEntitlement(id);
    if (entitlement.ok && entitlement.active) return true;
  }

  if (req.ghostVerified?.pro) return true;

  return false;
}

function quotaExceededPayload(status, pro) {
  return {
    error: 'ai_quota_exceeded',
    message: pro
      ? 'You have reached your Ghost Mode Pro AI Coach limit for this window. Your limit resets soon — free recovery tools stay available.'
      : 'You have reached the free AI Coach limit. It resets soon, or you can upgrade to Ghost Mode Pro. Journaling, mood tracking, and crisis support stay available.',
    limit: status.limit,
    used: status.used,
    remaining: 0,
    windowMs: status.windowMs,
    resetsAt: status.resetsAt,
    resetsAtIso: status.resetsAtIso,
    pro: Boolean(pro),
    serverTime: Date.now(),
    serverTimeIso: new Date().toISOString(),
  };
}

/**
 * Resolve account for quota: Firebase required when enforcement demands it.
 * Never trusts client-supplied account IDs under enforcement.
 */
async function resolveQuotaAccountId(req, accountId) {
  if (requiresFirebaseIdentity() || isFirebaseAuthConfigured()) {
    const verified = await resolveVerifiedAccount(req, {
      requireFirebase: requiresFirebaseIdentity(),
    });
    if (!verified.ok) {
      return { error: verified };
    }
    req.ghostVerified = {
      accountId: verified.accountId,
      provider: verified.provider,
    };
    return verified.accountId;
  }
  return normalizeAccountId(accountId || req.body?.accountId);
}

/**
 * Enforce AI quota before expensive / chat work.
 * Crisis paths should call with { skip: true }.
 */
async function enforceAiQuota(
  req,
  res,
  { accountId, skip = false, kind = 'chat', idempotencyKey = null } = {}
) {
  if (skip || !QUOTA_ENFORCEMENT) {
    return { enforced: false, allowed: true, pro: false };
  }

  const resolved = await resolveQuotaAccountId(req, accountId);
  if (resolved && typeof resolved === 'object' && resolved.error) {
    res.status(resolved.error.status || 401).json({
      error: resolved.error.error,
      message:
        resolved.error.message ||
        'Verified sign-in is required for AI usage limits.',
    });
    return { enforced: true, allowed: false, pro: false };
  }

  const id = resolved;
  if (!id) {
    res.status(400).json({
      error: 'accountId_required',
      message: 'Sign in so Ghost Mode can apply your AI message allowance.',
    });
    return { enforced: true, allowed: false, pro: false };
  }

  const pro = isProRequest(req, id);
  const limit = pro ? PRO_LIMIT : FREE_LIMIT;

  if (USE_LEDGER) {
    const reserved = await reserveUsage({
      accountId: id,
      kind,
      idempotencyKey:
        idempotencyKey ||
        String(
          (typeof req.get === 'function' ? req.get('X-Idempotency-Key') : null) ||
            req.body?.idempotencyKey ||
            ''
        ),
      limit,
      windowMs: WINDOW_MS,
    });

    if (!reserved.ok || reserved.failClosed) {
      res.status(503).json({
        error: reserved.error || 'usage_store_unavailable',
        message:
          reserved.message ||
          'AI usage accounting is temporarily unavailable. Free recovery tools and crisis resources stay available.',
      });
      return { enforced: true, allowed: false, pro, failClosed: true };
    }

    if (!reserved.allowed) {
      if (reserved.globalBlocked) {
        res.status(503).json({
          error: 'ai_temporarily_unavailable',
          message:
            'AI coaching is temporarily unavailable while we protect system capacity. Free recovery tools stay available.',
        });
        return { enforced: true, allowed: false, pro, status: reserved.status };
      }
      res.status(429).json(quotaExceededPayload(reserved.status, pro));
      return { enforced: true, allowed: false, pro, status: reserved.status };
    }

    return {
      enforced: true,
      allowed: true,
      pro,
      accountId: id,
      status: reserved.status,
      reservationId: reserved.reservationId,
      kind,
      backend: reserved.backend,
      commit: () => commitReservation(id, reserved.reservationId, { kind }),
      release: () => releaseReservation(id, reserved.reservationId, { kind }),
    };
  }

  // Legacy path (single-node quota store)
  const result = await tryConsumeQuota(id, { limit, windowMs: WINDOW_MS });
  if (!result.ok) {
    res.status(400).json({
      error: 'accountId_required',
      message: result.error || 'Invalid account.',
    });
    return { enforced: true, allowed: false, pro };
  }
  if (!result.allowed) {
    res.status(429).json(quotaExceededPayload(result, pro));
    return { enforced: true, allowed: false, pro, status: result };
  }

  return {
    enforced: true,
    allowed: true,
    pro,
    accountId: id,
    status: result,
    commit: async () => ({ ok: true }),
    release: async () => ({ ok: true }),
  };
}

async function readAiQuota(req) {
  let id = null;
  if (requiresFirebaseIdentity() || isFirebaseAuthConfigured()) {
    const verified = await resolveVerifiedAccount(req, {
      requireFirebase: requiresFirebaseIdentity(),
    });
    if (!verified.ok) {
      return {
        ok: false,
        error: verified.error,
        status: verified.status,
      };
    }
    id = verified.accountId;
  } else {
    id = normalizeAccountId(req.query.accountId || req.body?.accountId);
  }
  if (!id) {
    return { ok: false, error: 'accountId is required' };
  }
  const pro = isProRequest(req, id);
  const limit = pro ? PRO_LIMIT : FREE_LIMIT;
  const status = await getQuotaStatus(id);
  const used = status.used || 0;
  const remaining = Math.max(0, limit - used);
  return {
    ok: true,
    accountId: id,
    pro,
    unlimited: false,
    limit,
    used,
    remaining,
    windowMs: WINDOW_MS,
    resetsAt: remaining === 0 ? status.nextRestoreAt || status.resetsAt : null,
    resetsAtIso:
      remaining === 0 ? status.nextRestoreAtIso || status.resetsAtIso : null,
    nextRestoreAt: status.nextRestoreAt || null,
    nextRestoreAtIso: status.nextRestoreAtIso || null,
    allowed: remaining > 0,
    serverTime: Date.now(),
    serverTimeIso: new Date().toISOString(),
  };
}

module.exports = {
  enforceAiQuota,
  readAiQuota,
  isProRequest,
  quotaExceededPayload,
  PRO_LIMIT,
};

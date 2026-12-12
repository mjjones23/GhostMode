const express = require('express');
const { rankDailyPlanActivities } = require('../dailyPlanAi');
const { enforceAiQuota } = require('../quotaGuard');

const router = express.Router();

/**
 * POST /daily-plan/rank
 * Optional AI ranking over a client-provided catalog id list.
 * Never invents activities. Client must fall back to local rules on failure.
 * Billable when enforceQuota is requested — uses transactional ledger.
 */
router.post('/daily-plan/rank', async (req, res) => {
  let reservation = null;
  try {
    const candidateIds = req.body?.candidateIds;
    const context = req.body?.context;
    const accountId = req.body?.accountId;
    const enforceQuota = req.body?.enforceQuota === true;

    if (!Array.isArray(candidateIds) || candidateIds.length < 3) {
      return res.status(400).json({
        ok: false,
        error: 'candidateIds array with at least 3 ids is required',
      });
    }

    if (candidateIds.length > 80) {
      return res.status(400).json({ ok: false, error: 'Too many candidateIds' });
    }

    const quota = await enforceAiQuota(req, res, {
      accountId,
      skip: !enforceQuota,
      kind: 'daily_plan',
      idempotencyKey: req.body?.idempotencyKey || req.get('X-Idempotency-Key'),
    });
    if (!quota.allowed) return undefined;
    reservation = quota;

    const result = await rankDailyPlanActivities({ candidateIds, context });
    if (!result.ok) {
      if (typeof quota.release === 'function') await quota.release();
      return res.json({
        ok: false,
        source: result.source || 'fallback',
        activityIds: null,
      });
    }

    if (typeof quota.commit === 'function') await quota.commit();
    return res.json({
      ok: true,
      source: result.source,
      activityIds: result.activityIds,
    });
  } catch {
    if (reservation && typeof reservation.release === 'function') {
      try {
        await reservation.release();
      } catch {
        // ignore
      }
    }
    return res.json({
      ok: false,
      source: 'handler_error',
      activityIds: null,
    });
  }
});

module.exports = router;

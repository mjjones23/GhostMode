/**
 * Configurable AI spending ceilings and request guards (Batch 9).
 * Units are abstract cost units (default 1 ≈ one text coach reply).
 * Do not treat these as final commercial limits until product approval.
 */

function envInt(name, fallback) {
  const n = Number.parseInt(process.env[name], 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function envBool(name, fallback) {
  const raw = process.env[name];
  if (raw == null || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).toLowerCase());
}

/** Estimated cost units per billable kind (configurable). */
const UNIT_COST = {
  chat: envInt('AI_COST_UNITS_CHAT', 1),
  voice_turn: envInt('AI_COST_UNITS_VOICE_TURN', 2),
  daily_plan: envInt('AI_COST_UNITS_DAILY_PLAN', 1),
  stt: envInt('AI_COST_UNITS_STT', 1),
  tts: envInt('AI_COST_UNITS_TTS', 1),
};

const spendingConfig = {
  /**
   * Per-account ceilings (units). 0 = disabled for that ceiling.
   * Batch 10 provisional staging defaults (not approved production limits).
   */
  accountDailyUnits: envInt('AI_ACCOUNT_DAILY_SPEND_UNITS', 40),
  accountMonthlyUnits: envInt('AI_ACCOUNT_MONTHLY_SPEND_UNITS', 300),
  /** Global ceilings across all accounts. */
  // Batch 10 conservative staging defaults ≈ $2/day and $20/month at $0.02/unit.
  globalDailyUnits: envInt('AI_GLOBAL_DAILY_CEILING', 100),
  globalMonthlyUnits: envInt('AI_GLOBAL_MONTHLY_CEILING', 1000),
  /** Separate voice budgets (counts / UTC day). */
  voiceSttPerDay: envInt('VOICE_MAX_STT_PER_DAY', 30),
  voiceTtsPerDay: envInt('VOICE_MAX_TTS_PER_DAY', 30),
  voiceSttFreePerDay: envInt('VOICE_FREE_STT_PER_DAY', 0),
  voiceTtsFreePerDay: envInt('VOICE_FREE_TTS_PER_DAY', 0),
  /** Request guards */
  maxContextMessages: envInt('AI_MAX_CONTEXT_MESSAGES', 12),
  maxUserMessageChars: envInt('AI_MAX_USER_MESSAGE_CHARS', 4000),
  maxResponseTokens: envInt('AI_MAX_RESPONSE_TOKENS', 500),
  maxAudioBytes: envInt('VOICE_MAX_AUDIO_BYTES', 2 * 1024 * 1024),
  maxAudioDurationMs: envInt('VOICE_MAX_AUDIO_DURATION_MS', 60 * 1000),
  maxRequestsPerMinute: envInt('AI_MAX_REQUESTS_PER_MINUTE', 20),
  /** Stale reserved slots auto-treated as releasable after this age. */
  staleReservationMs: envInt('AI_STALE_RESERVATION_MS', 5 * 60 * 1000),
  /** Fail closed when metering backend unavailable during enforcement. */
  failClosedOnMeteringError: envBool('AI_SPEND_FAIL_CLOSED', true),
  unitCost: UNIT_COST,
};

function costUnitsForKind(kind) {
  const k = String(kind || 'chat');
  return spendingConfig.unitCost[k] ?? 1;
}

function monthKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 7);
}

function dayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

/**
 * Batch 10 provisional staging limits — documented for Railway env.
 * Not approved production commercial policy.
 */
const RECOMMENDED_LIMITS = {
  freeMessagesPerWindow: 10,
  freeWindowHours: 5,
  proMessagesPerWindow: 40,
  proWindowHours: 5,
  accountDailyUnits: 40,
  accountMonthlyUnits: 300,
  globalDailyUnitsStaging: 100,
  globalMonthlyUnitsStaging: 1000,
  estimatedUsdPerDayStaging: 2,
  estimatedUsdPerMonthStaging: 20,
  voiceSttPerDay: 30,
  voiceTtsPerDay: 30,
  /** 1 spend unit ≈ one text coach reply ≈ $0.02 estimated OpenAI cost. */
  usdPerSpendUnit: 0.02,
  rationale:
    'Pro annual net after ~15% Apple commission ≈ $33.99/year (~$2.83/mo). At $0.02/unit, sustainable average ≈ 4–5 units/day. Staging uses 40/5h window + 40 daily / 300 monthly account ceilings, conservative global 100/day (~$2) and 1000/month (~$20), + voice 30/day. Free stays 10/5h. Paid OpenAI stays unset until approved.',
  pricingUsd: { monthly: 4.99, annual: 39.99 },
  note: 'Provisional staging only — do not treat as approved production limits.',
};

module.exports = {
  spendingConfig,
  costUnitsForKind,
  monthKey,
  dayKey,
  RECOMMENDED_LIMITS,
};

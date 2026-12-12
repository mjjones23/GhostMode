/**
 * Opt-in personalization for AI Coach (Batch 5).
 * Allowlisted recovery signals only — never journal text, email, passwords,
 * or free-form personal data. Memories stay on a separate consent toggle.
 */
import { getMoodDisplayLabel, normalizeMoodId } from '../content/dailyCheckInContent';
import {
  GOAL_OPTIONS,
  getOrInitNoContactStart,
  getStreakDay,
  getTodaysCheckIn,
  loadCoachContextShareEnabled,
  loadMainGoal,
  loadMoodLogs,
} from './storage';
import { getRecoveryStage } from './dailyRecoveryPlan';
import { buildMoodTrend } from './moodTrends';

export const COACH_CONTEXT_VERSION = 2;

export const ALLOWED_COACH_MOOD_IDS = [
  'struggling',
  'missing_them',
  'okay',
  'better',
  'strong',
  'hurting',
  'anxious',
  'angry',
  'healing',
  'confident',
];

export const ALLOWED_COACH_GOALS = [...GOAL_OPTIONS];

export const ALLOWED_RECOVERY_STAGES = ['survive', 'stabilize', 'rebuild', 'grow'];
export const ALLOWED_WEEKLY_TONES = [
  'insufficient',
  'strong',
  'steady',
  'streak',
  'gentle',
];
export const ALLOWED_MOOD_PATTERNS = [
  'mostly_low',
  'mostly_steady',
  'mostly_high',
  'mixed',
  'longing_heavy',
  'sparse',
];

const ALLOWED_MOOD_SET = new Set(ALLOWED_COACH_MOOD_IDS);
const ALLOWED_GOAL_SET = new Set(ALLOWED_COACH_GOALS);
const ALLOWED_STAGE_SET = new Set(ALLOWED_RECOVERY_STAGES);
const ALLOWED_TONE_SET = new Set(ALLOWED_WEEKLY_TONES);
const ALLOWED_PATTERN_SET = new Set(ALLOWED_MOOD_PATTERNS);

function sanitizeStreakDay(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const day = Math.floor(n);
  if (day < 1 || day > 100000) return null;
  return day;
}

function sanitizeMoodId(value) {
  if (value == null || value === '') return null;
  const normalized = normalizeMoodId(value);
  return ALLOWED_MOOD_SET.has(normalized) ? normalized : null;
}

function sanitizeGoal(value) {
  if (value == null || value === '') return null;
  const trimmed = String(value).trim();
  return ALLOWED_GOAL_SET.has(trimmed) ? trimmed : null;
}

function sanitizeStage(value) {
  if (value == null || value === '') return null;
  const id = String(value).trim();
  return ALLOWED_STAGE_SET.has(id) ? id : null;
}

function sanitizeTone(value) {
  if (value == null || value === '') return null;
  const id = String(value).trim();
  return ALLOWED_TONE_SET.has(id) ? id : null;
}

function sanitizePattern(value) {
  if (value == null || value === '') return null;
  const id = String(value).trim();
  return ALLOWED_PATTERN_SET.has(id) ? id : null;
}

function sanitizePercent(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const p = Math.round(n);
  if (p < 0 || p > 100) return null;
  return p;
}

/** Derive a coarse weekly mood pattern for coaching (non-clinical). */
export function deriveMoodPattern(moodLogs, days = 7) {
  const logs = Array.isArray(moodLogs) ? moodLogs : [];
  if (logs.length < 2) return 'sparse';

  // Prefer recent calendar window when timestamps exist; otherwise use all samples.
  const trend = buildMoodTrend(logs, days);
  const sample = trend.hasData
    ? logs.filter((log) => {
        const created = String(log?.createdAt || '');
        return trend.series.some((day) => created.startsWith(day.date));
      })
    : logs;
  const effective = sample.length >= 2 ? sample : logs;

  const counts = { low: 0, longing: 0, steady: 0, high: 0, angry: 0 };
  effective.forEach((log) => {
    const mood = normalizeMoodId(log.mood);
    if (!mood) return;
    if (['struggling', 'hurting', 'anxious'].includes(mood)) counts.low += 1;
    else if (mood === 'missing_them' || mood === 'missing them') counts.longing += 1;
    else if (mood === 'angry') counts.angry += 1;
    else if (['better', 'strong', 'confident'].includes(mood)) counts.high += 1;
    else counts.steady += 1;
  });

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total < 2) return 'sparse';
  if (counts.longing / total >= 0.4) return 'longing_heavy';
  if (counts.low / total >= 0.45) return 'mostly_low';
  if (counts.high / total >= 0.45) return 'mostly_high';
  if (counts.steady / total >= 0.45) return 'mostly_steady';
  return 'mixed';
}

/**
 * Builds the payload from already-loaded local values.
 * Returns null when opted out or when nothing safe can be shared.
 */
export function buildCoachContextFromData({
  optedIn,
  streakDay,
  moodId,
  recoveryGoal,
  recoveryStage,
  planProgressPercent,
  weeklyTone,
  moodPattern,
} = {}) {
  if (!optedIn) return null;

  const context = { version: COACH_CONTEXT_VERSION };
  const day = sanitizeStreakDay(streakDay);
  const mood = sanitizeMoodId(moodId);
  const goal = sanitizeGoal(recoveryGoal);
  const stage = sanitizeStage(recoveryStage);
  const percent = sanitizePercent(planProgressPercent);
  const tone = sanitizeTone(weeklyTone);
  const pattern = sanitizePattern(moodPattern);

  if (day != null) context.streakDay = day;
  if (mood) {
    context.todayMood = mood;
    context.todayMoodLabel = getMoodDisplayLabel(mood);
  }
  if (goal) context.recoveryGoal = goal;
  if (stage) context.recoveryStage = stage;
  if (percent != null) context.planProgressPercent = percent;
  if (tone) context.weeklyTone = tone;
  if (pattern) context.moodPattern = pattern;

  const hasUsefulField =
    context.streakDay != null ||
    Boolean(context.todayMood) ||
    Boolean(context.recoveryGoal) ||
    Boolean(context.recoveryStage) ||
    context.planProgressPercent != null ||
    Boolean(context.weeklyTone) ||
    Boolean(context.moodPattern);

  return hasUsefulField ? context : null;
}

/** Strips unknown keys and unsafe values from a client-provided context object. */
export function sanitizeCoachContextPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  return buildCoachContextFromData({
    optedIn: true,
    streakDay: raw.streakDay,
    moodId: raw.todayMood || raw.moodId || raw.mood,
    recoveryGoal: raw.recoveryGoal || raw.goal,
    recoveryStage: raw.recoveryStage || raw.stage,
    planProgressPercent: raw.planProgressPercent,
    weeklyTone: raw.weeklyTone,
    moodPattern: raw.moodPattern,
  });
}

/**
 * Loads opt-in preference + local recovery signals and returns a safe context
 * object, or null when sharing is off / nothing available.
 */
export async function loadCoachPersonalizationContext() {
  const optedIn = await loadCoachContextShareEnabled();
  if (!optedIn) return null;

  const [start, checkIn, goal, moods] = await Promise.all([
    getOrInitNoContactStart(),
    getTodaysCheckIn(),
    loadMainGoal(),
    loadMoodLogs(),
  ]);

  const streakDay = getStreakDay(start);
  const stage = getRecoveryStage(streakDay);

  let planProgressPercent = null;
  try {
    const { getTodaysRecoveryPlan } = require('./dailyRecoveryPlan');
    const plan = await getTodaysRecoveryPlan();
    planProgressPercent = plan?.progress?.percent ?? null;
  } catch {
    planProgressPercent = null;
  }

  let weeklyTone = null;
  try {
    const { getWeeklyProgressReport } = require('./weeklyProgressReport');
    const report = await getWeeklyProgressReport();
    weeklyTone = report?.insight?.tone || null;
  } catch {
    weeklyTone = null;
  }

  return buildCoachContextFromData({
    optedIn: true,
    streakDay,
    moodId: checkIn?.mood || null,
    recoveryGoal: goal,
    recoveryStage: stage?.id || null,
    planProgressPercent,
    weeklyTone,
    moodPattern: deriveMoodPattern(moods, 7),
  });
}

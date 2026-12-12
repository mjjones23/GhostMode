/**
 * Validates optional AI Coach personalization context from the app.
 * Only allowlisted fields are kept — unknown keys are dropped.
 */

const ALLOWED_MOOD_IDS = new Set([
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
]);

const ALLOWED_GOALS = new Set([
  'Stop texting them',
  'Heal and move on',
  'Build confidence',
  'Track my emotions',
]);

const ALLOWED_STAGES = new Set(['survive', 'stabilize', 'rebuild', 'grow']);
const ALLOWED_TONES = new Set([
  'insufficient',
  'strong',
  'steady',
  'streak',
  'gentle',
]);
const ALLOWED_PATTERNS = new Set([
  'mostly_low',
  'mostly_steady',
  'mostly_high',
  'mixed',
  'longing_heavy',
  'sparse',
]);

const MOOD_LABELS = {
  struggling: 'Struggling',
  missing_them: 'Missing them',
  okay: 'Okay',
  better: 'Better',
  strong: 'Strong',
  hurting: 'Hurting',
  anxious: 'Anxious',
  angry: 'Angry',
  healing: 'Healing',
  confident: 'Confident',
};

const STAGE_LABELS = {
  survive: 'Survive',
  stabilize: 'Stabilize',
  rebuild: 'Rebuild',
  grow: 'Grow',
};

const PATTERN_LABELS = {
  mostly_low: 'more heavy days lately',
  mostly_steady: 'mostly steady check-ins',
  mostly_high: 'more stronger days lately',
  mixed: 'mixed emotional days',
  longing_heavy: 'more missing-them check-ins',
  sparse: 'few recent check-ins',
};

function sanitizeStreakDay(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const day = Math.floor(n);
  if (day < 1 || day > 100000) return null;
  return day;
}

function sanitizeMoodId(value) {
  if (value == null || value === '') return null;
  const id = String(value).trim();
  if (ALLOWED_MOOD_IDS.has(id)) return id;
  if (id === 'missing them') return 'missing_them';
  return null;
}

function sanitizeGoal(value) {
  if (value == null || value === '') return null;
  const trimmed = String(value).trim();
  return ALLOWED_GOALS.has(trimmed) ? trimmed : null;
}

function sanitizeStage(value) {
  if (value == null || value === '') return null;
  const id = String(value).trim();
  return ALLOWED_STAGES.has(id) ? id : null;
}

function sanitizeTone(value) {
  if (value == null || value === '') return null;
  const id = String(value).trim();
  return ALLOWED_TONES.has(id) ? id : null;
}

function sanitizePattern(value) {
  if (value == null || value === '') return null;
  const id = String(value).trim();
  return ALLOWED_PATTERNS.has(id) ? id : null;
}

function sanitizePercent(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const p = Math.round(n);
  if (p < 0 || p > 100) return null;
  return p;
}

/**
 * Returns a sanitized context object or null.
 * Never keeps journal text, email, name, passwords, or free-form fields.
 */
function sanitizeCoachContext(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const context = {};
  const streakDay = sanitizeStreakDay(raw.streakDay);
  const todayMood = sanitizeMoodId(raw.todayMood || raw.moodId || raw.mood);
  const recoveryGoal = sanitizeGoal(raw.recoveryGoal || raw.goal);
  const recoveryStage = sanitizeStage(raw.recoveryStage || raw.stage);
  const planProgressPercent = sanitizePercent(raw.planProgressPercent);
  const weeklyTone = sanitizeTone(raw.weeklyTone);
  const moodPattern = sanitizePattern(raw.moodPattern);

  if (streakDay != null) context.streakDay = streakDay;
  if (todayMood) {
    context.todayMood = todayMood;
    context.todayMoodLabel = MOOD_LABELS[todayMood] || todayMood;
  }
  if (recoveryGoal) context.recoveryGoal = recoveryGoal;
  if (recoveryStage) {
    context.recoveryStage = recoveryStage;
    context.recoveryStageLabel = STAGE_LABELS[recoveryStage] || recoveryStage;
  }
  if (planProgressPercent != null) context.planProgressPercent = planProgressPercent;
  if (weeklyTone) context.weeklyTone = weeklyTone;
  if (moodPattern) {
    context.moodPattern = moodPattern;
    context.moodPatternLabel = PATTERN_LABELS[moodPattern] || moodPattern;
  }

  return Object.keys(context).length ? context : null;
}

/**
 * Short system add-on so the model can personalize lightly without diagnosing.
 */
function formatContextForPrompt(context) {
  if (!context) return null;

  const lines = [
    'Optional recovery context the user chose to share (opt-in only):',
  ];

  if (context.streakDay != null) {
    lines.push(`- No-contact streak: day ${context.streakDay}`);
  }
  if (context.todayMoodLabel || context.todayMood) {
    lines.push(`- Today's mood check-in: ${context.todayMoodLabel || context.todayMood}`);
  }
  if (context.recoveryGoal) {
    lines.push(`- Recovery goal: ${context.recoveryGoal}`);
  }
  if (context.recoveryStageLabel || context.recoveryStage) {
    lines.push(
      `- Recovery stage: ${context.recoveryStageLabel || context.recoveryStage}`
    );
  }
  if (context.planProgressPercent != null) {
    lines.push(`- Today's recovery plan progress: ${context.planProgressPercent}%`);
  }
  if (context.weeklyTone) {
    lines.push(`- Recent weekly insight tone: ${context.weeklyTone}`);
  }
  if (context.moodPatternLabel || context.moodPattern) {
    lines.push(
      `- Recent mood pattern (coarse, non-clinical): ${
        context.moodPatternLabel || context.moodPattern
      }`
    );
  }

  lines.push(
    'Use this lightly to make support feel more personal and continuous. Stay nonjudgmental. Do not diagnose, label clinical conditions, or promise therapy outcomes. Do not invent details that are not listed. Avoid generic filler. If context conflicts with their message, prioritize their latest words.'
  );

  return lines.join('\n');
}

module.exports = {
  sanitizeCoachContext,
  formatContextForPrompt,
  ALLOWED_MOOD_IDS,
  ALLOWED_GOALS,
  ALLOWED_STAGES,
  ALLOWED_TONES,
  ALLOWED_PATTERNS,
};

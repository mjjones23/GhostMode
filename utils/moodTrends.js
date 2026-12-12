/**
 * Mood history trends for the Mood tab and coaching context (local data only).
 * Patterns are observational — never clinical diagnoses.
 */

import {
  getMoodDisplayLabel,
  normalizeMoodId,
} from '../content/dailyCheckInContent';

const DAY_MS = 24 * 60 * 60 * 1000;

export const MOOD_TRIGGER_OPTIONS = [
  { id: 'thinking_of_them', label: 'Thinking of them' },
  { id: 'social_media', label: 'Social media' },
  { id: 'loneliness', label: 'Loneliness' },
  { id: 'argument_memory', label: 'Old argument' },
  { id: 'good_news', label: 'Good news' },
  { id: 'fatigue', label: 'Tired / stressed' },
  { id: 'other', label: 'Something else' },
];

const ALLOWED_TRIGGERS = new Set(MOOD_TRIGGER_OPTIONS.map((t) => t.id));

function toDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function entryDateKey(iso) {
  if (!iso || typeof iso !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso.slice(0, 10);
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return toDateKey(parsed);
}

export function sanitizeMoodTrigger(trigger) {
  if (trigger == null || trigger === '') return null;
  const id = String(trigger).trim();
  return ALLOWED_TRIGGERS.has(id) ? id : null;
}

export function sanitizeMoodIntensity(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (rounded < 1 || rounded > 5) return null;
  return rounded;
}

export function sanitizeMoodNote(note) {
  if (note == null) return null;
  const text = String(note).trim().slice(0, 280);
  return text || null;
}

/** Last N calendar days oldest→newest with mood counts and top mood. */
export function buildMoodTrend(moodLogs, days = 7, referenceDate = new Date()) {
  const end = new Date(referenceDate);
  end.setHours(12, 0, 0, 0);

  const dayKeys = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    dayKeys.push(toDateKey(new Date(end.getTime() - i * DAY_MS)));
  }

  const byDay = Object.fromEntries(
    dayKeys.map((key) => [key, { date: key, count: 0, moods: {} }])
  );

  (Array.isArray(moodLogs) ? moodLogs : []).forEach((log) => {
    const key = entryDateKey(log.createdAt);
    if (!key || !byDay[key]) return;
    const mood = normalizeMoodId(log.mood);
    if (!mood) return;
    byDay[key].count += 1;
    byDay[key].moods[mood] = (byDay[key].moods[mood] || 0) + 1;
  });

  const series = dayKeys.map((key) => {
    const row = byDay[key];
    const top = Object.entries(row.moods).sort((a, b) => b[1] - a[1])[0];
    return {
      date: key,
      dayLabel: new Date(`${key}T12:00:00`)
        .toLocaleDateString(undefined, { weekday: 'short' })
        .slice(0, 1),
      count: row.count,
      topMood: top ? top[0] : null,
      topMoodLabel: top ? getMoodDisplayLabel(top[0]) : null,
    };
  });

  const total = series.reduce((sum, day) => sum + day.count, 0);
  const maxCount = series.reduce((max, day) => Math.max(max, day.count), 0);
  const activeDays = series.filter((day) => day.count > 0).length;

  return {
    days,
    series,
    total,
    maxCount,
    activeDays,
    hasData: total > 0,
  };
}

/** Monthly (30-day) trend + top moods / triggers summary. */
export function buildMonthlyMoodSummary(moodLogs, referenceDate = new Date()) {
  const trend = buildMoodTrend(moodLogs, 30, referenceDate);
  const moodTotals = {};
  const triggerTotals = {};

  (Array.isArray(moodLogs) ? moodLogs : []).forEach((log) => {
    const key = entryDateKey(log.createdAt);
    if (!key || !trend.series.some((day) => day.date === key)) return;
    const mood = normalizeMoodId(log.mood);
    if (mood) moodTotals[mood] = (moodTotals[mood] || 0) + 1;
    const trigger = sanitizeMoodTrigger(log.trigger);
    if (trigger) triggerTotals[trigger] = (triggerTotals[trigger] || 0) + 1;
  });

  const topMoods = Object.entries(moodTotals)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([mood, count]) => ({
      mood,
      count,
      label: getMoodDisplayLabel(mood),
    }));

  const topTriggers = Object.entries(triggerTotals)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([trigger, count]) => ({
      trigger,
      count,
      label:
        MOOD_TRIGGER_OPTIONS.find((t) => t.id === trigger)?.label || trigger,
    }));

  return {
    ...trend,
    topMoods,
    topTriggers,
    insight: buildMoodPatternInsight(topMoods, trend),
  };
}

export function buildMoodPatternInsight(topMoods, trend) {
  if (!trend?.hasData) {
    return {
      tone: 'insufficient',
      headline: 'Not enough mood data yet',
      body: 'A few check-ins this week will help Ghost Mode show gentle patterns — never a diagnosis.',
    };
  }

  const lead = topMoods?.[0];
  if (!lead) {
    return {
      tone: 'gentle',
      headline: 'You are checking in',
      body: 'Keep noticing how days feel. Patterns here are reflections, not medical labels.',
    };
  }

  return {
    tone: 'steady',
    headline: `${lead.label} showed up most often`,
    body: `Across ${trend.activeDays} day${trend.activeDays === 1 ? '' : 's'} with check-ins, ${lead.label.toLowerCase()} was common. Use that as information for your plan and coaching — not as a verdict about you.`,
  };
}

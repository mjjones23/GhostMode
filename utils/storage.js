import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { CHECKIN_MOODS, normalizeMoodId } from '../content/dailyCheckInContent';
import {
  getHealingMessageByIndex,
  pickMessageIndexForDate,
  pickNewMessageIndex,
} from './healingMessages';
import {
  getRecoveryQuoteByIndex,
  getRecoveryQuoteCategoryByIndex,
  pickQuoteIndexForDate,
  pickNewQuoteIndex,
} from '../content/recoveryQuotes';
import { getStreakDayFromDateKeys, toDateKey } from './dateMath';
import {
  COACH_MEMORY_MAX_ITEMS,
  rejectionReasonForMemoryText,
  sanitizeCoachMemoryList,
  sanitizeCoachMemoryText,
  sanitizeStoredMemories,
} from './coachMemory';
import {
  clearActiveAccountScope,
  getActiveAccountScopeId,
  getLegacyMigrationOffer,
  hydrateActiveAccountScope,
  migrateLegacyKeysToScope,
  resolveScopedStorageKey,
  setActiveAccountScope,
} from './accountScope';

/** Keys used in the phone's local storage (AsyncStorage). */
export const STORAGE_KEYS = {
  JOURNAL: '@ghostmode/journal',
  MOODS: '@ghostmode/moods',
  NO_CONTACT_START: '@ghostmode/no_contact_start',
  REMINDER: '@ghostmode/reminder',
  SETUP_COMPLETE: '@ghostmode/setup_complete',
  MAIN_GOAL: '@ghostmode/main_goal',
  DAILY_HEALING: '@ghostmode/daily_healing',
  DAILY_RECOVERY_QUOTE: '@ghostmode/daily_recovery_quote',
  REASONS: '@ghostmode/reasons',
  DEVELOPER_PREMIUM: '@ghostmode/developer_premium',
  USER_PROFILE: '@ghostmode/user_profile',
  AUTH_SESSION: '@ghostmode/auth_session',
  DAILY_CHECKINS: '@ghostmode/daily_checkins',
  DAILY_CHECKINS_MIGRATED: '@ghostmode/daily_checkins_migrated',
  COACH_CHAT: '@ghostmode/coach_chat',
  LAST_CELEBRATED_MILESTONE: '@ghostmode/last_celebrated_milestone',
  DAILY_PLANS: '@ghostmode/daily_plans',
  ACHIEVEMENTS: '@ghostmode/achievements',
  /** AI Coach personalization share — default OFF when missing. */
  COACH_CONTEXT_SHARE: '@ghostmode/coach_context_share',
  /** User-approved coach memories — separate from the chat transcript. */
  COACH_MEMORIES: '@ghostmode/coach_memories',
  /** Send saved memories with coach requests — default OFF when missing. */
  COACH_MEMORY_ENABLED: '@ghostmode/coach_memory_enabled',
  /** Music Hub favorites, recent, player prefs (account-scoped). */
  MUSIC_PREFERENCES: '@ghostmode/music_preferences',
  /** Selected AI Coach personality id (account-scoped). */
  COACH_PERSONALITY: '@ghostmode/coach_personality',
  /** Preferred spoken coach voice id (account-scoped). */
  COACH_VOICE_PREFERENCE: '@ghostmode/coach_voice_preference',
  /** Local voice-session usage counters for Batch 8 prep (account-scoped). */
  VOICE_USAGE_STATS: '@ghostmode/voice_usage_stats',
};

export const GOAL_OPTIONS = [
  'Stop texting them',
  'Heal and move on',
  'Build confidence',
  'Track my emotions',
];

export const DEFAULT_REMINDER = {
  enabled: true,
  time: '9:00 PM',
  message: 'Stay strong. You do not need to text them.',
};

function scopedKey(key) {
  return resolveScopedStorageKey(key);
}

async function storageGetItem(key) {
  return AsyncStorage.getItem(scopedKey(key));
}

async function storageSetItem(key, value) {
  return AsyncStorage.setItem(scopedKey(key), value);
}

async function storageRemoveItem(key) {
  return AsyncStorage.removeItem(scopedKey(key));
}

async function readJson(key, fallback) {
  try {
    const raw = await storageGetItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function writeJson(key, value) {
  await storageSetItem(key, JSON.stringify(value));
}

/** Recovery keys that must be account-scoped (Batch 5). */
export const SCOPED_RECOVERY_KEYS = [
  STORAGE_KEYS.JOURNAL,
  STORAGE_KEYS.MOODS,
  STORAGE_KEYS.NO_CONTACT_START,
  STORAGE_KEYS.REMINDER,
  STORAGE_KEYS.SETUP_COMPLETE,
  STORAGE_KEYS.MAIN_GOAL,
  STORAGE_KEYS.DAILY_HEALING,
  STORAGE_KEYS.DAILY_RECOVERY_QUOTE,
  STORAGE_KEYS.REASONS,
  STORAGE_KEYS.DAILY_CHECKINS,
  STORAGE_KEYS.DAILY_CHECKINS_MIGRATED,
  STORAGE_KEYS.COACH_CHAT,
  STORAGE_KEYS.LAST_CELEBRATED_MILESTONE,
  STORAGE_KEYS.DAILY_PLANS,
  STORAGE_KEYS.ACHIEVEMENTS,
  STORAGE_KEYS.COACH_CONTEXT_SHARE,
  STORAGE_KEYS.COACH_MEMORIES,
  STORAGE_KEYS.COACH_MEMORY_ENABLED,
  STORAGE_KEYS.MUSIC_PREFERENCES,
  STORAGE_KEYS.COACH_PERSONALITY,
  STORAGE_KEYS.COACH_VOICE_PREFERENCE,
  STORAGE_KEYS.VOICE_USAGE_STATS,
];

/**
 * Bind local recovery storage to an account scope.
 * Does NOT copy legacy unscoped keys unless consent + ownership are provided.
 */
export async function bindAccountStorageScope(
  scopeId,
  { migrateLegacy = false, consent = false, signedInEmail = null } = {}
) {
  return setActiveAccountScope(scopeId, {
    migrateLegacy: Boolean(migrateLegacy && consent),
    consent: Boolean(consent),
    signedInEmail,
    logicalKeys: SCOPED_RECOVERY_KEYS,
  });
}

/**
 * Explicit user consent to copy unscoped legacy recovery data into this account.
 * Verifies ownership by email; never copies into a foreign account.
 */
export async function consentMigrateLegacyLocalData({
  scopeId,
  signedInEmail,
  consent = false,
} = {}) {
  return migrateLegacyKeysToScope(scopeId, SCOPED_RECOVERY_KEYS, {
    consent: Boolean(consent),
    signedInEmail,
  });
}

export async function getLegacyLocalDataMigrationOffer({ scopeId, signedInEmail } = {}) {
  return getLegacyMigrationOffer({
    scopeId,
    signedInEmail,
    logicalKeys: SCOPED_RECOVERY_KEYS,
  });
}

export async function unbindAccountStorageScope() {
  return clearActiveAccountScope();
}

export { hydrateActiveAccountScope, getActiveAccountScopeId };

export function formatDisplayDate(isoDate) {
  const date = new Date(`${isoDate}T12:00:00`);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatEntryDate(isoDate) {
  const created = new Date(isoDate);
  const today = new Date();
  created.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((today - created) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  const datePart = isoDate.includes('T') ? isoDate.split('T')[0] : isoDate;
  return formatDisplayDate(datePart);
}

export function formatJournalEntryDateTime(isoDate) {
  if (!isoDate) return '';
  const created = new Date(isoDate);
  const timePart = created.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${formatEntryDate(isoDate)} · ${timePart}`;
}

export function getStreakDay(isoDate) {
  return getStreakDayFromDateKeys(String(isoDate || '').slice(0, 10), toDateKey());
}

export function getTodayDateKey() {
  return toDateKey();
}

// ——— Journal ———

function normalizeJournalEntry(entry, index) {
  const createdAt =
    entry.createdAt ||
    (typeof entry.date === 'string' && entry.date.includes('T')
      ? entry.date
      : null) ||
    new Date(Date.now() - index).toISOString();

  return {
    ...entry,
    id:
      entry.id ||
      `legacy-${createdAt}-${index}-${String(entry.text || '').slice(0, 12)}`,
    createdAt,
    text: String(entry.text || ''),
  };
}

export async function loadJournalEntries() {
  const entries = await readJson(STORAGE_KEYS.JOURNAL, []);
  if (!Array.isArray(entries)) return [];

  const normalized = entries.map(normalizeJournalEntry);
  const sorted = [...normalized].sort(
    (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
  );

  const needsMigration = entries.some(
    (entry) => !entry.id || !entry.createdAt || typeof entry.text !== 'string'
  );
  if (needsMigration) {
    await writeJson(STORAGE_KEYS.JOURNAL, sorted);
  }

  return sorted;
}

export async function saveJournalEntries(entries) {
  await writeJson(STORAGE_KEYS.JOURNAL, entries);
}

export async function deleteJournalEntry(id) {
  const entries = await loadJournalEntries();
  const updated = entries.filter((entry) => String(entry.id) !== String(id));
  await saveJournalEntries(updated);
  return updated;
}

// ——— Mood logs (shared by Mood tab and Daily Check-In) ———

export const MOOD_OPTIONS = CHECKIN_MOODS.map((mood) => mood.id);

const DAILY_MOOD_ID_PREFIX = 'mood-daily-';

export function getDailyMoodLogId(dateKey) {
  return `${DAILY_MOOD_ID_PREFIX}${dateKey}`;
}

export function isDailyMoodLog(entry) {
  return String(entry?.id || '').startsWith(DAILY_MOOD_ID_PREFIX);
}

function getDailyMoodDateFromLog(entry) {
  return String(entry.id || '').slice(DAILY_MOOD_ID_PREFIX.length);
}

function moodLogToCheckIn(entry) {
  const date = isDailyMoodLog(entry)
    ? getDailyMoodDateFromLog(entry)
    : getTodayDateKeyFromIso(entry.createdAt);

  return normalizeDailyCheckIn({
    id: entry.id,
    date,
    mood: entry.mood,
    createdAt: entry.createdAt,
  });
}

function normalizeMoodLog(entry, index) {
  const createdAt =
    entry.createdAt ||
    (typeof entry.date === 'string' && entry.date.includes('T')
      ? entry.date
      : null) ||
    new Date(Date.now() - index).toISOString();

  let intensity = null;
  const rawIntensity = Number(entry.intensity);
  if (Number.isFinite(rawIntensity)) {
    const rounded = Math.round(rawIntensity);
    if (rounded >= 1 && rounded <= 5) intensity = rounded;
  }

  const trigger =
    typeof entry.trigger === 'string' && entry.trigger.trim()
      ? entry.trigger.trim().slice(0, 40)
      : null;

  return {
    ...entry,
    id:
      entry.id ||
      `legacy-mood-${createdAt}-${index}-${String(entry.mood || '').slice(0, 8)}`,
    createdAt,
    mood: normalizeMoodId(entry.mood || 'healing'),
    note: String(entry.note || '').slice(0, 280),
    intensity,
    trigger,
  };
}

function getTodayDateKeyFromIso(isoString) {
  if (!isoString) return getTodayDateKey();
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return getTodayDateKey();

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function migrateLegacyDailyCheckIns() {
  const migrated = await storageGetItem(STORAGE_KEYS.DAILY_CHECKINS_MIGRATED);
  if (migrated === 'true') return;

  const legacyCheckins = await readJson(STORAGE_KEYS.DAILY_CHECKINS, []);
  if (Array.isArray(legacyCheckins) && legacyCheckins.length) {
    const logs = await readJson(STORAGE_KEYS.MOODS, []);
    const existingDailyIds = new Set(
      (Array.isArray(logs) ? logs : [])
        .filter(isDailyMoodLog)
        .map((entry) => entry.id)
    );

    const migratedLogs = legacyCheckins
      .map((entry, index) =>
        normalizeMoodLog(
          {
            id: getDailyMoodLogId(String(entry.date || getTodayDateKey())),
            mood: entry.mood,
            note: '',
            createdAt: entry.createdAt,
          },
          index
        )
      )
      .filter((entry) => !existingDailyIds.has(entry.id));

    if (migratedLogs.length) {
      const combined = [...migratedLogs, ...(Array.isArray(logs) ? logs : [])].sort(
        (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
      );
      await writeJson(STORAGE_KEYS.MOODS, combined);
    }
  }

  await storageSetItem(STORAGE_KEYS.DAILY_CHECKINS_MIGRATED, 'true');
}

export async function loadMoodLogs() {
  await migrateLegacyDailyCheckIns();

  const logs = await readJson(STORAGE_KEYS.MOODS, []);
  if (!Array.isArray(logs)) return [];

  const normalized = logs.map(normalizeMoodLog);
  const sorted = [...normalized].sort(
    (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
  );

  const needsMigration = logs.some(
    (entry) =>
      !entry.id ||
      !entry.createdAt ||
      typeof entry.note !== 'string' ||
      normalizeMoodId(entry.mood) !== String(entry.mood || '').trim()
  );
  if (needsMigration) {
    await writeJson(STORAGE_KEYS.MOODS, sorted);
  }

  return sorted;
}

export async function saveMoodLogs(logs) {
  await writeJson(STORAGE_KEYS.MOODS, logs);
}

export async function deleteMoodLog(id) {
  const logs = await loadMoodLogs();
  const updated = logs.filter((log) => String(log.id) !== String(id));
  await saveMoodLogs(updated);
  return updated;
}

/** Deletes all mood logs and daily mood check-ins from this device. */
export async function clearMoodLogs() {
  await storageRemoveItem(STORAGE_KEYS.MOODS);
  return [];
}

// ——— Daily check-ins (one mood per calendar day) ———

function normalizeDailyCheckIn(entry) {
  return {
    id: entry.id || `checkin-${entry.date}`,
    date: String(entry.date || ''),
    mood: String(entry.mood || ''),
    createdAt: entry.createdAt || new Date().toISOString(),
  };
}

export async function loadDailyCheckIns() {
  const logs = await loadMoodLogs();
  return logs
    .filter(isDailyMoodLog)
    .map(moodLogToCheckIn)
    .sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Save today's emotional check-in.
 * Accepts a mood id string or `{ mood, note, intensity, trigger }`.
 */
export async function saveDailyCheckIn(moodOrDetails) {
  const details =
    moodOrDetails && typeof moodOrDetails === 'object'
      ? moodOrDetails
      : { mood: moodOrDetails };
  const date = getTodayDateKey();
  const moodId = normalizeMoodId(details.mood);
  const logs = await loadMoodLogs();
  const dailyId = getDailyMoodLogId(date);
  const filtered = logs.filter((entry) => entry.id !== dailyId);
  const entry = normalizeMoodLog(
    {
      id: dailyId,
      mood: moodId,
      note: details.note || '',
      intensity: details.intensity,
      trigger: details.trigger,
      createdAt: new Date().toISOString(),
    },
    0
  );
  const updated = [entry, ...filtered].sort(
    (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
  );
  await saveMoodLogs(updated);
  return moodLogToCheckIn(entry);
}

export async function getTodaysCheckIn() {
  const today = getTodayDateKey();
  const logs = await loadMoodLogs();
  const daily = logs.find((entry) => entry.id === getDailyMoodLogId(today));
  return daily ? moodLogToCheckIn(daily) : null;
}

export function getCheckInStreak(checkins) {
  if (!Array.isArray(checkins) || !checkins.length) return 0;

  const dates = new Set(checkins.map((entry) => entry.date));
  let streak = 0;
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);

  while (true) {
    const year = cursor.getFullYear();
    const month = String(cursor.getMonth() + 1).padStart(2, '0');
    const day = String(cursor.getDate()).padStart(2, '0');
    const key = `${year}-${month}-${day}`;

    if (!dates.has(key)) break;

    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return streak;
}

export function getRecentCheckInCalendar(checkins, days = 14) {
  const map = new Map(checkins.map((entry) => [entry.date, entry]));
  const result = [];
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  cursor.setDate(cursor.getDate() - (days - 1));

  for (let i = 0; i < days; i += 1) {
    const year = cursor.getFullYear();
    const month = String(cursor.getMonth() + 1).padStart(2, '0');
    const day = String(cursor.getDate()).padStart(2, '0');
    const date = `${year}-${month}-${day}`;

    result.push({
      date,
      checkIn: map.get(date) || null,
      dayLabel: cursor.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 1),
    });

    cursor.setDate(cursor.getDate() + 1);
  }

  return result;
}

// ——— No-contact start date ———

export async function loadNoContactStart() {
  return storageGetItem(STORAGE_KEYS.NO_CONTACT_START);
}

export async function saveNoContactStart(isoDate) {
  await storageSetItem(STORAGE_KEYS.NO_CONTACT_START, isoDate);
}

export async function resetNoContactStreak() {
  const today = getTodayDateKey();
  await saveNoContactStart(today);
  await storageRemoveItem(STORAGE_KEYS.LAST_CELEBRATED_MILESTONE);
  return today;
}

export async function getOrInitNoContactStart() {
  const start = await loadNoContactStart();
  if (start) return start;
  // Display-only fallback — do not write storage until Setup or Settings saves a date.
  return getTodayDateKey();
}

export async function ensureNoContactStartOnHeal() {
  const existing = await loadNoContactStart();
  if (!existing) {
    const today = getTodayDateKey();
    await saveNoContactStart(today);
    return today;
  }
  return existing;
}

export async function getLastCelebratedMilestone() {
  const raw = await storageGetItem(STORAGE_KEYS.LAST_CELEBRATED_MILESTONE);
  if (raw == null || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export async function setLastCelebratedMilestone(days) {
  await storageSetItem(STORAGE_KEYS.LAST_CELEBRATED_MILESTONE, String(days));
}

// ——— Achievements & Levels ———

export async function loadAchievementsState() {
  return readJson(STORAGE_KEYS.ACHIEVEMENTS, null);
}

export async function saveAchievementsState(state) {
  await writeJson(STORAGE_KEYS.ACHIEVEMENTS, state);
}

// ——— Reminder settings ———

export async function loadReminderSettings() {
  const saved = await readJson(STORAGE_KEYS.REMINDER, null);
  return { ...DEFAULT_REMINDER, ...(saved || {}) };
}

export async function saveReminderSettings(settings) {
  await writeJson(STORAGE_KEYS.REMINDER, {
    enabled: Boolean(settings.enabled),
    time: settings.time || DEFAULT_REMINDER.time,
    message: settings.message || DEFAULT_REMINDER.message,
  });
}

// ——— Daily healing message ———

export async function loadDailyHealingState() {
  return readJson(STORAGE_KEYS.DAILY_HEALING, null);
}

export async function saveDailyHealingState({ date, messageIndex }) {
  await writeJson(STORAGE_KEYS.DAILY_HEALING, {
    date,
    messageIndex,
  });
}

export async function getTodaysHealingMessage() {
  const today = getTodayDateKey();
  const saved = await loadDailyHealingState();

  if (
    saved?.date === today &&
    typeof saved.messageIndex === 'number' &&
    Number.isFinite(saved.messageIndex)
  ) {
    const messageIndex = saved.messageIndex;
    return {
      date: today,
      messageIndex,
      message: getHealingMessageByIndex(messageIndex),
    };
  }

  const messageIndex = pickMessageIndexForDate(today);
  await saveDailyHealingState({ date: today, messageIndex });

  return {
    date: today,
    messageIndex,
    message: getHealingMessageByIndex(messageIndex),
  };
}

export async function refreshTodaysHealingMessage(currentIndex) {
  const today = getTodayDateKey();
  const messageIndex = pickNewMessageIndex(currentIndex);
  await saveDailyHealingState({ date: today, messageIndex });

  return {
    date: today,
    messageIndex,
    message: getHealingMessageByIndex(messageIndex),
  };
}

// ——— Daily recovery quote ———

export async function loadDailyRecoveryQuoteState() {
  return readJson(STORAGE_KEYS.DAILY_RECOVERY_QUOTE, null);
}

export async function saveDailyRecoveryQuoteState({ date, quoteIndex }) {
  await writeJson(STORAGE_KEYS.DAILY_RECOVERY_QUOTE, {
    date,
    quoteIndex,
  });
}

export async function getTodaysRecoveryQuote() {
  const today = getTodayDateKey();
  const saved = await loadDailyRecoveryQuoteState();

  if (
    saved?.date === today &&
    typeof saved.quoteIndex === 'number' &&
    Number.isFinite(saved.quoteIndex)
  ) {
    const quoteIndex = saved.quoteIndex;
    return {
      date: today,
      quoteIndex,
      quote: getRecoveryQuoteByIndex(quoteIndex),
      category: getRecoveryQuoteCategoryByIndex(quoteIndex),
    };
  }

  const quoteIndex = pickQuoteIndexForDate(today);
  await saveDailyRecoveryQuoteState({ date: today, quoteIndex });

  return {
    date: today,
    quoteIndex,
    quote: getRecoveryQuoteByIndex(quoteIndex),
    category: getRecoveryQuoteCategoryByIndex(quoteIndex),
  };
}

export async function refreshTodaysRecoveryQuote(currentIndex) {
  const today = getTodayDateKey();
  const quoteIndex = pickNewQuoteIndex(currentIndex);
  await saveDailyRecoveryQuoteState({ date: today, quoteIndex });

  return {
    date: today,
    quoteIndex,
    quote: getRecoveryQuoteByIndex(quoteIndex),
    category: getRecoveryQuoteCategoryByIndex(quoteIndex),
  };
}

// ——— Daily recovery plans (one saved plan per calendar day, keyed by date) ———

export async function loadDailyPlans() {
  const plans = await readJson(STORAGE_KEYS.DAILY_PLANS, {});
  if (!plans || typeof plans !== 'object' || Array.isArray(plans)) return {};
  return plans;
}

export async function saveDailyPlans(plans) {
  await writeJson(STORAGE_KEYS.DAILY_PLANS, plans);
}

// ——— Reasons not to text ———

function normalizeReason(entry, index) {
  const createdAt =
    entry.createdAt ||
    new Date(Date.now() - index).toISOString();

  return {
    ...entry,
    id:
      entry.id ||
      `legacy-reason-${createdAt}-${index}-${String(entry.text || '').slice(0, 12)}`,
    createdAt,
    text: String(entry.text || ''),
  };
}

export async function loadReasons() {
  const reasons = await readJson(STORAGE_KEYS.REASONS, []);
  if (!Array.isArray(reasons)) return [];

  const normalized = reasons.map(normalizeReason);
  const sorted = [...normalized].sort(
    (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
  );

  const needsMigration = reasons.some(
    (entry) => !entry.id || !entry.createdAt || typeof entry.text !== 'string'
  );
  if (needsMigration) {
    await writeJson(STORAGE_KEYS.REASONS, sorted);
  }

  return sorted;
}

export async function saveReasons(reasons) {
  await writeJson(STORAGE_KEYS.REASONS, reasons);
}

export async function deleteReason(id) {
  const reasons = await loadReasons();
  const updated = reasons.filter((reason) => String(reason.id) !== String(id));
  await saveReasons(updated);
  return updated;
}

export async function getRandomReason() {
  const reasons = await loadReasons();
  if (!reasons.length) return null;
  const index = Math.floor(Math.random() * reasons.length);
  return reasons[index];
}

// ——— Setup ———

export async function loadSetupComplete() {
  const value = await storageGetItem(STORAGE_KEYS.SETUP_COMPLETE);
  return value === 'true';
}

export async function saveSetupComplete(complete = true) {
  await storageSetItem(STORAGE_KEYS.SETUP_COMPLETE, complete ? 'true' : 'false');
}

export async function loadMainGoal() {
  return storageGetItem(STORAGE_KEYS.MAIN_GOAL);
}

export async function saveMainGoal(goal) {
  await storageSetItem(STORAGE_KEYS.MAIN_GOAL, goal);
}

export async function saveSetupProfile({ startDate, goal, reminderTime }) {
  await saveNoContactStart(startDate);
  await saveMainGoal(goal);
  await saveReminderSettings({
    enabled: true,
    time: reminderTime,
    message: DEFAULT_REMINDER.message,
  });
  await saveSetupComplete(true);
}

export async function getPostAuthRoute() {
  const setupComplete = await loadSetupComplete();
  if (setupComplete) return 'MainTabs';
  return 'Onboarding';
}

export async function getAppEntryRoute() {
  const loggedIn = await isUserLoggedIn();
  if (!loggedIn) return 'Login';
  return getPostAuthRoute();
}

// ——— Local auth (AsyncStorage demo) ———
// Screens call utils/authService.js, which uses these functions until Firebase is connected.
// See config/firebaseConfig.js for Firebase API key placeholders.

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function emailsMatch(storedEmail, enteredEmail) {
  return normalizeEmail(storedEmail) === normalizeEmail(enteredEmail);
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function hasLegacyPasswordField(profile) {
  return Object.prototype.hasOwnProperty.call(profile, 'password');
}

function storedPasswordHash(profile) {
  return typeof profile?.passwordHash === 'string' && profile.passwordHash.length > 0
    ? profile.passwordHash
    : null;
}

/**
 * Builds a replacement profile with no plaintext password.
 * Returns null when the stored profile should be left unchanged.
 * An existing passwordHash is kept as-is. Plaintext is hashed only when
 * no hash is stored. The caller must persist this before discarding the original.
 */
async function buildMigratedProfile(profile) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null;
  if (!hasLegacyPasswordField(profile)) return null;

  const existingHash = storedPasswordHash(profile);
  const plaintext = typeof profile.password === 'string' ? profile.password.trim() : '';
  if (!existingHash && !plaintext) return null;

  const { password: _legacyPassword, ...rest } = profile;
  if (existingHash) {
    return { ...rest, passwordHash: existingHash };
  }

  const passwordHash = await hashLocalPassword(plaintext, profile.email);
  return { ...rest, passwordHash };
}

export async function loadUserProfile() {
  const profile = await readJson(STORAGE_KEYS.USER_PROFILE, null);
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return profile;

  let migrated = null;
  try {
    migrated = await buildMigratedProfile(profile);
  } catch {
    return profile;
  }
  if (!migrated) return profile;

  try {
    await saveUserProfile(migrated);
  } catch {
    return profile;
  }
  return migrated;
}

async function saveUserProfile(profile) {
  await writeJson(STORAGE_KEYS.USER_PROFILE, profile);
}

export async function isUserLoggedIn() {
  const session = await storageGetItem(STORAGE_KEYS.AUTH_SESSION);
  if (session !== 'true') return false;
  const profile = await loadUserProfile();
  return Boolean(profile?.email);
}

export async function loadLoggedInUser() {
  if (!(await isUserLoggedIn())) return null;
  const profile = await loadUserProfile();
  if (!profile) return null;
  return {
    name: profile.name,
    email: profile.email,
  };
}

async function setAuthSession(active) {
  await storageSetItem(STORAGE_KEYS.AUTH_SESSION, active ? 'true' : 'false');
}

async function hashLocalPassword(password, email) {
  const salt = `ghostmode:local:${normalizeEmail(email)}`;
  return Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${salt}:${String(password)}`
  );
}

async function verifyLocalPassword(profile, password) {
  const trimmedPassword = String(password || '');

  if (storedPasswordHash(profile)) {
    const hash = await hashLocalPassword(trimmedPassword, profile.email);
    return hash === profile.passwordHash;
  }

  const storedPassword = typeof profile.password === 'string' ? profile.password.trim() : '';
  if (!storedPassword || storedPassword !== trimmedPassword) {
    return false;
  }

  // Login still succeeds if persisting the hash fails. The original record stays.
  try {
    const passwordHash = await hashLocalPassword(trimmedPassword, profile.email);
    const { password: _legacyPassword, ...rest } = profile;
    await saveUserProfile({ ...rest, passwordHash });
  } catch {
    // The next profile load retries the migration.
  }
  return true;
}

export async function registerLocalUser({ name, email, password }) {
  const trimmedName = String(name || '').trim();
  const normalizedEmail = normalizeEmail(email);
  const trimmedPassword = String(password || '');

  if (!trimmedName) {
    return { ok: false, message: 'Please enter your name.' };
  }
  if (!isValidEmail(normalizedEmail)) {
    return { ok: false, message: 'Please enter a valid email address.' };
  }
  if (trimmedPassword.length < 6) {
    return { ok: false, message: 'Password must be at least 6 characters.' };
  }

  const existing = await loadUserProfile();
  if (existing?.email) {
    return {
      ok: false,
      message: 'An account already exists on this device. Please log in instead.',
    };
  }

  const passwordHash = await hashLocalPassword(trimmedPassword, normalizedEmail);

  const profile = {
    name: trimmedName,
    email: normalizedEmail,
    // Demo only — hash stored locally. Replace with real auth before production.
    passwordHash,
    createdAt: new Date().toISOString(),
  };

  await saveUserProfile(profile);
  await setAuthSession(true);

  return {
    ok: true,
    user: { name: profile.name, email: profile.email },
  };
}

export async function loginLocalUser({ email, password }) {
  const normalizedEmail = normalizeEmail(email);
  const trimmedPassword = String(password || '');

  if (!normalizedEmail || !trimmedPassword) {
    return { ok: false, message: 'Please enter your email and password.' };
  }

  const profile = await loadUserProfile();
  if (!profile?.email) {
    return {
      ok: false,
      message: 'No account found on this device. Please sign up first.',
    };
  }

  const passwordOk = await verifyLocalPassword(profile, trimmedPassword);
  if (!emailsMatch(profile.email, normalizedEmail) || !passwordOk) {
    return { ok: false, message: 'Incorrect email or password.' };
  }

  await setAuthSession(true);

  return {
    ok: true,
    user: { name: profile.name, email: profile.email },
  };
}

export async function logoutLocalUser() {
  await setAuthSession(false);
}

// ——— Premium (developer toggle + RevenueCat subscriptions later) ———
// Real App Store premium is checked in context/PremiumContext.js via services/purchasesService.js.

export async function loadDeveloperPremium() {
  return (await storageGetItem(STORAGE_KEYS.DEVELOPER_PREMIUM)) === 'true';
}

export async function saveDeveloperPremium(enabled) {
  await storageSetItem(STORAGE_KEYS.DEVELOPER_PREMIUM, enabled ? 'true' : 'false');
}

export async function isPremiumUnlocked() {
  const devPremium = await loadDeveloperPremium();
  if (devPremium) return true;

  // LATER: import { checkPremiumEntitlement } from './revenueCat';
  // return checkPremiumEntitlement();
  return devPremium;
}

const MAX_COACH_CHAT_MESSAGES = 200;

function normalizeCoachMessage(message) {
  if (!message?.id || !message?.sender || typeof message.text !== 'string') {
    return null;
  }

  return {
    id: message.id,
    sender: message.sender,
    text: message.text,
    ...(message.crisis ? { crisis: true } : {}),
    ...(Array.isArray(message.recoveryActions) && message.recoveryActions.length
      ? {
          recoveryActions: message.recoveryActions
            .map((action) =>
              typeof action === 'string'
                ? action
                : action?.id
            )
            .filter(Boolean),
        }
      : {}),
  };
}

/** Loads saved AI Coach conversation from the phone. */
export async function loadCoachChat() {
  const data = await readJson(STORAGE_KEYS.COACH_CHAT, null);
  if (!Array.isArray(data)) return null;

  return data
    .map(normalizeCoachMessage)
    .filter(Boolean)
    .slice(-MAX_COACH_CHAT_MESSAGES);
}

/** Saves AI Coach conversation locally (newest messages kept if over limit). */
export async function saveCoachChat(messages) {
  if (!Array.isArray(messages)) return;

  const normalized = messages
    .map(normalizeCoachMessage)
    .filter(Boolean)
    .slice(-MAX_COACH_CHAT_MESSAGES);

  await writeJson(STORAGE_KEYS.COACH_CHAT, normalized);
}

/**
 * Removes the saved AI Coach conversation from the phone.
 * Does not remove user-approved memories.
 */
export async function clearCoachChat() {
  await storageRemoveItem(STORAGE_KEYS.COACH_CHAT);
}

/**
 * Whether saved memories may be sent to the coach.
 * Missing key = false.
 */
export async function loadCoachMemoryEnabled() {
  const value = await storageGetItem(STORAGE_KEYS.COACH_MEMORY_ENABLED);
  return value === 'true';
}

export async function saveCoachMemoryEnabled(enabled) {
  await storageSetItem(
    STORAGE_KEYS.COACH_MEMORY_ENABLED,
    enabled ? 'true' : 'false'
  );
}

export async function loadCoachMemories() {
  const data = await readJson(STORAGE_KEYS.COACH_MEMORIES, []);
  return sanitizeStoredMemories(data);
}

/** Bulk replace coach memories (used by cloud restore). Never stores credentials. */
export async function saveCoachMemories(memories) {
  const sanitized = sanitizeStoredMemories(Array.isArray(memories) ? memories : []);
  await writeJson(STORAGE_KEYS.COACH_MEMORIES, sanitized);
  return sanitized;
}

export async function addCoachMemory(rawText) {
  const reason = rejectionReasonForMemoryText(rawText);
  if (reason) return { ok: false, message: reason };

  const text = sanitizeCoachMemoryText(rawText);
  const existing = await loadCoachMemories();
  if (existing.some((memory) => memory.text.toLowerCase() === text.toLowerCase())) {
    return { ok: false, message: 'That memory is already saved.', memories: existing };
  }
  if (existing.length >= COACH_MEMORY_MAX_ITEMS) {
    return {
      ok: false,
      message: 'You can save up to 15 memories. Delete one to add another.',
      memories: existing,
    };
  }

  const memories = [
    ...existing,
    {
      id: `memory-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      text,
      createdAt: new Date().toISOString(),
    },
  ];
  await writeJson(STORAGE_KEYS.COACH_MEMORIES, memories);
  return { ok: true, memories };
}

export async function deleteCoachMemory(id) {
  const memories = (await loadCoachMemories()).filter(
    (memory) => memory.id !== String(id)
  );
  await writeJson(STORAGE_KEYS.COACH_MEMORIES, memories);
  return memories;
}

export async function updateCoachMemory(id, rawText) {
  const reason = rejectionReasonForMemoryText(rawText);
  if (reason) return { ok: false, message: reason };

  const text = sanitizeCoachMemoryText(rawText);
  const existing = await loadCoachMemories();
  const index = existing.findIndex((memory) => memory.id === String(id));
  if (index === -1) {
    return { ok: false, message: 'That memory was not found.', memories: existing };
  }

  const duplicate = existing.some(
    (memory, i) =>
      i !== index && memory.text.toLowerCase() === text.toLowerCase()
  );
  if (duplicate) {
    return { ok: false, message: 'That memory is already saved.', memories: existing };
  }

  const memories = existing.map((memory, i) =>
    i === index
      ? { ...memory, text, updatedAt: new Date().toISOString() }
      : memory
  );
  await writeJson(STORAGE_KEYS.COACH_MEMORIES, memories);
  return { ok: true, memories };
}

export async function clearCoachMemories() {
  await storageRemoveItem(STORAGE_KEYS.COACH_MEMORIES);
}

/**
 * Memories for POST /chat. Null when the switch is off or nothing safe remains.
 * Returns text only.
 */
export async function loadCoachMemoriesForApi() {
  const enabled = await loadCoachMemoryEnabled();
  if (!enabled) return null;

  const memories = sanitizeCoachMemoryList(await loadCoachMemories());
  return memories.length ? memories : null;
}

/**
 * Whether the user opted in to share streak/mood/goal with AI Coach.
 * Missing key = false (privacy default).
 */
export async function loadCoachContextShareEnabled() {
  const value = await storageGetItem(STORAGE_KEYS.COACH_CONTEXT_SHARE);
  return value === 'true';
}

export async function saveCoachContextShareEnabled(enabled) {
  await storageSetItem(
    STORAGE_KEYS.COACH_CONTEXT_SHARE,
    enabled ? 'true' : 'false'
  );
}

/** Music Hub preferences (favorites / recent / volume) — account-scoped. */
export async function loadMusicPreferences() {
  return readJson(STORAGE_KEYS.MUSIC_PREFERENCES, null);
}

export async function saveMusicPreferences(prefs) {
  await writeJson(STORAGE_KEYS.MUSIC_PREFERENCES, prefs || {});
}

/** Coach personality preference — does not clear chat history when changed. */
export async function loadCoachPersonalityId() {
  const value = await storageGetItem(STORAGE_KEYS.COACH_PERSONALITY);
  return value || null;
}

export async function saveCoachPersonalityId(personalityId) {
  const id = String(personalityId || '').trim();
  if (!id) {
    await storageRemoveItem(STORAGE_KEYS.COACH_PERSONALITY);
    return;
  }
  await storageSetItem(STORAGE_KEYS.COACH_PERSONALITY, id);
}

export async function loadCoachVoicePreference() {
  return readJson(STORAGE_KEYS.COACH_VOICE_PREFERENCE, null);
}

export async function saveCoachVoicePreference(prefs) {
  await writeJson(STORAGE_KEYS.COACH_VOICE_PREFERENCE, prefs || {});
}

export async function loadVoiceUsageStats() {
  return readJson(STORAGE_KEYS.VOICE_USAGE_STATS, {
    sessions: 0,
    turns: 0,
    sttRequests: 0,
    ttsRequests: 0,
    chatRequests: 0,
    totalListenMs: 0,
    updatedAt: null,
  });
}

export async function saveVoiceUsageStats(stats) {
  await writeJson(STORAGE_KEYS.VOICE_USAGE_STATS, stats || {});
}

export async function clearAllAppData() {
  const scoped = SCOPED_RECOVERY_KEYS.map((key) => scopedKey(key));
  await AsyncStorage.multiRemove([
    ...Object.values(STORAGE_KEYS),
    ...scoped,
    // Cloud-bound helpers (not in STORAGE_KEYS) — prevent cross-account residue.
    '@ghostmode/offline_sync_queue',
    '@ghostmode/cloud_migration_backup',
    '@ghostmode/active_account_scope',
  ]);
}

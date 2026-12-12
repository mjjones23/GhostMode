import { useState, useCallback, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  Pressable,
  TouchableOpacity,
  Alert,
  TextInput,
  Platform,
} from 'react-native';
import GhostSafeArea from '../components/GhostSafeArea';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import {
  loadMoodLogs,
  saveMoodLogs,
  clearMoodLogs,
  formatJournalEntryDateTime,
} from '../utils/storage';
import {
  CHECKIN_MOODS,
  getMoodDisplayLabel,
  normalizeMoodId,
} from '../content/dailyCheckInContent';
import { usePremiumGate } from '../hooks/usePremiumGate';
import {
  limitHistoryForFree,
  getHiddenHistoryCount,
  FREE_HISTORY_LIMIT,
} from '../utils/premium';
import {
  buildMoodTrend,
  buildMonthlyMoodSummary,
  MOOD_TRIGGER_OPTIONS,
  sanitizeMoodIntensity,
  sanitizeMoodNote,
  sanitizeMoodTrigger,
} from '../utils/moodTrends';
import PremiumUpsellBanner from '../components/PremiumUpsellBanner';
import EmptyState from '../components/EmptyState';
import ScreenLoader from '../components/ScreenLoader';
import { dismissKeyboard } from '../utils/keyboard';
import KeyboardAwareScrollScreen from '../components/KeyboardAwareScrollScreen';
import AudioRecommendCard from '../components/AudioRecommendCard';
import { recommendTracksForMood } from '../utils/audioRecommendations';

const MOOD_EMOJI = Object.fromEntries(
  CHECKIN_MOODS.map((mood) => [mood.id, mood.emoji])
);

const INTENSITY_LABELS = ['Mild', 'Light', 'Medium', 'Strong', 'Intense'];

function getMoodLabel(moodId) {
  return getMoodDisplayLabel(normalizeMoodId(moodId));
}

function TrendBars({ trend }) {
  if (!trend?.hasData) {
    return (
      <Text style={styles.trendEmpty}>
        Check in a few days to see your mood trend here.
      </Text>
    );
  }

  return (
    <>
      <Text style={styles.trendSummary}>
        {trend.total} log{trend.total === 1 ? '' : 's'} across {trend.activeDays} day
        {trend.activeDays === 1 ? '' : 's'}
      </Text>
      <View style={styles.trendBars}>
        {trend.series.map((day) => {
          const height =
            trend.maxCount > 0
              ? Math.max(6, Math.round((day.count / trend.maxCount) * 48))
              : 6;
          return (
            <View key={day.date} style={styles.trendDay}>
              <View
                style={[
                  styles.trendBar,
                  { height },
                  day.count > 0 && styles.trendBarActive,
                ]}
                accessibilityLabel={`${day.dayLabel}: ${day.count} mood logs`}
              />
              <Text style={styles.trendDayLabel}>{day.dayLabel}</Text>
            </View>
          );
        })}
      </View>
    </>
  );
}

export default function MoodTrackerScreen() {
  const { isPremium, openPaywall } = usePremiumGate();
  const [selectedMood, setSelectedMood] = useState(null);
  const [intensity, setIntensity] = useState(3);
  const [trigger, setTrigger] = useState(null);
  const [note, setNote] = useState('');
  const [savedMoods, setSavedMoods] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [trendRange, setTrendRange] = useState('week');
  const loadVersionRef = useRef(0);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const loadVersion = loadVersionRef.current + 1;
      loadVersionRef.current = loadVersion;

      (async () => {
        const logs = await loadMoodLogs();
        if (active && loadVersionRef.current === loadVersion) {
          setSavedMoods(logs);
          setLoading(false);
        }
      })();

      return () => {
        active = false;
      };
    }, [])
  );

  const saveMood = async () => {
    if (!selectedMood || saving) return;

    dismissKeyboard();
    setSaving(true);
    try {
      const newLog = {
        id: `mood-${Date.now()}`,
        mood: normalizeMoodId(selectedMood),
        note: sanitizeMoodNote(note) || '',
        intensity: sanitizeMoodIntensity(intensity),
        trigger: sanitizeMoodTrigger(trigger),
        createdAt: new Date().toISOString(),
      };

      const updated = [newLog, ...savedMoods];
      setSavedMoods(updated);
      await saveMoodLogs(updated);
      setSelectedMood(null);
      setIntensity(3);
      setTrigger(null);
      setNote('');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMood = async (id) => {
    if (!id || deletingId) return;

    const previous = savedMoods;
    const updated = savedMoods.filter((log) => String(log.id) !== String(id));

    setDeletingId(id);
    setSavedMoods(updated);

    try {
      await saveMoodLogs(updated);
      loadVersionRef.current += 1;
    } catch {
      setSavedMoods(previous);
    } finally {
      setDeletingId(null);
    }
  };

  const hasMoods = savedMoods.length > 0;
  const visibleMoods = limitHistoryForFree(savedMoods, isPremium);
  const hiddenMoodCount = getHiddenHistoryCount(savedMoods, isPremium);
  const weekTrend = useMemo(() => buildMoodTrend(savedMoods, 7), [savedMoods]);
  const monthSummary = useMemo(
    () => buildMonthlyMoodSummary(savedMoods),
    [savedMoods]
  );
  const activeTrend = trendRange === 'month' ? monthSummary : weekTrend;
  const moodAudio = recommendTracksForMood(
    selectedMood || savedMoods[0]?.mood,
    { limit: 2 }
  );

  const confirmClearAllMoods = () => {
    Alert.alert(
      'Delete all mood data?',
      'This permanently removes mood history and daily mood check-ins from this device. Journal entries and streaks are not affected.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete all',
          style: 'destructive',
          onPress: async () => {
            await clearMoodLogs();
            loadVersionRef.current += 1;
            setSavedMoods([]);
          },
        },
      ]
    );
  };

  return (
    <GhostSafeArea style={styles.safe} tabBar>
      <KeyboardAwareScrollScreen tabBar contentContainerStyle={styles.scroll}>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>Mood check-in</Text>
        </View>

        <Text style={styles.title} accessibilityRole="header">
          How are you feeling?
        </Text>
        <Text style={styles.subtitle}>
          Pick a mood, set intensity, note a trigger if you want, then save. Data stays on
          this device unless you delete it.
        </Text>

        <View style={styles.moodGrid}>
          {CHECKIN_MOODS.map((mood) => {
            const isSelected = selectedMood === mood.id;
            return (
              <Pressable
                key={mood.id}
                style={({ pressed }) => [
                  styles.moodButton,
                  isSelected && styles.moodButtonSelected,
                  pressed && styles.buttonPressed,
                ]}
                onPress={() => setSelectedMood(mood.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`Mood ${mood.label}`}
              >
                <Text style={styles.moodEmoji}>{mood.emoji}</Text>
                <Text
                  style={[styles.moodLabel, isSelected && styles.moodLabelSelected]}
                >
                  {mood.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.noteLabel}>Intensity</Text>
        <View style={styles.intensityRow}>
          {[1, 2, 3, 4, 5].map((level) => {
            const selected = intensity === level;
            return (
              <Pressable
                key={level}
                style={({ pressed }) => [
                  styles.intensityChip,
                  selected && styles.intensityChipSelected,
                  pressed && styles.buttonPressed,
                ]}
                onPress={() => setIntensity(level)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Intensity ${level}, ${INTENSITY_LABELS[level - 1]}`}
              >
                <Text
                  style={[
                    styles.intensityChipText,
                    selected && styles.intensityChipTextSelected,
                  ]}
                >
                  {level}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.intensityHint}>{INTENSITY_LABELS[intensity - 1]}</Text>

        <Text style={styles.noteLabel}>Trigger (optional)</Text>
        <View style={styles.triggerWrap}>
          {MOOD_TRIGGER_OPTIONS.map((option) => {
            const selected = trigger === option.id;
            return (
              <Pressable
                key={option.id}
                style={({ pressed }) => [
                  styles.triggerChip,
                  selected && styles.triggerChipSelected,
                  pressed && styles.buttonPressed,
                ]}
                onPress={() => setTrigger(selected ? null : option.id)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Trigger ${option.label}`}
              >
                <Text
                  style={[
                    styles.triggerChipText,
                    selected && styles.triggerChipTextSelected,
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.noteLabel}>Optional note</Text>
        <TextInput
          style={styles.noteBox}
          placeholder="Anything else on your mind?"
          placeholderTextColor="rgba(255, 255, 255, 0.3)"
          value={note}
          onChangeText={setNote}
          multiline
          textAlignVertical="top"
          maxLength={280}
          accessibilityLabel="Optional mood note"
        />

        <View style={styles.actions}>
          <Pressable
            style={({ pressed }) => [
              styles.button,
              styles.buttonPrimary,
              (!selectedMood || saving) && styles.buttonDisabled,
              pressed && styles.buttonPressed,
            ]}
            onPress={saveMood}
            disabled={!selectedMood || saving}
            accessibilityRole="button"
            accessibilityLabel="Save mood"
          >
            <Text style={styles.buttonPrimaryText}>
              {saving ? 'Saving...' : 'Save Mood'}
            </Text>
          </Pressable>
        </View>

        <View style={styles.rangeTabs}>
          <Pressable
            style={[styles.rangeTab, trendRange === 'week' && styles.rangeTabActive]}
            onPress={() => setTrendRange('week')}
            accessibilityRole="tab"
            accessibilityState={{ selected: trendRange === 'week' }}
          >
            <Text
              style={[
                styles.rangeTabText,
                trendRange === 'week' && styles.rangeTabTextActive,
              ]}
            >
              Weekly
            </Text>
          </Pressable>
          <Pressable
            style={[styles.rangeTab, trendRange === 'month' && styles.rangeTabActive]}
            onPress={() => setTrendRange('month')}
            accessibilityRole="tab"
            accessibilityState={{ selected: trendRange === 'month' }}
          >
            <Text
              style={[
                styles.rangeTabText,
                trendRange === 'month' && styles.rangeTabTextActive,
              ]}
            >
              Monthly
            </Text>
          </Pressable>
        </View>

        <Text style={styles.sectionLabel}>
          {trendRange === 'month' ? '30-day trend' : '7-day trend'}
        </Text>
        <View style={styles.trendCard}>
          <TrendBars trend={activeTrend} />
          {trendRange === 'month' && monthSummary.hasData ? (
            <View style={styles.insightBlock}>
              <Text style={styles.insightHeadline}>{monthSummary.insight.headline}</Text>
              <Text style={styles.insightBody}>{monthSummary.insight.body}</Text>
              {monthSummary.topTriggers.length > 0 ? (
                <Text style={styles.insightMeta}>
                  Common triggers:{' '}
                  {monthSummary.topTriggers.map((t) => t.label).join(', ')}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>

        <View style={{ width: '100%', maxWidth: 340, marginBottom: 16 }}>
          <AudioRecommendCard tracks={moodAudio} />
        </View>

        <View style={styles.privacyCard}>
          <Text style={styles.privacyTitle}>Privacy</Text>
          <Text style={styles.privacyBody}>
            Mood logs are stored only on this phone. Delete individual entries below, or
            clear everything anytime.
          </Text>
          {hasMoods ? (
            <Pressable
              style={({ pressed }) => [
                styles.clearAllButton,
                pressed && styles.buttonPressed,
              ]}
              onPress={confirmClearAllMoods}
              accessibilityRole="button"
              accessibilityLabel="Delete all mood data"
            >
              <Text style={styles.clearAllText}>Delete all mood data</Text>
            </Pressable>
          ) : null}
        </View>

        <Text style={styles.sectionLabel}>Mood history</Text>

        {!isPremium && hiddenMoodCount > 0 && (
          <PremiumUpsellBanner
            title={`${hiddenMoodCount} older mood ${
              hiddenMoodCount === 1 ? 'log' : 'logs'
            } hidden on Free plan`}
            onPress={openPaywall}
          />
        )}

        {!isPremium && hasMoods && (
          <Text style={styles.freePlanHint}>
            Free plan shows your latest {FREE_HISTORY_LIMIT} mood logs.
          </Text>
        )}

        {loading ? (
          <ScreenLoader message="Loading moods..." inline />
        ) : hasMoods ? (
          visibleMoods.map((entry) => {
            const triggerLabel = MOOD_TRIGGER_OPTIONS.find(
              (t) => t.id === entry.trigger
            )?.label;
            return (
              <View key={entry.id} style={styles.historyCard}>
                <View style={styles.historyHeader}>
                  <Text style={styles.historyMood}>
                    {MOOD_EMOJI[normalizeMoodId(entry.mood)] || '💭'}{' '}
                    {getMoodLabel(entry.mood)}
                  </Text>
                  <TouchableOpacity
                    style={[
                      styles.deleteButton,
                      deletingId === entry.id && styles.deleteButtonDisabled,
                    ]}
                    onPress={() => handleDeleteMood(entry.id)}
                    activeOpacity={0.7}
                    accessibilityLabel="Delete mood log"
                    accessibilityRole="button"
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                    disabled={Boolean(deletingId)}
                  >
                    <Ionicons
                      name="trash-outline"
                      size={18}
                      color="rgba(252, 165, 165, 0.9)"
                    />
                  </TouchableOpacity>
                </View>
                <Text style={styles.historyDate}>
                  {formatJournalEntryDateTime(entry.createdAt)}
                  {entry.intensity
                    ? ` · Intensity ${entry.intensity}/5`
                    : ''}
                  {triggerLabel ? ` · ${triggerLabel}` : ''}
                </Text>
                {entry.note ? (
                  <Text style={styles.historyNote}>{entry.note}</Text>
                ) : (
                  <Text style={styles.historyNoteEmpty}>No note added</Text>
                )}
              </View>
            );
          })
        ) : (
          <EmptyState
            icon="heart-outline"
            title="No mood logs yet"
            message="Check in with yourself today. Your mood history stays on this device."
          />
        )}
      </KeyboardAwareScrollScreen>
    </GhostSafeArea>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: {
    paddingHorizontal: 28,
    paddingTop: 24,
    paddingBottom: 40,
    alignItems: 'center',
  },
  badge: {
    marginBottom: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  badgeText: {
    color: 'rgba(255, 255, 255, 0.55)',
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  title: {
    color: '#ffffff',
    fontSize: 32,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.5,
    marginBottom: 10,
    maxWidth: 300,
  },
  subtitle: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 24,
    maxWidth: 300,
  },
  moodGrid: {
    width: '100%',
    maxWidth: 340,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 20,
  },
  moodButton: {
    width: '30%',
    minWidth: 96,
    paddingVertical: 16,
    paddingHorizontal: 8,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
  },
  moodButtonSelected: {
    backgroundColor: 'rgba(124, 58, 237, 0.3)',
    borderColor: 'rgba(167, 139, 250, 0.6)',
    ...Platform.select({
      ios: {
        shadowColor: '#7c3aed',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.4,
        shadowRadius: 8,
      },
      android: { elevation: 6 },
      default: {},
    }),
  },
  moodEmoji: { fontSize: 28, marginBottom: 6 },
  moodLabel: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: 14,
    fontWeight: '600',
  },
  moodLabelSelected: { color: '#ffffff' },
  noteLabel: {
    width: '100%',
    maxWidth: 340,
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 10,
  },
  intensityRow: {
    width: '100%',
    maxWidth: 340,
    flexDirection: 'row',
    gap: 8,
    marginBottom: 6,
  },
  intensityChip: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  intensityChipSelected: {
    backgroundColor: 'rgba(124, 58, 237, 0.35)',
    borderColor: 'rgba(167, 139, 250, 0.55)',
  },
  intensityChipText: {
    color: 'rgba(255,255,255,0.65)',
    fontSize: 16,
    fontWeight: '700',
  },
  intensityChipTextSelected: { color: '#ffffff' },
  intensityHint: {
    width: '100%',
    maxWidth: 340,
    color: 'rgba(196, 181, 253, 0.75)',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 16,
  },
  triggerWrap: {
    width: '100%',
    maxWidth: 340,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  triggerChip: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 40,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  triggerChipSelected: {
    backgroundColor: 'rgba(124, 58, 237, 0.28)',
    borderColor: 'rgba(167, 139, 250, 0.5)',
  },
  triggerChipText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 13,
    fontWeight: '600',
  },
  triggerChipTextSelected: { color: '#ffffff' },
  noteBox: {
    width: '100%',
    maxWidth: 340,
    minHeight: 100,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 16,
    padding: 16,
    color: '#ffffff',
    fontSize: 16,
    lineHeight: 24,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    marginBottom: 24,
  },
  actions: {
    width: '100%',
    maxWidth: 340,
    gap: 12,
    marginBottom: 24,
  },
  button: {
    width: '100%',
    paddingVertical: 16,
    paddingHorizontal: 24,
    borderRadius: 16,
    alignItems: 'center',
  },
  buttonPrimary: {
    backgroundColor: 'rgba(124, 58, 237, 0.35)',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.5)',
    ...Platform.select({
      ios: {
        shadowColor: '#7c3aed',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.35,
        shadowRadius: 10,
      },
      android: { elevation: 6 },
      default: {},
    }),
  },
  buttonDisabled: { opacity: 0.45 },
  buttonPrimaryText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  buttonPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.98 }],
  },
  rangeTabs: {
    width: '100%',
    maxWidth: 340,
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  rangeTab: {
    flex: 1,
    minHeight: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  rangeTabActive: {
    backgroundColor: 'rgba(124, 58, 237, 0.25)',
    borderColor: 'rgba(167, 139, 250, 0.45)',
  },
  rangeTabText: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 13,
    fontWeight: '700',
  },
  rangeTabTextActive: { color: '#e9d5ff' },
  sectionLabel: {
    width: '100%',
    maxWidth: 340,
    color: '#a78bfa',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 12,
  },
  trendCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: 'rgba(124, 58, 237, 0.12)',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.28)',
    marginBottom: 20,
  },
  trendSummary: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 14,
    textAlign: 'center',
  },
  trendBars: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    minHeight: 64,
  },
  trendDay: {
    alignItems: 'center',
    flex: 1,
  },
  trendBar: {
    width: 10,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.12)',
    marginBottom: 6,
  },
  trendBarActive: {
    backgroundColor: '#a78bfa',
  },
  trendDayLabel: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 10,
    fontWeight: '600',
  },
  trendEmpty: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  insightBlock: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.12)',
  },
  insightHeadline: {
    color: '#e9d5ff',
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 6,
  },
  insightBody: {
    color: 'rgba(255,255,255,0.65)',
    fontSize: 13,
    lineHeight: 19,
  },
  insightMeta: {
    color: 'rgba(196, 181, 253, 0.8)',
    fontSize: 12,
    marginTop: 8,
    fontWeight: '600',
  },
  privacyCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    marginBottom: 24,
  },
  privacyTitle: {
    color: '#e9d5ff',
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 6,
  },
  privacyBody: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 10,
  },
  clearAllButton: {
    alignSelf: 'flex-start',
    paddingVertical: 8,
  },
  clearAllText: {
    color: '#fca5a5',
    fontSize: 13,
    fontWeight: '700',
  },
  freePlanHint: {
    width: '100%',
    maxWidth: 340,
    color: 'rgba(255, 255, 255, 0.4)',
    fontSize: 12,
    marginBottom: 12,
    textAlign: 'center',
  },
  historyCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    marginBottom: 12,
  },
  historyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  historyMood: {
    flex: 1,
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '700',
    marginRight: 12,
  },
  historyDate: {
    color: 'rgba(255, 255, 255, 0.45)',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 10,
  },
  historyNote: {
    color: 'rgba(255, 255, 255, 0.72)',
    fontSize: 15,
    lineHeight: 22,
  },
  historyNoteEmpty: {
    color: 'rgba(255, 255, 255, 0.35)',
    fontSize: 14,
    lineHeight: 22,
    fontStyle: 'italic',
  },
  deleteButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(252, 165, 165, 0.2)',
    zIndex: 2,
    ...Platform.select({
      web: { cursor: 'pointer' },
      default: {},
    }),
  },
  deleteButtonDisabled: {
    opacity: 0.5,
  },
});

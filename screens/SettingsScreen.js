import { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  Pressable,
  
  ScrollView,
  Switch,
  Platform,
  Alert,
  ActivityIndicator,
  TextInput,
} from 'react-native';
import GhostSafeArea from '../components/GhostSafeArea';
import { useNavigation, CommonActions, useFocusEffect } from '@react-navigation/native';
import {
  loadNoContactStart,
  saveNoContactStart,
  loadReminderSettings,
  saveReminderSettings,
  formatDisplayDate,
  clearAllAppData,
  loadCoachContextShareEnabled,
  saveCoachContextShareEnabled,
  loadCoachMemoryEnabled,
  saveCoachMemoryEnabled,
  loadCoachMemories,
  addCoachMemory,
  updateCoachMemory,
  deleteCoachMemory,
  clearCoachMemories,
  getLegacyLocalDataMigrationOffer,
  consentMigrateLegacyLocalData,
  getActiveAccountScopeId,
} from '../utils/storage';
import { useStreak } from '../context/StreakContext';
import { usePremium } from '../context/PremiumContext';
import { usePremiumGate } from '../hooks/usePremiumGate';
import { PREMIUM_ENABLED } from '../config/premiumFlags';
import {
  isCoachPersonalitiesEnabled,
  isVoiceCoachingEnabled,
} from '../config/featureFlags';
import {
  REMINDER_BODY,
  requestReminderPermissionsWithAlert,
  showReminderScheduleFailureAlert,
  saveAndSyncReminderSettings,
  applyReminderNotificationSettings,
  cancelDailyReminderNotification,
} from '../utils/reminderNotifications';
import { ReminderTimePickerModal } from '../components/ReminderTimePicker';
import CoachPersonalityPicker from '../components/CoachPersonalityPicker';
import { dismissKeyboard } from '../utils/keyboard';
import { useAuth } from '../context/AuthContext';
import { navigateToAppScreen } from '../navigation/navigationHelpers';
import ScreenLoader from '../components/ScreenLoader';
import { daysAgoDateKey } from '../utils/dateMath';
import {
  getSelectedCoachPersonality,
  setSelectedCoachPersonality,
} from '../services/coachPersonalityService';

const START_PRESETS_DAYS_AGO = [0, 7, 12, 30];

function SettingsRow({ label, value, onPress, showChevron = true }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && onPress && styles.rowPressed]}
      onPress={onPress}
      disabled={!onPress}
    >
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.rowRight}>
        {value ? <Text style={styles.rowValue}>{value}</Text> : null}
        {showChevron && onPress ? (
          <Text style={styles.chevron}>›</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export default function SettingsScreen() {
  const navigation = useNavigation();
  const { refreshStreak } = useStreak();
  const { isPremium, developerPremium, setDeveloperPremium, refreshPremium } =
    usePremium();
  const { openPaywall } = usePremiumGate();
  const { user, logout, refreshAuth, authStatus, requestEmailVerification, authBusy } =
    useAuth();
  const [startDateIso, setStartDateIso] = useState(null);
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [notificationTime, setNotificationTime] = useState('9:00 PM');
  const [coachContextShare, setCoachContextShare] = useState(false);
  const [coachMemoryEnabled, setCoachMemoryEnabled] = useState(false);
  const [coachMemories, setCoachMemories] = useState([]);
  const [memoryDraft, setMemoryDraft] = useState('');
  const [editingMemoryId, setEditingMemoryId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [presetIndex, setPresetIndex] = useState(2);
  const [timePickerVisible, setTimePickerVisible] = useState(false);
  const [legacyOffer, setLegacyOffer] = useState(null);
  const [legacyMigrating, setLegacyMigrating] = useState(false);
  const [coachPersonality, setCoachPersonality] = useState(null);
  const personalitiesEnabled = isCoachPersonalitiesEnabled();
  const voiceEnabled = isVoiceCoachingEnabled();

  const loadAll = useCallback(async () => {
    const scopeId = getActiveAccountScopeId() || user?.uid || null;
    const [start, reminder, shareContext, memoryEnabled, memories, migrationOffer] =
      await Promise.all([
      loadNoContactStart(),
      loadReminderSettings(),
      loadCoachContextShareEnabled(),
      loadCoachMemoryEnabled(),
      loadCoachMemories(),
      scopeId && user?.email
        ? getLegacyLocalDataMigrationOffer({
            scopeId,
            signedInEmail: user.email,
          })
        : Promise.resolve(null),
    ]);
    if (start) setStartDateIso(start);
    setReminderEnabled(isPremium ? reminder.enabled : false);
    setNotificationTime(reminder.time);
    setCoachContextShare(Boolean(shareContext));
    setCoachMemoryEnabled(Boolean(memoryEnabled));
    const personality = await getSelectedCoachPersonality();
    setCoachPersonality(personality);
    setCoachMemories(memories);
    setLegacyOffer(migrationOffer);
    setLoading(false);
  }, [isPremium, user?.email, user?.uid]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useFocusEffect(
    useCallback(() => {
      refreshAuth();
    }, [refreshAuth])
  );

  const showDemoAlert = (title, message) => {
    Alert.alert(title, message, [{ text: 'OK' }]);
  };

  const changeStartDate = async () => {
    const nextIndex = (presetIndex + 1) % START_PRESETS_DAYS_AGO.length;
    const daysAgo = START_PRESETS_DAYS_AGO[nextIndex];
    const iso = daysAgoDateKey(daysAgo);
    setPresetIndex(nextIndex);
    setStartDateIso(iso);
    await saveNoContactStart(iso);
    await refreshStreak();
    showDemoAlert(
      'Start date saved',
      `No-contact started ${formatDisplayDate(iso)}. Your Home streak updated immediately.`
    );
  };

  const openNotificationTimePicker = () => {
    if (PREMIUM_ENABLED && !isPremium) {
      openPaywall();
      return;
    }
    setTimePickerVisible(true);
  };

  const confirmNotificationTime = async (next) => {
    dismissKeyboard();
    setTimePickerVisible(false);
    setNotificationTime(next);
    const reminder = await loadReminderSettings();
    const result = await saveAndSyncReminderSettings(
      { ...reminder, time: next, enabled: reminderEnabled, message: REMINDER_BODY },
      isPremium
    );
    showDemoAlert(
      result.scheduled ? 'Reminder scheduled' : 'Time saved',
      result.scheduled
        ? `Daily notification set for ${next}.`
        : `Saved for ${next}. Turn on daily reminder to schedule it.`
    );
  };

  const toggleCoachContextShare = async (value) => {
    setCoachContextShare(value);
    await saveCoachContextShareEnabled(value);
  };

  const toggleCoachMemory = async (value) => {
    setCoachMemoryEnabled(value);
    await saveCoachMemoryEnabled(value);
  };

  const saveMemoryDraft = async () => {
    dismissKeyboard();
    const result = editingMemoryId
      ? await updateCoachMemory(editingMemoryId, memoryDraft)
      : await addCoachMemory(memoryDraft);
    if (!result.ok) {
      Alert.alert(
        editingMemoryId ? 'Could not update memory' : 'Could not save memory',
        result.message
      );
      if (result.memories) setCoachMemories(result.memories);
      return;
    }
    setMemoryDraft('');
    setEditingMemoryId(null);
    setCoachMemories(result.memories);
  };

  const beginEditMemory = (memory) => {
    setEditingMemoryId(memory.id);
    setMemoryDraft(memory.text);
  };

  const cancelEditMemory = () => {
    setEditingMemoryId(null);
    setMemoryDraft('');
  };

  const removeMemory = async (id) => {
    const memories = await deleteCoachMemory(id);
    if (editingMemoryId === id) {
      setEditingMemoryId(null);
      setMemoryDraft('');
    }
    setCoachMemories(memories);
  };

  const confirmDeleteAllMemories = () => {
    Alert.alert(
      'Delete all memories?',
      'This removes saved coach preferences from this device. Your chat stays.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await clearCoachMemories();
            setCoachMemories([]);
          },
        },
      ]
    );
  };

  const confirmLegacyMigration = () => {
    if (!user?.email || !legacyOffer?.available || legacyMigrating) return;
    Alert.alert(
      'Move older recovery data?',
      'This copies journal, moods, streaks, plans, achievements, and coach data from the previous unscoped layout into this signed-in account only. Older copies stay on the device. Another account cannot claim this data.',
      [
        { text: 'Not now', style: 'cancel' },
        {
          text: 'Move my data',
          onPress: async () => {
            setLegacyMigrating(true);
            try {
              const scopeId =
                getActiveAccountScopeId() || user.uid || legacyOffer.scopeId;
              const result = await consentMigrateLegacyLocalData({
                scopeId,
                signedInEmail: user.email,
                consent: true,
              });
              if (!result.ok) {
                Alert.alert(
                  'Could not move data',
                  result.error ||
                    'Ownership could not be verified for this account.'
                );
                return;
              }
              setLegacyOffer((prev) =>
                prev ? { ...prev, available: false, hasLegacy: true } : prev
              );
              await loadAll();
              Alert.alert(
                'Data moved',
                `Copied ${result.copied} item${result.copied === 1 ? '' : 's'} into this account.`
              );
            } finally {
              setLegacyMigrating(false);
            }
          },
        },
      ]
    );
  };

  const toggleReminder = async (value) => {
    if (PREMIUM_ENABLED && !isPremium) {
      openPaywall();
      return;
    }

    if (value) {
      const permission = await requestReminderPermissionsWithAlert();
      if (!permission.granted) return;
    }

    setReminderEnabled(value);
    const reminder = await loadReminderSettings();
    const result = await saveAndSyncReminderSettings(
      { ...reminder, enabled: value, message: REMINDER_BODY },
      isPremium
    );

    if (value && !result.scheduled) {
      setReminderEnabled(false);
      await saveReminderSettings({ ...reminder, enabled: false, message: REMINDER_BODY });
      showReminderScheduleFailureAlert(result);
      return;
    }

    showDemoAlert(
      value ? 'Daily reminder on' : 'Daily reminder off',
      value
        ? `You'll get a notification at ${notificationTime}.\n\n"${REMINDER_BODY}"`
        : 'Scheduled notifications were turned off.'
    );
  };

  const navigateToScreen = useCallback(
    (screen, params) => {
      navigateToAppScreen(navigation, screen, params);
    },
    [navigation]
  );

  const openPrivacy = () => {
    navigateToScreen('LegalDocument', { documentId: 'privacy' });
  };

  const openSafetyDisclaimer = () => {
    navigateToScreen('SafetyDisclaimer');
  };

  const openTerms = () => {
    navigateToScreen('LegalDocument', { documentId: 'terms' });
  };

  const toggleDeveloperPremium = async (value) => {
    await setDeveloperPremium(value);
    const reminder = await loadReminderSettings();
    if (value) {
      setReminderEnabled(reminder.enabled);
      await applyReminderNotificationSettings(true);
    } else {
      setReminderEnabled(false);
      await saveReminderSettings({ ...reminder, enabled: false, message: REMINDER_BODY });
      await cancelDailyReminderNotification();
    }
  };

  const handleLogout = () => {
    Alert.alert(
      'Log out?',
      'You can sign back in anytime with your email and password.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Log out',
          onPress: async () => {
            await logout();
            navigation.dispatch(
              CommonActions.reset({
                index: 0,
                routes: [{ name: 'Login' }],
              })
            );
          },
        },
      ]
    );
  };

  const deleteAccount = () => {
    Alert.alert(
      'Delete all local data?',
      'This removes your account, journal entries, moods, streak date, reminder settings, coach chat, and saved coach memories from this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await cancelDailyReminderNotification();
            await logout();
            await clearAllAppData();
            await refreshPremium();
            await refreshStreak();
            navigation.dispatch(
              CommonActions.reset({
                index: 0,
                routes: [{ name: 'Login' }],
              })
            );
            showDemoAlert(
              'Data cleared',
              'All saved Ghost Mode data was removed from this device.'
            );
          },
        },
      ]
    );
  };

  if (loading) {
    return (
      <GhostSafeArea style={styles.safe} tabBar>
        <ScreenLoader message="Loading settings..." />
      </GhostSafeArea>
    );
  }

  return (
    <GhostSafeArea style={styles.safe} tabBar>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.badge}>
          <Text style={styles.badgeText}>Your account</Text>
        </View>

        <Text style={styles.title}>Settings</Text>

        {user?.name ? (
          <Text style={styles.greeting}>Signed in as {user.name}</Text>
        ) : null}

        <Text style={styles.sectionTitle}>Account</Text>
        <View style={styles.card}>
          <SettingsRow label="Name" value={user?.name || '—'} showChevron={false} />
          <View style={styles.divider} />
          <SettingsRow label="Email" value={user?.email || '—'} showChevron={false} />
          <View style={styles.divider} />
          <SettingsRow
            label="Cloud auth"
            value={
              authStatus?.cloud?.ready
                ? user?.emailVerified
                  ? 'Cloud (verified)'
                  : 'Cloud (verify email)'
                : authStatus?.mode === 'firebase'
                  ? 'Cloud'
                  : 'Local (cloud inactive)'
            }
            showChevron={false}
          />
          {authStatus?.cloud?.ready && user?.provider === 'firebase' && !user?.emailVerified ? (
            <>
              <View style={styles.divider} />
              <SettingsRow
                label="Email verification"
                value={authBusy ? 'Sending…' : 'Resend link'}
                onPress={async () => {
                  const result = await requestEmailVerification();
                  Alert.alert(
                    result.ok ? 'Verification email' : 'Could not send',
                    result.alreadyVerified
                      ? 'Your email is already verified.'
                      : result.ok
                        ? 'Check your inbox for a verification link.'
                        : result.message || 'Please try again later.'
                  );
                  await refreshAuth();
                }}
              />
            </>
          ) : null}
        </View>

        <Text style={styles.sectionTitle}>Wellness</Text>
        <View style={styles.card}>
          <SettingsRow
            label="Music Hub"
            value="Ambient sounds"
            onPress={() => navigateToAppScreen(navigation, 'MusicHub')}
          />
          {voiceEnabled ? (
            <>
              <View style={styles.divider} />
              <SettingsRow
                label="Voice AI Coach"
                value="Talk instead of text"
                onPress={() => navigateToAppScreen(navigation, 'VoiceCoach')}
              />
            </>
          ) : null}
        </View>

        {personalitiesEnabled ? (
          <>
            <Text style={styles.sectionTitle}>AI Coach personality</Text>
            <View style={[styles.card, styles.personalityCard]}>
              <CoachPersonalityPicker
                selectedId={coachPersonality?.id}
                onSelect={async (id) => {
                  const next = await setSelectedCoachPersonality(id);
                  setCoachPersonality(next);
                }}
              />
            </View>
          </>
        ) : null}

        <Text style={styles.sectionTitle}>No contact</Text>
        <View style={styles.card}>
          <SettingsRow
            label="Start date"
            value={startDateIso ? formatDisplayDate(startDateIso) : '—'}
            onPress={changeStartDate}
          />
        </View>

        <Text style={styles.sectionTitle}>Reminders</Text>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.rowLabelWrap}>
              <Text style={styles.rowLabel}>Daily reminder</Text>
              {PREMIUM_ENABLED && !isPremium && (
                <Text style={styles.premiumTag}>Premium</Text>
              )}
            </View>
            <Switch
              value={reminderEnabled}
              onValueChange={toggleReminder}
              trackColor={{
                false: 'rgba(255,255,255,0.15)',
                true: 'rgba(124, 58, 237, 0.5)',
              }}
              thumbColor={reminderEnabled ? '#a78bfa' : '#f4f4f5'}
              ios_backgroundColor="rgba(255,255,255,0.15)"
            />
          </View>
          <View style={styles.divider} />
          <SettingsRow
            label="Notification time"
            value={notificationTime}
            onPress={
              !PREMIUM_ENABLED || isPremium
                ? openNotificationTimePicker
                : openPaywall
            }
            showChevron
          />
          <View style={styles.divider} />
          <SettingsRow
            label="Reminder screen"
            value="Customize"
            onPress={
              !PREMIUM_ENABLED || isPremium
                ? () => navigateToScreen('DailyReminder')
                : openPaywall
            }
          />
          {PREMIUM_ENABLED && !isPremium && (
            <Text style={styles.rowHint}>
              Daily healing reminders are a Premium feature.
            </Text>
          )}
          {(!PREMIUM_ENABLED || isPremium) && !reminderEnabled && (
            <Text style={styles.rowHint}>Turn on daily reminder to schedule notifications</Text>
          )}
          {(!PREMIUM_ENABLED || isPremium) && reminderEnabled && (
            <Text style={styles.rowHint}>
              Notification: "{REMINDER_BODY}"
            </Text>
          )}
        </View>

        {PREMIUM_ENABLED ? (
          <>
            <Text style={styles.sectionTitle}>Subscription</Text>
            <View style={styles.card}>
              <SettingsRow
                label="Premium status"
                value={isPremium ? 'Premium' : 'Free plan'}
                onPress={() =>
                  isPremium
                    ? showDemoAlert('Premium', 'You have Ghost Mode Premium.')
                    : navigateToScreen('Paywall')
                }
              />
              {__DEV__ ? (
                <>
                  <View style={styles.divider} />
                  <View style={styles.row}>
                    <Text style={styles.rowLabel}>Premium access</Text>
                    <Switch
                      value={developerPremium}
                      onValueChange={toggleDeveloperPremium}
                      trackColor={{
                        false: 'rgba(255,255,255,0.15)',
                        true: 'rgba(124, 58, 237, 0.5)',
                      }}
                      thumbColor={developerPremium ? '#a78bfa' : '#f4f4f5'}
                      ios_backgroundColor="rgba(255,255,255,0.15)"
                    />
                  </View>
                  <Text style={styles.rowHint}>
                    Enable Premium features on this device while subscriptions are being set up.
                  </Text>
                </>
              ) : null}
            </View>
          </>
        ) : (
          <>
            <Text style={styles.sectionTitle}>Features</Text>
            <View style={styles.card}>
              <Text style={styles.freePeriodText}>
                All Ghost Mode AI features are currently free.
              </Text>
            </View>
          </>
        )}

        <Text style={styles.sectionTitle}>Privacy & Safety</Text>
        <View style={styles.card}>
          {legacyOffer?.available ? (
            <>
              <Text style={styles.rowLabel}>Older recovery data on this phone</Text>
              <Text style={styles.rowHint}>
                Unscoped progress from before account isolation can be copied into{' '}
                {user?.email || 'this account'} only after you confirm. We never move
                another account&apos;s private data here.
              </Text>
              <Pressable
                style={({ pressed }) => [
                  styles.legacyMigrateButton,
                  (legacyMigrating || pressed) && styles.buttonPressed,
                ]}
                onPress={confirmLegacyMigration}
                disabled={legacyMigrating}
                accessibilityRole="button"
                accessibilityLabel="Move older recovery data into this account"
              >
                {legacyMigrating ? (
                  <ActivityIndicator color="#e9d5ff" size="small" />
                ) : (
                  <Text style={styles.legacyMigrateText}>
                    Move older data into this account
                  </Text>
                )}
              </Pressable>
              <View style={styles.divider} />
            </>
          ) : null}
          <View style={styles.row}>
            <View style={styles.rowLabelWrap}>
              <Text style={styles.rowLabel}>Share recovery context with AI Coach</Text>
            </View>
            <Switch
              value={coachContextShare}
              onValueChange={toggleCoachContextShare}
              trackColor={{
                false: 'rgba(255,255,255,0.15)',
                true: 'rgba(124, 58, 237, 0.5)',
              }}
              thumbColor={coachContextShare ? '#a78bfa' : '#f4f4f5'}
              ios_backgroundColor="rgba(255,255,255,0.15)"
            />
          </View>
          <Text style={styles.rowHint}>
            Off by default. When on, Ghost Mode may share only your no-contact
            streak day, today&apos;s mood, and recovery goal with the AI Coach —
            never your journal, email, or password.
          </Text>
          <View style={styles.divider} />
          <View style={styles.row}>
            <View style={styles.rowLabelWrap}>
              <Text style={styles.rowLabel}>Use saved memories in AI Coach</Text>
            </View>
            <Switch
              value={coachMemoryEnabled}
              onValueChange={toggleCoachMemory}
              trackColor={{
                false: 'rgba(255,255,255,0.15)',
                true: 'rgba(124, 58, 237, 0.5)',
              }}
              thumbColor={coachMemoryEnabled ? '#a78bfa' : '#f4f4f5'}
              ios_backgroundColor="rgba(255,255,255,0.15)"
            />
          </View>
          <Text style={styles.rowHint}>
            Off by default. Ghost Mode never auto-saves chat or journal text as
            memories — only short preferences you add here. When this switch is
            on, those preferences may be sent with a coach message. Clearing
            chat does not delete them.
          </Text>
          <View style={styles.memoryComposer}>
            <TextInput
              value={memoryDraft}
              onChangeText={setMemoryDraft}
              placeholder={
                editingMemoryId ? 'Update this memory…' : 'Remember that…'
              }
              placeholderTextColor="rgba(255,255,255,0.35)"
              style={styles.memoryInput}
              maxLength={120}
              returnKeyType="done"
              onSubmitEditing={saveMemoryDraft}
            />
            <Pressable
              style={({ pressed }) => [
                styles.memorySave,
                pressed && styles.buttonPressed,
              ]}
              onPress={saveMemoryDraft}
              accessibilityRole="button"
              accessibilityLabel={editingMemoryId ? 'Update memory' : 'Save memory'}
            >
              <Text style={styles.memorySaveText}>
                {editingMemoryId ? 'Update' : 'Save'}
              </Text>
            </Pressable>
          </View>
          {editingMemoryId ? (
            <Pressable
              onPress={cancelEditMemory}
              accessibilityRole="button"
              accessibilityLabel="Cancel memory edit"
              style={styles.memoryDeleteAll}
            >
              <Text style={styles.memoryDeleteText}>Cancel edit</Text>
            </Pressable>
          ) : null}
          {coachMemories.length === 0 ? (
            <Text style={styles.memoryEmpty}>No saved memories yet.</Text>
          ) : (
            coachMemories.map((memory) => (
              <View key={memory.id} style={styles.memoryRow}>
                <Text style={styles.memoryText}>{memory.text}</Text>
                <Pressable
                  onPress={() => beginEditMemory(memory)}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit memory ${memory.text}`}
                  hitSlop={8}
                >
                  <Text style={styles.memoryEditText}>Edit</Text>
                </Pressable>
                <Pressable
                  onPress={() => removeMemory(memory.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete memory ${memory.text}`}
                  hitSlop={8}
                >
                  <Text style={styles.memoryDeleteText}>Delete</Text>
                </Pressable>
              </View>
            ))
          )}
          {coachMemories.length > 0 ? (
            <Pressable
              style={({ pressed }) => [
                styles.memoryDeleteAll,
                pressed && styles.buttonPressed,
              ]}
              onPress={confirmDeleteAllMemories}
              accessibilityRole="button"
              accessibilityLabel="Delete all memories"
            >
              <Text style={styles.memoryDeleteText}>Delete all memories</Text>
            </Pressable>
          ) : null}
          <View style={styles.divider} />
          <SettingsRow label="Privacy Policy" onPress={openPrivacy} />
          <View style={styles.divider} />
          <SettingsRow label="Safety Disclaimer" onPress={openSafetyDisclaimer} />
          <View style={styles.divider} />
          <SettingsRow label="Terms of Service" onPress={openTerms} />
        </View>

        <Pressable
          style={({ pressed }) => [
            styles.logoutButton,
            pressed && styles.buttonPressed,
          ]}
          onPress={handleLogout}
        >
          <Text style={styles.logoutText}>Log out</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.deleteButton,
            pressed && styles.buttonPressed,
          ]}
          onPress={deleteAccount}
        >
          <Text style={styles.deleteText}>Delete account</Text>
        </Pressable>
      </ScrollView>
      <ReminderTimePickerModal
        visible={timePickerVisible}
        value={notificationTime}
        onClose={() => setTimePickerVisible(false)}
        onConfirm={confirmNotificationTime}
      />
    </GhostSafeArea>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  centerLoader: { flex: 1, alignSelf: 'center' },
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
    fontSize: 34,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.5,
    marginBottom: 8,
  },
  greeting: {
    color: 'rgba(255, 255, 255, 0.55)',
    fontSize: 15,
    textAlign: 'center',
    marginBottom: 24,
    maxWidth: 340,
  },
  sectionTitle: {
    width: '100%',
    maxWidth: 340,
    color: '#a78bfa',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    marginBottom: 24,
    overflow: 'hidden',
  },
  personalityCard: {
    padding: 14,
    overflow: 'visible',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
    paddingHorizontal: 18,
  },
  rowPressed: { backgroundColor: 'rgba(255, 255, 255, 0.04)' },
  rowLabel: {
    color: 'rgba(255, 255, 255, 0.9)',
    fontSize: 16,
    fontWeight: '500',
    flex: 1,
  },
  rowLabelWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  premiumTag: {
    color: '#c4b5fd',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: 'rgba(124, 58, 237, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.3)',
  },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowValue: {
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: 15,
    fontWeight: '500',
  },
  chevron: {
    color: 'rgba(255, 255, 255, 0.35)',
    fontSize: 22,
    fontWeight: '300',
    marginTop: -2,
  },
  divider: {
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    marginHorizontal: 18,
  },
  rowHint: {
    color: 'rgba(255, 255, 255, 0.35)',
    fontSize: 12,
    paddingHorizontal: 18,
    paddingBottom: 12,
    marginTop: -8,
  },
  memoryComposer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingBottom: 12,
  },
  memoryInput: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: 'rgba(255, 255, 255, 0.92)',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    fontSize: 15,
  },
  memorySave: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(124, 58, 237, 0.35)',
  },
  memorySaveText: {
    color: '#e9d5ff',
    fontSize: 14,
    fontWeight: '700',
  },
  memoryEmpty: {
    color: 'rgba(255, 255, 255, 0.4)',
    fontSize: 13,
    paddingHorizontal: 18,
    paddingBottom: 14,
  },
  memoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingBottom: 12,
  },
  memoryText: {
    flex: 1,
    color: 'rgba(255, 255, 255, 0.86)',
    fontSize: 14,
    lineHeight: 20,
  },
  memoryEditText: {
    color: '#c4b5fd',
    fontSize: 13,
    fontWeight: '700',
  },
  legacyMigrateButton: {
    marginHorizontal: 18,
    marginBottom: 14,
    minHeight: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(124, 58, 237, 0.28)',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.45)',
    paddingHorizontal: 14,
  },
  legacyMigrateText: {
    color: '#e9d5ff',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  memoryDeleteText: {
    color: '#fca5a5',
    fontSize: 13,
    fontWeight: '700',
  },
  memoryDeleteAll: {
    alignSelf: 'flex-start',
    paddingHorizontal: 18,
    paddingBottom: 16,
  },
  freePeriodText: {
    color: 'rgba(255, 255, 255, 0.78)',
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 22,
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  sectionHint: {
    width: '100%',
    maxWidth: 340,
    color: 'rgba(255, 255, 255, 0.35)',
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 20,
  },
  logoutButton: {
    width: '100%',
    maxWidth: 340,
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    marginBottom: 12,
  },
  logoutText: {
    color: 'rgba(255, 255, 255, 0.9)',
    fontSize: 16,
    fontWeight: '600',
  },
  deleteButton: {
    width: '100%',
    maxWidth: 340,
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
    backgroundColor: 'rgba(220, 38, 38, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.35)',
    marginBottom: 12,
  },
  deleteText: { color: '#fca5a5', fontSize: 16, fontWeight: '700' },
  backButton: {
    width: '100%',
    maxWidth: 340,
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  backText: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 16,
    fontWeight: '600',
  },
  buttonPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.98 }],
  },
});

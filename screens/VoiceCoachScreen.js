import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { useNavigation } from '@react-navigation/native';
import GhostSafeArea from '../components/GhostSafeArea';
import ScreenBackButton from '../components/ScreenBackButton';
import VoiceOrb from '../components/VoiceOrb';
import CoachPersonalityPicker from '../components/CoachPersonalityPicker';
import { useAuth } from '../context/AuthContext';
import { usePremium } from '../context/PremiumContext';
import { hasEntitlement } from '../services/entitlementService';
import {
  isVoiceCoachingEnabled,
  isCoachPersonalitiesEnabled,
} from '../config/featureFlags';
import { usePremiumGate } from '../hooks/usePremiumGate';
import {
  getSelectedCoachPersonality,
  setSelectedCoachPersonality,
} from '../services/coachPersonalityService';
import {
  startVoiceSession,
  endVoiceSession,
  processVoiceTurn,
  interruptCoachSpeech,
  setVoiceSessionMuted,
  setTranscriptVisible,
  ensureMicrophoneReady,
  getVoiceMaxSeconds,
  getVoicePrivacyNotice,
} from '../services/voiceSessionService';
import {
  listAvailableCoachVoices,
  stopCoachSpeech,
} from '../services/voiceSpeechService';
import {
  loadCoachVoicePreference,
  saveCoachVoicePreference,
} from '../utils/storage';
import { navigateToAppScreen } from '../navigation/navigationHelpers';

function formatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function VoiceCoachScreen() {
  const navigation = useNavigation();
  const { user } = useAuth();
  const { isPremium } = usePremium();
  const { openPaywall } = usePremiumGate();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);

  const [phase, setPhase] = useState('idle');
  const [permissionGranted, setPermissionGranted] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [error, setError] = useState(null);
  const [sessionActive, setSessionActive] = useState(false);
  const [muted, setMuted] = useState(false);
  const [showTranscript, setShowTranscript] = useState(true);
  const [turns, setTurns] = useState([]);
  const [personality, setPersonality] = useState(null);
  const [voices, setVoices] = useState([]);
  const [voiceId, setVoiceId] = useState(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [privacyAck, setPrivacyAck] = useState(false);
  const [recordingMs, setRecordingMs] = useState(0);

  const maxTimerRef = useRef(null);
  const maxStopRef = useRef(null);
  const sessionStartedAt = useRef(null);
  const tickRef = useRef(null);

  const maxSeconds = getVoiceMaxSeconds();
  const personalitiesOn = isCoachPersonalitiesEnabled();

  const refreshPersonality = useCallback(async () => {
    const selected = await getSelectedCoachPersonality();
    setPersonality(selected);
  }, []);

  useEffect(() => {
    refreshPersonality();
    listAvailableCoachVoices().then((list) => setVoices(list.slice(0, 10)));
    loadCoachVoicePreference().then((prefs) => {
      if (prefs?.voiceId) setVoiceId(prefs.voiceId);
      else setVoiceId('alloy');
    });
  }, [refreshPersonality]);

  useEffect(() => {
    return () => {
      if (maxTimerRef.current) clearTimeout(maxTimerRef.current);
      if (tickRef.current) clearInterval(tickRef.current);
      endVoiceSession().catch(() => {});
    };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        interruptCoachSpeech().catch(() => {});
        if (recorderState.isRecording) {
          recorder.stop().catch(() => {});
        }
      }
    });
    return () => sub?.remove?.();
  }, [recorder, recorderState.isRecording]);

  const ensureAccess = () => {
    if (!isVoiceCoachingEnabled()) {
      setError(
        'Voice coaching is turned off. Enable the Batch 7 feature flag or a controlled dev override.'
      );
      return false;
    }
    if (!hasEntitlement('VOICE_COACH', isPremium)) {
      openPaywall();
      return false;
    }
    return true;
  };

  const beginSession = async () => {
    if (!ensureAccess()) return;
    if (!privacyAck) {
      setError('Please acknowledge the voice privacy notice to continue.');
      return;
    }
    setError(null);
    const permission = await ensureMicrophoneReady();
    setPermissionGranted(permission.granted);
    setPermissionDenied(!permission.granted);
    if (!permission.granted) {
      setError(
        'Microphone permission is required for voice coaching. You can still use text AI Coach.'
      );
      return;
    }
    try {
      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: true,
      });
    } catch {
      // continue — some simulators reject mode changes
    }

    const started = await startVoiceSession({
      accountId: user?.uid || null,
      isPremium,
    });
    if (!started.ok) {
      setError(started.error || 'Could not start voice session.');
      return;
    }
    if (!started.session?.sttConfigured) {
      setError(
        'Voice transcription is not configured on the server yet (OPENAI_API_KEY). Voice sessions cannot complete until STT is available. Text AI Coach remains available.'
      );
    }
    sessionStartedAt.current = Date.now();
    setSessionActive(true);
    setPhase('idle');
    setTurns([]);
    setRecordingMs(0);
    if (tickRef.current) clearInterval(tickRef.current);
    tickRef.current = setInterval(() => {
      if (sessionStartedAt.current) {
        setElapsedMs(Date.now() - sessionStartedAt.current);
      }
    }, 1000);
  };

  const finishSession = async () => {
    if (maxTimerRef.current) clearTimeout(maxTimerRef.current);
    if (tickRef.current) clearInterval(tickRef.current);
    try {
      if (recorderState.isRecording) await recorder.stop();
    } catch {
      // ignore
    }
    await stopCoachSpeech();
    await endVoiceSession();
    setSessionActive(false);
    setPhase('ended');
    setElapsedMs(0);
  };

  const startPushToTalk = async () => {
    if (!sessionActive || muted) return;
    setError(null);
    setRecordingMs(0);
    try {
      await interruptCoachSpeech();
      await recorder.prepareToRecordAsync();
      recorder.record();
      setPhase('listening');
      const startedAt = Date.now();
      maxTimerRef.current = setInterval(() => {
        setRecordingMs(Date.now() - startedAt);
      }, 200);
      maxStopRef.current = setTimeout(() => {
        stopPushToTalk();
      }, maxSeconds * 1000);
    } catch (err) {
      setError(err?.message || 'Could not start recording on this device.');
      setPhase('idle');
    }
  };

  const stopPushToTalk = async () => {
    if (maxTimerRef.current) {
      clearInterval(maxTimerRef.current);
      maxTimerRef.current = null;
    }
    if (maxStopRef.current) {
      clearTimeout(maxStopRef.current);
      maxStopRef.current = null;
    }
    try {
      await recorder.stop();
    } catch (err) {
      setError(err?.message || 'Could not stop recording.');
      setPhase('idle');
      return;
    }
    await runTurn({ uri: recorder.uri });
  };

  const runTurn = async ({ uri = null } = {}) => {
    setPhase('transcribing');
    const result = await processVoiceTurn({
      uri,
      voiceId,
      onStatus: (status) => setPhase(status || 'idle'),
    });

    if (!result.ok) {
      if (result.quotaExceeded) {
        setError('AI coaching limit reached for this window.');
        navigation.navigate('Paywall');
      } else if (result.suggestTextCoach) {
        setError(
          `${result.error} This was not a completed voice conversation. You can retry voice or continue in text AI Coach.`
        );
      } else {
        setError(
          result.error
            ? `${result.error} Voice turn did not complete.`
            : 'Voice turn failed.'
        );
      }
      setPhase('idle');
      return;
    }

    if (!result.voiceConversation) {
      setError('Voice conversation did not complete successfully.');
      setPhase('idle');
      return;
    }

    setTurns((prev) => [...prev, result.turn]);
    if (result.speechFallback) {
      setError(null);
    }
    if (!result.spoke) setPhase('idle');
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setVoiceSessionMuted(next);
    if (next) interruptCoachSpeech().catch(() => {});
  };

  const toggleTranscript = () => {
    const next = !showTranscript;
    setShowTranscript(next);
    setTranscriptVisible(next);
  };

  const onPersonalityChange = async (id) => {
    const next = await setSelectedCoachPersonality(id);
    setPersonality(next);
  };

  const onVoiceChange = async (id) => {
    setVoiceId(id);
    await saveCoachVoicePreference({ voiceId: id });
  };

  if (!isVoiceCoachingEnabled()) {
    return (
      <GhostSafeArea style={styles.safe}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <ScreenBackButton />
          <Text style={styles.title}>Voice coaching</Text>
          <Text style={styles.subtitle}>
            Voice coaching is disabled by feature flag to protect the live App
            Store build. It can be enabled with a controlled development override.
          </Text>
          <Pressable
            style={styles.secondaryButton}
            onPress={() => navigateToAppScreen(navigation, 'AICoach')}
            accessibilityRole="button"
            accessibilityLabel="Open text AI Coach"
          >
            <Text style={styles.secondaryText}>Open text AI Coach</Text>
          </Pressable>
        </ScrollView>
      </GhostSafeArea>
    );
  }

  return (
    <GhostSafeArea style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <ScreenBackButton />
        <View style={styles.badge}>
          <Text style={styles.badgeText}>AI Voice Coach</Text>
        </View>
        <Text style={styles.title}>Voice coaching</Text>
        <Text style={styles.subtitle}>
          Talk with Ghost Mode AI — a recovery coach, not a human therapist.
          Push-to-talk turn-based coaching. Spoken replies use your selected
          voice when available.
        </Text>

        <View style={styles.metaRow}>
          <Text style={styles.metaText}>
            {personality ? personality.label : 'Balanced Coach'}
          </Text>
          <Text style={styles.metaDot}>·</Text>
          <Text style={styles.metaText}>
            {sessionActive ? formatDuration(elapsedMs) : '0:00'}
          </Text>
        </View>

        <VoiceOrb phase={sessionActive ? phase : 'idle'} />

        <Text style={styles.phaseLabel} accessibilityLiveRegion="polite">
          {!sessionActive
            ? 'Ready when you are'
            : phase === 'listening'
              ? `Listening… ${formatDuration(recordingMs)}`
              : phase === 'transcribing'
                ? 'Transcribing…'
                : phase === 'thinking'
                  ? 'Thinking…'
                  : phase === 'speaking'
                    ? 'Speaking…'
                    : phase === 'ended'
                      ? 'Session ended'
                      : muted
                        ? 'Microphone muted'
                        : 'Tap push-to-talk when ready'}
        </Text>

        {phase === 'listening' ? (
          <View
            style={styles.recordingBadge}
            accessibilityRole="text"
            accessibilityLabel="Recording in progress"
          >
            <View style={styles.recordingDot} />
            <Text style={styles.recordingText}>Recording</Text>
          </View>
        ) : null}

        <View style={styles.privacyCard}>
          <Text style={styles.privacyTitle}>Privacy & disclosure</Text>
          <Text style={styles.privacyBody}>{getVoicePrivacyNotice()}</Text>
          {!sessionActive ? (
            <Pressable
              onPress={() => setPrivacyAck((v) => !v)}
              style={styles.ackRow}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: privacyAck }}
              accessibilityLabel="Acknowledge voice privacy notice"
            >
              <Ionicons
                name={privacyAck ? 'checkbox' : 'square-outline'}
                size={20}
                color="#c4b5fd"
              />
              <Text style={styles.ackText}>
                I understand audio is sent for AI coaching only while I use voice.
              </Text>
            </Pressable>
          ) : null}
        </View>

        {personalitiesOn ? (
          <View style={styles.section}>
            <CoachPersonalityPicker
              selectedId={personality?.id}
              onSelect={onPersonalityChange}
              compact
            />
          </View>
        ) : null}

        {voices.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>
              Spoken voice (independent of coach personality)
            </Text>
            <View style={styles.voiceRow}>
              {voices.slice(0, 6).map((v) => (
                <Pressable
                  key={v.identifier}
                  onPress={() => onVoiceChange(v.identifier)}
                  style={[
                    styles.voiceChip,
                    voiceId === v.identifier && styles.voiceChipOn,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: voiceId === v.identifier }}
                  accessibilityLabel={`Select voice ${v.name}`}
                >
                  <Text style={styles.voiceChipText} numberOfLines={1}>
                    {v.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {error ? <Text style={styles.error}>{error}</Text> : null}

        {!sessionActive ? (
          <View style={styles.controls}>
            <Pressable
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.pressed,
              ]}
              onPress={beginSession}
              accessibilityRole="button"
              accessibilityLabel="Start voice coaching session"
            >
              <Ionicons name="mic" size={22} color="#fff" />
              <Text style={styles.primaryText}>Start voice session</Text>
            </Pressable>
            <Pressable
              style={styles.secondaryButton}
              onPress={() => navigateToAppScreen(navigation, 'AICoach')}
              accessibilityRole="button"
              accessibilityLabel="Switch to text coaching"
            >
              <Text style={styles.secondaryText}>Switch to text coaching</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.controls}>
            <Pressable
              style={({ pressed }) => [
                styles.primaryButton,
                phase === 'listening' && styles.stopRecButton,
                pressed && styles.pressed,
              ]}
              onPress={
                phase === 'listening' ? stopPushToTalk : startPushToTalk
              }
              disabled={muted || phase === 'thinking' || phase === 'transcribing'}
              accessibilityRole="button"
              accessibilityLabel={
                phase === 'listening' ? 'Stop and send' : 'Push to talk'
              }
            >
              <Ionicons
                name={phase === 'listening' ? 'stop' : 'mic'}
                size={22}
                color="#fff"
              />
              <Text style={styles.primaryText}>
                {phase === 'listening' ? 'Stop & send' : 'Push to talk'}
              </Text>
            </Pressable>

            <View style={styles.iconRow}>
              <Pressable
                style={styles.iconButton}
                onPress={toggleMute}
                accessibilityRole="button"
                accessibilityLabel={muted ? 'Unmute microphone' : 'Mute microphone'}
              >
                <Ionicons
                  name={muted ? 'mic-off' : 'mic'}
                  size={20}
                  color="#fff"
                />
                <Text style={styles.iconLabel}>{muted ? 'Unmute' : 'Mute'}</Text>
              </Pressable>
              <Pressable
                style={styles.iconButton}
                onPress={() => interruptCoachSpeech()}
                accessibilityRole="button"
                accessibilityLabel="Stop speaking"
              >
                <Ionicons name="hand-left-outline" size={20} color="#fff" />
                <Text style={styles.iconLabel}>Stop</Text>
              </Pressable>
              <Pressable
                style={styles.iconButton}
                onPress={toggleTranscript}
                accessibilityRole="button"
                accessibilityLabel={
                  showTranscript ? 'Hide transcript' : 'Show transcript'
                }
              >
                <Ionicons
                  name={showTranscript ? 'eye-outline' : 'eye-off-outline'}
                  size={20}
                  color="#fff"
                />
                <Text style={styles.iconLabel}>
                  {showTranscript ? 'Hide' : 'Show'}
                </Text>
              </Pressable>
              <Pressable
                style={[styles.iconButton, styles.endButton]}
                onPress={finishSession}
                accessibilityRole="button"
                accessibilityLabel="End conversation"
              >
                <Ionicons name="close" size={20} color="#fff" />
                <Text style={styles.iconLabel}>End</Text>
              </Pressable>
            </View>

            <Pressable
              style={styles.secondaryButton}
              onPress={() => navigateToAppScreen(navigation, 'AICoach')}
              accessibilityRole="button"
              accessibilityLabel="Switch to text coaching"
            >
              <Text style={styles.secondaryText}>Switch to text coaching</Text>
            </Pressable>

            {(phase === 'thinking' || phase === 'transcribing') && (
              <View style={styles.loadingRow}>
                <ActivityIndicator color="#c4b5fd" />
                <Text style={styles.loadingText}>Coach is working…</Text>
              </View>
            )}

          </View>
        )}

        {showTranscript && turns.length > 0 ? (
          <View style={styles.transcript}>
            <Text style={styles.sectionLabel}>Transcript</Text>
            {turns.map((turn) => (
              <View key={turn.id} style={styles.turnCard}>
                <Text style={styles.resultLabel}>You</Text>
                <Text style={styles.resultText}>{turn.userText}</Text>
                <Text style={[styles.resultLabel, styles.coachLabel]}>
                  {turn.crisis ? 'Safety' : 'Coach'}
                </Text>
                <Text style={styles.resultText}>{turn.coachText}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {permissionDenied ? (
          <Text style={styles.error}>
            Microphone access denied. Enable it in system settings, or use text coaching.
          </Text>
        ) : null}
      </ScrollView>
    </GhostSafeArea>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 48,
  },
  badge: {
    alignSelf: 'center',
    marginBottom: 14,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  badgeText: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  title: {
    color: '#fff',
    fontSize: 30,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 14,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  metaText: { color: 'rgba(255,255,255,0.55)', fontSize: 13, fontWeight: '600' },
  metaDot: { color: 'rgba(255,255,255,0.3)' },
  phaseLabel: {
    textAlign: 'center',
    color: 'rgba(255,255,255,0.7)',
    marginTop: 8,
    marginBottom: 16,
    fontWeight: '600',
  },
  privacyCard: {
    backgroundColor: 'rgba(124,58,237,0.12)',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(167,139,250,0.28)',
    marginBottom: 16,
  },
  privacyTitle: { color: '#e9d5ff', fontWeight: '700', marginBottom: 6 },
  privacyBody: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 13,
    lineHeight: 19,
  },
  ackRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    marginTop: 12,
  },
  ackText: { flex: 1, color: 'rgba(255,255,255,0.75)', fontSize: 13, lineHeight: 18 },
  section: { marginBottom: 14 },
  sectionLabel: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  voiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  voiceChip: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    maxWidth: '48%',
  },
  voiceChipOn: {
    borderColor: '#86efac',
    backgroundColor: 'rgba(134,239,172,0.12)',
  },
  voiceChipText: { color: 'rgba(255,255,255,0.75)', fontSize: 12 },
  error: {
    color: '#fca5a5',
    textAlign: 'center',
    marginBottom: 12,
  },
  controls: { gap: 12, marginBottom: 20 },
  primaryButton: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#7c3aed',
    borderRadius: 16,
    paddingVertical: 16,
  },
  stopRecButton: { backgroundColor: '#b91c1c' },
  primaryText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  secondaryButton: {
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  secondaryText: { color: '#e9d5ff', fontWeight: '700' },
  iconRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  iconButton: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  endButton: { backgroundColor: 'rgba(185,28,28,0.45)' },
  iconLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 11, fontWeight: '600' },
  loadingRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  loadingText: { color: 'rgba(255,255,255,0.65)' },
  recordingBadge: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(185,28,28,0.28)',
  },
  recordingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#f87171',
  },
  recordingText: {
    color: '#fecaca',
    fontWeight: '700',
    fontSize: 12,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  transcript: { gap: 10 },
  turnCard: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    marginBottom: 10,
  },
  resultLabel: {
    color: '#93c5fd',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
    textTransform: 'uppercase',
  },
  coachLabel: { color: '#c4b5fd', marginTop: 12 },
  resultText: { color: '#fff', fontSize: 15, lineHeight: 22 },
  pressed: { opacity: 0.88 },
});

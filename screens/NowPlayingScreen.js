import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import GhostSafeArea from '../components/GhostSafeArea';
import ScreenBackButton from '../components/ScreenBackButton';
import { useMusicPlayer } from '../context/MusicPlayerContext';
import { AFFIRMATION_DISCLAIMER } from '../content/affirmations';
import {
  pausePlayback,
  playNext,
  playPrevious,
  resumePlayback,
  seekTo,
  setRepeatMode,
  setShuffle,
  setSleepTimer,
  setVolume,
  clearSleepTimer,
} from '../services/musicPlayerService';
import {
  isFavoriteTrack,
  toggleFavoriteTrack,
  SLEEP_TIMER_OPTIONS,
} from '../utils/musicPreferences';
import { getCategoryById } from '../content/musicCatalog';

function formatTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function ProgressBar({ progress, onSeekRatio, accessibilityLabel }) {
  const pct = Math.max(0, Math.min(1, Number(progress) || 0));
  const [width, setWidth] = useState(1);
  return (
    <Pressable
      style={styles.progressHit}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width || 1)}
      onPress={(event) => {
        const x = event.nativeEvent.locationX || 0;
        const ratio = Math.max(0, Math.min(1, x / Math.max(width, 1)));
        onSeekRatio?.(ratio);
      }}
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
    >
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${pct * 100}%` }]} />
      </View>
    </Pressable>
  );
}

export default function NowPlayingScreen() {
  const player = useMusicPlayer();
  const track = player.track;
  const category = track ? getCategoryById(track.categoryId) : null;
  const [favorite, setFavorite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fadeOut, setFadeOut] = useState(true);
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let active = true;
    if (!track?.id) {
      setFavorite(false);
      return undefined;
    }
    isFavoriteTrack(track.id).then((value) => {
      if (active) setFavorite(value);
    });
    return () => {
      active = false;
    };
  }, [track?.id]);

  useEffect(() => {
    if (!player.playing) {
      pulse.setValue(1);
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1.04,
          duration: 1200,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1200,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [player.playing, pulse]);

  const onToggleFavorite = async () => {
    if (!track?.id) return;
    const prefs = await toggleFavoriteTrack(track.id);
    setFavorite(prefs.favorites.includes(track.id));
  };

  const durationSec = Math.max(
    player.duration || track?.durationMs / 1000 || 1,
    1
  );

  const onSeekRatio = async (ratio) => {
    setBusy(true);
    await seekTo(ratio * durationSec);
    setBusy(false);
  };

  if (!track) {
    return (
      <GhostSafeArea style={styles.safe}>
        <ScreenBackButton />
        <View style={styles.empty}>
          <Ionicons name="musical-notes-outline" size={40} color="#a78bfa" />
          <Text style={styles.emptyTitle}>Nothing playing</Text>
          <Text style={styles.emptyBody}>
            Open Music Hub and choose a track. Audio never starts by itself.
          </Text>
        </View>
      </GhostSafeArea>
    );
  }

  return (
    <GhostSafeArea style={styles.safe}>
      <ScreenBackButton />
      <Text style={styles.eyebrow}>Now playing</Text>
      <Animated.View
        style={[
          styles.art,
          category && { borderColor: category.color },
          { transform: [{ scale: pulse }] },
        ]}
      >
        <View style={styles.artGlow} />
        <Ionicons
          name={
            track.playbackMode === 'tts'
              ? 'chatbubbles'
              : category?.icon || 'musical-notes'
          }
          size={64}
          color={category?.color || '#c4b5fd'}
        />
      </Animated.View>
      <Text style={styles.title} accessibilityRole="header">
        {track.title}
      </Text>
      <Text style={styles.artist}>{track.artist}</Text>
      <Text style={styles.license}>
        {track.playbackMode === 'tts'
          ? AFFIRMATION_DISCLAIMER
          : `${track.license} · ${track.format || 'm4a'} · ${
              track.loop ? 'seamless loop' : 'track'
            } · commercial OK`}
      </Text>

      <View style={styles.seekRow}>
        <Text style={styles.time}>{formatTime(player.currentTime)}</Text>
        <ProgressBar
          progress={(player.currentTime || 0) / durationSec}
          onSeekRatio={onSeekRatio}
          accessibilityLabel="Playback position"
        />
        <Text style={styles.time}>{formatTime(player.duration || durationSec)}</Text>
      </View>

      <View style={styles.controls}>
        <Pressable
          style={styles.ctrl}
          onPress={() => setShuffle(!player.shuffle)}
          accessibilityRole="button"
          accessibilityLabel="Toggle shuffle"
        >
          <Ionicons
            name="shuffle"
            size={22}
            color={player.shuffle ? '#a78bfa' : 'rgba(255,255,255,0.45)'}
          />
        </Pressable>
        <Pressable
          style={styles.ctrl}
          onPress={() => playPrevious()}
          accessibilityRole="button"
          accessibilityLabel="Previous"
        >
          <Ionicons name="play-skip-back" size={28} color="#fff" />
        </Pressable>
        <Pressable
          style={styles.playBtn}
          onPress={() => (player.playing ? pausePlayback() : resumePlayback())}
          accessibilityRole="button"
          accessibilityLabel={player.playing ? 'Pause' : 'Play'}
        >
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Ionicons
              name={player.playing ? 'pause' : 'play'}
              size={32}
              color="#fff"
            />
          )}
        </Pressable>
        <Pressable
          style={styles.ctrl}
          onPress={() => playNext()}
          accessibilityRole="button"
          accessibilityLabel="Next"
        >
          <Ionicons name="play-skip-forward" size={28} color="#fff" />
        </Pressable>
        <Pressable
          style={styles.ctrl}
          onPress={() => {
            const order = ['off', 'one', 'all'];
            const next = order[(order.indexOf(player.repeatMode) + 1) % order.length];
            setRepeatMode(next);
          }}
          accessibilityRole="button"
          accessibilityLabel={`Repeat ${player.repeatMode}`}
        >
          <Ionicons
            name={player.repeatMode === 'one' ? 'repeat' : 'repeat'}
            size={22}
            color={
              player.repeatMode === 'off' ? 'rgba(255,255,255,0.45)' : '#a78bfa'
            }
          />
        </Pressable>
      </View>

      <View style={styles.volumeRow}>
        <Ionicons name="volume-low" size={18} color="rgba(255,255,255,0.5)" />
        {[0, 0.25, 0.5, 0.75, 1].map((level) => {
          const active = Math.abs((player.volume || 0) - level) < 0.08;
          return (
            <Pressable
              key={level}
              style={[styles.volChip, active && styles.volChipActive]}
              onPress={() => setVolume(level)}
              accessibilityRole="button"
              accessibilityLabel={`Volume ${Math.round(level * 100)} percent`}
            >
              <Text style={[styles.volText, active && styles.volTextActive]}>
                {Math.round(level * 100)}
              </Text>
            </Pressable>
          );
        })}
        <Ionicons name="volume-high" size={18} color="rgba(255,255,255,0.5)" />
      </View>

      <Pressable
        style={styles.favoriteBtn}
        onPress={onToggleFavorite}
        accessibilityRole="button"
        accessibilityLabel={favorite ? 'Remove favorite' : 'Add favorite'}
      >
        <Ionicons
          name={favorite ? 'heart' : 'heart-outline'}
          size={20}
          color={favorite ? '#f9a8d4' : '#c4b5fd'}
        />
        <Text style={styles.favoriteText}>
          {favorite ? 'Saved to favorites' : 'Add to favorites'}
        </Text>
      </Pressable>

      <Text style={styles.sectionLabel}>Sleep timer</Text>
      <View style={styles.timerRow}>
        {SLEEP_TIMER_OPTIONS.map((mins) => {
          const active =
            player.sleepEndsAt &&
            Math.round((player.sleepEndsAt - Date.now()) / 60000) === mins;
          return (
            <Pressable
              key={mins}
              style={[styles.timerChip, active && styles.timerChipActive]}
              onPress={() => setSleepTimer(mins, { fadeOut })}
              accessibilityRole="button"
              accessibilityLabel={`${mins} minute sleep timer`}
            >
              <Text
                style={[styles.timerText, active && styles.timerTextActive]}
              >
                {mins}m
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Pressable
        style={styles.fadeToggle}
        onPress={() => setFadeOut((v) => !v)}
        accessibilityRole="switch"
        accessibilityState={{ checked: fadeOut }}
      >
        <Text style={styles.fadeText}>
          Gradual fade-out: {fadeOut ? 'On' : 'Off'}
        </Text>
      </Pressable>
      {player.sleepEndsAt ? (
        <Pressable onPress={() => clearSleepTimer()} style={styles.clearTimer}>
          <Text style={styles.clearTimerText}>Clear sleep timer</Text>
        </Pressable>
      ) : null}
    </GhostSafeArea>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, paddingHorizontal: 24 },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 80,
  },
  emptyTitle: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '800',
    marginTop: 16,
  },
  emptyBody: {
    color: 'rgba(255,255,255,0.55)',
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
    maxWidth: 280,
  },
  eyebrow: {
    color: 'rgba(255,255,255,0.5)',
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 18,
  },
  art: {
    alignSelf: 'center',
    width: 240,
    height: 240,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(124, 58, 237, 0.22)',
    borderWidth: 1.5,
    marginBottom: 22,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#7c3aed',
        shadowOpacity: 0.4,
        shadowRadius: 28,
        shadowOffset: { width: 0, height: 12 },
      },
      default: {},
    }),
  },
  artGlow: {
    position: 'absolute',
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: 'rgba(167, 139, 250, 0.18)',
  },
  title: {
    color: '#fff',
    fontSize: 28,
    fontWeight: '800',
    textAlign: 'center',
  },
  artist: {
    color: 'rgba(255,255,255,0.65)',
    textAlign: 'center',
    marginTop: 6,
    fontSize: 15,
  },
  license: {
    color: 'rgba(196,181,253,0.7)',
    textAlign: 'center',
    marginTop: 6,
    fontSize: 12,
    marginBottom: 18,
  },
  seekRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  progressHit: {
    flex: 1,
    height: 36,
    justifyContent: 'center',
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#a78bfa',
  },
  time: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 11,
    fontWeight: '600',
    width: 36,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: 12,
    paddingHorizontal: 8,
  },
  ctrl: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBtn: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(124, 58, 237, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.7)',
  },
  volumeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  volChip: {
    flex: 1,
    minHeight: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  volChipActive: {
    backgroundColor: 'rgba(124, 58, 237, 0.35)',
    borderColor: 'rgba(167, 139, 250, 0.5)',
  },
  volText: { color: 'rgba(255,255,255,0.55)', fontSize: 11, fontWeight: '700' },
  volTextActive: { color: '#fff' },
  favoriteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 10,
    minHeight: 44,
  },
  favoriteText: { color: '#c4b5fd', fontWeight: '700' },
  sectionLabel: {
    color: '#a78bfa',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: 18,
    marginBottom: 10,
  },
  timerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  timerChip: {
    minWidth: 52,
    minHeight: 40,
    paddingHorizontal: 10,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  timerChipActive: {
    backgroundColor: 'rgba(124, 58, 237, 0.35)',
    borderColor: 'rgba(167, 139, 250, 0.55)',
  },
  timerText: { color: 'rgba(255,255,255,0.65)', fontWeight: '700' },
  timerTextActive: { color: '#fff' },
  fadeToggle: { marginTop: 12, minHeight: 40, justifyContent: 'center' },
  fadeText: { color: 'rgba(255,255,255,0.55)', fontSize: 13 },
  clearTimer: { marginTop: 8, paddingVertical: 8 },
  clearTimerText: { color: '#fca5a5', fontWeight: '700' },
});

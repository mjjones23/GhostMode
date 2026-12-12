import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMusicPlayer } from '../context/MusicPlayerContext';
import {
  pausePlayback,
  resumePlayback,
  playNext,
} from '../services/musicPlayerService';
import { isMusicHubEnabled } from '../config/musicFlags';

/**
 * Persistent mini-player. Shown when a track session exists.
 * Does not auto-start audio.
 */
export default function MusicMiniPlayer({ tabBar = false }) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { track, playing, trackId, hubEnabled } = useMusicPlayer();

  if (!hubEnabled || !isMusicHubEnabled() || !trackId || !track) return null;

  const bottom = (tabBar ? 56 : 0) + Math.max(insets.bottom, 8) + 8;

  return (
    <View style={[styles.wrap, { bottom }]} pointerEvents="box-none">
      <Pressable
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}
        onPress={() => navigation.navigate('NowPlaying')}
        accessibilityRole="button"
        accessibilityLabel={`Now playing ${track.title}`}
      >
        <View style={[styles.art, playing && styles.artPlaying]}>
          <Ionicons
            name={playing ? 'radio' : 'musical-notes'}
            size={18}
            color="#e9d5ff"
          />
        </View>
        <View style={styles.textWrap}>
          <Text style={styles.title} numberOfLines={1}>
            {track.title}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {playing ? 'Playing · ' : 'Paused · '}
            {track.artist}
          </Text>
        </View>
        <Pressable
          style={styles.iconBtn}
          onPress={() => (playing ? pausePlayback() : resumePlayback())}
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Pause' : 'Resume'}
          hitSlop={8}
        >
          <Ionicons name={playing ? 'pause' : 'play'} size={22} color="#fff" />
        </Pressable>
        <Pressable
          style={styles.iconBtn}
          onPress={() => playNext()}
          accessibilityRole="button"
          accessibilityLabel="Next track"
          hitSlop={8}
        >
          <Ionicons name="play-skip-forward" size={20} color="#fff" />
        </Pressable>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 40,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(24, 16, 48, 0.96)',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.35)',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOpacity: 0.35,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
      },
      android: { elevation: 8 },
      default: {},
    }),
  },
  art: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(124, 58, 237, 0.35)',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.35)',
  },
  artPlaying: {
    backgroundColor: 'rgba(124, 58, 237, 0.55)',
    borderColor: 'rgba(196, 181, 253, 0.65)',
  },
  textWrap: { flex: 1, minWidth: 0 },
  title: { color: '#fff', fontSize: 14, fontWeight: '700' },
  meta: { color: 'rgba(255,255,255,0.5)', fontSize: 12, marginTop: 2 },
  iconBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.9 },
});

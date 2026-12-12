import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import GhostSafeArea from '../components/GhostSafeArea';
import ScreenBackButton from '../components/ScreenBackButton';
import EmptyState from '../components/EmptyState';
import MusicMiniPlayer from '../components/MusicMiniPlayer';
import {
  MUSIC_HUB_GROUPS,
  PENDING_AUDIO_ASSETS,
  getCategoriesByHubGroup,
  getTracksByCategory,
  getTrackById,
  getPlaylistForCategory,
} from '../content/musicCatalog';
import { AFFIRMATION_DISCLAIMER } from '../content/affirmations';
import {
  getMusicPlayerState,
  pausePlayback,
  playCategoryPlaylist,
  playTrack,
  stopPlayback,
} from '../services/musicPlayerService';
import { usePremium } from '../context/PremiumContext';
import { hasEntitlement } from '../services/entitlementService';
import { isMusicHubEnabled } from '../config/musicFlags';
import { usePremiumGate } from '../hooks/usePremiumGate';
import {
  getMusicPreferences,
  toggleFavoriteTrack,
} from '../utils/musicPreferences';
import { PREMIUM_ENABLED } from '../config/premiumFlags';

export default function MusicHubScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const { isPremium } = usePremium();
  const { openPaywall } = usePremiumGate();
  const hubEnabled = isMusicHubEnabled();

  const [hubGroupId, setHubGroupId] = useState(MUSIC_HUB_GROUPS[0].id);
  const categories = useMemo(
    () => getCategoriesByHubGroup(hubGroupId).filter((c) => c.id !== hubGroupId),
    [hubGroupId]
  );
  const [selectedCategory, setSelectedCategory] = useState(
    () => getCategoriesByHubGroup(MUSIC_HUB_GROUPS[0].id)[0]?.id
  );
  const [activeTrackId, setActiveTrackId] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [favorites, setFavorites] = useState([]);
  const [recent, setRecent] = useState([]);
  const [tab, setTab] = useState('browse'); // browse | favorites | recent

  const tracks = useMemo(
    () => getTracksByCategory(selectedCategory),
    [selectedCategory]
  );

  const syncState = useCallback(() => {
    const state = getMusicPlayerState();
    setActiveTrackId(state.trackId);
    setPlaying(state.playing);
  }, []);

  const loadPrefs = useCallback(async () => {
    const prefs = await getMusicPreferences();
    setFavorites(prefs.favorites);
    setRecent(prefs.recentlyPlayed);
  }, []);

  useFocusEffect(
    useCallback(() => {
      syncState();
      loadPrefs();
      return undefined;
    }, [syncState, loadPrefs])
  );

  useEffect(() => {
    if (!categories.length) return;
    if (!categories.some((c) => c.id === selectedCategory)) {
      setSelectedCategory(categories[0].id);
    }
  }, [categories, selectedCategory]);

  useEffect(() => {
    const focusId = route.params?.focusTrackId;
    if (!focusId) return;
    const track = getTrackById(focusId);
    if (track) {
      setHubGroupId(
        MUSIC_HUB_GROUPS.find((g) =>
          getCategoriesByHubGroup(g.id).some((c) => c.id === track.categoryId)
        )?.id || 'relaxation'
      );
      setSelectedCategory(track.categoryId);
      setTab('browse');
    }
  }, [route.params?.focusTrackId]);

  const handlePlay = async (track) => {
    if (!hubEnabled) {
      setError('Music Hub is turned off. Enable the Batch 6 flag for testing.');
      return;
    }
    if (
      PREMIUM_ENABLED &&
      track.requirePro &&
      !hasEntitlement('MUSIC_PRO_TRACKS', isPremium)
    ) {
      openPaywall();
      return;
    }

    setBusy(true);
    setError(null);
    try {
      if (activeTrackId === track.id && playing) {
        await pausePlayback();
      } else {
        const playlist = getPlaylistForCategory(track.categoryId);
        const result = await playTrack(track.id, { queue: playlist });
        if (!result.ok) {
          setError(result.error || 'Could not play this track.');
        }
      }
      await loadPrefs();
      syncState();
    } catch (err) {
      setError(err?.message || 'Playback failed on this device.');
    } finally {
      setBusy(false);
      syncState();
    }
  };

  const handlePlayCategory = async () => {
    if (!hubEnabled) {
      setError('Music Hub is turned off.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await playCategoryPlaylist(selectedCategory);
      if (!result.ok) setError(result.error || 'Playlist unavailable.');
      await loadPrefs();
      syncState();
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    await stopPlayback();
    setBusy(false);
    syncState();
  };

  const handleFavorite = async (trackId) => {
    const prefs = await toggleFavoriteTrack(trackId);
    setFavorites(prefs.favorites);
  };

  const listTracks = useMemo(() => {
    if (tab === 'favorites') {
      return favorites.map(getTrackById).filter(Boolean);
    }
    if (tab === 'recent') {
      return recent.map((e) => getTrackById(e.trackId)).filter(Boolean);
    }
    return tracks;
  }, [tab, favorites, recent, tracks]);

  if (!hubEnabled) {
    return (
      <GhostSafeArea style={styles.safe}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <ScreenBackButton />
          <EmptyState
            icon="musical-notes-outline"
            title="Music Hub is offline"
            message="The Music Hub feature flag is disabled by default. Use the development override to test playback without changing production defaults."
          />
        </ScrollView>
      </GhostSafeArea>
    );
  }

  return (
    <GhostSafeArea style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        <ScreenBackButton />
        <View style={styles.badge}>
          <Text style={styles.badgeText}>Music Hub</Text>
        </View>
        <Text style={styles.title} accessibilityRole="header">
          Sound for healing
        </Text>
        <Text style={styles.subtitle}>
          Original Ghost Mode audio for relaxation and motivation. Seamless loops
          support long sessions. Nothing plays until you press play.
        </Text>

        <View style={styles.hubRow}>
          {MUSIC_HUB_GROUPS.map((group) => {
            const selected = group.id === hubGroupId;
            return (
              <Pressable
                key={group.id}
                style={[styles.hubCard, selected && styles.hubCardSelected]}
                onPress={() => {
                  setHubGroupId(group.id);
                  setTab('browse');
                }}
                accessibilityRole="button"
                accessibilityState={{ selected }}
              >
                <Ionicons
                  name={group.icon}
                  size={20}
                  color={selected ? '#fff' : group.color}
                />
                <Text
                  style={[styles.hubLabel, selected && styles.hubLabelSelected]}
                >
                  {group.label}
                </Text>
                <Text style={styles.hubDesc}>{group.description}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.tabRow}>
          {[
            { id: 'browse', label: 'Browse' },
            { id: 'favorites', label: 'Favorites' },
            { id: 'recent', label: 'Recent' },
          ].map((item) => (
            <Pressable
              key={item.id}
              style={[styles.tab, tab === item.id && styles.tabActive]}
              onPress={() => setTab(item.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === item.id }}
            >
              <Text
                style={[styles.tabText, tab === item.id && styles.tabTextActive]}
              >
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {tab === 'browse' ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryRow}
          >
            {categories.map((category) => {
              const selected = category.id === selectedCategory;
              return (
                <Pressable
                  key={category.id}
                  style={[
                    styles.categoryChip,
                    selected && styles.categoryChipSelected,
                  ]}
                  onPress={() => setSelectedCategory(category.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Ionicons
                    name={category.icon}
                    size={16}
                    color={selected ? '#fff' : category.color}
                  />
                  <Text
                    style={[
                      styles.categoryLabel,
                      selected && styles.categoryLabelSelected,
                    ]}
                  >
                    {category.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {tab === 'browse' && selectedCategory === 'affirmations' ? (
          <Text style={styles.ttsNote}>{AFFIRMATION_DISCLAIMER}</Text>
        ) : null}

        {tab === 'browse' && selectedCategory !== 'affirmations' ? (
          <Pressable
            style={({ pressed }) => [
              styles.playlistBtn,
              pressed && styles.pressed,
              busy && styles.disabled,
            ]}
            onPress={handlePlayCategory}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Play category playlist"
          >
            <Ionicons name="list" size={16} color="#e9d5ff" />
            <Text style={styles.playlistBtnText}>Play this playlist</Text>
          </Pressable>
        ) : null}

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.list}>
          {listTracks.length === 0 ? (
            <EmptyState
              icon="heart-outline"
              title={tab === 'favorites' ? 'No favorites yet' : 'Nothing here yet'}
              message={
                tab === 'recent'
                  ? 'Tracks you play will show up here on this account only.'
                  : 'Browse a category and tap play when you are ready.'
              }
            />
          ) : (
            listTracks.map((track) => {
              const isActive = activeTrackId === track.id;
              const isPlaying = isActive && playing;
              const isFav = favorites.includes(track.id);
              const isTts = track.playbackMode === 'tts';
              const minutes = track.durationMs
                ? Math.max(1, Math.round(track.durationMs / 60000))
                : track.intendedSessionMinutes;
              return (
                <View key={track.id} style={styles.trackCard}>
                  <View
                    style={[
                      styles.trackArt,
                      {
                        backgroundColor: isTts
                          ? 'rgba(233, 213, 255, 0.18)'
                          : 'rgba(124,58,237,0.25)',
                      },
                    ]}
                  >
                    <Ionicons
                      name={isTts ? 'chatbubbles' : 'musical-note'}
                      size={18}
                      color="#e9d5ff"
                    />
                  </View>
                  <View style={styles.trackText}>
                    <Text style={styles.trackTitle}>{track.title}</Text>
                    <Text style={styles.trackMeta}>
                      {isTts
                        ? 'Synthesized speech · on-device'
                        : `${track.artist} · ${
                            track.loop ? 'seamless loop' : 'track'
                          }${minutes ? ` · ~${minutes}m` : ''}`}
                      {PREMIUM_ENABLED && track.requirePro ? ' · Pro' : ''}
                    </Text>
                  </View>
                  <Pressable
                    style={styles.iconBtn}
                    onPress={() => handleFavorite(track.id)}
                    accessibilityRole="button"
                    accessibilityLabel={
                      isFav ? 'Remove favorite' : 'Add favorite'
                    }
                  >
                    <Ionicons
                      name={isFav ? 'heart' : 'heart-outline'}
                      size={20}
                      color={isFav ? '#f9a8d4' : '#c4b5fd'}
                    />
                  </Pressable>
                  <Pressable
                    style={({ pressed }) => [
                      styles.playButton,
                      pressed && styles.pressed,
                      busy && styles.disabled,
                    ]}
                    onPress={() => handlePlay(track)}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={
                      isPlaying ? `Pause ${track.title}` : `Play ${track.title}`
                    }
                  >
                    {busy && isActive ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <Ionicons
                        name={isPlaying ? 'pause' : 'play'}
                        size={20}
                        color="#fff"
                      />
                    )}
                  </Pressable>
                </View>
              );
            })
          )}
        </View>

        {activeTrackId ? (
          <View style={styles.activeActions}>
            <Pressable
              style={({ pressed }) => [styles.stopButton, pressed && styles.pressed]}
              onPress={() => navigation.navigate('NowPlaying')}
              accessibilityRole="button"
            >
              <Text style={styles.stopText}>Open Now Playing</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.stopButton, pressed && styles.pressed]}
              onPress={handleStop}
              accessibilityRole="button"
              accessibilityLabel="Stop playback"
            >
              <Text style={styles.stopText}>Stop</Text>
            </Pressable>
          </View>
        ) : null}

        {PENDING_AUDIO_ASSETS.length ? (
          <View style={styles.pendingCard}>
            <Text style={styles.pendingTitle}>Assets still needed</Text>
            {PENDING_AUDIO_ASSETS.map((item) => (
              <Text key={item.id} style={styles.pendingBody}>
                • {item.title}: {item.reason}
              </Text>
            ))}
          </View>
        ) : null}

        {PREMIUM_ENABLED ? (
          <Pressable
            style={styles.linkRow}
            onPress={() => navigation.navigate('Paywall')}
            accessibilityRole="button"
          >
            <Text style={styles.linkText}>
              Ghost Mode Pro unlocks Motivation tracks when premium gating is on
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
      <MusicMiniPlayer />
    </GhostSafeArea>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 100,
  },
  badge: {
    alignSelf: 'center',
    marginBottom: 16,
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
    fontSize: 32,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 10,
  },
  subtitle: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 20,
  },
  hubRow: { gap: 10, marginBottom: 16 },
  hubCard: {
    borderRadius: 20,
    padding: 16,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    minHeight: 96,
  },
  ttsNote: {
    color: 'rgba(233, 213, 255, 0.75)',
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 12,
  },
  hubCardSelected: {
    backgroundColor: 'rgba(124,58,237,0.28)',
    borderColor: 'rgba(167,139,250,0.55)',
  },
  hubLabel: {
    color: 'rgba(255,255,255,0.8)',
    fontWeight: '800',
    fontSize: 16,
    marginTop: 8,
  },
  hubLabelSelected: { color: '#fff' },
  hubDesc: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 13,
    marginTop: 4,
    lineHeight: 18,
  },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  tab: {
    flex: 1,
    minHeight: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  tabActive: {
    backgroundColor: 'rgba(124,58,237,0.3)',
    borderColor: 'rgba(167,139,250,0.5)',
  },
  tabText: { color: 'rgba(255,255,255,0.55)', fontWeight: '700', fontSize: 13 },
  tabTextActive: { color: '#e9d5ff' },
  categoryRow: {
    gap: 8,
    paddingBottom: 8,
    marginBottom: 12,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  categoryChipSelected: {
    backgroundColor: 'rgba(124,58,237,0.45)',
    borderColor: 'rgba(167,139,250,0.7)',
  },
  categoryLabel: {
    color: 'rgba(255,255,255,0.75)',
    fontWeight: '700',
    fontSize: 13,
  },
  categoryLabelSelected: { color: '#fff' },
  playlistBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(167,139,250,0.3)',
    marginBottom: 14,
  },
  playlistBtnText: { color: '#e9d5ff', fontWeight: '700', fontSize: 13 },
  error: {
    color: '#fca5a5',
    marginBottom: 12,
    textAlign: 'center',
  },
  list: { gap: 10 },
  trackCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    gap: 10,
  },
  trackArt: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackText: { flex: 1, paddingRight: 4 },
  trackTitle: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  trackMeta: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 12,
  },
  iconBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#7c3aed',
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      web: { cursor: 'pointer' },
      default: {},
    }),
  },
  activeActions: {
    marginTop: 18,
    gap: 10,
    alignItems: 'center',
  },
  stopButton: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  stopText: {
    color: '#e9d5ff',
    fontWeight: '700',
  },
  pendingCard: {
    marginTop: 24,
    padding: 14,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(252,165,165,0.25)',
  },
  pendingTitle: {
    color: '#fca5a5',
    fontWeight: '800',
    marginBottom: 8,
  },
  pendingBody: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 6,
  },
  linkRow: {
    marginTop: 20,
    alignItems: 'center',
  },
  linkText: {
    color: '#c4b5fd',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.5 },
});

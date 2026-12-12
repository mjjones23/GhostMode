import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { isMusicHubEnabled } from '../config/musicFlags';
import { getRecommendationCard } from '../utils/audioRecommendations';

/**
 * Optional recovery → audio discovery card.
 * Never starts playback automatically.
 */
export default function AudioRecommendCard({ tracks, compact = false }) {
  const navigation = useNavigation();
  if (!isMusicHubEnabled()) return null;
  const card = getRecommendationCard(tracks);
  if (!card) return null;

  return (
    <View style={[styles.card, compact && styles.cardCompact]}>
      <View style={styles.header}>
        <Ionicons name="musical-notes-outline" size={16} color="#c4b5fd" />
        <Text style={styles.title}>{card.title}</Text>
      </View>
      <Text style={styles.subtitle}>{card.subtitle}</Text>
      {card.tracks.map((track) => (
        <Pressable
          key={track.id}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          onPress={() =>
            navigation.navigate('MusicHub', { focusTrackId: track.id })
          }
          accessibilityRole="button"
          accessibilityLabel={`Open ${track.title} in Music Hub`}
        >
          <Text style={styles.trackTitle}>{track.title}</Text>
          <Ionicons name="chevron-forward" size={16} color="#a78bfa" />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: 'rgba(124, 58, 237, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.28)',
  },
  cardCompact: { marginTop: 8, padding: 12 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  title: {
    color: '#e9d5ff',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  subtitle: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  trackTitle: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  pressed: { opacity: 0.85 },
});

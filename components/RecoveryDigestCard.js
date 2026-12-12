import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { getWeeklyProgressReport } from '../utils/weeklyProgressReport';
import { navigateToAppScreen } from '../navigation/navigationHelpers';

/**
 * Compact weekly digest for Home — one purpose, not a second dashboard.
 */
export default function RecoveryDigestCard() {
  const navigation = useNavigation();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        try {
          const next = await getWeeklyProgressReport();
          if (alive) setReport(next);
        } catch {
          if (alive) setReport(null);
        } finally {
          if (alive) setLoading(false);
        }
      })();
      return () => {
        alive = false;
      };
    }, [])
  );

  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      onPress={() => navigateToAppScreen(navigation, 'ProgressInsights')}
      accessibilityRole="button"
      accessibilityLabel="Open weekly progress report"
    >
      <View style={styles.header}>
        <Ionicons name="sparkles-outline" size={16} color="#c4b5fd" />
        <Text style={styles.title}>This week</Text>
        <Ionicons name="chevron-forward" size={14} color="#a78bfa" />
      </View>

      {loading && !report ? (
        <ActivityIndicator color="#a78bfa" />
      ) : report ? (
        <>
          <Text style={styles.headline}>
            {report.insight?.headline || 'Your weekly snapshot'}
          </Text>
          <Text style={styles.body} numberOfLines={3}>
            {report.insight?.body ||
              'Check-ins and plans will fill this summary as you use Ghost Mode.'}
          </Text>
          <View style={styles.metaRow}>
            <Text style={styles.meta}>Day {report.streakDay || 1}</Text>
            <Text style={styles.metaDot}>·</Text>
            <Text style={styles.meta}>{report.moodCount || 0} moods</Text>
            <Text style={styles.metaDot}>·</Text>
            <Text style={styles.meta}>
              {report.planActivitiesCompleted || 0} activities
            </Text>
          </View>
        </>
      ) : (
        <Text style={styles.body}>Weekly summary unavailable right now.</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.22)',
    marginBottom: 14,
  },
  pressed: { opacity: 0.88 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  title: {
    flex: 1,
    color: '#c4b5fd',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  headline: {
    color: '#f5f3ff',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 6,
  },
  body: {
    color: 'rgba(255,255,255,0.62)',
    fontSize: 13,
    lineHeight: 19,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    flexWrap: 'wrap',
    gap: 4,
  },
  meta: {
    color: 'rgba(196, 181, 253, 0.85)',
    fontSize: 12,
    fontWeight: '600',
  },
  metaDot: { color: 'rgba(255,255,255,0.25)' },
});

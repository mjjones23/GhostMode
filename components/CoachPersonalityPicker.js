import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { listCoachPersonalitiesForUi } from '../content/coachPersonalities';

/**
 * Compact personality selector. Changing selection does not clear chat history.
 */
export default function CoachPersonalityPicker({
  selectedId,
  onSelect,
  compact = false,
  disabled = false,
}) {
  const options = listCoachPersonalitiesForUi();

  return (
    <View style={styles.wrap} accessibilityRole="radiogroup">
      {!compact ? (
        <Text style={styles.heading}>Coaching personality</Text>
      ) : null}
      <View style={styles.row}>
        {options.map((option) => {
          const selected = option.id === selectedId;
          return (
            <Pressable
              key={option.id}
              disabled={disabled}
              onPress={() => onSelect?.(option.id)}
              accessibilityRole="radio"
              accessibilityState={{ selected, disabled }}
              accessibilityLabel={`${option.label}. ${option.description}`}
              style={({ pressed }) => [
                styles.chip,
                selected && { borderColor: option.color, backgroundColor: 'rgba(255,255,255,0.08)' },
                pressed && styles.pressed,
                disabled && styles.disabled,
              ]}
            >
              <Ionicons
                name={option.icon}
                size={14}
                color={selected ? option.color : 'rgba(255,255,255,0.55)'}
              />
              <Text
                style={[
                  styles.chipText,
                  selected && { color: option.color },
                ]}
                numberOfLines={1}
              >
                {compact ? option.shortLabel : option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {!compact ? (
        <Text style={styles.hint}>
          Style only — safety rules stay the same. Chat history is kept when you switch.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  heading: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(255,255,255,0.04)',
    maxWidth: '100%',
  },
  chipText: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 12,
    fontWeight: '600',
  },
  hint: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 12,
    lineHeight: 17,
  },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.45 },
});

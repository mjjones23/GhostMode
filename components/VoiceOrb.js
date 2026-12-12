import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';

/**
 * Animated voice orb for listening / thinking / speaking.
 * Respects Reduce Motion.
 */
export default function VoiceOrb({ phase = 'idle', reducedMotion: reducedMotionProp }) {
  const pulse = useRef(new Animated.Value(0)).current;
  const bars = useRef([
    new Animated.Value(0.45),
    new Animated.Value(0.7),
    new Animated.Value(0.55),
    new Animated.Value(0.8),
    new Animated.Value(0.5),
  ]).current;
  const [reducedMotion, setReducedMotion] = useState(Boolean(reducedMotionProp));

  useEffect(() => {
    if (typeof reducedMotionProp === 'boolean') {
      setReducedMotion(reducedMotionProp);
      return undefined;
    }
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled?.().then((enabled) => {
      if (mounted) setReducedMotion(Boolean(enabled));
    });
    const sub = AccessibilityInfo.addEventListener?.(
      'reduceMotionChanged',
      (enabled) => setReducedMotion(Boolean(enabled))
    );
    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, [reducedMotionProp]);

  useEffect(() => {
    const animations = [];
    pulse.stopAnimation();
    bars.forEach((b) => b.stopAnimation());
    pulse.setValue(0);

    if (reducedMotion || phase === 'idle' || phase === 'ended') {
      bars.forEach((b) => b.setValue(0.45));
      return undefined;
    }

    animations.push(
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, {
            toValue: 1,
            duration: phase === 'speaking' ? 500 : phase === 'thinking' ? 900 : 720,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(pulse, {
            toValue: 0,
            duration: phase === 'speaking' ? 500 : phase === 'thinking' ? 900 : 720,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ])
      )
    );

    bars.forEach((bar, index) => {
      animations.push(
        Animated.loop(
          Animated.sequence([
            Animated.delay(index * 90),
            Animated.timing(bar, {
              toValue: phase === 'speaking' ? 1.2 : phase === 'listening' ? 1.05 : 0.85,
              duration: 380 + index * 40,
              easing: Easing.inOut(Easing.quad),
              useNativeDriver: true,
            }),
            Animated.timing(bar, {
              toValue: 0.4,
              duration: 380 + index * 40,
              easing: Easing.inOut(Easing.quad),
              useNativeDriver: true,
            }),
          ])
        )
      );
    });

    animations.forEach((a) => a.start());
    return () => animations.forEach((a) => a.stop());
  }, [phase, reducedMotion, pulse, bars]);

  const scale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: phase === 'listening' ? [1, 1.08] : [1, 1.14],
  });
  const glow = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.35, 0.85],
  });

  const tint =
    phase === 'speaking'
      ? '#86efac'
      : phase === 'thinking'
        ? '#c4b5fd'
        : phase === 'listening'
          ? '#93c5fd'
          : 'rgba(255,255,255,0.35)';

  return (
    <View
      style={styles.wrap}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View
        style={[
          styles.glow,
          {
            borderColor: tint,
            opacity: reducedMotion ? 0.45 : glow,
            transform: [{ scale: reducedMotion ? 1 : scale }],
          },
        ]}
      />
      <Animated.View
        style={[
          styles.core,
          {
            backgroundColor: tint,
            transform: [{ scale: reducedMotion ? 1 : scale }],
          },
        ]}
      >
        <View style={styles.waveRow}>
          {bars.map((bar, index) => (
            <Animated.View
              key={`bar-${index}`}
              style={[styles.bar, { transform: [{ scaleY: bar }] }]}
            />
          ))}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: 180,
    height: 180,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  glow: {
    position: 'absolute',
    width: 170,
    height: 170,
    borderRadius: 85,
    borderWidth: 2,
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
  core: {
    width: 118,
    height: 118,
    borderRadius: 59,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.92,
  },
  waveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 42,
  },
  bar: {
    width: 6,
    height: 28,
    borderRadius: 3,
    backgroundColor: 'rgba(10,10,18,0.55)',
  },
});

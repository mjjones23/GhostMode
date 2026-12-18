import { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  Pressable,
  Alert,
  ActivityIndicator,
} from 'react-native';
import GhostSafeArea from '../components/GhostSafeArea';
import { useNavigation } from '@react-navigation/native';
import AuthTextField from '../components/AuthTextField';
import KeyboardAwareScrollScreen from '../components/KeyboardAwareScrollScreen';
import { getAuthStatus, sendPasswordResetEmail } from '../utils/authService';
import { dismissKeyboard } from '../utils/keyboard';

export default function ForgotPasswordScreen() {
  const navigation = useNavigation();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const cloudReady = getAuthStatus().cloud?.ready;

  const handleReset = async () => {
    if (busy) return;
    dismissKeyboard();
    setBusy(true);
    try {
      if (!cloudReady) {
        Alert.alert(
          'Cloud reset unavailable',
          'Password reset via email will be available when cloud authentication is enabled. Your local account password still works on this device.',
          [{ text: 'OK' }]
        );
        return;
      }

      const result = await sendPasswordResetEmail(email);
      if (!result.ok) {
        Alert.alert('Could not send reset email', result.message || 'Please try again.', [
          { text: 'OK' },
        ]);
        return;
      }

      const localNote = result.localAccountOnDevice
        ? ' This device also has a local account for that email. Sign in once with your current password so Ghost Mode can link it. A reset email does not change a device-only password until that link exists.'
        : '';
      Alert.alert(
        'Check your email',
        `If a cloud account exists for that address, a password reset link is on the way.${localNote}`,
        [{ text: 'OK', onPress: () => navigation.goBack() }]
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <GhostSafeArea style={styles.safe}>
      <KeyboardAwareScrollScreen
        centerContent
        contentContainerStyle={styles.scroll}
      >
        <View style={styles.badge}>
          <Text style={styles.badgeText}>Account recovery</Text>
        </View>

        <Text style={styles.title}>Reset password</Text>
        <Text style={styles.subtitle}>
          {cloudReady
            ? 'Enter your account email. If cloud sign-in is active, Ghost Mode sends a reset link. The link updates the cloud password.'
            : 'Enter the email for your Ghost Mode account. Email reset is available when cloud authentication is active. Your local password still works on this device.'}
        </Text>

        <AuthTextField
          label="Email"
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="done"
          onSubmitEditing={handleReset}
        />

        <Pressable
          style={({ pressed }) => [
            styles.button,
            styles.buttonPrimary,
            (pressed || busy) && styles.buttonPressed,
            busy && styles.buttonDisabled,
          ]}
          onPress={handleReset}
          disabled={busy}
        >
          {busy ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.buttonPrimaryText}>Send reset link</Text>
          )}
        </Pressable>

        <Pressable
          style={({ pressed }) => [styles.linkWrap, pressed && styles.buttonPressed]}
          onPress={() => navigation.goBack()}
        >
          <Text style={styles.linkText}>Back to log in</Text>
        </Pressable>
      </KeyboardAwareScrollScreen>
    </GhostSafeArea>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingVertical: 32,
    alignItems: 'center',
  },
  badge: {
    alignSelf: 'center',
    backgroundColor: 'rgba(196, 181, 253, 0.12)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 16,
  },
  badgeText: {
    color: '#c4b5fd',
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  title: {
    color: '#f5f3ff',
    fontSize: 28,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    color: '#a5a3b8',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 28,
    maxWidth: 340,
  },
  button: {
    marginTop: 8,
    width: '100%',
    maxWidth: 400,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  buttonPrimary: {
    backgroundColor: '#7c3aed',
  },
  buttonPrimaryText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  buttonPressed: { opacity: 0.85 },
  buttonDisabled: { opacity: 0.7 },
  linkWrap: { marginTop: 20, padding: 8 },
  linkText: { color: '#c4b5fd', fontSize: 14 },
});

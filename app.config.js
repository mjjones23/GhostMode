const APP_ENV = String(process.env.EXPO_PUBLIC_APP_ENV || '')
  .trim()
  .toLowerCase();
const IS_STAGING = APP_ENV === 'staging';

export default {
  expo: {
    name: IS_STAGING ? 'Ghost Mode Staging' : 'Ghost Mode',
    slug: 'GhostMode',
    version: '1.3.0',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'dark',
    primaryColor: '#7c3aed',
    backgroundColor: '#0a0a12',
    ios: {
      supportsTablet: true,
      // Staging must sideload beside the live App Store binary.
      bundleIdentifier: IS_STAGING
        ? 'com.mjjones.ghostmode.staging'
        : 'com.mjjones.ghostmode',
      userInterfaceStyle: 'dark',
      infoPlist: {
        UIStatusBarStyle: 'UIStatusBarStyleLightContent',
        UIViewControllerBasedStatusBarAppearance: false,
        ITSAppUsesNonExemptEncryption: false,
        ...(IS_STAGING
          ? { CFBundleDisplayName: 'Ghost Mode Staging' }
          : {}),
      },
    },
    android: {
      package: IS_STAGING ? 'com.ghostmode.app.staging' : 'com.ghostmode.app',
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon.png',
        backgroundColor: '#0a0a12',
      },
      userInterfaceStyle: 'dark',
      permissions: ['android.permission.POST_NOTIFICATIONS'],
    },
    web: {
      favicon: './assets/favicon.png',
      backgroundColor: '#0a0a12',
    },
    plugins: [
      [
        'expo-splash-screen',
        {
          backgroundColor: '#0a0a12',
          image: './assets/splash-icon.png',
          resizeMode: 'contain',
          imageWidth: 200,
        },
      ],
      'expo-font',
      ['expo-status-bar', { style: 'light' }],
      '@react-native-community/datetimepicker',
      [
        'expo-notifications',
        {
          icon: './assets/icon.png',
          color: '#7c3aed',
          sounds: [],
        },
      ],
      [
        'expo-audio',
        {
          microphonePermission:
            'Ghost Mode uses the microphone for optional Voice AI Coach messages. Recordings are processed only when you choose to send them.',
          recordAudioAndroid: true,
          // Requires a new native/EAS build — not fully available in Expo Go.
          enableBackgroundPlayback: true,
        },
      ],
      // RevenueCat: react-native-purchases is an autolinked native module.
      // It does NOT ship an Expo config plugin (no app.plugin.js). Listing it
      // under plugins breaks `expo config` / EAS with "Unexpected token typeof".
      // Keep the npm dependency; do not add it here. Purchases stay inactive
      // until PREMIUM_ENABLED + keys + USE_DEMO_PURCHASES=false.
    ],
    extra: {
      coachApiUrl: process.env.EXPO_PUBLIC_COACH_API_URL || '',
      appEnv: process.env.EXPO_PUBLIC_APP_ENV || 'unspecified',
      stagingFirebaseProjectId:
        process.env.EXPO_PUBLIC_STAGING_FIREBASE_PROJECT_ID || '',
      eas: {
        projectId: '40468da6-38a7-4f72-b9d9-b7419c615631',
      },
    },
  },
};

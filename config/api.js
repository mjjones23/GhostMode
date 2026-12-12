import Constants from 'expo-constants';
import {
  isStagingBuild,
  validateCoachApiUrlForEnv,
} from './stagingGuard';

/**
 * Ghost Mode coach backend URL (never OpenAI directly).
 *
 * Dev: EXPO_PUBLIC_COACH_API_URL=http://YOUR_WIFI_IP:3001
 * Staging: must be set to a non-production host (see stagingGuard.js)
 * Prod/TestFlight: EXPO_PUBLIC_COACH_API_URL=https://your-public-backend.example.com
 *
 * OPENAI_API_KEY must NEVER live in the mobile app — only in backend/.env.
 */
const DEV_FALLBACK_URL = 'http://10.0.0.200:3001';

function readConfiguredUrl() {
  const fromEnv = process.env.EXPO_PUBLIC_COACH_API_URL;
  const fromExtra = Constants.expoConfig?.extra?.coachApiUrl;
  return String(fromEnv || fromExtra || '').trim();
}

export function getCoachApiUrl() {
  const configured = readConfiguredUrl();

  if (configured) {
    const checked = validateCoachApiUrlForEnv(configured);
    if (!checked.ok) {
      // Staging misconfiguration must not fall through to production.
      return '';
    }
    return checked.url;
  }

  // Staging builds never use the LAN/dev fallback — fail closed.
  if (isStagingBuild()) {
    return '';
  }

  // Local Expo / __DEV__ only — LAN backend on your PC
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    return DEV_FALLBACK_URL;
  }

  // Production/TestFlight without a public URL: empty → health fails clearly
  return '';
}

export function isCoachApiConfigured() {
  return Boolean(getCoachApiUrl());
}

export function getCoachApiIsolationError() {
  if (!isStagingBuild()) return null;
  const configured = readConfiguredUrl();
  const checked = validateCoachApiUrlForEnv(configured);
  if (checked.ok) return null;
  return checked.reason || 'staging_api_blocked';
}

/**
 * React Native Auth persistence for Firebase.
 *
 * On React Native / Expo, `firebase/auth` resolves to the RN build which
 * exports getReactNativePersistence. Node/web entries do not. This helper:
 * 1. Prefers the official export when the bundler resolves the RN entry
 * 2. Falls back to an AsyncStorage-backed Persistence class (same contract)
 */

const STORAGE_AVAILABLE_KEY = 'firebase-heartbeat';

function buildAsyncStoragePersistenceClass(storage) {
  return class ReactNativeAsyncStoragePersistence {
    static type = 'LOCAL';
    type = 'LOCAL';

    async _isAvailable() {
      try {
        if (!storage) return false;
        await storage.setItem(STORAGE_AVAILABLE_KEY, '1');
        await storage.removeItem(STORAGE_AVAILABLE_KEY);
        return true;
      } catch {
        return false;
      }
    }

    _set(key, value) {
      return storage.setItem(key, JSON.stringify(value));
    }

    async _get(key) {
      const json = await storage.getItem(key);
      return json ? JSON.parse(json) : null;
    }

    _remove(key) {
      return storage.removeItem(key);
    }

    _addListener() {}

    _removeListener() {}
  };
}

function tryOfficialPersistence(AsyncStorage) {
  try {
    const auth = require('firebase/auth');
    if (typeof auth.getReactNativePersistence === 'function') {
      return {
        persistence: auth.getReactNativePersistence(AsyncStorage),
        source: 'firebase',
      };
    }
  } catch {
    // Continue.
  }
  return null;
}

/**
 * @param {import('@react-native-async-storage/async-storage').default} AsyncStorage
 * @returns {{ persistence: unknown, source: 'firebase' | 'ghostmode-fallback' }}
 */
export function createReactNativeAuthPersistence(AsyncStorage) {
  const official = tryOfficialPersistence(AsyncStorage);
  if (official) return official;

  return {
    persistence: buildAsyncStoragePersistenceClass(AsyncStorage),
    source: 'ghostmode-fallback',
  };
}

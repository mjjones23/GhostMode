/**
 * Client auth token helpers for server-verified identity (Batch 8).
 * Returns Firebase ID tokens when cloud auth is active; otherwise null.
 * Never fabricates tokens for local accounts.
 */

import { isCloudAuthEnabled } from '../config/cloudFlags';
import { isFirebaseConfigured } from '../config/firebaseConfig';

/**
 * @returns {Promise<{ token: string|null, uid: string|null, provider: string|null }>}
 */
export async function getVerifiedIdToken() {
  if (!isCloudAuthEnabled() || !isFirebaseConfigured()) {
    return { token: null, uid: null, provider: null };
  }

  try {
    const { ensureFirebaseAuth } = require('./firebaseApp');
    const ready = ensureFirebaseAuth();
    if (!ready.ok || !ready.auth) {
      return { token: null, uid: null, provider: null };
    }
    const user = ready.auth.currentUser;
    if (!user) {
      return { token: null, uid: null, provider: null };
    }
    const token = await user.getIdToken(/* forceRefresh */ false);
    return {
      token: token || null,
      uid: user.uid || null,
      provider: 'firebase',
    };
  } catch {
    return { token: null, uid: null, provider: null };
  }
}

export async function getAuthHeaders() {
  const { token } = await getVerifiedIdToken();
  if (!token) return {};
  return {
    Authorization: `Bearer ${token}`,
  };
}

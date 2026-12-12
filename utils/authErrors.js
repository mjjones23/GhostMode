/**
 * User-friendly Firebase Auth error mapping (Batch 4).
 * Never echo raw passwords, tokens, or stack traces to the UI.
 */

const AUTH_ERROR_MESSAGES = {
  'auth/email-already-in-use':
    'An account already exists with this email. Try logging in instead.',
  'auth/invalid-email': 'Please enter a valid email address.',
  'auth/weak-password': 'Password must be at least 6 characters.',
  'auth/user-not-found': 'No account found with that email.',
  'auth/wrong-password': 'Incorrect email or password.',
  'auth/invalid-credential': 'Incorrect email or password.',
  'auth/too-many-requests':
    'Too many attempts. Please wait a moment and try again.',
  'auth/network-request-failed':
    'Network error. Check your connection and try again.',
  'auth/user-disabled': 'This account has been disabled.',
  'auth/requires-recent-login':
    'For security, please log in again before continuing.',
  'auth/invalid-action-code': 'This link has expired or is invalid.',
  'auth/expired-action-code': 'This link has expired. Request a new one.',
  'auth/missing-email': 'Please enter your email address.',
  'auth/operation-not-allowed':
    'Email/password sign-in is not enabled for this project.',
};

/**
 * @param {unknown} error
 * @param {string} fallback
 */
export function mapAuthError(error, fallback = 'Something went wrong. Please try again.') {
  const code = typeof error?.code === 'string' ? error.code : '';
  if (code && AUTH_ERROR_MESSAGES[code]) {
    return { message: AUTH_ERROR_MESSAGES[code], code };
  }
  // Never surface Firebase internal messages that may include emails in odd formats.
  return { message: fallback, code: code || null };
}

/** Strip secrets from any object before logging. */
export function redactForLogs(value) {
  if (value == null) return value;
  if (typeof value !== 'object') return value;
  const blocked = new Set([
    'password',
    'passwordHash',
    'apiKey',
    'token',
    'idToken',
    'refreshToken',
    'accessToken',
    'authorization',
  ]);
  if (Array.isArray(value)) return value.map(redactForLogs);
  const out = {};
  Object.keys(value).forEach((key) => {
    if (blocked.has(key) || /password|secret|token|apikey/i.test(key)) {
      out[key] = '[redacted]';
    } else if (value[key] && typeof value[key] === 'object') {
      out[key] = redactForLogs(value[key]);
    } else {
      out[key] = value[key];
    }
  });
  return out;
}

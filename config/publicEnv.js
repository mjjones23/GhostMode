/**
 * Public EXPO_PUBLIC flags.
 * Call sites must pass a static `process.env.EXPO_PUBLIC_*` expression.
 * Dynamic `process.env[name]` is not inlined into EAS release bundles.
 */

export function isStagingAppEnv() {
  return (
    String(process.env.EXPO_PUBLIC_APP_ENV || '')
      .trim()
      .toLowerCase() === 'staging'
  );
}

export function isPublicFlagEnabled(value) {
  return ['1', 'true', 'yes', 'on'].includes(
    String(value || '')
      .trim()
      .toLowerCase()
  );
}

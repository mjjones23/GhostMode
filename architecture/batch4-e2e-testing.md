# Batch 4 — Remaining real-device & Firebase E2E testing

Cloud features ship **disabled** (`CLOUD_*` = false). Complete these checks on `ghost-mode-ai-dev` before enabling flags or migrating real accounts.

## Prerequisites

- Firebase project `ghost-mode-ai-dev` only
- Email/Password auth enabled
- Email templates configured (verification + password reset)
- Firestore rules already deployed from Batch 3
- Root `.env` filled with `EXPO_PUBLIC_FIREBASE_*` (never commit)
- Temporary flag enablement only on a dedicated test build / local `.env` + code override — not production

## Auth E2E

1. Register with a new email; confirm verification email arrives; mark verified; resend works.
2. Log out / kill app / relaunch — session persists via AsyncStorage Firebase persistence.
3. Password reset from Forgot Password; complete link; sign in with new password.
4. Wrong password / unknown email show friendly messages (no raw Firebase dumps).
5. Delete cloud account: Firestore docs removed first; Auth user deleted only when `authDeleteSafe`; local wipe remains an explicit Settings action.

## Account isolation E2E

1. Device A: sign in as User 1, create journal/mood data, force offline sync queue entry.
2. Sign out; sign in as User 2 on the same device.
3. Confirm: User 1 queue ops are gone; migration backup cleared; User 2 cannot upload/read User 1 Firestore paths (rules deny).
4. Confirm local AsyncStorage still holds device-local recovery data until the user explicitly deletes local data or completes a consented migration — cloud login does **not** auto-wipe local journals (by design). Document this UX before multi-account production use.

## Sync & migration E2E

1. Dry-run migration preview counts match local data.
2. Consent required; ownership mismatch rejected.
3. Backup created before upload; intentional failure triggers retry; rollback restores local snapshot.
4. Coach memories appear in cloud payload **only** when memory toggle is ON.
5. Two devices: edit same journal id offline; reconnect; timestamp merge keeps newer; no credential fields in Firestore.

## Deletion E2E

1. Simulate partial Firestore delete failure — Auth delete must not proceed (`authDeleteSafe: false`); retry succeeds.
2. Successful cloud wipe leaves local data intact until user confirms local delete.

## App Check / Expo

See `architecture/appCheckExpo.md`. Do not enforce App Check in Console until a native/dev-client strategy is validated.

## Automation already covered

- Batch 1–4 Node suites
- Firestore emulator rules (unauth + cross-account deny)

## Do not

- Migrate real user accounts while flags are under test
- Deploy rules/app changes to production Firebase
- Merge to `main` or ship App Store until E2E above is signed off

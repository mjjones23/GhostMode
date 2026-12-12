# Firebase App Check with Expo (Ghost Mode AI)

**Project:** `ghost-mode-ai-dev` only during Batch 4 development.

## Compatibility summary

Ghost Mode uses the **Firebase JS SDK** (`firebase@12`) with Expo so the app can run in Expo Go and as a universal client.

| Approach | Expo Go | Dev Client / EAS | App Check |
|----------|---------|------------------|-----------|
| Firebase JS SDK | Supported | Supported | Limited — web/debug providers only; no full native Play Integrity / DeviceCheck via JS SDK alone |
| React Native Firebase (`@react-native-firebase/*`) | Not supported (custom native code) | Supported | Full native App Check modules |

## Current Batch 4 stance

- App Check is **not enforced** yet on `ghost-mode-ai-dev`.
- Account isolation relies on **Firebase Authentication + Firestore security rules** (owner-only `users/{uid}`).
- Before production launch, choose one path:
  1. **Stay on Firebase JS SDK:** enable App Check debug / reCAPTCHA Enterprise (web) where applicable; accept weaker mobile attestation until a native path exists.
  2. **Adopt React Native Firebase App Check:** requires `expo-dev-client`, config plugins, and leaving Expo Go for cloud builds.

## Limitations to track

- JS SDK App Check does not ship the same DeviceCheck / Play Integrity integration as native SDKs.
- Enforcing App Check in Firebase Console while clients lack tokens will **block Auth/Firestore** for legitimate users.
- Never put App Check debug tokens in Git. Store them as EAS secrets / local `.env` only.

## Recommended next step (future batch)

1. Keep rules + Auth isolation as the primary control (already deployed for Batch 3).
2. Prototype App Check in a development build (not Expo Go) against `ghost-mode-ai-dev`.
3. Only then enable enforcement in Firebase Console.

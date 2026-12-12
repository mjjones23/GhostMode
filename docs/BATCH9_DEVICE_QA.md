# Ghost Mode AI — Batch 9 physical iPhone QA checklist

Use a **staging** EAS build. Do not test against production in ways that alter live entitlements for App Store users.

**Legend**

| Tag | Meaning |
|---|---|
| `EXPO_GO` | Can smoke in Expo Go |
| `EAS` | Requires native EAS / dev client |
| `SANDBOX` | Apple sandbox tester + StoreKit |
| `STAGING` | Staging Railway + Firebase |
| `LIVE_API` | Real OpenAI key (budgeted) |
| `MOCK_OK` | Automated mocks already cover logic — device still needed for UX |

---

## Pre-flight

- [ ] Device on iOS version supported by Expo 58 / RN 0.88  
- [ ] Staging build installed (not the live App Store binary)  
- [ ] Build shows `EXPO_PUBLIC_APP_ENV=staging`  
- [ ] Staging `EXPO_PUBLIC_COACH_API_URL` points at staging Railway (not production host)  
- [ ] Staging Firebase project matches `EXPO_PUBLIC_STAGING_FIREBASE_PROJECT_ID`  
- [ ] Production feature flags OFF in binary; enable only via documented staging overrides  
- [ ] Privacy/Terms screens show **DRAFT** banners  
- [ ] Airplane-mode / poor-network scenarios prepared  
- [ ] Batch 10 activation follows `docs/BATCH10_CHECKLIST.md` (do not start until approved)  

---

## 1. Account authentication & cloud sync — `EAS` + `STAGING`

- [ ] Sign up / login / logout  
- [ ] Forgot password (cloud only)  
- [ ] Account switch: user A data not visible to user B  
- [ ] Logout clears voice/music sessions  
- [ ] Delete account / delete local data  
- [ ] Offline login session restore  
- [ ] Sync conflict: edit offline → reconnect  
- [ ] Consent-gated legacy migration (never silent copy)  

## 2. Journaling & mood — `EXPO_GO` / `EAS`

- [ ] Create, edit list, delete journal entries  
- [ ] Full history visible without Pro  
- [ ] Mood log + history + monthly summary  
- [ ] Daily check-in once per day  
- [ ] Keyboard dismiss / safe area / scroll  

## 3. Streaks, achievements, challenges — `EXPO_GO` / `EAS`

- [ ] Streak increments  
- [ ] Multi-year streak display  
- [ ] Streak reset flow  
- [ ] Achievements / challenges update  
- [ ] Reasons list  

## 4. Crisis / SOS (always free) — `EXPO_GO` / `EAS`

- [ ] SOS Mode, Crisis Lock, Emergency  
- [ ] AI crisis phrase → 988 copy, no paywall, no quota charge  
- [ ] Music pauses for safety  

## 5. AI Coach (text) — `STAGING` + `LIVE_API` (or mock)

- [ ] Send message; loading + error states  
- [ ] Offline / timeout → graceful message  
- [ ] Memory consent OFF → memories not sent  
- [ ] Memory consent ON → only sanitized notes  
- [ ] Personalities when flag ON  
- [ ] Quota card when allowance exhausted; free tools still reachable  
- [ ] Crisis never blocked by quota  

## 6. Daily recovery plans & insights — `EAS`

- [ ] Daily plan card on Home  
- [ ] AI rank only when `AI_DAILY_PLAN_ENABLED` + staging  
- [ ] Weekly / monthly progress insights  
- [ ] Recovery digest  

## 7. Music & affirmations — `EAS`

- [ ] Hub browse / play / pause / next  
- [ ] Mini player + Now Playing  
- [ ] Sleep timer / favorites account-scoped  
- [ ] Affirmations clearly labeled synthesized  
- [ ] Background playback / lock screen (`EAS` only)  
- [ ] Pro tracks gated only when `PREMIUM_ENABLED`  

## 8. Voice coaching — `EAS` + `LIVE_API` + mic

- [ ] Mic permission prompt only on start  
- [ ] Push-to-talk record → transcript → reply  
- [ ] Music ducks/pauses during voice  
- [ ] Deny mic → clear error, no crash  
- [ ] Interrupt / mute / end session  
- [ ] Crisis on transcript → safety, no coaching TTS  
- [ ] Personalities + voice preference  

## 9. Subscriptions — `EAS` + `SANDBOX`

- [ ] Paywall localized prices when offerings load  
- [ ] Monthly / annual purchase  
- [ ] Restore purchases  
- [ ] Manage subscription link  
- [ ] Cancel / expire / refund reflected via webhook/ASSN (staging)  
- [ ] Demo mode never unlocks Pro  
- [ ] Interrupted purchase → cancellation/error UI, not success  

## 10. Performance / reliability

- [ ] Cold start acceptable on older iPhone  
- [ ] Tab transitions smooth  
- [ ] No duplicate audio when switching Music ↔ Voice  
- [ ] Expired session / 401 → re-auth path  
- [ ] Dark mode contrast readable outdoors  

---

## What mocks do **not** prove

Do not mark these verified from CI alone:

- Real StoreKit charge / restore  
- Physical microphone + speaker path  
- Background audio / Control Center  
- Live ASSN delivery from Apple  
- Firestore latency under load  
- OpenAI latency / content quality  
- Network loss mid-purchase  

---

## Sign-off

| Role | Name | Date | Result |
|---|---|---|---|
| Engineering | | | |
| Product | | | |
| Safety review | | | |

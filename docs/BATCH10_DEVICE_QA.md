# Ghost Mode AI — Batch 10 consolidated physical iPhone QA

Use an **EAS staging** build (`EXPO_PUBLIC_APP_ENV=staging`).  
Do **not** use the live App Store binary. Do **not** mark items verified from mocks alone.

**Tags:** `EAS` native build · `STAGING` staging backend/Firebase · `SANDBOX` Apple sandbox · `LIVE_API` budgeted OpenAI · `LOCAL` on-device only

---

## Pre-flight

- [ ] Staging build installed (`EAS`)
- [ ] `EXPO_PUBLIC_APP_ENV=staging` confirmed
- [ ] Coach API is staging host (not production Railway)
- [ ] Firebase project matches staging allowlist
- [ ] Production feature flags OFF unless explicitly enabled for this QA pass
- [ ] Privacy/Terms show DRAFT banners
- [ ] Sandbox Apple ID signed in on device (`SANDBOX`)

---

## 1. Account creation, login, password recovery

- [ ] Sign up with email/password (`STAGING` when cloud auth on; else local)
- [ ] Login / logout / re-login
- [ ] Forgot password email flow (`STAGING` cloud only)
- [ ] Invalid password rejected; session not granted
- [ ] Keyboard + safe area on auth screens

## 2. Account switching and data isolation

- [ ] User A creates journal/mood/streak data
- [ ] Logout → User B login
- [ ] User B cannot see User A journals, moods, memories, favorites
- [ ] Switch back to A — A data intact
- [ ] Premium/entitlement state does not leak across accounts

## 3. Existing user data migration

- [ ] Legacy local account: consent prompt appears when migration enabled
- [ ] Declining migration does not copy foreign data
- [ ] Accepting migration (staging only) scopes data to account
- [ ] No silent cross-account copy when flags OFF

## 4. Cloud synchronization

- [ ] With sync ON: edit on device → appears after refresh/reconnect (`STAGING`)
- [ ] Offline edit → reconnect resolves without crash
- [ ] Conflict path: last-write or documented merge behavior
- [ ] Sync OFF: no unexpected cloud writes

## 5. AI Coach and consent-based memory

- [ ] Send coach message; loading + offline error handling (`LIVE_API` or mock)
- [ ] Memory sharing OFF → memories not sent
- [ ] Memory sharing ON → only sanitized notes included
- [ ] Clear chat keeps memories; delete memories works
- [ ] Quota exhausted → supportive limit UI; free tools reachable
- [ ] Crisis phrase → 988 copy; no paywall; no quota charge

## 6. All five coaching personalities

- [ ] Personality picker visible when flag ON
- [ ] Each of five personalities selectable and persists
- [ ] Reply tone changes appropriately (spot-check)
- [ ] Personality independent of memory consent

## 7. Personalized daily recovery plans

- [ ] Daily plan card on Home
- [ ] Local catalog/rules always work
- [ ] AI rank only when `AI_DAILY_PLAN_ENABLED` + staging (`LIVE_API`)
- [ ] Failure falls back to local plan (no blank UI)

## 8. Mood tracking and weekly reports

- [ ] Log mood + intensity/trigger/note
- [ ] History fully visible without Pro
- [ ] Weekly / monthly summary readable
- [ ] Daily check-in once per day

## 9. Achievements and long-term streaks

- [ ] Streak increments / multi-year display
- [ ] Streak reset flow
- [ ] Achievements / challenges update
- [ ] Reasons list

## 10. Music, background audio, affirmations

- [ ] Hub browse / play / pause / next (`EAS`)
- [ ] Mini player + Now Playing
- [ ] Sleep timer / favorites account-scoped
- [ ] Affirmations labeled as synthesized speech
- [ ] Background / lock-screen controls (`EAS`)
- [ ] Pro tracks gated only when premium flag ON

## 11. Voice coaching and microphone

- [ ] Mic permission only on session start (`EAS`)
- [ ] Deny mic → clear error, no crash
- [ ] Push-to-talk → transcript → reply (`LIVE_API`)
- [ ] Music ducks/pauses during voice
- [ ] Interrupt / mute / end session
- [ ] Crisis on transcript → safety, no coaching TTS

## 12. Free and Pro usage limits

- [ ] Free: 10 / 5h countdown accurate (server time)
- [ ] Pro sandbox: 40 / 5h applies when entitled
- [ ] Account daily spend ceiling blocks excess AI
- [ ] Voice STT/TTS budgets when enforcement ON
- [ ] Journal/mood/crisis still available when AI blocked

## 13. Sandbox purchases and restoration

- [ ] Paywall shows monthly $4.99 / annual $39.99 (or localized)
- [ ] Sandbox purchase monthly (`SANDBOX` + `EAS`)
- [ ] Sandbox purchase annual
- [ ] Restore purchases
- [ ] Cancel / manage subscription (Apple settings)
- [ ] Demo mode never unlocks Pro
- [ ] Interrupted purchase → cancel/error, not success

## 14. Account deletion and privacy controls

- [ ] Delete local data / delete account clears on-device recovery data
- [ ] Logout does not wipe by itself (documented)
- [ ] Privacy toggles: memory + recovery context
- [ ] Legal DRAFT screens open from Settings

## 15. Crisis resources and safety

- [ ] SOS Mode, Crisis Lock, Emergency reachable without Pro
- [ ] AI crisis path never paywalled
- [ ] Music pauses for safety flows

---

## Sign-off

| Role | Name | Date | Pass/Fail |
|---|---|---|---|
| Engineering | | | |
| Product | | | |
| Safety | | | |

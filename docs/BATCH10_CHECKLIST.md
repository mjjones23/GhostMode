# Ghost Mode AI v2.0 — Batch 10 checklist

**Branch:** `cursor/v2.0-batch10-release`  
**Base:** Batch 9 `13e47d72`  

Provisional staging limits (not production approval): Free **10/5h** · Pro **40/5h** · $4.99 / $39.99.  
See `docs/BATCH10_STAGING_ENV.md`.

---

## A. Staging foundation

- [x] Designate Firebase staging/dev project: **`ghost-mode-ai-dev`** (approved exclusive)
- [x] Email/Password Auth enabled (verified via CLI; 0 users)
- [x] Deploy Firestore rules to `ghost-mode-ai-dev` (done from `9307319`)
- [x] Download Admin service account JSON (local only — never git / never via Cursor)
- [x] Create empty Railway env **`ghostmode-staging`** (`c772ebbb-b10f-4a71-9d22-7acb565789ab`)
- [x] Billing approved for staging service (~$3–12/mo)
- [x] Add staging backend service `ghostmode-backend-staging` (`bf71e992-e5bb-45c2-89fb-61e16b267b25`)
- [x] Set staging Railway vars (ceilings 100/1000; Free 10 / Pro 40; `OPENAI_API_KEY` unset)
- [x] Connect Git `mjjones23/GhostMode` @ `cursor/v2.0-batch10-release` (branch pinned; auto-deploy blocked)
- [x] Deploy staging + HTTPS domain (Online @ Batch 10 commit)
- [x] Full `FIREBASE_SERVICE_ACCOUNT_JSON` for `ghost-mode-ai-dev` applied
- [x] Fix `firebase-admin@14` modular init + Node 22 image (`26213da`) — `firebaseAdminReady: true`
- [x] Validate health / fail-closed auth / invalid+malformed tokens / Auth verify path / Firestore read
- [x] Authenticated E2E with staging Firebase test users (Free 10, Pro 40 sample, opaque global ceiling, ledger)
- [ ] Create budgeted OpenAI **staging** key (hard monthly cap + alerts) — mock mode intentional for now
- [x] Confirm production Railway online/unchanged (staging env isolated; prod health still openai)

## B. EAS staging build (after A)

- [x] Prepare `eas.json` staging profile (staging API, Firebase project, demo purchases, separate iOS identity)
- [x] EAS preview env vars for `EXPO_PUBLIC_FIREBASE_*` web client config (`ghost-mode-ai-dev` only)
- [ ] Register Apple bundle id `com.mjjones.ghostmode.staging` (required before first EAS iOS build)
- [ ] `eas build --platform ios --profile staging` (**approval required** — not started)
- [ ] Verify on-device `EXPO_PUBLIC_APP_ENV=staging` and production host blocked
- [ ] Install on physical iPhone (not live App Store binary)

## C. Subscriptions (sandbox)

- [ ] App Store Connect products `ghost_monthly` / `ghost_yearly`
- [ ] RevenueCat sandbox + `premium` entitlement
- [ ] Webhook → staging `/entitlements/revenuecat-webhook`
- [ ] ASSN V2 → staging `/entitlements/app-store-notifications`
- [ ] Sandbox purchase / restore / cancel / refund
- [ ] Demo purchases never unlock Pro

## D. Feature flag order (staging only)

- [ ] Cloud auth → sync → migration (consent)
- [ ] `PREMIUM_ENABLED` + sandbox purchases
- [ ] `AI_QUOTA_ENABLED` + spend ceilings review
- [ ] Music hub → voice → personalities
- [ ] `AI_DAILY_PLAN_ENABLED` optional
- [ ] `APPLE_ASSN_ENABLED=1` after sandbox ASSN success

## E. Device QA

- [ ] Complete `docs/BATCH10_DEVICE_QA.md`
- [ ] Crisis free path / account isolation / music↔voice

## F. Legal

- [ ] Counsel review drafts — do not publish from this branch alone

## G. Cost approval

- [ ] Approve or revise provisional Pro 40/5h + spend ceilings for production
- [ ] OpenAI + Railway spend alerts

## H. TestFlight → production

- [ ] Only after A–G sign-off

## Explicit non-goals until approved

- No merge to `main`  
- No production Railway/Firebase deploy  
- No production feature flags in live store binary  
- No EAS build / real purchases / paid API calls without approval  

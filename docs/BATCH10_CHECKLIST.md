# Ghost Mode AI v2.0 — Batch 10 checklist

**Branch:** `cursor/v2.0-batch10-release`  
**Base:** Batch 9 `13e47d72`  

Provisional staging limits (not production approval): Free **10/5h** · Pro **40/5h** · $4.99 / $39.99.  
See `docs/BATCH10_STAGING_ENV.md`.

---

## A. Staging foundation

- [x] Designate Firebase staging/dev project: **`ghost-mode-ai-dev`** (approved exclusive)
- [x] Email/Password Auth enabled (verified via CLI; 0 users)
- [ ] Deploy/verify Firestore rules to `ghost-mode-ai-dev` (rules updated in repo; deploy is manual)
- [ ] Download Admin service account JSON (Railway staging secret only — never git)
- [ ] Provision Railway env **`ghostmode-staging`** (see `docs/BATCH10_STAGING_PROVISIONING.md` — approval required)
- [ ] Set Railway env from `docs/BATCH9_RELEASE_SETUP.md` + `docs/BATCH10_STAGING_ENV.md`
- [ ] Set `AI_PRO_MESSAGE_LIMIT=40` and staging spend ceilings (`AI_GLOBAL_DAILY_CEILING=100`, `AI_GLOBAL_MONTHLY_CEILING=1000`; leave `OPENAI_API_KEY` unset until paid API approved)
- [ ] `USAGE_STORE=firestore` + `REQUIRE_FIREBASE_IDENTITY=1`
- [ ] Create budgeted OpenAI **staging** key (hard monthly cap + alerts)
- [ ] Confirm production Railway/Firebase untouched

## B. EAS staging build (after A)

- [ ] EAS secret `EXPO_PUBLIC_COACH_API_URL` = staging HTTPS only
- [ ] EAS secrets `EXPO_PUBLIC_FIREBASE_*` + `EXPO_PUBLIC_STAGING_FIREBASE_PROJECT_ID`
- [ ] `eas build --platform ios --profile staging` (**approval required**)
- [ ] Verify `EXPO_PUBLIC_APP_ENV=staging` and production host blocked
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

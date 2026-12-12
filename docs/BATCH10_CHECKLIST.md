# Ghost Mode AI v2.0 — Batch 10 checklist (do not start until Batch 9 is approved)

Batch 10 is **not started**. Use this checklist when release activation begins.

## A. Staging foundation

- [ ] Provision staging Railway service (separate from production)
- [ ] Provision staging Firebase project + Auth + Firestore rules
- [ ] Set `EXPO_PUBLIC_STAGING_FIREBASE_PROJECT_ID` to that project only
- [ ] Create budgeted OpenAI staging key (hard monthly cap + alerts)
- [ ] Configure Railway staging env vars from `docs/BATCH9_RELEASE_SETUP.md`
- [ ] Confirm `USAGE_STORE=firestore` + `REQUIRE_FIREBASE_IDENTITY=1`
- [ ] Confirm production Railway/Firebase untouched

## B. EAS staging build

- [ ] Set EAS secrets: `EXPO_PUBLIC_COACH_API_URL` (staging HTTPS only)
- [ ] Set EAS secrets for staging Firebase `EXPO_PUBLIC_FIREBASE_*`
- [ ] Build: `eas build --platform ios --profile staging`
- [ ] Verify build `EXPO_PUBLIC_APP_ENV=staging`
- [ ] Verify staging build **cannot** call production Railway host
- [ ] Install on physical iPhone (not live App Store binary)

## C. Subscriptions (sandbox)

- [ ] App Store Connect products `ghost_monthly` / `ghost_yearly`
- [ ] RevenueCat sandbox app + `premium` entitlement mapping
- [ ] Webhook → staging `/entitlements/revenuecat-webhook`
- [ ] ASSN V2 → staging `/entitlements/app-store-notifications` (crypto verify)
- [ ] Sandbox purchase / restore / cancel / refund paths
- [ ] Confirm demo purchases never unlock Pro

## D. Feature flag order (staging only)

- [ ] Cloud auth → sync → migration (consent)
- [ ] `PREMIUM_ENABLED` + sandbox purchases
- [ ] `AI_QUOTA_ENABLED` + spend ceilings metering review
- [ ] Music hub → voice coaching → personalities
- [ ] `AI_DAILY_PLAN_ENABLED` optional
- [ ] `APPLE_ASSN_ENABLED=1` after sandbox notification success

## E. Device QA sign-off

- [ ] Complete `docs/BATCH9_DEVICE_QA.md`
- [ ] Crisis free path verified
- [ ] Account isolation verified
- [ ] Music ↔ voice no conflict

## F. Legal

- [ ] Counsel review of Privacy Policy + Terms drafts
- [ ] Publish public URLs; update App Store Connect
- [ ] Replace in-app draft banners with approved copy

## G. Cost approval

- [ ] Approve or revise recommended Pro limits in `docs/BATCH9_COST_ANALYSIS.md`
- [ ] Set production `AI_*` / `VOICE_*` ceilings accordingly
- [ ] Confirm OpenAI org budget + Railway spend alerts

## H. TestFlight → production

- [ ] Internal TestFlight (staging or production-candidate)
- [ ] External TestFlight if required
- [ ] Production EAS profile only after sign-off
- [ ] App Store submission
- [ ] Rollback plan rehearsed (`docs/BATCH9_RELEASE_SETUP.md`)

## Explicit non-goals until approved

- Do not merge Batch 9 into `main` without release decision  
- Do not deploy to production Railway/Firebase from Batch 9 alone  
- Do not enable production feature flags in the live store binary  

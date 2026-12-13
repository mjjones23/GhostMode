# Batch 10 — Release readiness audit

**Branch:** `cursor/v2.0-batch10-release`  
**Base commit:** `13e47d72` (Batch 9 complete)  
**Date:** 2026-12-12  

## 1. Git / ancestry

| Check | Result |
|---|---|
| Working tree at branch creation | Clean at `13e47d72` |
| Parent | Batch 9 integration + spending safeguards |
| Remote | Push only this branch when approved — never `main` |
| Secrets in git | `.env` / `backend/.env` **gitignored**; not tracked |

**Local note:** Machine may contain gitignored `.env` files with real keys. Do not commit them. Rotate any key that was ever pasted into chat or committed historically.

## 2. Expo / native compatibility

| Item | Status |
|---|---|
| Expo SDK | **58** |
| React Native | **0.88.1** |
| Node engines | `>=22.13.0` |
| `react-native-purchases` | 11.1.1 autolinked CocoaPods (SDK 12 needs SPM / unpublished `PurchasesHybridCommon`) |
| `expo-audio` background playback | Configured; needs EAS build |
| Firebase JS | 12.19.0 |
| Backend Apple library | `@apple/app-store-server-library` |
| Backend Admin | `firebase-admin` |

## 3. Staging vs production isolation

| Profile | API URL | APP_ENV | Demo purchases |
|---|---|---|---|
| `staging` | EAS secret only (not production host) | `staging` | `true` |
| `preview` | production Railway (legacy) | unspecified | — |
| `production` | production Railway | unspecified | — |

Staging builds block `ghostmode-backend-production` hosts in `config/stagingGuard.js`.

## 4. Feature flags (production defaults)

All remain **OFF**: `PREMIUM_ENABLED`, `AI_QUOTA_ENABLED`, cloud auth/sync/migration, music hub, voice coaching, personalities, AI daily plan.

## 5. Missing external services (manual)

| Service | Code ready | External missing |
|---|---|---|
| Firebase Auth + Firestore staging | Yes | Use approved `ghost-mode-ai-dev` + web config + Admin JSON (not committed) |
| Railway staging | Yes (`backend/`) | Isolated env `ghostmode-staging` + env vars (not yet provisioned) |
| OpenAI staging | Yes | Budgeted key on Railway only |
| RevenueCat | Yes | Products, offerings, public SDK key, webhook secret |
| Apple IAP + ASSN V2 | Yes | Products, agreements, ASSN URL, App Apple ID |
| EAS staging build | Profile ready | Secrets + build approval |
| Legal | Drafts in-app | Counsel publish |

## 6. What Cursor can automate vs what you must do

| Automatable in-repo | Requires your credentials / console |
|---|---|
| Docs, env templates, tests, flag defaults | Create Firebase / Railway / OpenAI / RC / ASC resources |
| Staging isolation code | Paste secrets into Railway / EAS (never into git) |
| Device QA checklist text | Physical iPhone + sandbox Apple ID |
| Cost math documentation | Approve production ceilings |

## 7. First stop (requires your approval)

**Create or designate a Firebase staging project** before Railway Admin wiring or EAS Firebase secrets.  
Exact click path is in the Batch 10 stop message / `docs/BATCH10_CHECKLIST.md` §A.

# Ghost Mode AI v2.0 — Batch 9 consolidated release setup

**Protect the live App Store version.** Do not merge this branch into `main`, deploy Railway/Firebase production, activate paid APIs, create store builds, or flip production feature flags until Batch 9 review is approved and a deliberate release plan is executed.

This guide consolidates Firebase, Railway, OpenAI, RevenueCat, Apple, EAS, flags, and rollback.  
Never paste secret values into git, chat logs, or the mobile client.

Related: [BATCH8_APP_STORE_SETUP.md](./BATCH8_APP_STORE_SETUP.md), [BATCH9_DEVICE_QA.md](./BATCH9_DEVICE_QA.md), [BATCH9_COST_ANALYSIS.md](./BATCH9_COST_ANALYSIS.md).

---

## 1. Isolated staging plan (do not modify production)

| Layer | Production (live) | Staging (v2.0 QA) |
|---|---|---|
| Git | `main` / live TestFlight store track | `cursor/v2.0-batch9-integration` |
| Railway | Existing production service | New Railway **service** or env group `ghostmode-staging` |
| Firebase | Live App Store build must not use staging Admin/web config | Exclusive staging/dev project `ghost-mode-ai-dev` (approved for v2.0 staging only) |
| OpenAI | Production key (if any) | Separate key with hard monthly budget |
| RevenueCat | Production app / offerings | Sandbox + separate RC project or sandbox apps |
| EAS | `production` profile | `staging` / `development` profiles only |
| Feature flags | All OFF in shipped binary | Dev overrides / staging env only |

**Rules**

1. Staging Railway URL must **not** replace `eas.json` production `EXPO_PUBLIC_COACH_API_URL` until go-live.
2. Staging Firebase service accounts stay out of the repo (Railway/Firebase secrets only).
3. Sandbox Apple purchases never share production ASSN secrets carelessly — use sandbox notifications first.
4. Existing App Store users keep the last store binary; do not force-enable Pro/quota/cloud via remote config that ships in store without review.

---

## 2. Firebase services and permissions

**Required for cloud auth / sync / ID-token billable enforcement**

| Service | Purpose |
|---|---|
| Authentication (Email/Password) | Account identity |
| Cloud Firestore | Account-scoped sync + Admin usage ledger collections |
| App Check (recommended before public launch) | Abuse reduction — see `architecture/appCheckExpo.md` |

**Admin / server**

- Service account with Auth token verify + Firestore read/write for:
  - `ai_usage_ledger`
  - `ai_usage_idempotency`
  - `ai_usage_global`
  - `ai_usage_global_months`
  - existing account sync collections (per Batch 3–4 rules)

### Staging EAS isolation

Profile `staging` sets `EXPO_PUBLIC_APP_ENV=staging` and `EXPO_PUBLIC_USE_DEMO_PURCHASES=true`. It does **not** embed the production Railway URL.

Required EAS secrets for staging (never commit values):

- `EXPO_PUBLIC_COACH_API_URL` — staging HTTPS only
- `EXPO_PUBLIC_FIREBASE_*` — staging Firebase web config
- `EXPO_PUBLIC_STAGING_FIREBASE_PROJECT_ID` — must equal Firebase `projectId`

If the staging API URL is missing or contains `ghostmode-backend-production`, the app returns an empty coach API URL (fail closed). Production EAS profiles remain unchanged.

**Client**

- Only public Firebase web config in the app (`EXPO_PUBLIC_FIREBASE_*`).
- Never ship private keys.

**Flags (production defaults OFF)**

- `CLOUD_AUTH_ENABLED`
- `CLOUD_SYNC_ENABLED`
- `CLOUD_MIGRATION_ENABLED`

---

## 3. Railway environment variable names

Set on the **staging** service first. Values are secrets — store in Railway dashboard only.

```
# Core
NODE_ENV=production
PORT=3001

# OpenAI (staging key with budget)
OPENAI_API_KEY=

# Firebase Admin (JSON string or file path)
FIREBASE_SERVICE_ACCOUNT_JSON=
GOOGLE_APPLICATION_CREDENTIALS=

# Identity / quota
QUOTA_ENFORCEMENT=1
REQUIRE_FIREBASE_IDENTITY=1
AI_USAGE_LEDGER=1
USAGE_STORE=firestore
USAGE_ALLOW_FILE_LEDGER=0
AI_FREE_MESSAGE_LIMIT=10
AI_PRO_MESSAGE_LIMIT=40
AI_FREE_WINDOW_MS=18000000
AI_GLOBAL_DAILY_CEILING=100
AI_GLOBAL_MONTHLY_CEILING=1000
AI_ACCOUNT_DAILY_SPEND_UNITS=40
AI_ACCOUNT_MONTHLY_SPEND_UNITS=300
AI_MAX_CONTEXT_MESSAGES=12
AI_MAX_USER_MESSAGE_CHARS=4000
AI_MAX_RESPONSE_TOKENS=500
AI_MAX_REQUESTS_PER_MINUTE=20
AI_STALE_RESERVATION_MS=300000
AI_SPEND_FAIL_CLOSED=1

# Voice
VOICE_AUTH_SECRET=
VOICE_USAGE_ENFORCEMENT=0
VOICE_MAX_STT_PER_DAY=30
VOICE_MAX_TTS_PER_DAY=30
VOICE_MAX_AUDIO_BYTES=2097152
VOICE_MAX_AUDIO_DURATION_MS=60000
VOICE_FREE_STT_PER_DAY=0

# Subscriptions
REVENUECAT_WEBHOOK_SECRET=
APPLE_ASSN_ENABLED=0
APPLE_BUNDLE_ID=com.mjjones.ghostmode
APPLE_APP_APPLE_ID=
APPLE_ASSN_ONLINE_CHECKS=1
APPLE_ROOT_CA_DIR=./certs

# Optional single-node only (never multi-instance prod)
QUOTA_DATA_DIR=
USAGE_DATA_DIR=
ENTITLEMENT_DATA_DIR=
```

Health check: `GET /health`.

---

## 4. Secure OpenAI configuration and spending safeguards

1. Use a **dedicated staging project/key** with a hard org budget and email alerts.
2. Prefer server-only keys (`OPENAI_API_KEY` on Railway) — never `EXPO_PUBLIC_*`.
3. Keep `AI_GLOBAL_DAILY_CEILING` enabled; fail closed to free tools on ceiling.
4. Do not enable voice STT/TTS enforcement until metering is validated.
5. Crisis replies are local/non-billable — do not route crisis through paid completion.

See [BATCH9_COST_ANALYSIS.md](./BATCH9_COST_ANALYSIS.md).

---

## 5. RevenueCat

| Item | Value |
|---|---|
| Entitlement | `premium` |
| Products | `ghost_monthly`, `ghost_yearly` |
| Offering | Default offering with Monthly + Annual packages |
| App public keys | `EXPO_PUBLIC_REVENUECAT_IOS_API_KEY`, `EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY` |
| Webhook | `POST /entitlements/revenuecat-webhook` + `REVENUECAT_WEBHOOK_SECRET` |
| App user id | Firebase UID via `Purchases.logIn` (reject anonymous activation server-side) |

`USE_DEMO_PURCHASES` defaults true; demo cannot unlock Pro. Set `EXPO_PUBLIC_USE_DEMO_PURCHASES=false` only on native staging builds with real keys.

---

## 6. Apple subscriptions and notifications

| Product ID | Type | Proposed price |
|---|---|---|
| `ghost_monthly` | Auto-renewable | $4.99 / month |
| `ghost_yearly` | Auto-renewable | $39.99 / year |

1. Paid Applications Agreement complete.
2. Subscription group **Ghost Mode Pro**.
3. ASSN V2 URL → staging Railway `/entitlements/app-store-notifications`.
4. Set `APPLE_APP_APPLE_ID` before Production environment verification.
5. Enable `APPLE_ASSN_ENABLED=1` only after a sandbox notification verifies crypto + entitlement mapping.
6. Bundle ID: `com.mjjones.ghostmode`.

---

## 7. EAS development and TestFlight

Profiles in `eas.json`:

| Profile | Use |
|---|---|
| `development` | Dev client, internal, flag overrides OK |
| `staging` | Internal distribution; set `EXPO_PUBLIC_COACH_API_URL` via EAS secrets at build time — **not** production Railway |
| `preview` | Internal; treat carefully — currently documents production URL historically |
| `production` | App Store — protect live users |

**Staging build (example — secrets via EAS secrets, not git):**

```bash
eas build --platform ios --profile staging
```

Required for StoreKit, mic background audio, RevenueCat native module:

- Native EAS / dev client (not Expo Go)
- Microphone permission string already in `app.config.js`
- `react-native-purchases` installed as an autolinked dependency (do **not** list it under Expo `plugins`)

---

## 8. Feature flag activation order (staging → production)

Activate only after the prior step passes device QA.

1. Cloud auth (staging Firebase) → login/logout/delete  
2. Cloud sync → conflict/offline queue  
3. Cloud migration (consent-gated only)  
4. `PREMIUM_ENABLED` + RevenueCat sandbox purchases  
5. `AI_QUOTA_ENABLED` + Firebase identity on billable routes  
6. `MUSIC_HUB_ENABLED`  
7. `VOICE_COACHING_ENABLED` → then `COACH_PERSONALITIES_ENABLED`  
8. `AI_DAILY_PLAN_ENABLED`  
9. `VOICE_USAGE_ENFORCEMENT` / `APPLE_ASSN_ENABLED` last  

Never enable production flags in the App Store binary until legal, cost, and ASSN are signed off.

---

## 9. Rollback procedures

| Failure | Rollback |
|---|---|
| Bad Railway deploy | Redeploy previous Railway release; keep App Store binary unchanged |
| Quota/Firestore outage | `QUOTA_ENFORCEMENT=0` temporarily **or** keep fail-closed and rely on free tools — prefer fail-closed + communicate |
| Bad ASSN/webhook entitlements | `APPLE_ASSN_ENABLED=0`; revoke bad grants manually in entitlement store |
| Client flag mistake in TestFlight | Ship new build with flags OFF; do not hot-patch secrets into client |
| Cost spike | Lower `AI_PRO_MESSAGE_LIMIT` / `AI_GLOBAL_DAILY_CEILING`; rotate OpenAI key |
| Store regression | Do **not** rush a store edit — keep live binary; fix on branch + TestFlight |

---

## 10. Implemented vs still needing live / device verification

| Area | Code complete | Needs live / device |
|---|---|---|
| Navigation / feature wiring | Yes | Device smoke |
| Journal/mood history always readable | Yes | Device |
| ASSN crypto verify | Yes | Sandbox notification |
| Firestore usage ledger | Yes | Staging Firebase |
| StoreKit purchases | Wired | Physical iPhone + sandbox |
| Voice STT/TTS | Wired | Live keys + mic + EAS |
| Music background | Wired | EAS native build |
| Legal Privacy/Terms | Placeholder copy | Counsel review |

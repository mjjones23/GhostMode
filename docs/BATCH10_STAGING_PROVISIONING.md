# Batch 10 — Staging provisioning (commands ready; run only after approval)

**Status:** Validated in repo. **Stop before** creating Railway resources until explicit approval.  
Approved Firebase project (exclusive): **`ghost-mode-ai-dev`**.

Production Railway must not be modified. Do not `--duplicate production`.

## Conservative staging AI budget (code + docs defaults)

| Ceiling | Units | ≈ USD @ $0.02 |
|---|---|---|
| Global daily | **100** | **$2/day** |
| Global monthly | **1 000** | **$20/month** |
| Account daily / monthly | 40 / 300 | $0.80 / $6 |
| Free / Pro windows | 10 / 40 per 5h | — |
| Prices | $4.99 / $39.99 | provisional |

**Paid OpenAI:** leave `OPENAI_API_KEY` unset on staging until approved. Ceilings alone do not spend money without a key.

## 1. Exact Railway commands (after approval)

From repo root with Railway CLI logged in and project linked:

```bash
# 1) Create empty staging environment (preferred — does not copy prod secrets)
npx @railway/cli@5.81.1 environment new ghostmode-staging --json

# 2) Link shell to the new environment
npx @railway/cli@5.81.1 environment link ghostmode-staging

# 3) Add a backend service from ./backend (choose empty/GitHub root per CLI prompts)
#    Prefer configuring Root Directory = backend in the Railway dashboard for this service.
npx @railway/cli@5.81.1 add

# 4) Set staging-only variables (no production Firebase / no prod ASSN unless reviewed)
#    Replace SERVICE_NAME with the linked service name.
npx @railway/cli@5.81.1 variable set PORT=3001 --service SERVICE_NAME --skip-deploys
npx @railway/cli@5.81.1 variable set QUOTA_ENFORCEMENT=1 --service SERVICE_NAME --skip-deploys
npx @railway/cli@5.81.1 variable set AI_FREE_MESSAGE_LIMIT=10 --service SERVICE_NAME --skip-deploys
npx @railway/cli@5.81.1 variable set AI_PRO_MESSAGE_LIMIT=40 --service SERVICE_NAME --skip-deploys
npx @railway/cli@5.81.1 variable set AI_FREE_WINDOW_MS=18000000 --service SERVICE_NAME --skip-deploys
npx @railway/cli@5.81.1 variable set AI_ACCOUNT_DAILY_SPEND_UNITS=40 --service SERVICE_NAME --skip-deploys
npx @railway/cli@5.81.1 variable set AI_ACCOUNT_MONTHLY_SPEND_UNITS=300 --service SERVICE_NAME --skip-deploys
npx @railway/cli@5.81.1 variable set AI_GLOBAL_DAILY_CEILING=100 --service SERVICE_NAME --skip-deploys
npx @railway/cli@5.81.1 variable set AI_GLOBAL_MONTHLY_CEILING=1000 --service SERVICE_NAME --skip-deploys
npx @railway/cli@5.81.1 variable set VOICE_MAX_STT_PER_DAY=30 --service SERVICE_NAME --skip-deploys
npx @railway/cli@5.81.1 variable set VOICE_MAX_TTS_PER_DAY=30 --service SERVICE_NAME --skip-deploys
npx @railway/cli@5.81.1 variable set REQUIRE_FIREBASE_IDENTITY=1 --service SERVICE_NAME --skip-deploys
npx @railway/cli@5.81.1 variable set USAGE_STORE=firestore --service SERVICE_NAME --skip-deploys

# 5) Firebase Admin JSON — paste one-line JSON via stdin (never echo to shell history if avoidable)
#    Get JSON from Firebase Console first (section 2). Do not commit the file.
# type service-account.json | npx @railway/cli@5.81.1 variable set FIREBASE_SERVICE_ACCOUNT_JSON --stdin --service SERVICE_NAME --skip-deploys

# 6) Generate a public HTTPS domain for the staging service (dashboard or):
# npx @railway/cli@5.81.1 domain

# 7) Deploy ONLY after vars reviewed (this starts billable compute):
# npx @railway/cli@5.81.1 up
```

**Avoid:** `railway environment new ghostmode-staging --duplicate production`  
**Avoid:** setting `OPENAI_API_KEY` until paid API access is approved.  
**Avoid:** any `variable set` / deploy against the `production` environment.

## 2. Firebase service account (manual console + CLI deploy)

### A. Create Admin key (console — cannot fully automate safely)

1. Open [Firebase Console](https://console.firebase.google.com/) → project **`ghost-mode-ai-dev`**.  
2. **Project settings** (gear) → **Service accounts**.  
3. Confirm **Firebase Admin SDK** → **Generate new private key** → download JSON.  
4. Store offline only. Never commit. Prefer deleting the local file after Railway ingest.  
5. Confirm the JSON `project_id` field equals **`ghost-mode-ai-dev`** before uploading.

### B. Deploy Firestore rules (CLI — after approval)

```bash
npx firebase-tools@15.39.0 deploy --only firestore:rules --project ghost-mode-ai-dev
```

### C. Auth

Email/Password is already enabled. Do not enable production identity providers on this project without review. Do not import production users.

## 3. EAS staging secrets (after staging URL exists)

```bash
# Example shapes only — values must be staging HTTPS + ghost-mode-ai-dev web config
npx eas-cli env:create --environment staging --name EXPO_PUBLIC_APP_ENV --value staging --visibility plaintext
npx eas-cli env:create --environment staging --name EXPO_PUBLIC_USE_DEMO_PURCHASES --value true --visibility plaintext
npx eas-cli env:create --environment staging --name EXPO_PUBLIC_STAGING_FIREBASE_PROJECT_ID --value ghost-mode-ai-dev --visibility plaintext
# Then create EXPO_PUBLIC_COACH_API_URL + EXPO_PUBLIC_FIREBASE_* from console or eas env:create
```

Do **not** run `eas build` until separately approved.

## 4. Estimated infra cost when staging finally runs

| Item | Estimate |
|---|---|
| Extra Railway staging service | ~$3–12/mo typical |
| Firebase Spark | $0 within free quotas |
| OpenAI | $0 while key unset; else capped ~$2/day / $20/month by global ceilings |

## 5. Explicit non-actions until further approval

- No Railway `environment new` / deploy in this commit pass  
- No production Railway edits  
- No merge to `main`  
- No EAS build  
- No purchase activation / production feature flags  

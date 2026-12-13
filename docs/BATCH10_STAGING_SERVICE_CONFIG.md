# Batch 10 — Staging backend service configuration

**Commit baseline:** `9307319` (+ docs commits on this branch)  
**Railway project:** `ghostmode-backend` (`c29c9aa0-f200-4220-b99e-d00d8aceceac`)  
**Staging environment:** `ghostmode-staging` (`c772ebbb-b10f-4a71-9d22-7acb565789ab`)  
**Staging service:** `ghostmode-backend-staging` (`bf71e992-e5bb-45c2-89fb-61e16b267b25`) — **Online**  
**Staging URL:** `https://ghostmode-backend-staging-ghostmode-staging.up.railway.app`  
**Production environment:** unchanged (`41a15f93-1899-4f2d-aad4-b441a82226f5`) — do not modify

## Service status (deployed)

| Setting | Value |
|---|---|
| Service name | `ghostmode-backend-staging` (separate from production `ghostmode-backend`) |
| Environment | `ghostmode-staging` only |
| Git source | `mjjones23/GhostMode` @ `cursor/v2.0-batch10-release` |
| Root directory | `/backend` ✅ |
| Builder | `DOCKERFILE` ✅ |
| Dockerfile | `Dockerfile` ✅ |
| Start | `npm start` ✅ |
| Healthcheck | `/health` ✅ |
| Auto-deploy | **Blocked** (`watchPatterns: /.railway-manual-deploy-only`) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | **Missing in CLI/config** — must be re-added on this service |
| `OPENAI_API_KEY` | **Unset** |
| Global AI ceilings | **100** daily / **1 000** monthly (~$2/day · $20/month) |
| Free / Pro windows | **10** / **40** messages per **5 hours** |
| Pricing (provisional) | **$4.99** / **$39.99** |

Estimated running cost: **~$3–12/mo** (approved).

## Staging variables (non-secret)

```text
PORT=3001
QUOTA_ENFORCEMENT=1
AI_FREE_MESSAGE_LIMIT=10
AI_PRO_MESSAGE_LIMIT=40
AI_FREE_WINDOW_MS=18000000
AI_ACCOUNT_DAILY_SPEND_UNITS=40
AI_ACCOUNT_MONTHLY_SPEND_UNITS=300
AI_GLOBAL_DAILY_CEILING=100
AI_GLOBAL_MONTHLY_CEILING=1000
VOICE_MAX_STT_PER_DAY=30
VOICE_MAX_TTS_PER_DAY=30
REQUIRE_FIREBASE_IDENTITY=1
USAGE_STORE=firestore
```

## Secure Firebase Admin JSON (manual — Cursor must not touch the file)

### Exact Railway dashboard location

1. Open [Railway Dashboard](https://railway.com/dashboard)  
2. Workspace → project **`ghostmode-backend`**  
3. Environment switcher (top) → **`ghostmode-staging`**  
4. Click service **`ghostmode-backend-staging`**  
5. Tab **Variables**  
6. **+ New Variable** (or Raw Editor)  
7. Name: `FIREBASE_SERVICE_ACCOUNT_JSON`  
8. Value: paste the **entire** Admin JSON as **one line**  
9. Save → confirm secret/sealed if offered  
10. Delete the downloaded JSON from disk when done  

Before paste: confirm the file’s `"project_id"` is exactly `ghost-mode-ai-dev`.

### Optional local terminal (outside Cursor)

```powershell
Get-Content -Raw "PATH\TO\adminsdk.json" |
  npx --yes @railway/cli@5.81.1 variable set FIREBASE_SERVICE_ACCOUNT_JSON --stdin --service ghostmode-backend-staging -e ghostmode-staging --skip-deploys
```

## After Firebase JSON is set (next approval)

1. Connect Git source (`mjjones23/GhostMode`, branch `cursor/v2.0-batch10-release`) **or** deploy via `railway up` from `backend/`  
2. Attach a public HTTPS domain on staging only  
3. Point EAS staging `EXPO_PUBLIC_COACH_API_URL` at that URL  

## Feature flags

App production defaults stay **OFF** (`PREMIUM_ENABLED`, `AI_QUOTA_ENABLED`, `CLOUD_*`, music/voice/personalities).

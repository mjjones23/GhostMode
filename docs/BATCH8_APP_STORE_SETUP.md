# Ghost Mode Pro — App Store Connect, RevenueCat, Firebase & Railway (Batch 8)

Do **not** create products, enable production flags, or initiate purchases from this branch alone.

## Implemented vs still requiring live / device testing

| Area | Implemented in code | Still requires manual / live testing |
|---|---|---|
| Entitlement map Free vs Pro | Yes | — |
| RevenueCat SDK wiring (`react-native-purchases`) | Yes | EAS/dev build + public SDK key |
| Demo purchases never unlock Pro | Yes (automated) | — |
| ASSN V2 crypto verify (`@apple/app-store-server-library`) | Yes | Live sandbox notification to Railway |
| RevenueCat webhook auth + reconcile | Yes | Live webhook from RC dashboard |
| Firebase ID token fail-closed for billable | Yes | Service account on Railway |
| Firestore transactional usage ledger | Yes | Firebase project + indexes/rules as needed |
| File ledger (dev / single-instance only) | Yes | Not safe for multi-instance prod |
| Paywall UI + AI limit UX | Yes | Physical iPhone StoreKit purchase |
| Crisis non-billable path | Yes (automated) | Manual crisis copy review |
| Production feature flags | Default OFF | Explicit launch checklist |

## Proposed App Store Connect products

| Product ID | Type | Proposed price |
|---|---|---|
| `ghost_monthly` | Auto-renewable subscription | $4.99 / month |
| `ghost_yearly` | Auto-renewable subscription | $39.99 / year |

Subscription group: **Ghost Mode Pro**. Localized StoreKit prices replace proposed labels when offerings load.

### App Store Connect checklist

1. Paid Applications Agreement + banking + tax complete
2. Create subscription group and both products
3. App Privacy nutrition labels + subscription disclosure in listing
4. Sandbox testers for TestFlight / StoreKit
5. Note numeric **App Apple ID** (required for Production ASSN verification) → `APPLE_APP_APPLE_ID`
6. Configure App Store Server Notifications V2 URL:  
   `https://<railway-host>/entitlements/app-store-notifications`
7. Do **not** paste private Apple signing keys into the mobile app

## RevenueCat

1. Project linked to bundle ID `com.mjjones.ghostmode`
2. Products `ghost_monthly` / `ghost_yearly` → entitlement id `premium`
3. Public SDK keys only in the app:

```
EXPO_PUBLIC_REVENUECAT_IOS_API_KEY=appl_xxx
EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY=goog_xxx
```

4. Webhook → `https://<railway-host>/entitlements/revenuecat-webhook`  
   Authorization Bearer = `REVENUECAT_WEBHOOK_SECRET`
5. Prefer identifying purchases with Firebase UID (`Purchases.logIn`) so `app_user_id` is not `$RCAnonymousID`

## Firebase / Railway

```
FIREBASE_SERVICE_ACCOUNT_JSON={...}   # required when quota/premium enforcement is on
GOOGLE_APPLICATION_CREDENTIALS=...    # alternative to JSON env
REQUIRE_FIREBASE_IDENTITY=1           # default when QUOTA_ENFORCEMENT=1
USAGE_STORE=firestore                 # production default when Admin configured
USAGE_ALLOW_FILE_LEDGER=0             # never rely on shared volume alone for multi-instance
AI_USAGE_LEDGER=1
QUOTA_ENFORCEMENT=1                   # ready; client flags stay OFF until launch
AI_FREE_MESSAGE_LIMIT=10
AI_PRO_MESSAGE_LIMIT=200
AI_FREE_WINDOW_MS=18000000
AI_GLOBAL_DAILY_CEILING=50000
AI_TOKEN_CEILING_PER_REQUEST=8000
VOICE_PRO_STT_PER_DAY=80
VOICE_PRO_TTS_PER_DAY=80
VOICE_USAGE_ENFORCEMENT=0
APPLE_ASSN_ENABLED=0                  # enable after sandbox verify
APPLE_BUNDLE_ID=com.mjjones.ghostmode
APPLE_APP_APPLE_ID=<numeric>
APPLE_ROOT_CA_DIR=./certs             # G2/G3 bundled under backend/certs
APPLE_ASSN_ONLINE_CHECKS=1
REVENUECAT_WEBHOOK_SECRET=...
VOICE_AUTH_SECRET=...
```

Firestore collections used by the ledger: `ai_usage_ledger`, `ai_usage_idempotency`, `ai_usage_global`.

## App feature flags (keep OFF until launch)

- `PREMIUM_ENABLED=false`
- `AI_QUOTA_ENABLED=false`
- `USE_DEMO_PURCHASES` default true (catalog only; cannot unlock Pro)
- Voice / music / cloud / AI daily plan flags remain OFF

## Estimated worst-case AI costs (no live API calls made)

Assumptions for planning only — validate with production metering before promising unlimited usage.

| Tier | Cap | Rough unit cost assumption | Worst-case / user / day |
|---|---|---|---|
| Free text | 10 msgs / 5h → ≤48 / day | ~$0.01–0.03 / reply | ~$0.50–1.50 |
| Pro text | 200 msgs / 5h → ceiling still hit global | ~$0.01–0.03 / reply | High — rely on `AI_GLOBAL_DAILY_CEILING` |
| Pro voice STT | 80 / day | ~$0.006 / min (approx) | Budget via `VOICE_PRO_STT_PER_DAY` |
| Pro voice TTS | 80 / day | ~$0.015 / 1k chars (approx) | Budget via `VOICE_PRO_TTS_PER_DAY` |
| Global ceiling | 50 000 reserves / UTC day | — | Hard stop → 503, free tools remain |

Pro is **not** unlimited. Tune `AI_PRO_MESSAGE_LIMIT` and voice budgets after observing real OpenAI spend.

## Endpoints

- `GET /entitlements` — server entitlement + quota metadata
- `POST /entitlements/sync` — verified client claim (**does not** activate Pro)
- `POST /entitlements/app-store-notifications` — ASSN V2 (crypto verified)
- `POST /entitlements/revenuecat-webhook` — RevenueCat (secret required)
- `GET /quota` — remaining messages + server time
- Billable: `/chat`, `/voice/*`, `/daily-plan/rank` (when `enforceQuota: true`)

## Crisis / always-free

Crisis detection returns non-billable safety copy (988) and releases any reservation. Journals, mood, streaks, achievements, privacy controls, and account deletion stay available without a subscription.

## Testing notes

- Automated tests mock Apple verification + OpenAI (no paid calls, no real purchases).
- Sandbox purchases require a physical device / TestFlight — Expo Go cannot complete StoreKit.
- Enable `APPLE_ASSN_ENABLED=1` only after a sandbox notification verifies end-to-end.

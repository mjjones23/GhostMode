# Batch 10 — Provisional staging limits & spend-unit economics

**Status:** Provisional staging configuration only.  
**Not** approved production commercial limits. Feature flags stay OFF until activation is approved.

## Product pricing (unchanged)

| Plan | Price |
|---|---|
| Free | $0 |
| Pro Monthly | $4.99 |
| Pro Annual | $39.99 |

## Message windows (provisional staging)

| Tier | Allowance |
|---|---|
| Free | **10** AI messages / rolling **5 hours** |
| Pro | **40** AI messages / rolling **5 hours** |

Server env:

```
AI_FREE_MESSAGE_LIMIT=10
AI_PRO_MESSAGE_LIMIT=40
AI_FREE_WINDOW_MS=18000000
```

## How spending units map to estimated API cost

| Concept | Definition |
|---|---|
| **1 spend unit** | Default cost of **one text coach reply** (`AI_COST_UNITS_CHAT=1`) |
| **Estimated USD / unit** | **$0.02** (planning assumption for gpt-4o-mini-class reply; not a live meter) |
| Voice turn | Default **2** units (`AI_COST_UNITS_VOICE_TURN`) ≈ STT+TTS+chat path |
| STT alone | **1** unit |
| TTS alone | **1** unit |
| Daily plan rank | **1** unit |

**Example:** 10 text replies ≈ 10 units ≈ **$0.20** estimated OpenAI spend (excluding Railway/Firebase).

Voice example: 10 voice turns ≈ 20 units ≈ **$0.40** estimated (if each turn bills as `voice_turn`).

These are **planning estimates**. Real OpenAI invoices vary with tokens, audio length, and model.

## Sustainable ceilings (staging defaults)

Assumptions:

- Annual Pro list $39.99 − ~15% Apple ≈ **$33.99/year** ≈ **$2.83/month** net  
- Infra buffer (Railway + Firebase) ≈ **$0.50–2.00 / user / month** at small scale  
- Remaining OpenAI budget for a paying annual user ≈ **~$1–2 / month** if aiming for margin → roughly **50–100 units/month** average  

Staging account ceilings (code defaults + recommended Railway env):

| Ceiling | Units | ≈ USD @ $0.02 |
|---|---|---|
| Account daily | **40** | $0.80 |
| Account monthly | **300** | $6.00 |
| Voice STT / day | **30** | — |
| Voice TTS / day | **30** | — |
| Global daily (fleet) | **100** | **$2** |
| Global monthly (fleet) | **1 000** | **$20** |

```
AI_ACCOUNT_DAILY_SPEND_UNITS=40
AI_ACCOUNT_MONTHLY_SPEND_UNITS=300
AI_GLOBAL_DAILY_CEILING=100
AI_GLOBAL_MONTHLY_CEILING=1000
VOICE_MAX_STT_PER_DAY=30
VOICE_MAX_TTS_PER_DAY=30
```

**Conservative fleet budget:** 100 × $0.02 = **$2/day**; 1 000 × $0.02 = **$20/month**.  
Keep `OPENAI_API_KEY` **unset** on staging until paid API access is explicitly approved.

**Worst-case Pro window alone:** 40 × (24/5) = **192** messages/day theoretical — the **account daily unit cap (40)** and **global daily 100** are the real cost brakes, not the rolling window alone.

## Security preserved

Transactional reserve/commit/release, idempotency, concurrency locks, Firestore multi-instance path, identity fail-closed, crisis non-billable, and free non-AI recovery features remain as in Batch 8–9.

## Production vs staging

Do **not** copy these staging ceilings to production Railway without a separate cost approval step (see `docs/BATCH10_CHECKLIST.md` §G).

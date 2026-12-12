# Ghost Mode AI — Batch 9 operating cost analysis (verified)

**Pricing (do not change without approval):** Free $0 · Pro Monthly **$4.99** · Pro Annual **$39.99**.

**Current product allowances (Batch 10 provisional staging defaults):** Free **10** messages / rolling **5** hours · Pro **40** / 5 hours (not unlimited; not approved production limits).

No paid API calls were made for this document. Figures are planning estimates.

---

## Verified arithmetic

| Item | Calculation | Result |
|---|---|---|
| Free max msgs / UTC day | 10 × (24 ÷ 5) | **48** |
| Pro max msgs / UTC day (current provisional) | 200 × (24 ÷ 5) | **960** |
| Annual list price | $39.99 | $39.99 |
| Apple commission (assume 15% Small Business) | 39.99 × 0.15 | **≈ $6.00** |
| Net annual revenue (approx) | 39.99 − 6.00 | **≈ $33.99** |
| Net monthly equivalent | 33.99 ÷ 12 | **≈ $2.83** |
| Text reply cost assumption | — | **$0.02** |
| Sustainable avg replies / day @ $0.02 | 2.83 ÷ 30 ÷ 0.02 | **≈ 4.7** |
| Sustainable replies / year @ $0.02 | 33.99 ÷ 0.02 | **≈ 1,700** |

Infrastructure (Railway + Firebase) is additional and not covered by the reply budget above — treat **~$0.50–2.00 / user / month** as a planning buffer depending on scale.

---

## Assumptions

| Item | Assumption |
|---|---|
| Text model blended cost | **$0.02** / coach reply |
| Voice STT | **~$0.01** / typical turn |
| Voice TTS | **~$0.02** / spoken reply |
| Global daily ceiling (units) | **50 000** (`AI_GLOBAL_DAILY_CEILING`) |
| Global monthly ceiling (units) | **800 000** (`AI_GLOBAL_MONTHLY_CEILING`) |
| Account daily / monthly units | **60** / **600** (defaults; configurable) |
| Voice STT/TTS per day | **80** / **80** when enforced |

---

## Server spending protections (implemented)

Configurable via env (not activated as commercial policy without approval):

- Per-account daily / monthly spend units  
- Global daily / monthly spend units  
- Separate voice STT / TTS daily budgets  
- Max context messages, user message chars, response tokens  
- Max audio bytes / duration + request frequency  
- Transactional reserve → commit/release with idempotency  
- Firestore transactions for multi-instance safety  
- Stale reservation cleanup; fail-closed when metering unavailable  
- Crisis / free non-AI tools remain outside billable spend  

---

## Recommended limits (awaiting approval — **not** auto-applied)

| Tier | Recommended | Rationale |
|---|---|---|
| Free text | **10 / 5 hours** (keep) | Matches soft-launch value; worst case ~48/day ≈ $0.96/day if abused — global ceilings contain fleet risk |
| Pro text | **40 / 5 hours** (recommend lowering from 200) | Caps theoretical day at 192 msgs; still high vs $2.83 net/mo — pair with account daily units ≈ **20–40** |
| Pro account daily units | **20–40** | Aligns with ~$0.40–0.80/day worst case before monthly cap |
| Pro account monthly units | **150–300** | Keeps annual Pro closer to net revenue + infra buffer |
| Voice STT/TTS | **20–40 / day** until metering | Enable `VOICE_USAGE_ENFORCEMENT` before marketing voice |

**Do not finalize or market these recommended Pro limits without explicit approval.** Current code defaults remain Free 10 / Pro 200 window quotas plus spend unit ceilings.

---

## Financially unsustainable patterns

1. Marketing **unlimited** Pro AI  
2. Pro **200/5h** without account/global spend ceilings  
3. File ledger on multi-instance hosts  
4. Quota without verified Firebase identity  
5. Staging builds pointed at production OpenAI/Railway without budgets  

---

## Blend scenarios (unchanged methodology)

| Scenario | Users | Mix | Avg paid replies / user / day | Est. OpenAI / day |
|---|---|---|---|---|
| Soft launch | 200 | 80% free / 20% Pro | Free 3, Pro 15 | ≈ **$21.60** |
| Growth | 2 000 | 70/30 | Free 4, Pro 25 | ≈ **$412** |

Absolute upper bound with global daily ceiling 50 000 × $0.02 ≈ **$1 000/day**.

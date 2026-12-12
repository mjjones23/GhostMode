# Batch 5 — Personalized Recovery

## What upgraded

- Account-scoped local recovery storage (`utils/accountScope.js`) so journals, moods, plans, memories, and achievements cannot leak across accounts on one device.
- Legacy unscoped data copies into a scope only after **explicit consent** and **email ownership** verification (Settings). Never on login/signup; never into a foreign account; legacy keys never auto-deleted.
- AI Coach opt-in context v2 (stage, plan progress, weekly tone, mood pattern) with crisis safeguards unchanged.
- Daily plans: skip / replace, hobby + mindfulness activities, offline catalog fallback.
- Mood check-in UI: intensity, emotions, triggers, notes, weekly/monthly trends.
- Achievements screen: start / track / complete / restart 30/60/90 challenges.
- Weekly reports: next steps + achievements this week.
- Streaks: 180/365-day milestones plus unlimited yearly anniversaries; challenges 30/60/90 with compassionate restart.
- Home: compact `RecoveryDigestCard` (not a second dashboard).

## Flags

All `CLOUD_*`, `PREMIUM_ENABLED`, `AI_QUOTA_ENABLED`, and `AI_DAILY_PLAN_ENABLED` remain **false** by default.

## Manual / device testing still required

See also Batch 4 E2E notes. For Batch 5 specifically:

1. Local account A creates journal/mood/plan data → log out → local/cloud account B must not see A’s recovery data.
2. Legacy unscoped data migrates only after Settings consent + matching account email; foreign accounts are refused; legacy keys stay on disk.
3. Coach with context share ON weaves streak/mood/goal/stage; memories only when memory toggle ON.
4. Daily plan skip/replace offline; progress indicators update.
5. Weekly report handles empty weeks without guilt copy.
6. Challenge restart preserves achievement unlock history.

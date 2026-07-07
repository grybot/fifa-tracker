# Delta-Aware Idle-Skip (Fix: Idle-Skip Races the Final Whistle)

**Date:** 2026-07-07
**Status:** Design (root cause confirmed; fix approach approved)

## Problem

A finished knockout match did not update the app for hours (USA 1–4 Belgium, R16). Root cause, confirmed in production: `/api/sync`'s idle-skip is **forward-only**. [`hasActiveWindow`](../../lib/sync/run.ts) returns true only for a `LIVE` fixture or one kicking off within `IDLE_LOOKAHEAD_MIN` (30). The instant the **last match of a cluster** flips `LIVE → FINISHED`, nothing is live and the next fixture is hours out, so every subsequent sync returns `skipped`. The sync that must persist the FINISHED status, final score, and knockout advancement never runs; the DB is frozen at the last live poll.

Evidence: a non-force `POST /api/sync` returned `{"status":"skipped"}` while ESPN reported the match `post/completed`; a `force=1` sync then persisted everything cleanly (proving the pipeline is healthy and the skip was the sole gate).

## Fix

Skip only when the schedule is idle **and** the DB already agrees with the provider. Add a pure predicate `hasUnsettledResults(fixtures, persisted)`; the skip fires only when `!hasActiveWindow(...) && !hasUnsettledResults(...)`.

`hasUnsettledResults` returns true when the provider reports a result the DB hasn't captured:
- a persisted match (matched by `externalId`) whose `status`, `homeGoals`, or `awayGoals` differs from the provider fixture, **or**
- a `LIVE`/`FINISHED` provider fixture with no persisted row at all.

A `SCHEDULED` fixture with no persisted row is **not** unsettled (nothing to record yet; it's captured when its window opens).

### Self-healing

Once a sync persists the finished match, the provider and DB agree → `hasUnsettledResults` is false again → ticks return to skipping. Any missed settle is caught on the *very next* cron tick regardless of how long the gap — no reliance on timing windows.

## Components

- **`lib/sync/run.ts`** — add `hasUnsettledResults(fixtures: ProviderFixture[], persisted: PersistedResult[]): boolean` and the `PersistedResult` type (`{ externalId: string | null; status: string; homeGoals: number | null; awayGoals: number | null }`). Pure, unit-tested.
- **`app/api/sync/route.ts`** — inside the existing idle branch, load `prisma.match.findMany({ select: { externalId, status, homeGoals, awayGoals } })` and skip only when `!hasUnsettledResults(...)`. The query runs **only on an otherwise-idle tick** (short-circuited by the existing `!hasActiveWindow`), so active windows keep their single fixtures fetch. Skip note updated to reflect the stronger condition.

## Cost

One extra `match.findMany` (≈100 tiny rows, 4 columns) on idle ticks only. Negligible.

## Error handling / blast radius

No change to the persist/scoring path — this only widens *when* a sync runs, never *what* it writes. A false positive costs one redundant (idempotent) recompute; a false negative is impossible for a status/score change because any difference flags unsettled. `force=1` still bypasses everything.

## Testing

- `hasUnsettledResults` (pure): agrees → false; finished-but-DB-LIVE → true; score differs at equal status → true; LIVE/FINISHED with no persisted row → true; SCHEDULED with no row → false; persisted row with null `externalId` ignored.
- Existing sync suite stays green; `next build` passes.

## Out of scope (YAGNI)

- Comparing standings/scorers deltas (results changes already drive those; knockout staleness — the reported bug — is fully covered by fixture-result deltas).
- Any change to the external cron trigger (it is firing correctly — it was skipping, not silent).

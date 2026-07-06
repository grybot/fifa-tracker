# Knockout Matches in the Sync Pipeline

**Date:** 2026-07-06
**Status:** Design (approved direction; pending spec review)

## Problem & intent

Knockout-round points stop being awarded after the group stage. Root cause: the `/api/sync` idle short-circuit measures "is anything happening?" by counting **our DB match rows**, and the DB only ever contains the 72 **group** matches (the seed schema hard-codes `stage: "GROUP"`; sync never inserts bracket rows). Once every group match is FINISHED, the idle-skip fires on every tick and the recompute never runs again — so R32-best-third, R16, QF, SF and Final qualifiers are never derived/persisted. A one-off `?force=1` recompute unblocks the moment but re-freezes before the next round.

Goal: make the sync stay awake through the knockouts and give the DB a real record of the bracket, so knockout points **auto-award every round** and the elimination engine (which reads DB matches) can see bracket losers. Certain, low-risk, no change to how scores are computed.

## Scope

- **In:** (1) wake the sync from the provider's live schedule; (2) expose the bracket advancer on the provider; (3) persist knockout matches into the DB during sync.
- **Downstream, automatic:** the elimination engine's bracket-loser branch activates (ceiling tightens, "out" badges flip); `Match.advancedTeamId` is populated (subsumes the earlier follow-up).
- **Out (YAGNI):** no new bracket-display UI (the data becomes available for a later cycle). No change to group scoring or `deriveQualifiers` — knockout points already come from provider fixtures and must remain identical.

## Components

### 1. Wake fix — `app/api/sync/route.ts`
Today the provider fetch happens *after* the idle-skip, and the skip counts DB matches. Reorder so the (quota-free, ~cheap) provider fetch runs *first*, then decide the skip from the **provider fixtures**: proceed when any fixture is `LIVE`, or `SCHEDULED` with `dateUtc <= now + IDLE_LOOKAHEAD_MIN`; otherwise record `skipped` and return without the recompute/persist transaction. Genuinely-idle ticks (nothing live, next kickoff far, or tournament over) still skip the expensive work, so 4am ticks stay cheap — but the skip can never again go blind mid-tournament because it reads the real schedule, not our partial DB.

Provider-fetch failures keep the existing behaviour (record `error`, keep last-good scores) — the fetch already had that guard; it simply moves earlier.

### 2. Provider advancer — `lib/providers/espn.ts` + `lib/providers/types.ts`
Add `advanced: string | null` to `ProviderFixture` (canonical name of the team that progresses):
- **Finished knockout fixture decided by penalties:** parse ESPN's shootout note (`competitions[0].notes[].headline` like `"Paraguay advance 4-3 on penalties"`) — the team name precedes `" advance "`; map via `tryEspnTeamToCanonical`.
- **Finished knockout fixture decided in regulation/ET:** the higher-scored side.
- **Otherwise (draw with no note resolved, unfinished, group stage, placeholder competitors):** `null`.

`winner` is not added separately; persistence derives `winnerTeamId` from the scores and `advancedTeamId` from `advanced`.

### 3. Persist knockout matches — `lib/sync/persist.ts`
Within the existing write transaction, upsert each **real** knockout provider fixture (both `home`/`away` resolvable to team ids via `teamIdByName`; placeholder fixtures like "Round of 32 1" don't resolve and are skipped) as a `Match` row, keyed by the unique `externalId`:
- `stage` — via a new `roundToStage(round): MatchStage | null` (`round-of-32`→`R32`, `round-of-16`→`R16`, quarter→`QF`, semi→`SF`, third-place→`THIRD`, final→`FINAL`; group/unknown→null → skip). Distinct from `roundToTier` (which maps to the *prediction* tiers R32…CHAMPION).
- `kickoffUtc` = `dateUtc`; `homeTeamId`/`awayTeamId` = resolved ids; `homeGoals`/`awayGoals`; `status`.
- `winnerTeamId` = higher-scored team id, else null.
- `advancedTeamId` = id of `fixture.advanced`, else null.
- `matchNo` stays **null** (Postgres permits many nulls under the `@unique` index), so these rows never enter `ourMatches`, `reconcileActuals`, or the group grid.

The existing group-match actuals update, standings, bonus, qualifiers, and score writes are unchanged.

## Data flow

Sync tick → **fetch provider (cheap)** → wake check on provider fixtures → if active: `loadState` + `buildSyncPlan` (qualifiers from provider fixtures, *unchanged*) → transaction: group actuals + **NEW knockout-match upserts** + standings + bonus + `StageQualifier` + `participantScore`. Knockout points continue to flow solely from `deriveQualifiers`; the persisted matches feed only the wake logic and the elimination engine.

## Why scores can't be corrupted

Knockout scoring = `knockoutPoints(picks, qualifiers)` where `qualifiers` come from `deriveQualifiers(providerFixtures)`. This spec does not touch that path. Persisted knockout matches feed (a) the wake decision and (b) the elimination engine, which affects only the *displayed* `busted` state and the ceiling — never `participantScore`. Group scoring is untouched (knockout rows have `matchNo = null`).

## Error handling / guards

- Placeholder / unresolvable-team knockout fixtures → skipped (no row).
- Penalty note that doesn't parse to a known team → `advanced = null` (elimination simply doesn't fire for that tie until resolvable); never guess.
- Draw with no shootout note → `winnerTeamId`/`advancedTeamId` null.
- Provider fetch error → `error` run, last-good kept (existing).

## Testing

- **Provider (`espn.ts`):** penalty note → advancer resolved; regulation win → higher score; draw/placeholder/unfinished → null. `roundToStage` label variants.
- **Persist:** a finished knockout fixture upserts a `Match` with correct `stage`/teams/`status`/`winnerTeamId`/`advancedTeamId` and `matchNo` null; a placeholder fixture creates no row; group matches remain untouched; re-running upserts idempotently by `externalId`.
- **Wake (`route.ts`):** provider with a LIVE or within-horizon fixture → not skipped; all-finished provider → skipped. (Drive via the existing MockProvider path.)
- **Elimination (existing tests):** now also exercised against real persisted knockout rows — a finished bracket loser busts at deeper tiers while staying banked at reached ones.
- Keep the full existing suite green.

## Out of scope (separate cycles)
- Bracket-display UI (the data is now available).
- Any change to group scoring, qualifier derivation, or the scoring engine.
- Backfilling historical knockout matches beyond what the provider currently returns (the tournament window fetch already covers them).

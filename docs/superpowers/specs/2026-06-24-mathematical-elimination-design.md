# Mathematical-Elimination "Certain OUT" Engine

**Date:** 2026-06-24
**Status:** Design (approved direction; pending spec review)

## Problem & intent

The position-check "ceiling" (still-attainable points) and the Playoff Teams "out" badges both lean on `isEliminated(teamId)` inside `getParticipantCard`. Today that predicate is coarse and **too optimistic on the knockout side**:

- A team that **reached the R32 but then lost** a bracket match is never marked eliminated (`if (r32.has(teamId)) return false`), so its R16/QF/SF/Finalist/Champion picks still count as "available" and read "pending" — even though the team is out of the tournament. This is the largest over-count.
- Group elimination is only detected once a group is **fully complete**; a team mathematically locked to 4th mid-group still reads "pending."

Goal: replace `isEliminated` with a **mathematically certain** elimination engine that (a) busts the deeper-tier picks of knockout-round losers and (b) detects group-stage elimination as early as it is mathematically certain — **certain-OUT only** (never flag a team that could still qualify). The ceiling and the "out" badges tighten automatically; no other behavior changes.

## Scope

- **In:** the elimination engine + its wiring into `getParticipantCard`'s `isEliminated`. The knockout ceiling slice and the Playoff Teams "out" badges both improve for free (shared predicate).
- **Out (separate/deferred):** the pool-wide "points still live per stage" overview; any cross-group best-third elimination (see "Conservative stance"). No scoring/sync changes — elimination is display-only.

## Qualification rules (WC 2026)

48 teams, 12 groups of 4. **Top 2 of each group (24) + the 8 best 3rd-placed teams = 32 → R32.** A team can only qualify if it finishes **≥ 3rd** in its group. 4th place can never qualify.

## Conservative stance (certain-OUT only)

A team is flagged OUT only when it is **mathematically impossible** for it to still be alive — never merely "practically" dead.

- **Group stage:** we evaluate only the *within-group* question — "can this team still finish ≥ 3rd in its own group?" A team that can still reach 3rd stays **alive**, even if its best-8-thirds chance is realistically gone (the Türkiye case). We deliberately do **not** attempt the cross-group best-third analysis (complex, bug-prone); the trade-off is that some 3rd-reachable-but-doomed teams stay "alive" until their group's R32 field is settled.
- **Once the R32 field is full** (32 teams in the R32 qualifier set), the best-third race is resolved, so any team not among them is OUT — this is captured without cross-group math.

## Components

### 1. Pure engine — `lib/scoring/elimination.ts`

`eliminatedTeams(standings, matches, r32Qualified): Set<number>` — where `r32Qualified: Set<number>` is the R32 `StageQualifier` set (the 32 group qualifiers). Returns the set of definitively-eliminated team IDs, the union of two certain sources:

**(a) Knockout-round losers.** For every *finished* knockout match (`stage ∈ {R32, R16, QF, SF, FINAL}`), the loser is the competitor that is not `advancedTeamId` (fallback `winnerTeamId`). Add it to the set. It is out of every deeper tier. (A team that reached a tier is shielded at that tier by the qualifier-set check — see Wiring — so only its *deeper* picks bust.)

**(b) Group-stage certain-out.** For each group with full data (4 standing rows + 6 group fixtures present), for each team not in `r32Qualified`:
- if `r32Qualified.size >= 32` → OUT (R32 field full, this team isn't in it);
- else if `!canReachThird(team, groupTeams, remainingFixtures)` → OUT.

A team that *is* in `r32Qualified` is never group-eliminated here; if it later loses a bracket match, source (a) handles it.

### 2. `canReachThird(teamId, groupTeams, remainingFixtures): boolean`

Enumerate every remaining group fixture among the four teams as win/draw/loss (≤ 3^k outcomes, k ≤ 6 → trivial). For each scenario, award 3/1/0 points and total each team. The target team is **alive** if in *any* scenario at most 2 teammates finish with **strictly more** points than it (i.e. it lands ≥ 3rd, giving it the benefit of every tie). It is eliminated only if it is 4th-on-points in **every** scenario. Points-based with favorable tie-breaks ⇒ never over-claims.

### 3. Wiring — `getParticipantCard`

Add one query: `prisma.match.findMany({ select: { stage, status, homeTeamId, awayTeamId, winnerTeamId, advancedTeamId } })`. Compute `const eliminated = eliminatedTeams(standings, matches)` once, and pass `(teamId) => eliminated.has(teamId)` as the `isEliminated` argument to `knockoutPickState`. The existing closure + `completeGroups`/`r32Count` logic is removed (subsumed by the engine).

`knockoutPickState` is unchanged: it checks the per-tier qualifier set (**banked**) *before* `isEliminated` (**busted**), so a team stays banked at the tiers it actually reached and only its deeper tiers flip to busted.

## Data flow

`getParticipantCard` already loads `standings` (GroupStanding) and `qualifiers` (StageQualifier), from which it builds `qualByTier`. It adds the `matches` query above, then calls `eliminatedTeams(standings, matches, qualByTier.get("R32") ?? new Set())`. The engine is pure over those three inputs. Elimination is computed per `getParticipantCard` call (1–2× per player-page render; cheap — no global cache needed).

## Error handling / guards

- A group without exactly 4 standing rows, or without all 6 group fixtures present, is **skipped** (no elimination) — a partially-synced group must not be mistaken for decided.
- A knockout match with no `advancedTeamId`/`winnerTeamId` is skipped.
- Everything degrades to "not eliminated" on missing data (conservative).

## Testing

Unit tests for `eliminatedTeams` / `canReachThird`:
- team locked to 4th (can't reach 3rd in any scenario) → OUT;
- team that can still reach 3rd → alive (conservative — the Türkiye case);
- knockout-round loser → in the set (deeper tiers bust) while still banked at reached tiers (verified via `knockoutPickState`);
- R32 field full (32 qualified) → a non-qualifying 3rd-placed team → OUT;
- group with incomplete standings/fixtures → nobody eliminated;
- a still-top-2 team is never eliminated by the group path.
Keep existing player-page/knockout tests green.

## Design-philosophy fit

No UI changes of its own — it sharpens existing surfaces (the ceiling's knockout phases drop as teams die; the existing `.ko-pick.busted` "out" badge flips earlier). Pure, isolated, testable module in `lib/scoring/` alongside `tiers.ts`/`group.ts`.

## Out of scope (separate cycles)
- Pool-wide "points still live per stage" overview.
- Cross-group best-third mathematical elimination (the conservative stance leaves 3rd-reachable teams alive).
- Any change to scoring/sync (elimination is display-only).

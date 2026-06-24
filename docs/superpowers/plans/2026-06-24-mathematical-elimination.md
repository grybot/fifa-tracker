# Mathematical-Elimination Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the coarse `isEliminated` predicate in `getParticipantCard` with a mathematically-certain elimination engine, so the knockout ceiling and the Playoff "out" badges stop counting teams that are knocked out (bracket losers) or mathematically out of their group.

**Architecture:** A pure, unit-tested module `lib/scoring/elimination.ts` computes the set of definitively-eliminated team IDs from (standings, matches, the R32 qualifier set): knockout-round losers ∪ group-stage "can't reach 3rd". `getParticipantCard` loads one extra `matches` query, computes the set once, and passes `(id) => set.has(id)` to the existing `knockoutPickState` (whose per-tier qualifier check already shields reached tiers, so only deeper picks bust). Display-only — no scoring/sync changes.

**Tech Stack:** TypeScript, Prisma, Vitest, Next.js 16.

---

## File structure

- **Create** `lib/scoring/elimination.ts` — `ElimStanding`, `ElimMatch`, `canReachThird`, `eliminatedTeams` (pure, no I/O).
- **Create** `lib/scoring/elimination.test.ts` — unit tests.
- **Modify** `lib/db/participant.ts` — add `points` to the standings select + a `matches` query; replace the inline `isEliminated`/`completeGroups` block with a call to `eliminatedTeams`.

---

## Task 1: Pure elimination engine (TDD)

**Files:**
- Create: `lib/scoring/elimination.ts`
- Test: `lib/scoring/elimination.test.ts`

- [ ] **Step 1: Write the failing test**

Create `lib/scoring/elimination.test.ts` with EXACTLY this content:

```ts
import { describe, it, expect } from "vitest";
import { eliminatedTeams, canReachThird, type ElimStanding, type ElimMatch } from "./elimination";
import { knockoutPickState } from "@/lib/db/participant";

const st = (teamId: number, group: string, points: number): ElimStanding => ({ teamId, group, points });
const gm = (homeTeamId: number, awayTeamId: number, status = "FINISHED"): ElimMatch => ({
  stage: "GROUP", status, homeTeamId, awayTeamId, winnerTeamId: null, advancedTeamId: null,
});
const ko = (stage: string, homeTeamId: number, awayTeamId: number, advancedTeamId: number): ElimMatch => ({
  stage, status: "FINISHED", homeTeamId, awayTeamId, winnerTeamId: advancedTeamId, advancedTeamId,
});
// A complete 4-team group's 6 round-robin fixtures, all finished.
const completeGroupFixtures = (a: number, b: number, c: number, d: number, status = "FINISHED"): ElimMatch[] => [
  gm(a, b, status), gm(c, d, status), gm(a, c, status), gm(b, d, status), gm(a, d, status), gm(b, c, status),
];

describe("canReachThird", () => {
  it("is false when the team is locked to 4th (no scenario lifts it above 4th)", () => {
    const teams = [st(1, "A", 9), st(2, "A", 9), st(3, "A", 9), st(4, "A", 0)];
    expect(canReachThird(4, teams, [])).toBe(false); // 3 teams strictly above, no games left
  });

  it("is true for the 3rd-placed team (ties broken in its favour)", () => {
    const teams = [st(1, "A", 9), st(2, "A", 6), st(3, "A", 3), st(4, "A", 0)];
    expect(canReachThird(3, teams, [])).toBe(true);  // only 2 strictly above
  });

  it("is true when a remaining win still lifts a bottom team to >=3rd", () => {
    const teams = [st(5, "B", 3), st(6, "B", 3), st(7, "B", 1), st(8, "B", 0)];
    // 8 can beat 7 (→3) while 5 beats 6 (→6,3): then only 5 is strictly above 8.
    expect(canReachThird(8, teams, [gm(7, 8, "SCHEDULED"), gm(5, 6, "SCHEDULED")])).toBe(true);
  });
});

describe("eliminatedTeams", () => {
  it("busts the loser of a finished knockout match, not the advancer", () => {
    const set = eliminatedTeams([], [ko("R16", 5, 6, 5)], new Set([5, 6]));
    expect(set.has(6)).toBe(true);
    expect(set.has(5)).toBe(false);
  });

  it("eliminates the group 4th but leaves the 3rd alive (conservative), skips top-2", () => {
    const standings = [st(1, "A", 9), st(2, "A", 6), st(3, "A", 3), st(4, "A", 0)];
    const set = eliminatedTeams(standings, completeGroupFixtures(1, 2, 3, 4), new Set([1, 2]));
    expect([...set].sort()).toEqual([4]); // only the 4th-placed team
  });

  it("eliminates a non-qualifying 3rd once the R32 field is full (32 qualified)", () => {
    const standings = [st(1, "A", 9), st(2, "A", 6), st(3, "A", 3), st(4, "A", 0)];
    const r32 = new Set<number>([1, 2, ...Array.from({ length: 30 }, (_, i) => 100 + i)]); // size 32
    const set = eliminatedTeams(standings, completeGroupFixtures(1, 2, 3, 4), r32);
    expect(set.has(3)).toBe(true);  // 3rd is out — field is full
    expect(set.has(4)).toBe(true);
  });

  it("eliminates nobody from a group with incomplete fixture data", () => {
    const standings = [st(1, "A", 9), st(2, "A", 6), st(3, "A", 3), st(4, "A", 0)];
    const onlyFive = completeGroupFixtures(1, 2, 3, 4).slice(0, 5); // 5 of 6 → incomplete
    const set = eliminatedTeams(standings, onlyFive, new Set([1, 2]));
    expect(set.size).toBe(0);
  });

  it("a knockout loser stays banked at reached tiers but busts at deeper tiers", () => {
    // engine marks team 6 eliminated (lost its R16 match)
    const set = eliminatedTeams([], [ko("R16", 5, 6, 5)], new Set([5, 6]));
    const isElim = (id: number) => set.has(id);
    const qualByTier = new Map<string, Set<number>>([
      ["R32", new Set([5, 6])], // both reached R32
      ["R16", new Set([5, 6])], // both reached R16
    ]);
    expect(knockoutPickState(6, "R32", qualByTier, isElim)).toBe("banked"); // reached
    expect(knockoutPickState(6, "R16", qualByTier, isElim)).toBe("banked"); // reached
    expect(knockoutPickState(6, "QF", qualByTier, isElim)).toBe("busted");  // deeper → out
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run lib/scoring/elimination.test.ts`
Expected: FAIL — "Cannot find module './elimination'".

- [ ] **Step 3: Implement the engine**

Create `lib/scoring/elimination.ts` with EXACTLY this content:

```ts
export type ElimStanding = { teamId: number; group: string; points: number };
export type ElimMatch = {
  stage: string;
  status: string;
  homeTeamId: number;
  awayTeamId: number;
  winnerTeamId: number | null;
  advancedTeamId: number | null;
};

const KO_STAGES = new Set(["R32", "R16", "QF", "SF", "FINAL"]);
const GROUP_SIZE = 4;
const GROUP_FIXTURES = 6; // round-robin among 4 teams

/** True if SOME remaining-results scenario leaves `teamId` >= 3rd in its group — i.e. at
 *  most 2 teammates finish with strictly more points (ties broken in its favour). The
 *  team's own remaining games are enumerated alongside the rest; favourable tie-breaks
 *  mean we never wrongly declare a still-reachable team out. */
export function canReachThird(teamId: number, teams: ElimStanding[], rem: ElimMatch[]): boolean {
  const base = new Map(teams.map((t) => [t.teamId, t.points]));
  const total = 3 ** rem.length;
  for (let mask = 0; mask < total; mask++) {
    const pts = new Map(base);
    let m = mask;
    for (const fx of rem) {
      const outcome = m % 3;
      m = (m / 3) | 0;
      if (outcome === 0) pts.set(fx.homeTeamId, (pts.get(fx.homeTeamId) ?? 0) + 3);
      else if (outcome === 1) {
        pts.set(fx.homeTeamId, (pts.get(fx.homeTeamId) ?? 0) + 1);
        pts.set(fx.awayTeamId, (pts.get(fx.awayTeamId) ?? 0) + 1);
      } else pts.set(fx.awayTeamId, (pts.get(fx.awayTeamId) ?? 0) + 3);
    }
    const mine = pts.get(teamId) ?? 0;
    let above = 0;
    for (const t of teams) if (t.teamId !== teamId && (pts.get(t.teamId) ?? 0) > mine) above++;
    if (above <= 2) return true; // finishes >= 3rd in this scenario
  }
  return false;
}

/** Definitively-eliminated team IDs: knockout-round losers (out of deeper tiers) plus
 *  group-stage teams that can no longer reach 3rd in their own group. Certain-OUT only;
 *  degrades to "not eliminated" on missing/partial data. */
export function eliminatedTeams(
  standings: ElimStanding[],
  matches: ElimMatch[],
  r32Qualified: Set<number>,
): Set<number> {
  const out = new Set<number>();

  // (a) Knockout-round losers — lost a finished bracket match.
  for (const mt of matches) {
    if (!KO_STAGES.has(mt.stage) || mt.status !== "FINISHED") continue;
    const advanced = mt.advancedTeamId ?? mt.winnerTeamId;
    if (advanced == null) continue;
    const loser =
      advanced === mt.homeTeamId ? mt.awayTeamId : advanced === mt.awayTeamId ? mt.homeTeamId : null;
    if (loser != null) out.add(loser);
  }

  // (b) Group-stage certain-outs.
  const groupOf = new Map(standings.map((s) => [s.teamId, s.group]));
  const byGroup = new Map<string, ElimStanding[]>();
  for (const s of standings) {
    if (!byGroup.has(s.group)) byGroup.set(s.group, []);
    byGroup.get(s.group)!.push(s);
  }
  const remByGroup = new Map<string, ElimMatch[]>();
  const totalByGroup = new Map<string, number>();
  for (const mt of matches) {
    if (mt.stage !== "GROUP") continue;
    const g = groupOf.get(mt.homeTeamId);
    if (g == null || groupOf.get(mt.awayTeamId) !== g) continue; // both teams must be in the group
    totalByGroup.set(g, (totalByGroup.get(g) ?? 0) + 1);
    if (mt.status !== "FINISHED") {
      if (!remByGroup.has(g)) remByGroup.set(g, []);
      remByGroup.get(g)!.push(mt);
    }
  }

  for (const [g, teams] of byGroup) {
    if (teams.length !== GROUP_SIZE) continue; // partial standings → skip (conservative)
    if ((totalByGroup.get(g) ?? 0) !== GROUP_FIXTURES) continue; // partial fixtures → skip
    const rem = remByGroup.get(g) ?? [];
    for (const t of teams) {
      if (r32Qualified.has(t.teamId)) continue; // already through; source (a) handles a later loss
      if (r32Qualified.size >= 32) {
        out.add(t.teamId); // R32 field full and this team isn't in it
        continue;
      }
      if (!canReachThird(t.teamId, teams, rem)) out.add(t.teamId);
    }
  }

  return out;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run lib/scoring/elimination.test.ts`
Expected: PASS (all tests).

- [ ] **Step 5: Commit**

```bash
git add lib/scoring/elimination.ts lib/scoring/elimination.test.ts
git commit -m "feat(elimination): pure certain-OUT engine (knockout losers + within-group)"
```

---

## Task 2: Wire the engine into getParticipantCard

**Files:**
- Modify: `lib/db/participant.ts`

- [ ] **Step 1: Import the engine**

Near the other `@/lib/...` imports at the top of `lib/db/participant.ts`, add:

```ts
import { eliminatedTeams } from "@/lib/scoring/elimination";
```

- [ ] **Step 2: Add `points` to standings + a `matches` query**

In `getParticipantCard`, the `Promise.all` destructures `[teams, qualifiers, allScores, roster, bonusActual, standings]`. Replace that whole block with (adds `matches`, and swaps the standings select to carry `points`):

```ts
  const [teams, qualifiers, allScores, roster, bonusActual, standings, matches] = await Promise.all([
    prisma.team.findMany(),
    prisma.stageQualifier.findMany(),
    prisma.participantScore.findMany({ select: { rank: true, total: true } }),
    prisma.participant.findMany({
      where: { score: { isNot: null } },
      select: { slug: true, displayName: true },
      orderBy: { displayName: "asc" },
    }),
    resolveBonusActuals(),
    prisma.groupStanding.findMany({ select: { teamId: true, group: true, points: true } }),
    prisma.match.findMany({
      select: { stage: true, status: true, homeTeamId: true, awayTeamId: true, winnerTeamId: true, advancedTeamId: true },
    }),
  ]);
```

(Note: the old standings select carried `played`/`groupRank`, used only by the elimination block being removed in Step 3. `points` is what the engine needs.)

- [ ] **Step 3: Replace the inline elimination block with the engine call**

Find this block (the comment starting `// A group is "complete"…` through the end of the `isEliminated` closure `};`):

```ts
  // A group is "complete" once every team in it has played all its group games
  // (size − 1). Only then can a non-qualifier from that group be ruled out.
  const standingByTeam = new Map(standings.map((s) => [s.teamId, s]));
  // Expected teams per group from the roster, so a partially-synced group (fewer
  // standing rows than teams) can't be mistaken for complete.
  const expectedByGroup = new Map<string, number>();
  for (const t of teams) if (t.group) expectedByGroup.set(t.group, (expectedByGroup.get(t.group) ?? 0) + 1);
  const playedByGroup = new Map<string, number[]>();
  for (const s of standings) {
    if (!s.group) continue;
    if (!playedByGroup.has(s.group)) playedByGroup.set(s.group, []);
    playedByGroup.get(s.group)!.push(s.played);
  }
  const completeGroups = new Set<string>();
  for (const [g, played] of playedByGroup) {
    const size = expectedByGroup.get(g) ?? played.length;
    if (played.length >= size && size > 0 && played.every((p) => p >= size - 1)) completeGroups.add(g);
  }
  // A team is eliminated from the R32 when its group has finished and either it
  // came below 3rd (4th can never be a best-third) or all 32 R32 berths are filled
  // (so the best-third race that a 3rd-placer was waiting on is settled). Teams that
  // already reached the R32 are never group-stage eliminated.
  const r32 = qualByTier.get("R32");
  const r32Count = r32?.size ?? 0;
  const isEliminated = (teamId: number): boolean => {
    if (r32?.has(teamId)) return false;
    const s = standingByTeam.get(teamId);
    if (!s || !completeGroups.has(s.group)) return false;
    return s.groupRank > 3 || r32Count >= 32;
  };
```

Replace it ENTIRELY with:

```ts
  // Definitively-eliminated teams (knockout-round losers + group-stage certain-outs)
  // from the pure engine. knockoutPickState checks the per-tier qualifier set BEFORE
  // this, so a team stays banked at the tiers it reached and only deeper picks bust.
  const eliminated = eliminatedTeams(standings, matches, qualByTier.get("R32") ?? new Set<number>());
  const isEliminated = (teamId: number): boolean => eliminated.has(teamId);
```

(`qualByTier` is already built just above this block; `knockoutPickState(...)` below is unchanged.)

- [ ] **Step 4: Run the build + tests**

Run: `npx vitest run && npx tsc --noEmit && npx next build`
Expected: tests PASS, typecheck clean, build succeeds.

If `tsc` complains that `matches[].stage`/`status` (Prisma enum types) aren't assignable to the engine's `string` fields, that's expected to pass (Prisma string-enums widen to `string`); if it does error, the minimal fix is to keep the engine params as `string` and it will accept the enum values — do not change the engine.

- [ ] **Step 5: Commit**

```bash
git add lib/db/participant.ts
git commit -m "feat(participant): drive isEliminated from the mathematical-elimination engine"
```

---

## Notes for the implementer
- The engine is pure and global (depends only on results, not the participant); it is computed once per `getParticipantCard` call. That's 1–2 calls per player-page render — cheap, no caching needed.
- Do NOT touch scoring or sync. Busted knockout picks already score 0 (they're absent from the tier qualifier sets); this change only affects the *displayed* state (`busted`) and therefore the ceiling slice + "out" badges.
- `knockoutPickState` and `KnockoutState` are exported from `lib/db/participant.ts` (the engine test imports `knockoutPickState`).
- Conservative by design: a team that can still mathematically reach 3rd stays "pending" even if its best-8-thirds chance is realistically gone; this self-resolves once its group's R32 berths are settled (the `r32Qualified.size >= 32` clause).
```

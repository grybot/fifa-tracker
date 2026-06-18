# FIFA WC 2026 Tracker — Plan 3: Scoring Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A pure, deterministic scoring engine that, given each participant's frozen predictions and the current world state (match actuals, knockout-qualifier sets, bonus actuals), computes group/knockout/bonus points, total, and competition rank — proven correct by a **golden gate** that reproduces every player's printed PDF total at the 2026-06-18 snapshot.

**Architecture:** Small pure functions per scoring rule (`group` already exists from Plan 2; add `knockout`, `bonus`, `ranking`), a `standings` deriver (group tables from finished matches), a `derive` module (best-thirds + bonus actuals using the template's verified tie-breaks), and an `engine` orchestrator that scores one participant and ranks the whole field. A golden-gate script loads the Plan-2 seed, builds the snapshot world (knockouts unplayed ⇒ empty qualifiers ⇒ 0 knockout pts; the 4 settled bonuses credited), runs the engine, and asserts `total == pdfTotal` for all reconciled players. A persist step computes the snapshot scores into `ParticipantScore` + `RankSnapshot` so Plan 5's UI has real data.

**Tech Stack:** TypeScript · Vitest · Prisma (persist + integration only). All scoring logic is pure/DB-free.

**Spec:** implements §8 (scoring engine & derivations), §8.6 (ranking), §10 (golden validation — full-engine variant). Persistence wiring to the live API is **Plan 4**; "if it ended now" projection refinement is **Plan 5**.

**Builds on:** `lib/scoring/group.ts` (`groupPoints`), `lib/seed/schema.ts` (`TIERS`, `Tier`), and the validated seed in `prisma/seed/`.

**Conventions:** TDD for every pure module; commit per task. Scoring is pure — no DB/clock/IO inside `lib/scoring/*` except the engine's plain data inputs.

---

## File Structure

| Path | Responsibility |
|---|---|
| `lib/scoring/tiers.ts` | knockout tier → points constants |
| `lib/scoring/knockout.ts` (+`.test.ts`) | knockout pick scoring vs qualifier sets |
| `lib/scoring/bonus.ts` (+`.test.ts`) | bonus pick scoring vs bonus actuals |
| `lib/scoring/ranking.ts` (+`.test.ts`) | competition ranking (1,2,5,5,5,…) |
| `lib/scoring/standings.ts` (+`.test.ts`) | group standings from finished matches |
| `lib/scoring/derive.ts` (+`.test.ts`) | best-thirds + bonus-actual derivation (FIFA tie-breaks) |
| `lib/scoring/engine.ts` (+`.test.ts`) | orchestrate group+knockout+bonus → scored+ranked field |
| `scripts/validate-engine.ts` | golden gate: engine reproduces pdfTotals from the seed |
| `scripts/score-snapshot.ts` | compute snapshot scores → upsert ParticipantScore + RankSnapshot |
| `tests/score-persist.test.ts` | integration test for the persist step |

---

## Task 1: Knockout scorer — TDD

**Files:** Create `lib/scoring/tiers.ts`, `lib/scoring/knockout.ts`, `lib/scoring/knockout.test.ts`.

- [ ] **Step 1: Write the failing test** — `lib/scoring/knockout.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { knockoutPoints } from "./knockout";
import { TIER_POINTS } from "./tiers";

describe("knockoutPoints", () => {
  it("has the spec's tier point values", () => {
    expect(TIER_POINTS).toEqual({ R32: 4, R16: 8, QF: 16, SF: 32, FINALIST: 32, CHAMPION: 32 });
  });
  it("awards tier points for each pick whose team is in that tier's actual set", () => {
    const picks = [
      { tier: "R32", team: "Germany" }, { tier: "R32", team: "Brazil" },
      { tier: "QF", team: "Germany" }, { tier: "CHAMPION", team: "Germany" },
    ] as const;
    const qualifiers = { R32: new Set(["Germany"]), QF: new Set(["Germany"]), CHAMPION: new Set(["France"]) };
    // R32 Germany(+4) + R32 Brazil(miss,0) + QF Germany(+16) + CHAMPION Germany(miss,0) = 20
    expect(knockoutPoints(picks as any, qualifiers as any)).toBe(20);
  });
  it("returns 0 when there are no qualifier sets (knockouts unplayed)", () => {
    expect(knockoutPoints([{ tier: "R32", team: "Germany" }] as any, {})).toBe(0);
  });
});
```

- [ ] **Step 2: Run, confirm fail** — `npx vitest run lib/scoring/knockout.test.ts` → FAIL (cannot resolve `./knockout`).

- [ ] **Step 3: Implement** — `lib/scoring/tiers.ts`

```ts
import type { Tier } from "@/lib/seed/schema";

/** "Additional points per correct pick" per knockout tier (from the organizer's rules). */
export const TIER_POINTS: Record<Tier, number> = {
  R32: 4, R16: 8, QF: 16, SF: 32, FINALIST: 32, CHAMPION: 32,
};
```

`lib/scoring/knockout.ts`

```ts
import type { Tier } from "@/lib/seed/schema";
import { TIER_POINTS } from "./tiers";

export type KnockoutPick = { tier: Tier; team: string };
export type Qualifiers = Partial<Record<Tier, Set<string>>>;

/** Each pick scores its tier's points iff the picked team is in that tier's actual set.
 *  Tiers are independent and cumulative (a team can score at R32, R16, … separately). */
export function knockoutPoints(picks: KnockoutPick[], qualifiers: Qualifiers): number {
  let total = 0;
  for (const p of picks) {
    if (qualifiers[p.tier]?.has(p.team)) total += TIER_POINTS[p.tier];
  }
  return total;
}
```

- [ ] **Step 4: Run, confirm pass** — `npx vitest run lib/scoring/knockout.test.ts` → all pass.

- [ ] **Step 5: Commit**

```bash
git add lib/scoring/tiers.ts lib/scoring/knockout.ts lib/scoring/knockout.test.ts
git commit -m "feat: knockout pick scorer + tier point constants"
```

---

## Task 2: Bonus scorer — TDD

**Files:** Create `lib/scoring/bonus.ts`, `lib/scoring/bonus.test.ts`.

- [ ] **Step 1: Write the failing test** — `lib/scoring/bonus.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { bonusPoints } from "./bonus";

const actual = { highestScoringTeam: "Germany", worstTeam: "Curaçao", bestThird: "Japan", topScorer: "MESSI Lionel" };

describe("bonusPoints (+16 per matching settled bonus)", () => {
  it("credits each matching pick", () => {
    const pick = { bestScoringTeam: "Germany", worstTeam: "Curaçao", bestThird: "Egypt", topScorer: "MBAPPE Kylian" };
    expect(bonusPoints(pick, actual)).toBe(32); // 2 hits
  });
  it("credits all four when all match", () => {
    const pick = { bestScoringTeam: "Germany", worstTeam: "Curaçao", bestThird: "Japan", topScorer: "MESSI Lionel" };
    expect(bonusPoints(pick, actual)).toBe(64);
  });
  it("ignores a bonus whose actual is not yet settled (null)", () => {
    const pick = { bestScoringTeam: "Germany", worstTeam: null, bestThird: "Japan", topScorer: "MESSI Lionel" };
    expect(bonusPoints(pick, { ...actual, bestThird: null })).toBe(32); // Germany + Messi; bestThird unsettled
  });
});
```

- [ ] **Step 2: Run, confirm fail** — `npx vitest run lib/scoring/bonus.test.ts` → FAIL.

- [ ] **Step 3: Implement** — `lib/scoring/bonus.ts`

```ts
export type BonusPick = {
  bestScoringTeam: string | null; worstTeam: string | null;
  bestThird: string | null; topScorer: string | null;
};
export type BonusActual = {
  highestScoringTeam: string | null; worstTeam: string | null;
  bestThird: string | null; topScorer: string | null;
};
export const BONUS_POINTS = 16;

/** +16 for each bonus that is settled (actual non-null) and matches the player's pick. */
export function bonusPoints(pick: BonusPick, actual: BonusActual): number {
  let t = 0;
  if (actual.highestScoringTeam && pick.bestScoringTeam === actual.highestScoringTeam) t += BONUS_POINTS;
  if (actual.worstTeam && pick.worstTeam === actual.worstTeam) t += BONUS_POINTS;
  if (actual.bestThird && pick.bestThird === actual.bestThird) t += BONUS_POINTS;
  if (actual.topScorer && pick.topScorer === actual.topScorer) t += BONUS_POINTS;
  return t;
}
```

- [ ] **Step 4: Run, confirm pass.**

- [ ] **Step 5: Commit**

```bash
git add lib/scoring/bonus.ts lib/scoring/bonus.test.ts
git commit -m "feat: bonus pick scorer"
```

---

## Task 3: Competition ranking — TDD

**Files:** Create `lib/scoring/ranking.ts`, `lib/scoring/ranking.test.ts`.

- [ ] **Step 1: Write the failing test** — `lib/scoring/ranking.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { assignRanks } from "./ranking";

describe("assignRanks (standard competition ranking 1,2,5,5,5,5,5,10…)", () => {
  it("assigns 1 + count(strictly greater) and reproduces PDF tie blocks", () => {
    const entries = [
      { slug: "a", total: 67 }, { slug: "b", total: 54 }, { slug: "c", total: 53 }, { slug: "d", total: 51 },
      { slug: "e", total: 49 }, { slug: "f", total: 49 }, { slug: "g", total: 49 }, { slug: "h", total: 49 }, { slug: "i", total: 49 },
      { slug: "j", total: 48 },
    ];
    const ranked = assignRanks(entries);
    const rankOf = (s: string) => ranked.find((r) => r.slug === s)!.rank;
    expect(rankOf("a")).toBe(1); expect(rankOf("b")).toBe(2); expect(rankOf("c")).toBe(3); expect(rankOf("d")).toBe(4);
    expect(["e","f","g","h","i"].map(rankOf)).toEqual([5,5,5,5,5]);
    expect(rankOf("j")).toBe(10); // five tied at 5 → next is 10
  });
  it("returns entries sorted by rank then slug", () => {
    const ranked = assignRanks([{ slug: "z", total: 1 }, { slug: "a", total: 2 }]);
    expect(ranked.map((r) => r.slug)).toEqual(["a", "z"]);
  });
});
```

- [ ] **Step 2: Run, confirm fail.**

- [ ] **Step 3: Implement** — `lib/scoring/ranking.ts`

```ts
export type Rankable = { slug: string; total: number };
export type Ranked = Rankable & { rank: number };

/** Standard competition ranking: rank = 1 + number of entries with a strictly greater total. */
export function assignRanks(entries: Rankable[]): Ranked[] {
  return entries
    .map((e) => ({ ...e, rank: 1 + entries.filter((o) => o.total > e.total).length }))
    .sort((a, b) => a.rank - b.rank || a.slug.localeCompare(b.slug));
}
```

- [ ] **Step 4: Run, confirm pass.**

- [ ] **Step 5: Commit**

```bash
git add lib/scoring/ranking.ts lib/scoring/ranking.test.ts
git commit -m "feat: competition ranking"
```

---

## Task 4: Group standings from finished matches — TDD

**Files:** Create `lib/scoring/standings.ts`, `lib/scoring/standings.test.ts`.

- [ ] **Step 1: Write the failing test** — `lib/scoring/standings.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { computeStandings } from "./standings";

const teams = [
  { name: "Germany", group: "E" }, { name: "Curaçao", group: "E" },
  { name: "Ivory Coast", group: "E" }, { name: "Ecuador", group: "E" },
];
const matches = [
  { matchNo: 10, status: "FINISHED", home: "Germany", away: "Curaçao", actualHome: 7, actualAway: 0 },
  { matchNo: 9, status: "FINISHED", home: "Ivory Coast", away: "Ecuador", actualHome: 1, actualAway: 1 },
  { matchNo: 33, status: "SCHEDULED", home: "Germany", away: "Ivory Coast", actualHome: null, actualAway: null },
];

describe("computeStandings", () => {
  it("aggregates W/D/L, GF/GA/GD and points from finished matches only", () => {
    const s = Object.fromEntries(computeStandings(matches as any, teams as any).map((r) => [r.team, r]));
    expect(s["Germany"]).toMatchObject({ group: "E", played: 1, won: 1, draw: 0, lost: 0, gf: 7, ga: 0, gd: 7, points: 3 });
    expect(s["Curaçao"]).toMatchObject({ played: 1, lost: 1, gf: 0, ga: 7, gd: -7, points: 0 });
    expect(s["Ivory Coast"]).toMatchObject({ played: 1, draw: 1, gf: 1, ga: 1, gd: 0, points: 1 });
    expect(s["Ecuador"]).toMatchObject({ points: 1 });
  });
});
```

- [ ] **Step 2: Run, confirm fail.**

- [ ] **Step 3: Implement** — `lib/scoring/standings.ts`

```ts
export type TeamRef = { name: string; group: string | null };
export type MatchResult = {
  matchNo: number; status: string; home: string; away: string;
  actualHome: number | null; actualAway: number | null;
};
export type StandingRow = {
  team: string; group: string | null;
  played: number; won: number; draw: number; lost: number;
  gf: number; ga: number; gd: number; points: number;
};

export function computeStandings(matches: MatchResult[], teams: TeamRef[]): StandingRow[] {
  const rows = new Map<string, StandingRow>();
  for (const t of teams) {
    rows.set(t.name, { team: t.name, group: t.group, played: 0, won: 0, draw: 0, lost: 0, gf: 0, ga: 0, gd: 0, points: 0 });
  }
  for (const m of matches) {
    if (m.status !== "FINISHED" || m.actualHome == null || m.actualAway == null) continue;
    const h = rows.get(m.home), a = rows.get(m.away);
    if (!h || !a) continue;
    h.played++; a.played++;
    h.gf += m.actualHome; h.ga += m.actualAway;
    a.gf += m.actualAway; a.ga += m.actualHome;
    if (m.actualHome > m.actualAway) { h.won++; h.points += 3; a.lost++; }
    else if (m.actualHome < m.actualAway) { a.won++; a.points += 3; h.lost++; }
    else { h.draw++; a.draw++; h.points++; a.points++; }
  }
  for (const r of rows.values()) r.gd = r.gf - r.ga;
  return [...rows.values()];
}
```

- [ ] **Step 4: Run, confirm pass.**

- [ ] **Step 5: Commit**

```bash
git add lib/scoring/standings.ts lib/scoring/standings.test.ts
git commit -m "feat: group standings from finished matches"
```

---

## Task 5: Bonus-actual + best-thirds derivation — TDD

**Files:** Create `lib/scoring/derive.ts`, `lib/scoring/derive.test.ts`.

Uses the template's verified tie-breaks (FIFA rating = higher is better):
- **Highest-scoring team:** GF → Pts → GD → FIFA (all desc).
- **Worst team:** Pts → GD → GF → FIFA (all **asc**; fewest/lowest is worst).
- **Best 3rd-place qualifier:** among each group's 3rd-ranked team, best by Pts → GD → GF → FIFA (desc).
(Top-scorer comes from the API scorer list — out of scope here; the engine takes it as input.)

- [ ] **Step 1: Write the failing test** — `lib/scoring/derive.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { highestScoringTeam, worstTeam, bestThird } from "./derive";

const fifa = new Map([["Germany", 1730], ["Curaçao", 1294], ["Brazil", 1761], ["Haiti", 1291]]);
const standings = [
  { team: "Germany", group: "E", played: 1, won: 1, draw: 0, lost: 0, gf: 7, ga: 0, gd: 7, points: 3 },
  { team: "Brazil", group: "C", played: 1, won: 1, draw: 0, lost: 0, gf: 2, ga: 0, gd: 2, points: 3 },
  { team: "Curaçao", group: "E", played: 1, won: 0, draw: 0, lost: 1, gf: 0, ga: 7, gd: -7, points: 0 },
  { team: "Haiti", group: "C", played: 1, won: 0, draw: 0, lost: 1, gf: 0, ga: 1, gd: -1, points: 0 },
];

describe("bonus-actual derivation", () => {
  it("highest-scoring = most GF (Germany 7)", () => {
    expect(highestScoringTeam(standings as any, fifa)).toBe("Germany");
  });
  it("worst = fewest pts, then worst GD (Curaçao -7 below Haiti -1)", () => {
    expect(worstTeam(standings as any, fifa)).toBe("Curaçao");
  });
  it("best-third ranks each group's 3rd team by pts/gd/gf/fifa", () => {
    // Build two groups of 4 with a clear 3rd-placed team each; assert the better one wins.
    const rows = [
      { team: "G1a", group: "X", points: 9, gd: 5, gf: 6, played: 3, won: 3, draw: 0, lost: 0, ga: 1 },
      { team: "G1b", group: "X", points: 6, gd: 2, gf: 4, played: 3, won: 2, draw: 0, lost: 1, ga: 2 },
      { team: "G1c", group: "X", points: 4, gd: 1, gf: 3, played: 3, won: 1, draw: 1, lost: 1, ga: 2 }, // 3rd in X
      { team: "G1d", group: "X", points: 0, gd: -8, gf: 0, played: 3, won: 0, draw: 0, lost: 3, ga: 8 },
      { team: "G2a", group: "Y", points: 9, gd: 5, gf: 6, played: 3, won: 3, draw: 0, lost: 0, ga: 1 },
      { team: "G2b", group: "Y", points: 6, gd: 2, gf: 4, played: 3, won: 2, draw: 0, lost: 1, ga: 2 },
      { team: "G2c", group: "Y", points: 3, gd: 0, gf: 2, played: 3, won: 1, draw: 0, lost: 2, ga: 2 }, // 3rd in Y (worse than G1c)
      { team: "G2d", group: "Y", points: 1, gd: -7, gf: 1, played: 3, won: 0, draw: 1, lost: 2, ga: 8 },
    ];
    expect(bestThird(rows as any, new Map())).toBe("G1c");
  });
});
```

- [ ] **Step 2: Run, confirm fail.**

- [ ] **Step 3: Implement** — `lib/scoring/derive.ts`

```ts
import type { StandingRow } from "./standings";

type Fifa = Map<string, number>;
const fifaOf = (name: string, fifa: Fifa) => fifa.get(name) ?? 0;

/** Comparator factory: returns negative when `a` should rank ABOVE `b`. `dir` = -1 desc, +1 asc. */
function byKeys(keys: ((r: StandingRow) => number)[], fifa: Fifa, dir: -1 | 1) {
  return (a: StandingRow, b: StandingRow): number => {
    for (const k of keys) { const d = k(b) - k(a); if (d) return dir === -1 ? d : -d; }
    const f = fifaOf(b.team, fifa) - fifaOf(a.team, fifa);
    return dir === -1 ? f : -f;
  };
}

const GF = (r: StandingRow) => r.gf, PTS = (r: StandingRow) => r.points, GD = (r: StandingRow) => r.gd;

export function highestScoringTeam(standings: StandingRow[], fifa: Fifa): string | null {
  if (!standings.length) return null;
  return [...standings].sort(byKeys([GF, PTS, GD], fifa, -1))[0].team;
}

export function worstTeam(standings: StandingRow[], fifa: Fifa): string | null {
  if (!standings.length) return null;
  return [...standings].sort(byKeys([PTS, GD, GF], fifa, 1))[0].team;
}

export function bestThird(standings: StandingRow[], fifa: Fifa): string | null {
  const byGroup = new Map<string, StandingRow[]>();
  for (const r of standings) {
    if (!r.group) continue;
    (byGroup.get(r.group) ?? byGroup.set(r.group, []).get(r.group)!).push(r);
  }
  const thirds: StandingRow[] = [];
  for (const rows of byGroup.values()) {
    const sorted = [...rows].sort(byKeys([PTS, GD, GF], fifa, -1));
    if (sorted[2]) thirds.push(sorted[2]); // 3rd-placed
  }
  if (!thirds.length) return null;
  return thirds.sort(byKeys([PTS, GD, GF], fifa, -1))[0].team;
}
```

- [ ] **Step 4: Run, confirm pass.**

- [ ] **Step 5: Commit**

```bash
git add lib/scoring/derive.ts lib/scoring/derive.test.ts
git commit -m "feat: bonus-actual + best-thirds derivation (FIFA tie-breaks)"
```

---

## Task 6: Engine orchestrator — TDD

**Files:** Create `lib/scoring/engine.ts`, `lib/scoring/engine.test.ts`.

- [ ] **Step 1: Write the failing test** — `lib/scoring/engine.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { scoreParticipant, scoreAll } from "./engine";

const world = {
  matches: [
    { matchNo: 1, status: "FINISHED", actualHome: 2, actualAway: 0 },
    { matchNo: 2, status: "FINISHED", actualHome: 1, actualAway: 1 },
    { matchNo: 3, status: "SCHEDULED", actualHome: null, actualAway: null },
  ],
  qualifiers: { R32: new Set(["Germany"]) },
  bonusActual: { highestScoringTeam: "Germany", worstTeam: "Curaçao", bestThird: null, topScorer: null },
} as any;

const p = {
  slug: "p1",
  group: [
    { matchNo: 1, predHome: 2, predAway: 0 }, // exact => 3
    { matchNo: 2, predHome: 0, predAway: 0 }, // correct draw => 1
    { matchNo: 3, predHome: 1, predAway: 0 }, // unplayed => 0
  ],
  knockout: [{ tier: "R32", team: "Germany" }, { tier: "R32", team: "Brazil" }], // +4
  bonus: { bestScoringTeam: "Germany", worstTeam: "Brazil", bestThird: null, topScorer: null }, // +16
} as any;

describe("engine", () => {
  it("scores group + knockout + bonus", () => {
    expect(scoreParticipant(p, world)).toEqual({ slug: "p1", groupPts: 4, knockoutPts: 4, bonusPts: 16, total: 24 });
  });
  it("ranks the whole field by total (competition ranking)", () => {
    const q = { ...p, slug: "p2", knockout: [], bonus: { bestScoringTeam: null, worstTeam: null, bestThird: null, topScorer: null } };
    const scored = scoreAll([p, q] as any, world);
    expect(scored.find((s) => s.slug === "p1")!.rank).toBe(1); // 24
    expect(scored.find((s) => s.slug === "p2")!.rank).toBe(2); // 4
  });
});
```

- [ ] **Step 2: Run, confirm fail.**

- [ ] **Step 3: Implement** — `lib/scoring/engine.ts`

```ts
import { groupPoints } from "./group";
import { knockoutPoints, type KnockoutPick, type Qualifiers } from "./knockout";
import { bonusPoints, type BonusPick, type BonusActual } from "./bonus";
import { assignRanks } from "./ranking";

export type MatchActual = { matchNo: number; status: string; actualHome: number | null; actualAway: number | null };
export type GroupPick = { matchNo: number; predHome: number; predAway: number };
export type ParticipantInput = { slug: string; group: GroupPick[]; knockout: KnockoutPick[]; bonus: BonusPick };
export type WorldState = { matches: MatchActual[]; qualifiers: Qualifiers; bonusActual: BonusActual };
export type ScoreParts = { slug: string; groupPts: number; knockoutPts: number; bonusPts: number; total: number };
export type Scored = ScoreParts & { rank: number };

export function scoreParticipant(p: ParticipantInput, world: WorldState): ScoreParts {
  const byNo = new Map(world.matches.map((m) => [m.matchNo, m]));
  let groupPts = 0;
  for (const g of p.group) {
    const m = byNo.get(g.matchNo);
    if (!m || m.status !== "FINISHED" || m.actualHome == null || m.actualAway == null) continue;
    groupPts += groupPoints({ home: g.predHome, away: g.predAway }, { home: m.actualHome, away: m.actualAway });
  }
  const knockoutPts = knockoutPoints(p.knockout, world.qualifiers);
  const bonusPts = bonusPoints(p.bonus, world.bonusActual);
  return { slug: p.slug, groupPts, knockoutPts, bonusPts, total: groupPts + knockoutPts + bonusPts };
}

export function scoreAll(participants: ParticipantInput[], world: WorldState): Scored[] {
  const parts = participants.map((p) => scoreParticipant(p, world));
  const rankBySlug = new Map(assignRanks(parts.map((s) => ({ slug: s.slug, total: s.total }))).map((r) => [r.slug, r.rank]));
  return parts.map((s) => ({ ...s, rank: rankBySlug.get(s.slug)! }));
}
```

- [ ] **Step 4: Run, confirm pass.**

- [ ] **Step 5: Commit**

```bash
git add lib/scoring/engine.ts lib/scoring/engine.test.ts
git commit -m "feat: scoring engine orchestrator (group+knockout+bonus, ranked)"
```

---

## Task 7: Golden gate — engine reproduces PDF totals

**Files:** Create `scripts/validate-engine.ts`; add a `score:validate` script to `package.json`.

The full-engine analogue of Plan 2's seed reconciliation: build the **snapshot world** from the seed (matches with actuals, **empty** qualifiers ⇒ 0 knockout pts, `bonusActual` = `bonus_actuals_snapshot.json` ⇒ the 4 settled bonuses), score every participant, and assert `total == pdfTotal` for all non-flagged players.

- [ ] **Step 1: Implement** — `scripts/validate-engine.ts`

```ts
import { readFileSync } from "node:fs";
import { scoreAll, type ParticipantInput, type WorldState } from "@/lib/scoring/engine";

const read = (p: string) => JSON.parse(readFileSync(`prisma/seed/${p}`, "utf8"));
const matchesRaw = read("reference/matches.json");
const teamsByName = new Map<string, { home: string; away: string }>();
const fixtureByNo = new Map<number, any>(matchesRaw.map((m: any) => [m.matchNo, m]));

const participants = read("participants.json");
const group = read("group_predictions.json");
const knockout = read("knockout_predictions.json");
const bonus = read("bonus_predictions.json");
const snapshot = read("reference/bonus_actuals_snapshot.json");

const groupBySlug = new Map<string, any[]>();
for (const g of group) (groupBySlug.get(g.slug) ?? groupBySlug.set(g.slug, []).get(g.slug)!).push(g);
const koBySlug = new Map<string, any[]>();
for (const k of knockout) (koBySlug.get(k.slug) ?? koBySlug.set(k.slug, []).get(k.slug)!).push(k);
const bonusBySlug = new Map<string, any>(bonus.map((b: any) => [b.slug, b]));

const inputs: ParticipantInput[] = participants.map((p: any) => ({
  slug: p.slug,
  group: (groupBySlug.get(p.slug) ?? []).map((g) => ({ matchNo: g.matchNo, predHome: g.predHome, predAway: g.predAway })),
  knockout: (koBySlug.get(p.slug) ?? []).map((k) => ({ tier: k.tier, team: k.team })),
  bonus: bonusBySlug.get(p.slug) ?? { bestScoringTeam: null, worstTeam: null, bestThird: null, topScorer: null },
}));

const world: WorldState = {
  matches: matchesRaw.map((m: any) => ({ matchNo: m.matchNo, status: m.status, actualHome: m.actualHome, actualAway: m.actualAway })),
  qualifiers: {}, // knockouts unplayed at snapshot
  bonusActual: snapshot,
};

const scored = new Map(scoreAll(inputs, world).map((s) => [s.slug, s]));
const statusBySlug = new Map<string, string>(participants.map((p: any) => [p.slug, p.seedStatus]));
const checked = participants.filter((p: any) => statusBySlug.get(p.slug) !== "unreconciled");
const failed = checked.filter((p: any) => scored.get(p.slug)!.total !== p.pdfTotal);

console.log(`engine reproduces pdfTotal: ${checked.length - failed.length}/${checked.length}`);
if (failed.length) {
  console.error("MISMATCHES:", failed.slice(0, 20).map((p: any) => `${p.slug}: ${scored.get(p.slug)!.total}!=${p.pdfTotal}`).join(", "));
  process.exit(1);
}
```

- [ ] **Step 2: Add the script to `package.json` `scripts`**

```json
"score:validate": "tsx scripts/validate-engine.ts",
```

- [ ] **Step 3: Run the golden gate**

```bash
npm run score:validate
```
Expected: `engine reproduces pdfTotal: 115/115`, exit 0.

- [ ] **Step 4: Commit**

```bash
git add scripts/validate-engine.ts package.json
git commit -m "feat: golden gate — engine reproduces PDF totals (115/115)"
```

---

## Task 8: Score & persist the snapshot — integration

**Files:** Create `scripts/score-snapshot.ts`, `tests/score-persist.test.ts`; add `score:snapshot` to `package.json`.

Compute the snapshot scores from the **DB** (so Plan 5's UI has data): read participants/predictions/matches/bonus snapshot from Postgres, run the engine, and upsert `ParticipantScore` + a `RankSnapshot` under a synthetic `SyncRun(provider:"seed-snapshot")`.

- [ ] **Step 1: Implement** — `scripts/score-snapshot.ts`

```ts
import { PrismaClient } from "@prisma/client";
import { scoreAll, type ParticipantInput, type WorldState } from "@/lib/scoring/engine";
import { readFileSync } from "node:fs";

const prisma = new PrismaClient();

async function main() {
  const snapshot = JSON.parse(readFileSync("prisma/seed/reference/bonus_actuals_snapshot.json", "utf8"));
  const [participants, matches, gp, kp, bp, teams] = await Promise.all([
    prisma.participant.findMany(),
    prisma.match.findMany(),
    prisma.groupPrediction.findMany(),
    prisma.knockoutPrediction.findMany(),
    prisma.bonusPrediction.findMany(),
    prisma.team.findMany(),
  ]);
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const matchNoById = new Map(matches.map((m) => [m.id, m.matchNo!]));
  const pSlug = new Map(participants.map((p) => [p.id, p.slug]));

  const groupBySlug = new Map<string, any[]>();
  for (const g of gp) (groupBySlug.get(pSlug.get(g.participantId)!) ?? groupBySlug.set(pSlug.get(g.participantId)!, []).get(pSlug.get(g.participantId)!)!).push({ matchNo: matchNoById.get(g.matchId)!, predHome: g.predHome, predAway: g.predAway });
  const koBySlug = new Map<string, any[]>();
  for (const k of kp) (koBySlug.get(pSlug.get(k.participantId)!) ?? koBySlug.set(pSlug.get(k.participantId)!, []).get(pSlug.get(k.participantId)!)!).push({ tier: k.tier, team: teamName.get(k.teamId)! });
  const bonusBySlug = new Map(bp.map((b) => [pSlug.get(b.participantId)!, {
    bestScoringTeam: b.bestScoringTeamId ? teamName.get(b.bestScoringTeamId)! : null,
    worstTeam: b.worstTeamId ? teamName.get(b.worstTeamId)! : null,
    bestThird: b.bestThirdTeamId ? teamName.get(b.bestThirdTeamId)! : null,
    topScorer: b.topScorerName ?? null,
  }]));

  const inputs: ParticipantInput[] = participants.map((p) => ({
    slug: p.slug,
    group: groupBySlug.get(p.slug) ?? [],
    knockout: koBySlug.get(p.slug) ?? [],
    bonus: bonusBySlug.get(p.slug) ?? { bestScoringTeam: null, worstTeam: null, bestThird: null, topScorer: null },
  }));
  const world: WorldState = {
    matches: matches.map((m) => ({ matchNo: m.matchNo!, status: m.status, actualHome: m.homeGoals, actualAway: m.awayGoals })),
    qualifiers: {},
    bonusActual: snapshot,
  };

  const scored = scoreAll(inputs, world);
  const pid = new Map(participants.map((p) => [p.slug, p.id]));
  const run = await prisma.syncRun.create({ data: { ranAt: new Date(), provider: "seed-snapshot", status: "success", engineVersion: "p3" } });

  for (const s of scored) {
    const participantId = pid.get(s.slug)!;
    await prisma.participantScore.upsert({
      where: { participantId },
      update: { groupPts: s.groupPts, knockoutPts: s.knockoutPts, bonusPts: s.bonusPts, total: s.total, projectedTotal: s.total, rank: s.rank },
      create: { participantId, groupPts: s.groupPts, knockoutPts: s.knockoutPts, bonusPts: s.bonusPts, total: s.total, projectedTotal: s.total, rank: s.rank },
    });
    await prisma.rankSnapshot.upsert({
      where: { participantId_syncRunId: { participantId, syncRunId: run.id } },
      update: {},
      create: { participantId, syncRunId: run.id, rank: s.rank, total: s.total, groupPts: s.groupPts, knockoutPts: s.knockoutPts, bonusPts: s.bonusPts, capturedAt: run.ranAt },
    });
  }
  console.log(`scored & persisted ${scored.length} participants (rank 1 total = ${Math.min(...scored.map((s) => s.rank)) && scored.find((s) => s.rank === 1)!.total})`);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
```

- [ ] **Step 2: Add the script** to `package.json` `scripts`: `"score:snapshot": "tsx scripts/score-snapshot.ts",`

- [ ] **Step 3: Seed + score, then verify the leaderboard in the DB**

```bash
npm run seed:load && npm run score:snapshot
node -e "const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const top=await p.participantScore.findMany({orderBy:{rank:'asc'},take:5,include:{participant:true}});console.log(top.map(s=>({rank:s.rank,name:s.participant.displayName,total:s.total})));await p.\$disconnect()})()"
```
Expected: the top-5 leaderboard matches the PDF ranking (e.g. Periklis Gkotsis 67, Bimperis Giorgos 54, Nic Otheitis 53, DPG GATE7 51, then five tied at 49 — rank 1..4 then 5).

- [ ] **Step 4: Write the integration test** — `tests/score-persist.test.ts`

```ts
import { describe, it, expect, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
afterAll(async () => { await prisma.$disconnect(); });

describe("snapshot scores persisted", () => {
  it("has a ParticipantScore for every participant and a consistent #1", async () => {
    const [participants, scores] = await Promise.all([prisma.participant.count(), prisma.participantScore.count()]);
    expect(scores).toBe(participants);
    const top = await prisma.participantScore.findFirst({ orderBy: { rank: "asc" }, include: { participant: true } });
    expect(top?.rank).toBe(1);
    expect(top?.total).toBeGreaterThan(0);
  });
});
```

> This test depends on `npm run seed:load && npm run score:snapshot` having been run (Step 3). It is an integration check, not part of the pure-unit suite; document that it requires a seeded+scored DB.

- [ ] **Step 5: Run the test**

```bash
npx vitest run tests/score-persist.test.ts
```
Expected: pass.

- [ ] **Step 6: Commit**

```bash
git add scripts/score-snapshot.ts tests/score-persist.test.ts package.json
git commit -m "feat: compute & persist snapshot scores + integration test"
```

---

## Self-Review

- **Spec coverage:** §8.1 group (reused), §8.2 knockout tiers (Task 1), §8.5 bonus + tie-break derivations (Tasks 2,5), §8.3 standings/best-thirds (Tasks 4,5), §8.6 competition ranking (Task 3), engine orchestration (Task 6), §10 golden gate (Task 7), and persistence for the UI (Task 8). Live wiring of qualifiers/bonus-actual derivation to the sports API is **Plan 4**; `knockoutPotentialPts`/`projectedTotal` are set to a safe snapshot value (`projectedTotal = total`, potential refined in Plan 5).
- **Placeholder scan:** none — complete code for every code step; the golden gate has an exact expected output (115/115).
- **Type consistency:** `Tier` imported from `lib/seed/schema`; `KnockoutPick`/`Qualifiers`/`BonusPick`/`BonusActual` shared between `knockout.ts`/`bonus.ts` and `engine.ts`; `StandingRow` shared by `standings.ts`/`derive.ts`; `ParticipantInput`/`WorldState` consumed identically by `validate-engine.ts` and `score-snapshot.ts`; Prisma composite key `participantId_syncRunId` matches Plan 1's `RankSnapshot` schema.
- **Known caveat:** the golden gate credits the four settled bonuses via the snapshot (matching Plan 2's reconciliation); `derive.ts` is unit-tested on synthetic standings and is exercised against live standings in Plan 4 (mid-group-stage snapshot best-3rd is provisional and not used as the derivation's acceptance test).

# Knockout Matches in the Sync Pipeline — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep `/api/sync` awake through the knockouts (so knockout points auto-award every round) and persist bracket matches into the DB (so the elimination engine sees losers and `advancedTeamId` is populated).

**Architecture:** Four changes on the sync path. The pure sync core (`lib/sync/run.ts`) gains a provider-schedule wake check + a fixtures→knockout-match derivation, exposed on `SyncPlan`. The ESPN provider exposes the bracket advancer. `persist.ts` upserts the knockout rows. `route.ts` reorders so the wake decision reads the provider schedule, not our group-only DB. Group scoring and `deriveQualifiers` are untouched.

**Tech Stack:** TypeScript, Prisma, Vitest, Next.js 16.

---

## File structure
- **Modify** `lib/providers/types.ts` — add optional `advanced?: string | null` to `ProviderFixture`.
- **Modify** `lib/sync/run.ts` — `roundToStage`, `KnockoutMatchInput`, `deriveKnockoutMatches`, `hasActiveWindow`; add `knockoutMatches` to `SyncPlan` and populate in `buildSyncPlan`.
- **Modify** `lib/sync/run.test.ts` — unit tests for the three new pure functions.
- **Modify** `lib/providers/espn.ts` — `espnAdvancer` pure helper + set `advanced` on each fixture + read `winner` off competitors.
- **Create** `lib/providers/espn.test.ts` — unit tests for `espnAdvancer`.
- **Modify** `lib/sync/persist.ts` — upsert `plan.knockoutMatches` as `Match` rows.
- **Modify** `app/api/sync/route.ts` — fetch fixtures first, wake-decide from provider fixtures, then fetch standings/scorers + recompute.

---

## Task 1: Pure sync-core additions (wake check, stage map, knockout derivation)

**Files:**
- Modify: `lib/providers/types.ts`
- Modify: `lib/sync/run.ts`
- Test: `lib/sync/run.test.ts`

- [ ] **Step 1: Add `advanced` to `ProviderFixture`**

In `lib/providers/types.ts`, add to the `ProviderFixture` type (after `round`):
```ts
  round: string; // e.g. "group-stage", "Round of 32"
  /** Canonical team that PROGRESSES from a finished knockout tie (penalty winner or
   *  regulation winner); null for group / undecided / unknown. Optional so existing
   *  fixture constructors (mocks) need no change. */
  advanced?: string | null;
```

- [ ] **Step 2: Write the failing tests** — append to `lib/sync/run.test.ts`:

```ts
import { roundToStage, deriveKnockoutMatches, hasActiveWindow } from "./run";
import type { ProviderFixture } from "@/lib/providers/types";

const fx = (over: Partial<ProviderFixture>): ProviderFixture => ({
  externalId: "e1", dateUtc: "2026-06-30T18:00:00Z", status: "FINISHED",
  home: "Mexico", away: "Spain", homeGoals: 1, awayGoals: 0, round: "round-of-32", advanced: "Mexico", ...over,
});

describe("roundToStage", () => {
  it("maps knockout round labels to Match stages, group/unknown to null", () => {
    expect(roundToStage("round-of-32")).toBe("R32");
    expect(roundToStage("Round of 16")).toBe("R16");
    expect(roundToStage("quarterfinal")).toBe("QF");
    expect(roundToStage("Semifinals")).toBe("SF");
    expect(roundToStage("third-place")).toBe("THIRD");
    expect(roundToStage("Final")).toBe("FINAL");
    expect(roundToStage("group-stage")).toBeNull();
    expect(roundToStage("")).toBeNull();
  });
});

describe("deriveKnockoutMatches", () => {
  it("emits one input per knockout fixture, skipping group fixtures", () => {
    const out = deriveKnockoutMatches([
      fx({ externalId: "k1", round: "round-of-32", home: "Mexico", away: "Spain", advanced: "Mexico" }),
      fx({ externalId: "g1", round: "group-stage", home: "Brazil", away: "Serbia", advanced: null }),
      fx({ externalId: "k2", round: "round-of-16", home: "France", away: "Ghana", status: "SCHEDULED", homeGoals: null, awayGoals: null, advanced: null }),
    ]);
    expect(out.map((m) => m.externalId)).toEqual(["k1", "k2"]);
    expect(out[0]).toMatchObject({ stage: "R32", home: "Mexico", away: "Spain", advanced: "Mexico", status: "FINISHED" });
    expect(out[1]).toMatchObject({ stage: "R16", status: "SCHEDULED", advanced: null });
  });
});

describe("hasActiveWindow", () => {
  const now = new Date("2026-06-30T12:00:00Z");
  it("is active when a fixture is LIVE or kicks off within the lookahead", () => {
    expect(hasActiveWindow([fx({ status: "LIVE" })], now, 30)).toBe(true);
    expect(hasActiveWindow([fx({ status: "SCHEDULED", dateUtc: "2026-06-30T12:20:00Z" })], now, 30)).toBe(true);
  });
  it("is idle when everything is finished or kicks off beyond the lookahead", () => {
    expect(hasActiveWindow([fx({ status: "FINISHED" })], now, 30)).toBe(false);
    expect(hasActiveWindow([fx({ status: "SCHEDULED", dateUtc: "2026-06-30T18:00:00Z" })], now, 30)).toBe(false);
    expect(hasActiveWindow([], now, 30)).toBe(false);
  });
});
```

- [ ] **Step 3: Run the tests, verify they FAIL**

Run: `npx vitest run lib/sync/run.test.ts`
Expected: FAIL — `roundToStage`/`deriveKnockoutMatches`/`hasActiveWindow` are not exported.

- [ ] **Step 4: Implement in `lib/sync/run.ts`**

Add near `roundToTier` (after it):
```ts
import type { MatchStage } from "@prisma/client";

/** Map a provider fixture `round` label to the DB Match stage. Distinct from
 *  `roundToTier` (prediction tiers): here the final is FINAL and the 3rd-place
 *  playoff is THIRD. Group/unrecognized → null. */
export function roundToStage(round: string): MatchStage | null {
  const r = round.toLowerCase();
  if (/round.?of.?32|last.?32|\br32\b/.test(r)) return "R32";
  if (/round.?of.?16|last.?16|\br16\b/.test(r)) return "R16";
  if (/quarter|\bqf\b/.test(r)) return "QF";
  if (/semi|\bsf\b/.test(r)) return "SF";
  if (/third|3rd/.test(r)) return "THIRD";
  if (/final/.test(r)) return "FINAL";
  return null;
}

export type KnockoutMatchInput = {
  externalId: string;
  stage: MatchStage;
  kickoffUtc: string; // ISO
  home: string; away: string; // canonical names
  homeGoals: number | null; awayGoals: number | null;
  status: ProviderFixture["status"];
  advanced: string | null; // canonical team that progresses, if known
};

/** Every knockout provider fixture as a persistable input (group fixtures dropped). */
export function deriveKnockoutMatches(fixtures: ProviderFixture[]): KnockoutMatchInput[] {
  const out: KnockoutMatchInput[] = [];
  for (const f of fixtures) {
    const stage = roundToStage(f.round);
    if (!stage) continue;
    out.push({
      externalId: f.externalId, stage, kickoffUtc: f.dateUtc,
      home: f.home, away: f.away, homeGoals: f.homeGoals, awayGoals: f.awayGoals,
      status: f.status, advanced: f.advanced ?? null,
    });
  }
  return out;
}

/** Whether the provider schedule has anything worth syncing now: a LIVE fixture, or a
 *  not-yet-finished fixture kicking off within `lookaheadMin`. Reads the real schedule
 *  (incl. the bracket) so the idle-skip can't go blind once group matches are all done. */
export function hasActiveWindow(fixtures: ProviderFixture[], now: Date, lookaheadMin: number): boolean {
  const horizon = now.getTime() + lookaheadMin * 60_000;
  return fixtures.some(
    (f) => f.status === "LIVE" || (f.status !== "FINISHED" && Date.parse(f.dateUtc) <= horizon),
  );
}
```

Add `knockoutMatches` to the `SyncPlan` type:
```ts
export type SyncPlan = {
  actuals: ReconciledActual[];
  standings: ProviderStanding[];
  scorers: ProviderScorer[];
  bonusActual: BonusActual;
  qualifiers: Qualifiers;
  knockoutMatches: KnockoutMatchInput[];
  scored: Scored[];
};
```

In `buildSyncPlan`, after `const qualifiers = deriveQualifiers(...)`, add:
```ts
  const knockoutMatches = deriveKnockoutMatches(fixtures);
```
and add `knockoutMatches` to the returned object:
```ts
  return { actuals, standings, scorers, bonusActual, qualifiers, knockoutMatches, scored };
```

- [ ] **Step 5: Run the tests, verify they PASS**

Run: `npx vitest run lib/sync/run.test.ts && npx tsc --noEmit`
Expected: PASS; typecheck clean.

- [ ] **Step 6: Commit**
```bash
git add lib/providers/types.ts lib/sync/run.ts lib/sync/run.test.ts
git commit -m "feat(sync): provider-schedule wake check + knockout-match derivation (pure)"
```

---

## Task 2: ESPN provider — the bracket advancer

**Files:**
- Modify: `lib/providers/espn.ts`
- Test: `lib/providers/espn.test.ts` (create)

- [ ] **Step 1: Write the failing test** — create `lib/providers/espn.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { espnAdvancer } from "./espn";

describe("espnAdvancer", () => {
  const base = { finished: true, homeName: "Mexico", awayName: "Spain", homeScore: 1, awayScore: 0 };
  it("returns null for an unfinished fixture", () => {
    expect(espnAdvancer({ ...base, finished: false })).toBeNull();
  });
  it("uses the ESPN winner flag when present", () => {
    expect(espnAdvancer({ ...base, homeScore: 0, awayScore: 0, awayWinner: true })).toBe("Spain");
  });
  it("uses the penalty advancer (already canonical) when scores are level", () => {
    expect(espnAdvancer({ ...base, homeScore: 1, awayScore: 1, penaltyAdvancer: "Spain" })).toBe("Spain");
  });
  it("falls back to the higher score", () => {
    expect(espnAdvancer({ ...base, homeScore: 2, awayScore: 1 })).toBe("Mexico");
  });
  it("returns null on a level score with no winner flag or penalty note", () => {
    expect(espnAdvancer({ ...base, homeScore: 1, awayScore: 1 })).toBeNull();
  });
});
```

- [ ] **Step 2: Run it, verify it FAILS**

Run: `npx vitest run lib/providers/espn.test.ts`
Expected: FAIL — `espnAdvancer` not exported.

- [ ] **Step 3: Implement in `lib/providers/espn.ts`**

Add the `winner` field to the competitor shape (find `type EspnCompetitor = {...}` and extend):
```ts
type EspnCompetitor = { homeAway?: string; score?: string | number; winner?: boolean; team: EspnTeam };
```

Add the pure helper (near the top-level functions, e.g. after `fetchJson`):
```ts
/** The canonical team that progresses from a FINISHED knockout tie. Precedence:
 *  ESPN's per-competitor `winner` flag → the (already-canonical) penalty advancer →
 *  the higher regulation/ET score → null (level with no other signal). */
export function espnAdvancer(input: {
  finished: boolean;
  homeName: string; awayName: string;
  homeScore: number | null; awayScore: number | null;
  homeWinner?: boolean; awayWinner?: boolean;
  penaltyAdvancer?: string | null;
}): string | null {
  const { finished, homeName, awayName, homeScore, awayScore } = input;
  if (!finished) return null;
  if (input.homeWinner === true) return homeName;
  if (input.awayWinner === true) return awayName;
  if (input.penaltyAdvancer === homeName || input.penaltyAdvancer === awayName) return input.penaltyAdvancer!;
  if (homeScore != null && awayScore != null) {
    if (homeScore > awayScore) return homeName;
    if (awayScore > homeScore) return awayName;
  }
  return null;
}
```

In `getFixtures`, inside the event loop (where `homeName`, `awayName`, `st`, `hasScore`, `home`, `away`, `c` are in scope), before the `byId.set(...)` call, compute the advancer:
```ts
        const finished = st.completed === true || st.state === "post";
        // Penalty note e.g. "Paraguay advance 4-3 on penalties" — take the leading name.
        const penNote = (c.notes ?? []).map((n) => n.headline ?? "").find((h) => / advance .*penalt/i.test(h));
        const penName = penNote ? /^(.*?)\s+advance\b/i.exec(penNote.trim())?.[1]?.trim() : null;
        const penaltyAdvancer = penName ? tryEspnTeamToCanonical(penName) : null;
        const advanced = espnAdvancer({
          finished,
          homeName, awayName,
          homeScore: hasScore ? Number(home.score) : null,
          awayScore: hasScore ? Number(away.score) : null,
          homeWinner: home.winner, awayWinner: away.winner,
          penaltyAdvancer,
        });
```
Then add `advanced,` to the object passed to `byId.set(...)`:
```ts
          round: e.season?.slug ?? c.notes?.[0]?.headline ?? e.league?.round ?? "",
          advanced,
        });
```

- [ ] **Step 4: Run tests + typecheck**

Run: `npx vitest run lib/providers/espn.test.ts && npx tsc --noEmit`
Expected: PASS; clean.

- [ ] **Step 5: Commit**
```bash
git add lib/providers/espn.ts lib/providers/espn.test.ts
git commit -m "feat(espn): derive the bracket advancer (winner flag / penalties / score)"
```

---

## Task 3: Persist knockout matches

**Files:**
- Modify: `lib/sync/persist.ts`

- [ ] **Step 1: Add the knockout upsert to `persistSyncPlan`**

In `lib/sync/persist.ts`, immediately AFTER the `// 1. Match actuals ...` loop (the `for (const a of plan.actuals) { ... }` block) and before `// 2. Group standings`, insert:
```ts
  // 1b. Knockout bracket matches (matchNo stays null so they never enter ourMatches /
  //     reconcileActuals / group scoring). Keyed by externalId. Skips placeholder
  //     fixtures whose competitors don't resolve to real teams.
  for (const km of plan.knockoutMatches) {
    const homeTeamId = teamIdByName.get(km.home);
    const awayTeamId = teamIdByName.get(km.away);
    if (homeTeamId == null || awayTeamId == null) continue;
    const winnerTeamId =
      km.homeGoals != null && km.awayGoals != null
        ? km.homeGoals > km.awayGoals
          ? homeTeamId
          : km.awayGoals > km.homeGoals
            ? awayTeamId
            : null
        : null;
    const advancedTeamId = km.advanced ? (teamIdByName.get(km.advanced) ?? null) : null;
    const data = {
      stage: km.stage,
      kickoffUtc: new Date(km.kickoffUtc),
      homeTeamId,
      awayTeamId,
      homeGoals: km.homeGoals,
      awayGoals: km.awayGoals,
      status: mapStatus(km.status),
      winnerTeamId,
      advancedTeamId,
    };
    await tx.match.upsert({
      where: { externalId: km.externalId },
      update: data,
      create: { externalId: km.externalId, matchNo: null, ...data },
    });
  }
```

- [ ] **Step 2: Typecheck + full suite + build**

Run: `npx tsc --noEmit && npx vitest run && npx next build`
Expected: clean; all tests pass; build succeeds.

(No new unit test here: the derivation that feeds this loop is unit-tested in Task 1, and the winner/skip logic mirrors the existing standings-upsert pattern; correctness of the DB write is covered by tsc + build. The elimination engine's existing tests already assert the bracket-loser behaviour that these rows now feed in prod.)

- [ ] **Step 3: Commit**
```bash
git add lib/sync/persist.ts
git commit -m "feat(sync): persist knockout bracket matches (externalId-keyed, matchNo null)"
```

---

## Task 4: Wake the sync from the provider schedule

**Files:**
- Modify: `app/api/sync/route.ts`

- [ ] **Step 1: Import the wake helper**

At the top of `app/api/sync/route.ts`, add `hasActiveWindow` to the existing `@/lib/sync/run` import:
```ts
import { buildSyncPlan, hasActiveWindow } from "@/lib/sync/run";
```

- [ ] **Step 2: Replace the DB-based idle-skip + the single provider fetch with fetch-fixtures-first → wake-check → fetch-rest**

Find and REMOVE the current DB idle-skip block (the `if (!force) { const horizon = ...; const pending = await prisma.match.count({...}); if (pending === 0) { ...skipped run...; return } }`).

Then find the current provider fetch block:
```ts
  const provider = providerOverride ?? getProvider();
  let fixtures, standings, scorers;
  try {
    [fixtures, standings, scorers] = await Promise.all([
      provider.getFixtures(),
      provider.getStandings(),
      provider.getScorers(),
    ]);
  } catch (e) {
    const run = await prisma.syncRun.create({
      data: {
        ranAt,
        provider: provider.name,
        status: "error",
        engineVersion: ENGINE_VERSION,
        notes: `provider error: ${(e as Error).message}`.slice(0, 500),
      },
    });
    return NextResponse.json(
      { status: "error", syncRunId: run.id, error: "provider fetch failed" },
      { status: 502 },
    );
  }
```
Replace it ENTIRELY with (fetch fixtures first → wake-decide from the schedule → fetch the rest only when active):
```ts
  const provider = providerOverride ?? getProvider();

  // Fetch the schedule first (cheap; ESPN has no quota). The wake decision reads the
  // PROVIDER's fixtures — including the knockout bracket — so it can't go blind once
  // our group matches are all finished (they're the only matches seeded in our DB).
  let fixtures;
  try {
    fixtures = await provider.getFixtures();
  } catch (e) {
    const run = await prisma.syncRun.create({
      data: { ranAt, provider: provider.name, status: "error", engineVersion: ENGINE_VERSION,
        notes: `provider error: ${(e as Error).message}`.slice(0, 500) },
    });
    return NextResponse.json({ status: "error", syncRunId: run.id, error: "provider fetch failed" }, { status: 502 });
  }

  // Skip the recompute when the schedule is idle: nothing live and no kickoff within
  // the lookahead. `?force=1` bypasses this.
  if (!force && !hasActiveWindow(fixtures, ranAt, IDLE_LOOKAHEAD_MIN)) {
    const run = await prisma.syncRun.create({
      data: { ranAt, provider: provider.name, status: "skipped", engineVersion: ENGINE_VERSION,
        notes: "idle: no live or imminent fixture on the provider schedule" },
    });
    return NextResponse.json({ status: "skipped", syncRunId: run.id });
  }

  let standings, scorers;
  try {
    [standings, scorers] = await Promise.all([provider.getStandings(), provider.getScorers()]);
  } catch (e) {
    const run = await prisma.syncRun.create({
      data: { ranAt, provider: provider.name, status: "error", engineVersion: ENGINE_VERSION,
        notes: `provider error: ${(e as Error).message}`.slice(0, 500) },
    });
    return NextResponse.json({ status: "error", syncRunId: run.id, error: "provider fetch failed" }, { status: 502 });
  }
```

(The `buildSyncPlan({ fixtures, standings, scorers, ... })` call below is unchanged.)

- [ ] **Step 3: Typecheck + full suite + build**

Run: `npx tsc --noEmit && npx vitest run && npx next build`
Expected: clean; all tests pass; build succeeds.

- [ ] **Step 4: Commit**
```bash
git add "app/api/sync/route.ts"
git commit -m "fix(sync): wake from the provider schedule, not group-only DB rows"
```

---

## Notes for the implementer
- `IDLE_LOOKAHEAD_MIN` (=30) is already declared in `route.ts`; reuse it. The old `LOCK_KEY`, transaction, and `persistSyncPlan` call stay exactly as they are.
- `MatchStage` is a Prisma-generated enum importable from `@prisma/client`; its members are `GROUP | R32 | R16 | QF | SF | FINAL | THIRD`.
- Do NOT touch `deriveQualifiers`, `knockoutPoints`, group scoring, or the elimination engine — knockout **points** still flow from qualifiers (provider fixtures); the persisted matches feed only the wake decision and the elimination **display**.
- After all four tasks, the elimination engine (`lib/scoring/elimination.ts`, already merged) sees real knockout rows for the first time in prod — its existing "bracket loser busts at deeper tiers" tests already cover the behaviour.

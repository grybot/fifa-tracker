# Stakes-Fed Masthead & Ticker — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the existing masthead + LED ticker stage-aware and stakes-fed (next fixture, cut-line pressure, big mover, ticking kickoff countdown) — no redesign, same components.

**Architecture:** A pure module `lib/db/masthead.ts` (stage label + blurb builder) and a thin loader `getMastheadFacts()` in the same file; a pure `countdownLabel` in `lib/countdown.ts` consumed by a tiny `"use client"` `Countdown` component; `app/(gated)/layout.tsx` wires the facts into the existing pill, `Marquee`, and sub-tag. The `Marquee` component itself is untouched.

**Tech Stack:** Next.js 16 (App Router), Prisma, Vitest, plain CSS.

---

## File structure
- **Create** `lib/db/masthead.ts` — `STAGE_LABEL`, `stageLabel`, `CUT_WATCH_WINDOW`, `buildBlurbs`, `getMastheadFacts` (loader) + types.
- **Create** `lib/db/masthead.test.ts` — unit tests for the pure functions.
- **Create** `lib/countdown.ts` (+ `lib/countdown.test.ts`) — pure `countdownLabel(msLeft)`.
- **Create** `app/(gated)/_components/Countdown.tsx` — ticking client component.
- **Modify** `app/(gated)/layout.tsx` — wire facts; delete the local `buildBlurbs`.
- **Modify** `app/globals.css` — one `.kickoff-count` rule.

---

## Task 1: Pure masthead module (TDD)

**Files:**
- Create: `lib/db/masthead.ts`
- Test: `lib/db/masthead.test.ts`

- [ ] **Step 1: Write the failing test** — create `lib/db/masthead.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { stageLabel, buildBlurbs, type BlurbRow } from "./masthead";

const m = (stage: string, status: string) => ({ stage, status });
const row = (name: string, rank: number, total: number, movement: "up" | "down" | "flat" = "flat", delta: number | null = null): BlurbRow =>
  ({ name, rank, total, movement, delta });

describe("stageLabel", () => {
  it("labels the earliest unfinished stage", () => {
    expect(stageLabel([m("GROUP", "FINISHED"), m("R16", "FINISHED"), m("QF", "SCHEDULED")])).toBe("Quarter-Finals");
    expect(stageLabel([m("GROUP", "FINISHED"), m("R32", "LIVE")])).toBe("Round of 32");
  });
  it("marks the tournament complete after the final", () => {
    expect(stageLabel([m("GROUP", "FINISHED"), m("FINAL", "FINISHED")])).toBe("The Final — Complete");
  });
  it("falls back on an empty DB", () => {
    expect(stageLabel([])).toBe("Season 2026");
  });
});

describe("buildBlurbs", () => {
  const base = {
    leaderName: "Vasilis Kozias", leaderTotal: 352, liveCount: 0,
    stage: "Quarter-Finals",
    next: { home: "France", away: "Germany", stageLabel: "Quarter-Finals", kickoffUtc: "2026-07-09T19:00:00Z" },
    rows: [] as BlurbRow[],
  };
  it("leads with the leader and keeps the tagline last", () => {
    const b = buildBlurbs(base);
    expect(b[0]).toBe("★ LEADER VASILIS KOZIAS ON 352 PTS");
    expect(b[b.length - 1]).toBe("PREDICT · SCORE · PROFIT");
  });
  it("prefers LIVE over the next fixture, and the next fixture over the bare stage", () => {
    expect(buildBlurbs({ ...base, liveCount: 2 })).toContain("● 2 MATCHES LIVE NOW");
    expect(buildBlurbs(base)).toContain("▶ NEXT: FRANCE v GERMANY — QUARTER-FINALS");
    expect(buildBlurbs({ ...base, next: null })).toContain("QUARTER-FINALS");
  });
  it("adds cut-line pressure from the rows and omits it when nobody is chasing", () => {
    const rows = [row("Cut Holder", 10, 301), row("Chaser A", 11, 295), row("Chaser B", 12, 286), row("Far Away", 40, 200)];
    expect(buildBlurbs({ ...base, rows })).toContain("CUT LINE: 10TH ON 301 — 2 CHASING WITHIN 16 PTS");
    expect(buildBlurbs({ ...base, rows: [row("Cut Holder", 10, 301), row("Far", 11, 200)] }).some((b) => b.startsWith("CUT LINE"))).toBe(false);
    expect(buildBlurbs({ ...base, rows: [] }).some((b) => b.startsWith("CUT LINE"))).toBe(false);
  });
  it("names the biggest riser and omits the blurb when nobody rose", () => {
    const rows = [row("Small Up", 5, 300, "up", 2), row("Big Up", 20, 250, "up", 9), row("Down", 30, 240, "down", 4)];
    expect(buildBlurbs({ ...base, rows })).toContain("▲ BIG MOVER: BIG UP UP 9 PLACES");
    expect(buildBlurbs({ ...base, rows: [row("Down", 30, 240, "down", 4)] }).some((b) => b.startsWith("▲"))).toBe(false);
  });
  it("uses PLACE (singular) for a 1-place rise and omits the leader blurb without a leader", () => {
    expect(buildBlurbs({ ...base, rows: [row("One Up", 8, 310, "up", 1)] })).toContain("▲ BIG MOVER: ONE UP UP 1 PLACE");
    expect(buildBlurbs({ ...base, leaderName: null, leaderTotal: null }).some((b) => b.startsWith("★"))).toBe(false);
  });
});
```

- [ ] **Step 2: Run it, verify FAIL**

Run: `npx vitest run lib/db/masthead.test.ts` → FAIL ("Cannot find module './masthead'").

- [ ] **Step 3: Implement the pure part of `lib/db/masthead.ts`:**

```ts
import { prisma } from "@/lib/prisma";

export const STAGE_LABEL: Record<string, string> = {
  GROUP: "Group Stage",
  R32: "Round of 32",
  R16: "Round of 16",
  QF: "Quarter-Finals",
  SF: "Semi-Finals",
  THIRD: "3rd-Place Playoff",
  FINAL: "The Final",
};
const STAGE_ORDER = ["GROUP", "R32", "R16", "QF", "SF", "THIRD", "FINAL"];

export type NextFixture = { home: string; away: string; stageLabel: string; kickoffUtc: string };
export type BlurbRow = { name: string; rank: number; total: number; movement: "up" | "down" | "flat"; delta: number | null };
export type MastheadFacts = { stage: string; next: NextFixture | null };

/** Points behind 10th that still count as "one good result away". */
export const CUT_WATCH_WINDOW = 16;

/** Human stage label from the persisted matches: the earliest stage with an
 *  unfinished match; all finished → the latest stage + " — Complete"; empty → a
 *  neutral fallback. */
export function stageLabel(matches: { stage: string; status: string }[]): string {
  const idx = (s: string) => STAGE_ORDER.indexOf(s);
  const unfinished = matches.filter((m) => m.status !== "FINISHED" && m.status !== "VOID");
  if (unfinished.length > 0) {
    const earliest = unfinished.reduce((a, b) => (idx(a.stage) <= idx(b.stage) ? a : b));
    return STAGE_LABEL[earliest.stage] ?? "Season 2026";
  }
  if (matches.length > 0) {
    const latest = matches.reduce((a, b) => (idx(a.stage) >= idx(b.stage) ? a : b));
    return `${STAGE_LABEL[latest.stage] ?? "Season 2026"} — Complete`;
  }
  return "Season 2026";
}

export type BlurbInput = {
  leaderName: string | null;
  leaderTotal: number | null;
  liveCount: number;
  stage: string;
  next: NextFixture | null;
  rows: BlurbRow[];
};

/** The ticker's fuel — every blurb from live data, each omitted when its inputs are
 *  missing. LED-sober glyphs only (★ ● ▶ ▲); plain text (the Marquee escapes nothing,
 *  so nothing here may ever come from user input beyond participant/team names). */
export function buildBlurbs(input: BlurbInput): string[] {
  const blurbs: string[] = [];
  if (input.leaderName && input.leaderTotal != null) {
    blurbs.push(`★ LEADER ${input.leaderName.toUpperCase()} ON ${input.leaderTotal} PTS`);
  }
  if (input.liveCount > 0) {
    blurbs.push(`● ${input.liveCount} MATCH${input.liveCount === 1 ? "" : "ES"} LIVE NOW`);
  } else if (input.next) {
    blurbs.push(`▶ NEXT: ${input.next.home.toUpperCase()} v ${input.next.away.toUpperCase()} — ${input.next.stageLabel.toUpperCase()}`);
  } else {
    blurbs.push(input.stage.toUpperCase());
  }
  const cutRow = input.rows.find((r) => r.rank === 10);
  if (cutRow) {
    const chasing = input.rows.filter((r) => r.rank > 10 && cutRow.total - r.total <= CUT_WATCH_WINDOW).length;
    if (chasing > 0) blurbs.push(`CUT LINE: 10TH ON ${cutRow.total} — ${chasing} CHASING WITHIN ${CUT_WATCH_WINDOW} PTS`);
  }
  const risers = input.rows.filter((r) => r.movement === "up" && (r.delta ?? 0) > 0);
  if (risers.length > 0) {
    const top = risers.reduce((a, b) => ((b.delta ?? 0) > (a.delta ?? 0) ? b : a));
    const d = top.delta ?? 0;
    blurbs.push(`▲ BIG MOVER: ${top.name.toUpperCase()} UP ${d} PLACE${d === 1 ? "" : "S"}`);
  }
  blurbs.push("PREDICT · SCORE · PROFIT");
  return blurbs;
}

/** One cheap query batch for the masthead: the stage picture + the next scheduled
 *  fixture (with team names). Degrades to a neutral fallback — never crashes the layout. */
export async function getMastheadFacts(): Promise<MastheadFacts> {
  try {
    const [stageRows, nextMatch] = await Promise.all([
      prisma.match.findMany({ select: { stage: true, status: true } }),
      prisma.match.findFirst({ where: { status: "SCHEDULED" }, orderBy: { kickoffUtc: "asc" } }),
    ]);
    const stage = stageLabel(stageRows);
    let next: NextFixture | null = null;
    if (nextMatch) {
      const teams = await prisma.team.findMany({
        where: { id: { in: [nextMatch.homeTeamId, nextMatch.awayTeamId] } },
        select: { id: true, name: true },
      });
      const byId = new Map(teams.map((t) => [t.id, t.name]));
      const home = byId.get(nextMatch.homeTeamId);
      const away = byId.get(nextMatch.awayTeamId);
      if (home && away) {
        next = {
          home,
          away,
          stageLabel: STAGE_LABEL[nextMatch.stage] ?? "Season 2026",
          kickoffUtc: nextMatch.kickoffUtc.toISOString(),
        };
      }
    }
    return { stage, next };
  } catch {
    return { stage: "Season 2026", next: null };
  }
}
```

- [ ] **Step 4: Run it, verify PASS**

Run: `npx vitest run lib/db/masthead.test.ts && npx tsc --noEmit`
Expected: all tests pass; typecheck clean.

- [ ] **Step 5: Commit**

```bash
git add lib/db/masthead.ts lib/db/masthead.test.ts
git commit -m "feat(masthead): stage label + stakes-fed blurb builder + facts loader"
```

---

## Task 2: Countdown (pure label + client component, TDD)

**Files:**
- Create: `lib/countdown.ts`
- Test: `lib/countdown.test.ts`
- Create: `app/(gated)/_components/Countdown.tsx`

- [ ] **Step 1: Write the failing test** — create `lib/countdown.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { countdownLabel } from "./countdown";

describe("countdownLabel", () => {
  it("uses H+M above an hour", () => {
    expect(countdownLabel((2 * 3600 + 14 * 60) * 1000)).toBe("2H 14M");
    expect(countdownLabel((1 * 3600 + 5 * 60) * 1000)).toBe("1H 05M");
  });
  it("uses M+S under an hour", () => {
    expect(countdownLabel((14 * 60 + 3) * 1000)).toBe("14M 03S");
    expect(countdownLabel(59 * 1000)).toBe("0M 59S");
  });
  it("announces kickoff at and past zero", () => {
    expect(countdownLabel(0)).toBe("KICKING OFF…");
    expect(countdownLabel(-5000)).toBe("KICKING OFF…");
  });
});
```

- [ ] **Step 2: Run it, verify FAIL**

Run: `npx vitest run lib/countdown.test.ts` → FAIL ("Cannot find module './countdown'").

- [ ] **Step 3: Implement `lib/countdown.ts`:**

```ts
/** Compact tote-board countdown: "2H 14M" above an hour, "14M 03S" below, and
 *  "KICKING OFF…" at/after zero. Pure — the ticking lives in the client component. */
export function countdownLabel(msLeft: number): string {
  if (msLeft <= 0) return "KICKING OFF…";
  const totalS = Math.floor(msLeft / 1000);
  const h = Math.floor(totalS / 3600);
  const m = Math.floor((totalS % 3600) / 60);
  const s = totalS % 60;
  if (h > 0) return `${h}H ${String(m).padStart(2, "0")}M`;
  return `${m}M ${String(s).padStart(2, "0")}S`;
}
```

- [ ] **Step 4: Run it, verify PASS**

Run: `npx vitest run lib/countdown.test.ts` → PASS.

- [ ] **Step 5: Create `app/(gated)/_components/Countdown.tsx`:**

```tsx
"use client";

import { useEffect, useState } from "react";
import { countdownLabel } from "@/lib/countdown";

/** Ticking "next kickoff in …" for the masthead sub-tag. Server renders an initial
 *  value; the client re-times every second — suppressHydrationWarning absorbs the
 *  unavoidable clock drift between the two (same device as the War Room's
 *  refreshed-at time). */
export function Countdown({ kickoffUtc }: { kickoffUtc: string }) {
  const target = Date.parse(kickoffUtc);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span className="kickoff-count" suppressHydrationWarning>
      next kickoff in {countdownLabel(target - now)}
    </span>
  );
}
```

- [ ] **Step 6: Verify + commit**

Run: `npx tsc --noEmit && npx eslint "app/(gated)/_components/Countdown.tsx" lib/countdown.ts`
Expected: clean.

```bash
git add lib/countdown.ts lib/countdown.test.ts "app/(gated)/_components/Countdown.tsx"
git commit -m "feat(masthead): ticking next-kickoff countdown (pure label + client tick)"
```

---

## Task 3: Wire the layout + CSS

**Files:**
- Modify: `app/(gated)/layout.tsx`
- Modify: `app/globals.css`

- [ ] **Step 1: Rewire `app/(gated)/layout.tsx`**

Replace the imports block at the top with:

```tsx
import type { ReactNode } from "react";
import { getLeaderboard } from "@/lib/db/leaderboard";
import { getLiveMatchCount } from "@/lib/providers/live";
import { buildBlurbs, getMastheadFacts } from "@/lib/db/masthead";
import { Marquee } from "./_components/Marquee";
import { Countdown } from "./_components/Countdown";
```

DELETE the entire local `function buildBlurbs(...) {...}` (the one with the hardcoded "GROUP STAGE IN PROGRESS" / "KNOCKOUT ROUND OPENS SOON" strings).

Replace the data-loading + blurb lines inside `GatedLayout`:

```tsx
  const [{ rows, meta }, liveCount] = await Promise.all([getLeaderboard(), getLiveMatchCount()]);
  const leader = rows[0] ?? null;
  const blurbs = buildBlurbs(leader?.name ?? null, leader?.total ?? null, liveCount);
  const live = liveCount > 0;
```

with:

```tsx
  const [{ rows, meta }, liveCount, facts] = await Promise.all([
    getLeaderboard(),
    getLiveMatchCount(),
    getMastheadFacts(),
  ]);
  const leader = rows[0] ?? null;
  const blurbs = buildBlurbs({
    leaderName: leader?.name ?? null,
    leaderTotal: leader?.total ?? null,
    liveCount,
    stage: facts.stage,
    next: facts.next,
    rows,
  });
  const live = liveCount > 0;
```

Replace the idle pill line:

```tsx
              <span className="pill idle">Group Stage</span>
```

with:

```tsx
              <span className="pill idle">{facts.stage}</span>
```

Replace the sub-tag's trailing "updated" fragment:

```tsx
            Predict &middot; Score &middot; Profit <span className="sep">&#47;&#47;</span> Big Board FC
            Sweepstake <span className="sep">&#47;&#47;</span> updated {meta.dataAgeLabel}
```

with:

```tsx
            Predict &middot; Score &middot; Profit <span className="sep">&#47;&#47;</span> Big Board FC
            Sweepstake <span className="sep">&#47;&#47;</span>{" "}
            {!live && facts.next ? <Countdown kickoffUtc={facts.next.kickoffUtc} /> : <>updated {meta.dataAgeLabel}</>}
```

- [ ] **Step 2: Add the countdown style** — in `app/globals.css`, right after the `.admin-field:focus` rule (end of the admin block), append:

```css
.kickoff-count { color: var(--amber-text); font-variant-numeric: tabular-nums; }
```

- [ ] **Step 3: Full gates**

Run: `npx vitest run && npx tsc --noEmit && npx next build`
Expected: all tests pass; typecheck clean; build succeeds.

- [ ] **Step 4: Commit**

```bash
git add "app/(gated)/layout.tsx" app/globals.css
git commit -m "feat(masthead): stage-aware pill, stakes-fed ticker, kickoff countdown"
```

---

## Notes for the implementer
- `getLeaderboard()`'s rows already carry `name`, `rank`, `total`, `movement` ("up"/"down"/"flat"), `delta` — they satisfy `BlurbRow` structurally; pass them straight through.
- `Marquee` is NOT modified; it just receives the new strings.
- The countdown renders only when `liveCount === 0` AND a scheduled fixture exists — during live play the pill covers it, and after the final the sub-tag reverts to "updated Xm ago".
- Data availability: knockout fixtures (stage, kickoffUtc, teams) exist in the DB since the knockout-sync feature; group matches were always seeded.

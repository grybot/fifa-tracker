# Match-by-Match Position Check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reframe the player page (`/p/[slug]`) into a position-first view — a newest-first "what built my score" ledger (past) plus "your ceiling, by stage" (future) — and add a one-tap landing entry for remembered users.

**Architecture:** Two pure functions in a new `lib/db/ledger.ts` transform the existing `ParticipantCard` (from `getParticipantCard`) into (a) a sorted `LedgerEvent[]` and (b) a `CeilingByStage`. The player page renders a ceiling card + ledger above the existing detail; the solo Matches grid is hidden when not comparing a rival. All UI reuses existing LED/`:root` tokens.

**Tech Stack:** Next.js 16 (Server Components, `force-dynamic`), TypeScript, Prisma, Vitest, plain CSS in `app/globals.css`.

---

## File structure

- **Create** `lib/db/ledger.ts` — `LedgerEvent`, `buildLedger(card)`, `CeilingByStage`, `buildCeiling(card)` (pure, no I/O).
- **Create** `lib/db/ledger.test.ts` — unit tests for both functions.
- **Modify** `lib/db/participant.ts` — add `kickoffUtc` to `GroupRow` and `decidedAt` to `BonusEntry` (sort-key inputs); both already fetched, just surfaced.
- **Create** `app/(gated)/p/[slug]/_components/Ledger.tsx` — presentational ledger list.
- **Create** `app/(gated)/p/[slug]/_components/CeilingCard.tsx` — presentational ceiling-by-stage card.
- **Create** `app/(gated)/_components/MyPositionLink.tsx` — client "view my position" landing CTA (uses `useMeSlug`).
- **Modify** `app/(gated)/p/[slug]/page.tsx` — render `CeilingCard` + `Ledger` above the detail; gate the Matches section on `cmp.hasRival`.
- **Modify** `app/(gated)/page.tsx` — render `<MyPositionLink />` near the top.
- **Modify** `app/globals.css` — `.ledger`/`.led-row`/`.ceiling` styles, beside the existing `.ko-*` block.

---

## Task 1: Surface sort-key inputs on the card

**Files:**
- Modify: `lib/db/participant.ts` (the `GroupRow` type, the `groupRows` mapping, the `BonusEntry` type, the bonus mapping, and `resolveBonusActuals`)

- [ ] **Step 1: Add `kickoffUtc` to the `GroupRow` type**

In `lib/db/participant.ts`, add to the `GroupRow` type (after `matchNo`):

```ts
  matchNo: number;
  kickoffUtc: string; // ISO; sort key for the ledger
```

- [ ] **Step 2: Populate `kickoffUtc` in the groupRows mapping**

In `getParticipantCard`, the `groupRows` `.map((g) => {...})` returns an object starting `matchNo: g.match.matchNo!,`. Add directly under it:

```ts
        matchNo: g.match.matchNo!,
        kickoffUtc: g.match.kickoffUtc.toISOString(),
```

(`g.match.kickoffUtc` is already loaded — `groupPreds: { include: { match: true } }`.)

- [ ] **Step 3: Add `decidedAt` to `BonusEntry` and resolve it**

In the `BonusActuals` type and `resolveBonusActuals`, also carry each key's `decidedAt`. Change `resolveBonusActuals` to return a `decidedAt: Record<BonusKey, string | null>` map alongside the names. Minimal version — add to the `BonusEntry` type:

```ts
  hit: boolean | null;
  decidedAt: string | null; // ISO when this bonus settled; ledger sort key
  pts: number;
```

Then in the `bonus: BonusEntry[]` mapping, set `decidedAt`. The table path has `BonusActual.decidedAt`; surface it. In `resolveBonusActuals`, when reading the table rows build a second map:

```ts
    const byKey = new Map(rows.map((r) => [r.key, r.notes ?? null]));
    const decidedByKey = new Map(rows.map((r) => [r.key, r.decidedAt ? r.decidedAt.toISOString() : null]));
    return {
      topScorer: byKey.get("TOP_SCORER") ?? null,
      bestThird: byKey.get("BEST_THIRD") ?? null,
      highestScoringTeam: byKey.get("HIGHEST_SCORING") ?? null,
      worstTeam: byKey.get("WORST") ?? null,
      decidedAt: {
        TOP_SCORER: decidedByKey.get("TOP_SCORER") ?? null,
        BEST_THIRD: decidedByKey.get("BEST_THIRD") ?? null,
        HIGHEST_SCORING: decidedByKey.get("HIGHEST_SCORING") ?? null,
        WORST: decidedByKey.get("WORST") ?? null,
      },
    };
```

Add `decidedAt: Record<BonusKey, string | null>` to the `BonusActuals` type, and in the snapshot/catch fallbacks set `decidedAt` to all-null. In the `bonusDefs`/`bonus` mapping, set each entry's `decidedAt: bonusActual.decidedAt[d.key]`.

- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit`
Expected: clean (no errors).

- [ ] **Step 5: Commit**

```bash
git add lib/db/participant.ts
git commit -m "feat(participant): surface kickoffUtc + bonus decidedAt for the ledger"
```

---

## Task 2: `buildLedger` (pure, TDD)

**Files:**
- Create: `lib/db/ledger.ts`
- Test: `lib/db/ledger.test.ts`

- [ ] **Step 1: Write the failing test**

Create `lib/db/ledger.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { buildLedger } from "./ledger";
import type { ParticipantCard } from "./participant";

// Minimal card factory — only the fields buildLedger reads.
function card(over: Partial<ParticipantCard> = {}): ParticipantCard {
  return {
    slug: "p1", name: "P One", company: null, fieldSize: 10,
    header: { rank: 1, prevRank: 1, total: 0, groupPts: 0, knockoutPts: 0, bonusPts: 0,
      title: "", prize: 0, refund: false, refundValue: 0, ifItEndedNow: "", distanceToCutoff: 0, inTheMoney: true },
    group: { rows: [], played: 0, biggestHit: null, biggestMiss: null },
    knockout: [],
    knockoutStarted: false,
    bonus: [],
    rivalsAvailable: [],
    ...over,
  } as ParticipantCard;
}

const gRow = (matchNo: number, kickoff: string, result: "exact" | "outcome" | "miss" | "pending", pts: number) => ({
  matchNo, kickoffUtc: kickoff, home: "A", away: "B", homeFlag: "🅰", awayFlag: "🅱",
  homeCode: "A", awayCode: "B", predHome: 1, predAway: 0, actualHome: 1, actualAway: 0,
  status: result === "pending" ? "SCHEDULED" : "FINISHED", result, pts,
});

describe("buildLedger", () => {
  it("emits one event per DECIDED match, newest kickoff first, skipping pending", () => {
    const c = card({ group: { rows: [
      gRow(1, "2026-06-11T18:00:00Z", "exact", 3),
      gRow(2, "2026-06-13T18:00:00Z", "miss", 0),
      gRow(3, "2026-07-01T18:00:00Z", "pending", 0),
    ], played: 2, biggestHit: null, biggestMiss: null } });
    const ev = buildLedger(c);
    expect(ev.map((e) => e.kind)).toEqual(["match", "match"]);
    expect(ev.map((e) => (e as { matchNo: number }).matchNo)).toEqual([2, 1]); // newest kickoff first
    expect(ev[1]).toMatchObject({ kind: "match", status: "exact", pts: 3 });
  });

  it("includes banked knockout + hit bonus, and floats them above matches", () => {
    const c = card({
      group: { rows: [gRow(1, "2026-06-11T18:00:00Z", "outcome", 1)], played: 1, biggestHit: null, biggestMiss: null },
      knockout: [
        { tier: "R32", label: "Round of 32", pointsEach: 4, picks: [
          { team: "Mexico", flag: "🇲🇽", code: "MEX", state: "banked" },
          { team: "Spain", flag: "🇪🇸", code: "ESP", state: "pending" },
        ] },
      ],
      bonus: [
        { key: "WORST", label: "Worst Team", myPick: "Curaçao", myPickFlag: "🇨🇼", actual: "Curaçao", actualFlag: "🇨🇼", hit: true, decidedAt: "2026-06-20T12:00:00Z", pts: 16 },
        { key: "TOP_SCORER", label: "Top Scorer", myPick: "Mbappe", myPickFlag: null, actual: null, actualFlag: null, hit: null, decidedAt: null, pts: 0 },
      ],
    });
    const ev = buildLedger(c);
    const kinds = ev.map((e) => e.kind);
    expect(kinds.filter((k) => k === "knockout")).toHaveLength(1); // only banked
    expect(kinds.filter((k) => k === "bonus")).toHaveLength(1);    // only hit
    expect(kinds.filter((k) => k === "match")).toHaveLength(1);
    expect(kinds[kinds.length - 1]).toBe("match"); // match sorts below the recent knockout/bonus
    const ko = ev.find((e) => e.kind === "knockout")!;
    expect(ko).toMatchObject({ team: "Mexico", tierLabel: "Round of 32", pts: 4 });
  });

  it("marks the freshest event", () => {
    const c = card({ group: { rows: [
      gRow(1, "2026-06-11T18:00:00Z", "exact", 3),
      gRow(2, "2026-06-13T18:00:00Z", "outcome", 1),
    ], played: 2, biggestHit: null, biggestMiss: null } });
    const ev = buildLedger(c);
    expect(ev[0].fresh).toBe(true);
    expect(ev[1].fresh).toBe(false);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run lib/db/ledger.test.ts`
Expected: FAIL — "Cannot find module './ledger'".

- [ ] **Step 3: Implement `buildLedger`**

Create `lib/db/ledger.ts`:

```ts
import type { ParticipantCard, GroupResult } from "./participant";

export type LedgerEvent =
  | {
      kind: "match";
      sortKey: number;
      fresh: boolean;
      matchNo: number;
      home: string; away: string;
      homeFlag: string | null; awayFlag: string | null;
      actualHome: number | null; actualAway: number | null;
      predHome: number; predAway: number;
      status: GroupResult; // exact | outcome | miss
      pts: number;
    }
  | { kind: "knockout"; sortKey: number; fresh: boolean; team: string; flag: string | null; tierLabel: string; pts: number }
  | { kind: "bonus"; sortKey: number; fresh: boolean; label: string; actual: string | null; pts: number };

/** Every settled scoring event that built the total, newest first. Matches sort by
 *  kickoff; banked knockout + hit bonus float just above the latest match (no precise
 *  clinch timestamp), with bonus using its real decidedAt when present. */
export function buildLedger(card: ParticipantCard): LedgerEvent[] {
  const decided = card.group.rows.filter((r) => r.result !== "pending");
  const latestKickoff = decided.reduce((mx, r) => Math.max(mx, Date.parse(r.kickoffUtc)), 0);
  const recent = latestKickoff + 1; // floats knockout/bonus above the latest match

  const events: LedgerEvent[] = [];

  for (const r of decided) {
    events.push({
      kind: "match", sortKey: Date.parse(r.kickoffUtc), fresh: false,
      matchNo: r.matchNo, home: r.home, away: r.away, homeFlag: r.homeFlag, awayFlag: r.awayFlag,
      actualHome: r.actualHome, actualAway: r.actualAway, predHome: r.predHome, predAway: r.predAway,
      status: r.result, pts: r.pts,
    });
  }
  for (const tier of card.knockout) {
    for (const p of tier.picks) {
      if (p.state !== "banked") continue;
      events.push({ kind: "knockout", sortKey: recent, fresh: false, team: p.team, flag: p.flag, tierLabel: tier.label, pts: tier.pointsEach });
    }
  }
  for (const b of card.bonus) {
    if (b.hit !== true) continue;
    events.push({ kind: "bonus", sortKey: b.decidedAt ? Date.parse(b.decidedAt) : recent, fresh: false, label: b.label, actual: b.actual, pts: b.pts });
  }

  // Newest first; tie-break knockout > bonus > match for a stable order.
  const rank = { knockout: 2, bonus: 1, match: 0 } as const;
  events.sort((a, b) => b.sortKey - a.sortKey || rank[b.kind] - rank[a.kind]);
  if (events.length) events[0].fresh = true;
  return events;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run lib/db/ledger.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/db/ledger.ts lib/db/ledger.test.ts
git commit -m "feat(ledger): buildLedger — newest-first unified score events"
```

---

## Task 3: `buildCeiling` (pure, TDD)

**Files:**
- Modify: `lib/db/ledger.ts`
- Test: `lib/db/ledger.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `lib/db/ledger.test.ts`:

```ts
import { buildCeiling } from "./ledger";

describe("buildCeiling", () => {
  it("sums still-attainable points by stage and adds them to the current total", () => {
    const c = card({
      header: { rank: 5, prevRank: 5, total: 30, groupPts: 14, knockoutPts: 0, bonusPts: 16,
        title: "", prize: 0, refund: false, refundValue: 0, ifItEndedNow: "", distanceToCutoff: 0, inTheMoney: true },
      group: { rows: [
        gRow(1, "2026-06-11T18:00:00Z", "exact", 3),     // decided → 0 attainable
        gRow(2, "2026-07-01T18:00:00Z", "pending", 0),    // undecided → +3 best case
        gRow(3, "2026-07-02T18:00:00Z", "pending", 0),    // undecided → +3
      ], played: 1, biggestHit: null, biggestMiss: null },
      knockout: [
        { tier: "R32", label: "Round of 32", pointsEach: 4, picks: [
          { team: "Mexico", flag: null, code: null, state: "banked" }, // counted already → 0
          { team: "Spain", flag: null, code: null, state: "pending" }, // alive → +4
          { team: "Iran", flag: null, code: null, state: "busted" },   // dead → 0
        ] },
        { tier: "CHAMPION", label: "Champion", pointsEach: 32, picks: [
          { team: "Spain", flag: null, code: null, state: "pending" }, // alive → +32
        ] },
      ],
      bonus: [
        { key: "WORST", label: "Worst Team", myPick: "Curaçao", myPickFlag: null, actual: "Curaçao", actualFlag: null, hit: true, decidedAt: "2026-06-20T12:00:00Z", pts: 16 }, // settled → 0
        { key: "TOP_SCORER", label: "Top Scorer", myPick: "Mbappe", myPickFlag: null, actual: null, actualFlag: null, hit: null, decidedAt: null, pts: 0 }, // open + picked → +16
      ],
    });
    const ceil = buildCeiling(c);
    expect(ceil.group).toBe(6);       // 2 pending × 3
    expect(ceil.knockout).toBe(36);   // Spain R32 4 + Spain CHAMPION 32
    expect(ceil.bonus).toBe(16);      // 1 open picked bonus × 16
    expect(ceil.attainable).toBe(58);
    expect(ceil.ceiling).toBe(88);    // 30 current + 58
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run lib/db/ledger.test.ts -t buildCeiling`
Expected: FAIL — "buildCeiling is not a function".

- [ ] **Step 3: Implement `buildCeiling`**

Append to `lib/db/ledger.ts`:

```ts
export type CeilingByStage = {
  group: number;
  knockout: number;
  bonus: number;
  attainable: number;
  ceiling: number; // current total + attainable
};

const BONUS_WORTH = 16;
const MAX_GROUP_PTS = 3; // best case for an undecided fixture (exact still reachable)

/** Most points the player can STILL earn, by stage. Group: undecided predictions at
 *  best case. Knockout: tier points for every still-alive (non-busted, not-yet-banked)
 *  pick. Bonus: open (undecided) bonuses they made a pick for. */
export function buildCeiling(card: ParticipantCard): CeilingByStage {
  const group = card.group.rows.filter((r) => r.result === "pending").length * MAX_GROUP_PTS;

  let knockout = 0;
  for (const tier of card.knockout) {
    for (const p of tier.picks) {
      if (p.state === "pending") knockout += tier.pointsEach;
    }
  }

  const bonus = card.bonus.filter((b) => b.hit === null && b.myPick != null).length * BONUS_WORTH;

  const attainable = group + knockout + bonus;
  return { group, knockout, bonus, attainable, ceiling: card.header.total + attainable };
}
```

- [ ] **Step 4: Run the full ledger test file**

Run: `npx vitest run lib/db/ledger.test.ts`
Expected: PASS (all tests).

- [ ] **Step 5: Commit**

```bash
git add lib/db/ledger.ts lib/db/ledger.test.ts
git commit -m "feat(ledger): buildCeiling — still-attainable points by stage"
```

---

## Task 4: Ledger + Ceiling components

**Files:**
- Create: `app/(gated)/p/[slug]/_components/Ledger.tsx`
- Create: `app/(gated)/p/[slug]/_components/CeilingCard.tsx`

- [ ] **Step 1: Create `CeilingCard.tsx`**

```tsx
import type { CeilingByStage } from "@/lib/db/ledger";

export function CeilingCard({ ceiling }: { ceiling: CeilingByStage }) {
  return (
    <div className="ceiling">
      <div className="ceiling-head">
        <span className="ceiling-lab">Still up for grabs</span>
        <span className="ceiling-total">
          ceiling <b>{ceiling.ceiling}</b> · <span className="ceiling-att">+{ceiling.attainable}</span> left
        </span>
      </div>
      <div className="ceiling-stages">
        <span className="ceiling-stage"><i>Group</i> +{ceiling.group}</span>
        <span className="ceiling-stage"><i>Knockout</i> +{ceiling.knockout}</span>
        <span className="ceiling-stage"><i>Bonus</i> +{ceiling.bonus}</span>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Create `Ledger.tsx`**

```tsx
import type { LedgerEvent } from "@/lib/db/ledger";

const MATCH_ICON = { exact: "🎯", outcome: "✓", miss: "✗", pending: "–" } as const;
const MATCH_WORD = { exact: "exact", outcome: "right outcome", miss: "missed", pending: "pending" } as const;

function score(h: number | null, a: number | null): string {
  return h == null || a == null ? "–" : `${h}–${a}`;
}

export function Ledger({ events }: { events: LedgerEvent[] }) {
  if (events.length === 0) {
    return <p className="cmp-note">No points on the board yet — your ledger fills as results land.</p>;
  }
  return (
    <div className="ledger">
      {events.map((e, i) => (
        <div className={`led-row${e.fresh ? " fresh" : ""}`} key={`${e.kind}-${i}`}>
          {e.kind === "match" && (
            <>
              <div className="fix">
                <span className="teams">
                  {e.homeFlag && <span className="flag" aria-hidden="true">{e.homeFlag} </span>}
                  {e.home} <span className="res">{score(e.actualHome, e.actualAway)}</span> {e.away}
                  {e.awayFlag && <span className="flag" aria-hidden="true"> {e.awayFlag}</span>}
                </span>
                <span className="call">your call {e.predHome}-{e.predAway}</span>
              </div>
              <span className="badge" aria-hidden="true">{MATCH_ICON[e.status]}</span>
              <span className="sr-only">{MATCH_WORD[e.status]}</span>
              <span className={`pts ${e.status}`}>+{e.pts}</span>
            </>
          )}
          {e.kind === "knockout" && (
            <>
              <div className="fix">
                <span className="teams">
                  🏆 {e.flag && <span className="flag" aria-hidden="true">{e.flag} </span>}{e.team}
                  <span className="res"> through to {e.tierLabel}</span>
                </span>
              </div>
              <span className="badge" aria-hidden="true">✅</span>
              <span className="pts exact">+{e.pts}</span>
            </>
          )}
          {e.kind === "bonus" && (
            <>
              <div className="fix">
                <span className="teams">🥇 {e.label}<span className="res"> {e.actual}</span></span>
              </div>
              <span className="badge" aria-hidden="true">✅</span>
              <span className="pts outcome">+{e.pts}</span>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 3: Typecheck + lint**

Run: `npx tsc --noEmit && npx eslint "app/(gated)/p/[slug]/_components/Ledger.tsx" "app/(gated)/p/[slug]/_components/CeilingCard.tsx"`
Expected: clean.

- [ ] **Step 4: Commit**

```bash
git add "app/(gated)/p/[slug]/_components/Ledger.tsx" "app/(gated)/p/[slug]/_components/CeilingCard.tsx"
git commit -m "feat(player): Ledger + CeilingCard presentational components"
```

---

## Task 5: Wire into the player page

**Files:**
- Modify: `app/(gated)/p/[slug]/page.tsx`

- [ ] **Step 1: Import the builders + components**

Add near the top imports:

```ts
import { buildLedger, buildCeiling } from "@/lib/db/ledger";
import { Ledger } from "./_components/Ledger";
import { CeilingCard } from "./_components/CeilingCard";
```

- [ ] **Step 2: Build the ledger + ceiling in the component body**

After `const { header, group, bonus } = card;` add:

```ts
  const ledger = buildLedger(card);
  const ceiling = buildCeiling(card);
```

- [ ] **Step 3: Add the "since the last results" movement line to the position card**

Inside the header `.mycard`'s `<div className="mystrip">`, as its first child (before the streak `{streak && (...)}`), insert the movement cue (spec component 1):

```tsx
        {header.prevRank != null && header.prevRank !== header.rank && (
          <span className={`mymove ${header.rank < header.prevRank ? "up" : "down"}`}>
            {header.rank < header.prevRank ? "▲" : "▼"} {Math.abs(header.prevRank - header.rank)} since the last results
          </span>
        )}
```

(The existing strip already shows the cash-line proximity via `ifItEndedNow` + the quip; this adds the explicit rank movement.)

- [ ] **Step 4: Render ceiling + ledger above the comparison body**

Immediately after the closing `</div>` of the header `.mycard` block and before the `RivalPicker`, insert:

```tsx
      <CeilingCard ceiling={ceiling} />

      <div className="plate">
        <span className="plate-num">02</span>
        <h2>Matchday Ledger</h2>
        <span className="rule" />
        <span className="ledger-meta">newest first</span>
      </div>
      <Ledger events={ledger} />
```

- [ ] **Step 5: Gate the solo Matches grid on head-to-head**

The Matches `<details className="cmp-sec" open>` block (the one with `<span className="cmp-sec-title">Matches</span>`) is superseded by the ledger in solo view. Wrap that entire `<details>…</details>` block in `{cmp.hasRival && ( … )}` so it only renders when a rival is selected (where the 3-column comparison adds value).

- [ ] **Step 6: Run the build + tests**

Run: `npx vitest run && npx tsc --noEmit && npx next build`
Expected: tests PASS, typecheck clean, build succeeds.

- [ ] **Step 7: Commit**

```bash
git add "app/(gated)/p/[slug]/page.tsx"
git commit -m "feat(player): lead with ceiling + matchday ledger; matches grid only in head-to-head"
```

---

## Task 6: Ledger + ceiling styles

**Files:**
- Modify: `app/globals.css`

- [ ] **Step 1: Append the styles after the `.ko-*` block**

Add (reusing existing `:root` tokens):

```css
/* ===== position: movement line + ceiling + matchday ledger ===== */
.mymove { font-family: var(--mono); font-weight: 700; font-size: 12px; letter-spacing: 0.04em; }
.mymove.up { color: var(--green); text-shadow: 0 0 5px rgba(43,255,136,.4); }
.mymove.down { color: var(--red); }
.ledger-meta { font-family: var(--serif); font-style: italic; font-size: 12px; color: var(--ash); margin-left: auto; white-space: nowrap; }
.ceiling { border: 1px solid #233a2b; border-radius: 4px; background: var(--panel); padding: 12px 14px; margin: 14px 0 0; }
.ceiling-head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.ceiling-lab { font-family: var(--display); font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--ash2); }
.ceiling-total { font-family: var(--mono); font-size: 13px; color: var(--ash); font-variant-numeric: tabular-nums; }
.ceiling-total b { color: var(--amber); text-shadow: 0 0 4px var(--amber-glow); }
.ceiling-att { color: var(--green-soft); }
.ceiling-stages { display: flex; flex-wrap: wrap; gap: 8px 18px; margin-top: 9px; padding-top: 9px; border-top: 1px solid rgba(40,64,48,.6); }
.ceiling-stage { font-family: var(--mono); font-size: 12px; color: var(--bone); font-variant-numeric: tabular-nums; }
.ceiling-stage i { font-style: normal; font-size: 9px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--ash2); margin-right: 5px; }

.ledger { display: flex; flex-direction: column; }
.led-row { display: grid; grid-template-columns: 1fr auto auto; align-items: center; gap: 12px; padding: 12px 14px; border: 1px solid #233a2b; border-top: none; background: var(--panel); }
.led-row:first-child { border-top: 1px solid #233a2b; border-radius: 4px 4px 0 0; }
.led-row:last-child { border-radius: 0 0 4px 4px; }
.led-row.fresh { background: linear-gradient(90deg, rgba(255,182,39,.06), transparent); box-shadow: inset 3px 0 0 var(--amber); }
.led-row .fix { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.led-row .teams { font-size: 13px; letter-spacing: 0.02em; text-transform: uppercase; color: var(--bone); }
.led-row .teams .res { color: var(--amber); font-weight: 700; }
.led-row .call { font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--ash); }
.led-row .badge { font-size: 14px; }
.led-row .pts { font-family: var(--mono); font-weight: 700; font-size: 15px; font-variant-numeric: tabular-nums; min-width: 34px; text-align: right; }
.led-row .pts.exact { color: var(--gold); }
.led-row .pts.outcome { color: var(--green-soft); }
.led-row .pts.miss { color: var(--ash-none); }
```

- [ ] **Step 2: Build**

Run: `npx next build`
Expected: succeeds.

- [ ] **Step 3: Commit**

```bash
git add app/globals.css
git commit -m "style(player): ledger + ceiling styles in the LED language"
```

---

## Task 7: Landing "view my position" entry

**Files:**
- Create: `app/(gated)/_components/MyPositionLink.tsx`
- Modify: `app/(gated)/page.tsx`

- [ ] **Step 1: Create `MyPositionLink.tsx`**

```tsx
"use client";

import Link from "next/link";
import { useMeSlug } from "./useMeSlug";

/** One-tap path to the viewer's own position view, shown only once they've been
 *  remembered (opened their card before). Renders nothing otherwise. */
export function MyPositionLink() {
  const meSlug = useMeSlug();
  if (!meSlug) return null;
  return (
    <Link href={`/p/${meSlug}`} className="mypos-link">
      ◎ View my position ▶
    </Link>
  );
}
```

- [ ] **Step 2: Render it on the landing page**

In `app/(gated)/page.tsx`, import it (`import { MyPositionLink } from "./_components/MyPositionLink";`) and render `<MyPositionLink />` as the first child of the returned fragment (above the War Room CTA).

- [ ] **Step 3: Add the CTA style to `app/globals.css`**

```css
.mypos-link { display: inline-flex; align-items: center; gap: 8px; margin: 0 0 12px; padding: 9px 14px; border: 1px solid var(--me); border-radius: 4px; font-family: var(--display); font-size: 12px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--me); background: linear-gradient(90deg, rgba(52,225,255,.1), transparent); }
```

- [ ] **Step 4: Build + tests**

Run: `npx vitest run && npx tsc --noEmit && npx next build`
Expected: all green.

- [ ] **Step 5: Commit**

```bash
git add "app/(gated)/_components/MyPositionLink.tsx" "app/(gated)/page.tsx" app/globals.css
git commit -m "feat(landing): one-tap 'view my position' for remembered users"
```

---

## Notes for the implementer
- `useMeSlug` is at `app/(gated)/_components/useMeSlug` (used by `LeaderboardTable`).
- `ParticipantCard`, `GroupRow`, `GroupResult`, `KnockoutState`, `BonusEntry` all live in `lib/db/participant.ts`.
- The knockout ceiling uses the existing `pending`/`banked`/`busted` state; the queued mathematical-elimination cycle will tighten it with no change to `buildCeiling`.
- Keep every figure on `font-variant-numeric: tabular-nums` (already in the styles above).

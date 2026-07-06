# Stakes-Fed Masthead & Ticker (No-Redesign Excitement Pass)

**Date:** 2026-07-06
**Status:** Design (approved direction; pending spec review)

## Problem & intent

The board's most sportsbook-like element — the LED marquee scrolling on every page — runs on stale, hardcoded fuel: mid-knockouts it still says "GROUP STAGE IN PROGRESS • KNOCKOUT ROUND OPENS SOON", the masthead pill hardcodes "Group Stage", and the sub-tag advertises staleness ("updated 28m ago") instead of anticipation. The user asked for the site to feel more exciting — like a betting platform — **without a redesign**. The fix: same components, same aesthetic, better fuel. The ticker and masthead become stage-aware and talk about *tonight's stakes* (next fixture, cut-line pressure, big movers) using data the layout already loads plus one cheap fixture query.

## Scope

- **In:** stage-aware pill + blurbs; a stakes-fed blurb set for the existing `Marquee`; a ticking next-kickoff countdown in the masthead sub-tag when idle. All inside `app/(gated)/layout.tsx` + one new pure/loader module + one tiny client component.
- **Out (unchanged):** the Marquee component itself, all page content, the War Room, the position check, any new pages/sections, odds/probability features (separate cycle if ever).

## Components

### 1. `lib/db/masthead.ts` — facts loader + pure builders
- `getMastheadFacts()` — ONE query batch (joins the layout's existing `Promise.all`):
  - `prisma.match.findFirst({ where: { status: "SCHEDULED" }, orderBy: { kickoffUtc: "asc" } })` → the next fixture;
  - `prisma.match.findMany({ select: { stage, status } })` → stage derivation (cheap; or a groupBy);
  - team names for the next fixture's `homeTeamId`/`awayTeamId` (from the teams the caller already has, or a 2-id lookup).
  Returns `{ stage: StageInfo, next: NextFixture | null }` where `NextFixture = { home, away, stageLabel, kickoffUtc: string }`.
- `stageLabel(matches): string` — pure. The label of the earliest not-FINISHED match's stage; if all finished, the latest finished stage + " — Complete"; empty DB → "Season 2026". Map: GROUP→"Group Stage", R32→"Round of 32", R16→"Round of 16", QF→"Quarter-Finals", SF→"Semi-Finals", THIRD→"3rd-Place Playoff", FINAL→"The Final".
- `buildBlurbs(input): string[]` — pure; moves out of `layout.tsx` and gains stakes. Input: `{ leaderName, leaderTotal, liveCount, stage, next, rows }` (rows = leaderboard rows: rank/total/movement/delta/name). Output order:
  1. `★ LEADER <NAME> ON <N> PTS` (kept)
  2. live: `● <N> MATCH(ES) LIVE NOW` — else next fixture: `▶ NEXT: <HOME> v <AWAY> — <STAGE>` (no clock time — absolute times are a per-user timezone trap; the ticking countdown carries the "when") — else stage label alone
  3. `CUT LINE: 10TH ON <cutTotal> — <k> CHASING WITHIN <CUT_WATCH_WINDOW> PTS` (from rows; `CUT_WATCH_WINDOW = 16`, one good result). Omit when no rank-10 or k = 0.
  4. `▲ BIG MOVER: <NAME> UP <delta> PLACES` — the largest `movement === "up"` delta; omit if nobody rose.
  5. `PREDICT · SCORE · PROFIT` (kept)
  Glyph vocabulary stays LED-sober (★ ● ▶ ▲) — no emoji soup. Strings remain plain text (the Marquee's `dangerouslySetInnerHTML` only ever receives our own escaped-safe strings; names are uppercased as today).

### 2. `Countdown` client component — `app/(gated)/_components/Countdown.tsx`
`"use client"`; props `{ kickoffUtc: string }`. Renders `NEXT KICKOFF IN 2H 14M` (≥1h: `xH yM`, <1h: `yM zS`), ticking every second; at/after zero renders `KICKING OFF…` (the next server render flips the pill to LIVE). Hydration-safe via `suppressHydrationWarning` on the ticking span (the same device as the War Room's refreshed-at time). Tabular numerals.

### 3. `app/(gated)/layout.tsx` wiring
- Add `getMastheadFacts()` to the existing `Promise.all`.
- Pill: live pill unchanged; idle pill shows `stageLabel` instead of the hardcoded "Group Stage".
- Blurbs: call the new `buildBlurbs` with the extended input (the old local copy is deleted).
- Sub-tag: when idle AND `next` exists → `<Countdown kickoffUtc=…/>` replaces "updated Xm ago"; when live, or when no fixture remains → keep "updated {dataAgeLabel}".

## Data flow

Layout render → `Promise.all([getLeaderboard(), getLiveMatchCount(), getMastheadFacts()])` → pure `buildBlurbs` → `Marquee` (unchanged) + pill + sub-tag. The fixture data exists because the knockout-sync feature persists bracket matches (kickoffUtc, stage, teams); group matches were always seeded.

## Error handling / guards

- No next fixture (tournament over) → blurb 2 falls back to the stage label; sub-tag keeps "updated" (no countdown).
- Missing team name for the next fixture → skip the NEXT blurb (never render "undefined v undefined").
- Empty rows / no rank-10 → omit the cut-line blurb. Nobody moved → omit the mover blurb.
- `getMastheadFacts` failure → degrade to today's behavior (leader + live/stage + tagline); never crash the layout.

## Testing

- `stageLabel`: QF scheduled → "Quarter-Finals"; all finished through FINAL → "The Final — Complete"; empty → "Season 2026"; mixed (R16 finished, QF scheduled) → "Quarter-Finals".
- `buildBlurbs`: live > next precedence; NEXT blurb formatting; cut-line math (k within window, omit at k=0); biggest riser picked, flat/down ignored; kept lines present; missing inputs omit their blurb.
- Countdown formatting helper (pure): ≥1h, <1h, and ≤0 forms.
- Existing suite stays green; `next build` passes.

## Design-philosophy fit

No new aesthetic: the same marquee, pill, and sub-tag, with LED-sober glyphs (★ ● ▶ ▲), uppercase tote-board voice, tabular numerals on the countdown. The excitement comes from what the board *says*, not how it looks.

## Out of scope (separate cycles)
- Odds/probability "market", bet-slip position check, tonight's-card banner, in-play motion package (the redesign menu — parked).
- Any Marquee/CSS restructuring.

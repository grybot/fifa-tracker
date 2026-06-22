# Match-by-Match Position Check — Unified Score Ledger

**Date:** 2026-06-22
**Status:** Design (approved direction; pending spec review)

## Problem & intent

Observed behaviour: participants **don't visit during live action — they only check their position**. The live War Room therefore isn't where the leverage is; the **position-check** is. Today that check is flat (find yourself → see a number). This feature reframes the player page (`/p/[slug]`) into a **position-first view**: the heart is a **unified, newest-first ledger of everything that built your score** (the past), complemented by **your ceiling, by stage** (what's still up for grabs — the future), so a single glance answers "where am I, how did I get here — match by match — and what's still left to play for."

Scope is the position-check only. The **forwardable digest** and the **War Room live-motion polish** are separate design→build cycles.

## Approach

Make the existing player page the position view (it is already "you", already holds the data, and is where "check my position" lands). No new route, no new infra — reorder and lead.

## Components

### 1. Position card (lead)
Reuse the existing `getParticipantCard` header. Lead with: **rank**, name, company, **total**, plus a one-line strip:
- **movement** — "▲N since the last results" (from `header.prevRank` vs `header.rank`; "—" when no prior snapshot). This is event-driven phrasing ("results"), not a clock.
- **cash line** — "On the cash line · N pt cushion" / "N pts off the cash" (from `header.distanceToCutoff` / `inTheMoney`).
- the existing quip / `ifItEndedNow`.

### 2. Unified Score Ledger (the heart)
A single **newest-first** feed of every **settled scoring event** that contributed to the total. Three event kinds, one timeline:

| Kind | Shown when | Row | Points |
|---|---|---|---|
| **match** | group match decided (FINISHED) | `[flag] HOME  score  AWAY [flag]` · `your call X-Y` · badge | 🎯 exact +3 / ✓ outcome +1 / ✗ miss +0 |
| **knockout** | a knockout pick is **banked** (in `StageQualifier` for its tier) | `🏆 [flag] TEAM through to {Tier}` | + tier points (R32=4 … CHAMPION=32) |
| **bonus** | a bonus pick **hit** (settled actual == pick) | `🥇 {Bonus label}: {actual}` | +16 |

- **Ordering** — descending by an event `sortKey: Date`:
  - match → `match.kickoffUtc`
  - bonus → `BonusActual.decidedAt` (fallback: now)
  - knockout → the team's most-recent FINISHED group-match kickoff (clinch proxy; fallback: now)
- The **freshest** row gets the amber-spine highlight (`.fresh`) — "this is what just moved you."
- Matches with **+0** are still listed (they're part of the match-by-match account); knockout/bonus appear only as the **+points** moments they are (pending/missed picks live in the detail sections below, unchanged).
- A footer line restates the split: "Group X · Knockout Y · Bonus Z — every event that built your {total}."

### 3. Your ceiling, by stage (forward-looking)
A compact "still up for grabs" breakdown — the most points you can **still** attain, split by stage — the prospective complement to the (retrospective) ledger:
- **Group** — your undecided group-match predictions, best-case (+3 where an exact scoreline is still reachable, +1 where the outcome still is, else 0).
- **Knockout** — the tier points your still-alive picks (state ≠ `busted`) could still bank as their teams advance (an alive CHAMPION pick still has R16 + QF + SF + FINALIST + CHAMPION ahead of it). Computed from the existing pending/banked/busted state today; the queued mathematical-elimination cycle tightens it automatically (eliminated teams drop out, lowering the ceiling).
- **Bonus** — unsettled bonuses × 16 where your pick is still possible.
- Headline: **"Ceiling {current + attainable} · {attainable} still up for grabs"**, so a glance shows whether you're mathematically still in it and what's left to chase. Reuses the LED card + tabular numerals.

### 4. Detail below the ledger
- The standalone solo **Matches grid is superseded by the ledger** (same data, now newest-first and unified with knockout/bonus), so the solo view does not show matches twice.
- The **head-to-head** comparison (RivalPicker → 3-column you / actual / rival) stays, shown only when a rival is selected — the ledger is a solo view, so head-to-head remains the comparison surface and keeps the 3-column match grid alive there.
- **Playoff Teams** and **Bonuses** sections remain below for the **full, including-pending** picture (the ledger only surfaces banked/hit events).
- Minor overlap (a settled bonus/knockout shows both as a ledger beat and in its detail section) is intentional: chronological story vs categorical detail.

### 5. Landing entry (small)
For a remembered visitor (existing `useMeSlug` / remember-me cookie), surface a one-tap **"◎ View my position"** affordance on the landing leaderboard so the position-check is one click from arrival. No new state — reuses the stored slug.

## Data layer

- A pure, unit-testable **`buildLedger(card): LedgerEvent[]`** that merges the card's already-computed group rows + banked knockout picks + hit bonus entries into the sorted event list. Lives beside `getParticipantCard` in `lib/db/participant.ts` (or a sibling `lib/db/ledger.ts`).
- `LedgerEvent` is a discriminated union (`kind: "match" | "knockout" | "bonus"`) carrying the display fields + `sortKey` + `pts` + (for matches) `status`.
- A second pure fn **`buildCeiling(card): { group; knockout; bonus; attainable; ceiling }`** computes the still-attainable points per stage (group best-case over undecided predictions; sum of tier points for alive — non-`busted` — knockout picks; unsettled bonuses × 16) and totals them; `ceiling = currentTotal + attainable`.
- `getParticipantCard` already returns group rows, knockout tiers with per-pick `state`, and bonus entries — so both the ledger and the ceiling are transforms over existing data; the only new query input is `kickoffUtc` / `decidedAt` for the ledger `sortKey`s (add to the existing fetches; no new round-trips of consequence).

## Design-philosophy fit

Stays entirely in the LED/tote-board language: existing `:root` tokens, `.mycard`/`.plate`/`.led*` patterns, the amber-spine `.fresh` highlight (same device as the tie-band/War-Room nailed row), tabular numerals on every figure, the 🎯/✓/✗ and 🏆/🥇 glyph vocabulary already used in Playoff Teams and Bonuses. No new component kit, no imported aesthetic.

## Testing

- Unit-test `buildLedger`: correct event mapping per kind; **newest-first ordering** across mixed kinds; matches with +0 included; only banked-knockout / hit-bonus events emitted; deterministic tie-break.
- Unit-test `buildCeiling`: group best-case (exact-still-possible → +3, outcome-only → +1, decided → 0); alive (non-`busted`) knockout picks contribute their tier points, busted/banked don't; unsettled bonuses × 16; `ceiling = current + attainable`.
- Keep the existing player-page/knockout/bonus tests green.

## Out of scope (separate cycles)
- **Pool-wide "points still live per stage"** overview (a global stat for the landing/carousel) — shares this feature's attainable-points calc; built with the elimination cycle.
- **Precise mathematical-elimination "out"** — separate (next) cycle. Until it lands, the knockout slice of the ceiling uses the conservative pending/busted state (slightly optimistic for all-but-dead teams); it tightens automatically once elimination ships.
- Forwardable per-update digest for the organizer's email/WhatsApp thread.
- War Room live-motion polish (count-up tickers, row-reorder, sticky scores) — banked for the knockout rounds.
- Opt-in contact capture / push notifications.

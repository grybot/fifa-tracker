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
        { key: "WORST", label: "Worst Team", myPick: "Curaçao", myPickFlag: "🇨🇼", actual: "Curaçao", actualFlag: "🇨🇼", hit: true, decidedAt: "2026-06-20T12:00:00Z", provisional: false, pts: 16 },
        { key: "TOP_SCORER", label: "Top Scorer", myPick: "Mbappe", myPickFlag: null, actual: null, actualFlag: null, hit: null, decidedAt: null, provisional: true, pts: 0 },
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
        { key: "WORST", label: "Worst Team", myPick: "Curaçao", myPickFlag: null, actual: "Curaçao", actualFlag: null, hit: true, decidedAt: "2026-06-20T12:00:00Z", provisional: false, pts: 16 }, // banked hit → 0
        { key: "TOP_SCORER", label: "Top Scorer", myPick: "Mbappe", myPickFlag: null, actual: null, actualFlag: null, hit: null, decidedAt: null, provisional: true, pts: 0 }, // open + picked → +16
      ],
    });
    const ceil = buildCeiling(c);
    expect(ceil.group).toBe(6);       // 2 pending × 3
    expect(ceil.knockout).toBe(36);   // Spain R32 4 + Spain CHAMPION 32
    expect(ceil.knockoutByPhase).toEqual([
      { label: "R32", pts: 4 },   // Spain R32
      { label: "R16", pts: 0 },
      { label: "R8", pts: 0 },
      { label: "R4", pts: 0 },
      { label: "Final", pts: 32 }, // Spain CHAMPION folds into Final
    ]);
    expect(ceil.bonus).toBe(16);      // 1 open picked bonus × 16
    expect(ceil.attainable).toBe(58);
    expect(ceil.ceiling).toBe(88);    // 30 current + 58
  });

  it("counts provisional (still-flippable) picked bonuses, even ones currently missed, but not finally-locked ones", () => {
    const c = card({
      header: { rank: 5, prevRank: 5, total: 16, groupPts: 0, knockoutPts: 0, bonusPts: 16,
        title: "", prize: 0, refund: false, refundValue: 0, ifItEndedNow: "", distanceToCutoff: 0, inTheMoney: true },
      bonus: [
        { key: "TOP_SCORER", label: "Top Scorer", myPick: "Mbappe", myPickFlag: null, actual: null, actualFlag: null, hit: null, decidedAt: null, provisional: true, pts: 0 },              // open + picked → +16
        { key: "BEST_THIRD", label: "Best 3rd", myPick: "Ghana", myPickFlag: null, actual: "Norway", actualFlag: null, hit: false, decidedAt: null, provisional: true, pts: 0 },             // provisional miss, still flippable → +16
        { key: "HIGHEST_SCORING", label: "Highest-Scoring", myPick: "Germany", myPickFlag: null, actual: "Germany", actualFlag: null, hit: true, decidedAt: null, provisional: true, pts: 16 }, // provisional hit → 0 more (16 already in total)
        { key: "WORST", label: "Worst Team", myPick: "Qatar", myPickFlag: null, actual: "Curaçao", actualFlag: null, hit: false, decidedAt: "2026-07-19T20:00:00Z", provisional: false, pts: 0 }, // finally locked miss → 0
      ],
    });
    const ceil = buildCeiling(c);
    expect(ceil.bonus).toBe(32);      // TOP_SCORER open + BEST_THIRD provisional-miss, ×16
    expect(ceil.attainable).toBe(32);
    expect(ceil.ceiling).toBe(48);    // 16 current + 32
  });
});

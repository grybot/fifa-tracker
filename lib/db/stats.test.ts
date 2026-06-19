import { describe, it, expect } from "vitest";
import {
  topSyndicate,
  sharpestShooter,
  hotHand,
  biggestMover,
  kingOfTheHill,
  ordinal,
  type ScoreLite,
  type MatchLite,
  type RankPair,
} from "./stats";

const score = (slug: string, company: string | null, total: number): ScoreLite => ({
  slug,
  name: slug,
  company,
  total,
});

// Build a finished match with a list of [slug, predHome, predAway].
const match = (
  matchNo: number,
  homeGoals: number,
  awayGoals: number,
  preds: [string, number, number][],
): MatchLite => ({
  matchNo,
  homeGoals,
  awayGoals,
  preds: preds.map(([slug, predHome, predAway]) => ({ slug, name: slug, predHome, predAway })),
});

describe("topSyndicate", () => {
  it("picks the company with the highest average total", () => {
    const scores = [
      score("a", "Satori Analytics", 60),
      score("b", "Castor", 40),
      score("c", "Castor", 44),
    ];
    expect(topSyndicate(scores)).toEqual({ company: "Satori Analytics", avg: 60, members: 1 });
  });

  it("rounds the average", () => {
    expect(topSyndicate([score("a", "GOPET", 41), score("b", "GOPET", 40)])).toEqual({
      company: "GOPET",
      avg: 41, // round(40.5)
      members: 2,
    });
  });

  it("excludes participants with no company, and returns null when none have one", () => {
    expect(topSyndicate([score("a", null, 50), score("b", null, 30)])).toBeNull();
  });

  it("breaks an average tie by alphabetical company name", () => {
    expect(topSyndicate([score("a", "Beta", 30), score("b", "Alpha", 30)])?.company).toBe("Alpha");
  });
});

describe("sharpestShooter", () => {
  it("counts exact scorelines and returns the unique max", () => {
    const matches = [
      match(1, 2, 0, [["andreas", 2, 0], ["nic", 1, 0]]), // andreas exact
      match(2, 1, 1, [["andreas", 1, 1], ["nic", 1, 1]]), // both exact
      match(3, 3, 1, [["andreas", 3, 1], ["nic", 0, 0]]), // andreas exact
    ];
    expect(sharpestShooter(matches)).toEqual({ slug: "andreas", name: "andreas", exact: 3 });
  });

  it("requires both goals to match", () => {
    // pred 2-1 vs actual 2-0 is the right winner but not exact → not counted.
    expect(sharpestShooter([match(1, 2, 0, [["a", 2, 1]])])).toBeNull();
  });

  it("returns null when there are no finished matches", () => {
    expect(sharpestShooter([])).toBeNull();
  });

  it("breaks a tie by slug ascending", () => {
    const matches = [match(1, 1, 0, [["zoe", 1, 0], ["amy", 1, 0]])];
    expect(sharpestShooter(matches)?.slug).toBe("amy");
  });
});

describe("hotHand", () => {
  it("returns the longest CURRENT correct-outcome streak", () => {
    // 'k' is correct on matches 1..5 in order; 'x' wrong somewhere.
    const matches = [
      match(1, 1, 0, [["k", 2, 0], ["x", 0, 1]]),
      match(2, 0, 0, [["k", 1, 1], ["x", 1, 0]]),
      match(3, 2, 1, [["k", 3, 0], ["x", 0, 0]]),
      match(4, 0, 2, [["k", 0, 1], ["x", 1, 0]]),
      match(5, 1, 1, [["k", 2, 2], ["x", 2, 0]]),
    ];
    expect(hotHand(matches)).toEqual({ slug: "k", name: "k", streak: 5 });
  });

  it("reports the current streak, not a longer broken one", () => {
    // correct on 1,2,3 then WRONG on 4 → current streak resets to 0 at match 4.
    const matches = [
      match(1, 1, 0, [["k", 2, 0]]),
      match(2, 1, 0, [["k", 3, 0]]),
      match(3, 1, 0, [["k", 1, 0]]),
      match(4, 0, 1, [["k", 1, 0]]), // wrong
    ];
    expect(hotHand(matches)).toBeNull(); // streak is 0 → no winner
  });

  it("breaks a current streak when a prediction is missing for a finished match", () => {
    const matches = [
      match(1, 1, 0, [["k", 2, 0], ["j", 1, 0]]),
      match(2, 1, 0, [["k", 2, 0]]), // j has no prediction here → j resets
      match(3, 1, 0, [["k", 2, 0], ["j", 1, 0]]),
    ];
    // k: 3 in a row; j: only the last one (1), broken by the missing match-2 pred.
    expect(hotHand(matches)).toEqual({ slug: "k", name: "k", streak: 3 });
  });

  it("is order-independent of input array order", () => {
    const a = [match(2, 1, 0, [["k", 2, 0]]), match(1, 0, 1, [["k", 1, 0]])];
    // match 1 wrong (k predicted home, away won), match 2 correct → current streak 1.
    expect(hotHand(a)).toEqual({ slug: "k", name: "k", streak: 1 });
  });

  it("returns null for no matches", () => {
    expect(hotHand([])).toBeNull();
  });
});

describe("biggestMover", () => {
  it("returns the largest positive climb", () => {
    const rows: RankPair[] = [
      { slug: "a", name: "a", rank: 3, prevRank: 8 }, // +5
      { slug: "b", name: "b", rank: 1, prevRank: 2 }, // +1
    ];
    expect(biggestMover(rows)).toEqual({ slug: "a", name: "a", delta: 5, rank: 3 });
  });

  it("ignores null prevRank and non-positive deltas", () => {
    const rows: RankPair[] = [
      { slug: "a", name: "a", rank: 5, prevRank: null },
      { slug: "b", name: "b", rank: 9, prevRank: 3 }, // fell
      { slug: "c", name: "c", rank: 4, prevRank: 4 }, // flat
    ];
    expect(biggestMover(rows)).toBeNull();
  });

  it("breaks a delta tie by slug ascending", () => {
    const rows: RankPair[] = [
      { slug: "zoe", name: "zoe", rank: 2, prevRank: 5 },
      { slug: "amy", name: "amy", rank: 4, prevRank: 7 },
    ];
    expect(biggestMover(rows)?.slug).toBe("amy");
  });
});

describe("ordinal", () => {
  it("formats ordinals in uppercase", () => {
    expect(ordinal(1)).toBe("1ST");
    expect(ordinal(2)).toBe("2ND");
    expect(ordinal(3)).toBe("3RD");
    expect(ordinal(4)).toBe("4TH");
    expect(ordinal(7)).toBe("7TH");
    expect(ordinal(21)).toBe("21ST");
  });

  it("handles the 11/12/13 exception", () => {
    expect(ordinal(11)).toBe("11TH");
    expect(ordinal(12)).toBe("12TH");
    expect(ordinal(13)).toBe("13TH");
    expect(ordinal(111)).toBe("111TH");
  });
});

describe("kingOfTheHill", () => {
  it("returns null for no rank-1 history", () => {
    expect(kingOfTheHill([])).toBeNull();
  });

  it("reports snapshot count while history is sparse (<3)", () => {
    expect(kingOfTheHill([0])).toEqual({ kind: "sparse", snapshots: 1 });
    expect(kingOfTheHill([0, 5 * 86_400_000])).toEqual({ kind: "sparse", snapshots: 2 });
  });

  it("reports day span once there are >=3 snapshots", () => {
    const ms = [0, 86_400_000, 2 * 86_400_000 + 1];
    expect(kingOfTheHill(ms)).toEqual({ kind: "days", days: 2 });
  });

  it("falls back to snapshot count when >=3 snapshots span under a day", () => {
    expect(kingOfTheHill([0, 1000, 2000])).toEqual({ kind: "sparse", snapshots: 3 });
  });
});

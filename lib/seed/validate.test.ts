import { describe, it, expect } from "vitest";
import { computeGroupLayerTotal, reconcile } from "./validate";

const matches = [
  { matchNo: 1, status: "FINISHED", actualHome: 2, actualAway: 0 },
  { matchNo: 2, status: "FINISHED", actualHome: 1, actualAway: 1 },
  { matchNo: 3, status: "SCHEDULED", actualHome: null, actualAway: null },
] as any;

const preds = [
  { slug: "p1", matchNo: 1, predHome: 2, predAway: 0 }, // exact => 3
  { slug: "p1", matchNo: 2, predHome: 0, predAway: 0 }, // correct draw, wrong score => 1
  { slug: "p1", matchNo: 3, predHome: 1, predAway: 0 }, // unplayed => 0
] as any;

const snapshot = { highestScoringTeam: "Germany", worstTeam: "Curaçao", topScorer: null, bestThird: null };

describe("computeGroupLayerTotal", () => {
  it("sums finished-match points and settled bonuses", () => {
    const bonus = { slug: "p1", topScorer: null, bestThird: null, bestScoringTeam: "Germany", worstTeam: "Brazil" } as any;
    // 3 + 1 + 0 + 16 (highest-scoring hit) + 0 (worst miss) = 20
    expect(computeGroupLayerTotal("p1", preds, matches, bonus, snapshot)).toBe(20);
  });

  it("credits all four settled bonuses when present in the snapshot", () => {
    const snap4 = { highestScoringTeam: "Germany", worstTeam: "Curaçao", topScorer: "MESSI Lionel", bestThird: "Japan" };
    const bonus = { slug: "p1", bestScoringTeam: "Germany", worstTeam: "Curaçao", topScorer: "MESSI Lionel", bestThird: "Japan" } as any;
    // group 3+1+0 = 4, plus 4×16 = 64 => 68
    expect(computeGroupLayerTotal("p1", preds, matches, bonus, snap4)).toBe(68);
  });
});

describe("reconcile", () => {
  it("flags players whose computed total != pdfTotal", () => {
    const participants = [{ slug: "p1", pdfTotal: 20 }, { slug: "p2", pdfTotal: 99 }] as any;
    const bonuses = [
      { slug: "p1", bestScoringTeam: "Germany", worstTeam: "Brazil", topScorer: null, bestThird: null },
      { slug: "p2", bestScoringTeam: null, worstTeam: null, topScorer: null, bestThird: null },
    ] as any;
    const report = reconcile(participants, preds, matches, bonuses, snapshot);
    expect(report.find((r) => r.slug === "p1")!.ok).toBe(true);
    expect(report.find((r) => r.slug === "p2")!.ok).toBe(false);
  });
});

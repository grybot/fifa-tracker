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

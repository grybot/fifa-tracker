import { describe, it, expect } from "vitest";
import { prizesByRank } from "@/lib/prizes";

describe("prizesByRank (pooled tie-split, top 10)", () => {
  it("pays distinct ranks straight off the table", () => {
    // ranks 1,2,3,4 with no ties
    const p = prizesByRank([{ rank: 1 }, { rank: 2 }, { rank: 3 }, { rank: 4 }]);
    expect(p.get(1)).toBe(900);
    expect(p.get(2)).toBe(400);
    expect(p.get(3)).toBe(220);
    expect(p.get(4)).toBe(140);
  });

  it("pools and splits a tied block (five tied at rank 5 share positions 5-9)", () => {
    const ranks = [
      { rank: 1 },
      { rank: 2 },
      { rank: 3 },
      { rank: 4 },
      { rank: 5 },
      { rank: 5 },
      { rank: 5 },
      { rank: 5 },
      { rank: 5 },
      { rank: 10 },
    ];
    const p = prizesByRank(ranks);
    // positions 5..9 = 100+80+60+40+40 = 320, /5 = 64 each
    expect(p.get(5)).toBe(64);
    expect(p.get(10)).toBe(0); // refund handled separately
  });

  it("gives nothing below rank 10", () => {
    expect(prizesByRank([{ rank: 11 }]).get(11)).toBe(0);
  });
});

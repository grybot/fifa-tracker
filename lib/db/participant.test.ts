import { describe, it, expect } from "vitest";
import { knockoutPickState, bonusHit } from "./participant";

describe("bonusHit", () => {
  it("is null when the bonus is undecided (no actual)", () => {
    expect(bonusHit("TOP_SCORER", "MBAPPE KYLIAN", null)).toBeNull();
  });
  it("is false when the player made no pick", () => {
    expect(bonusHit("WORST", null, "Iraq")).toBe(false);
  });
  it("matches a top-scorer pick regardless of name order/case (actual is stored normalized)", () => {
    // resolveBonusActuals stores the normalized (sorted, lowercased) name for TOP_SCORER.
    expect(bonusHit("TOP_SCORER", "MBAPPE KYLIAN", "kylian mbappe")).toBe(true);
  });
  it("misses a top-scorer pick for a different player", () => {
    expect(bonusHit("TOP_SCORER", "Harry Kane", "kylian mbappe")).toBe(false);
  });
  it("matches a team bonus by exact canonical name, misses otherwise", () => {
    expect(bonusHit("WORST", "Iraq", "Iraq")).toBe(true);
    expect(bonusHit("WORST", "Iraq", "Qatar")).toBe(false);
  });
});

const Q = (entries: [string, number[]][]) =>
  new Map(entries.map(([tier, ids]) => [tier, new Set(ids)]));

describe("knockoutPickState", () => {
  const eliminated = () => true;
  const alive = () => false;

  it("banks a team that is in the tier's qualifier set", () => {
    expect(knockoutPickState(1, "R32", Q([["R32", [1, 2]]]), alive)).toBe("banked");
  });

  it("is pending when not yet qualified and not eliminated", () => {
    expect(knockoutPickState(9, "R32", Q([["R32", [1]]]), alive)).toBe("pending");
  });

  it("busts a team flagged eliminated", () => {
    expect(knockoutPickState(9, "R32", Q([["R32", [1]]]), eliminated)).toBe("busted");
    expect(knockoutPickState(9, "QF", Q([["R32", [1]]]), eliminated)).toBe("busted");
  });

  it("banks at the exact tier the team reached even if its R32 berth is also marked", () => {
    expect(knockoutPickState(1, "R16", Q([["R32", [1]], ["R16", [1]]]), alive)).toBe("banked");
  });

  // Mirrors the caller's elimination rule (group finished + below 3rd OR R32 full;
  // a qualified team is never group-eliminated) to lock in the 2-losses asymmetry.
  describe("caller elimination rule", () => {
    type Standing = { group: string; groupRank: number; complete: boolean };
    const buildIsEliminated =
      (qual: Set<number>, r32Count: number, standings: Record<number, Standing>) =>
      (teamId: number): boolean => {
        if (qual.has(teamId)) return false;
        const s = standings[teamId];
        if (!s || !s.complete) return false;
        return s.groupRank > 3 || r32Count >= 32;
      };

    it("keeps a 3rd-place team in a finished group PENDING until the R32 fills (best-third race)", () => {
      const isElim = buildIsEliminated(new Set([1]), 20, { 9: { group: "A", groupRank: 3, complete: true } });
      expect(knockoutPickState(9, "R32", Q([["R32", [1]]]), isElim)).toBe("pending");
    });

    it("busts a 4th-place team as soon as its group finishes (can never be best-third)", () => {
      const isElim = buildIsEliminated(new Set([1]), 20, { 9: { group: "A", groupRank: 4, complete: true } });
      expect(knockoutPickState(9, "R32", Q([["R32", [1]]]), isElim)).toBe("busted");
    });

    it("busts a leftover 3rd-placer once all 32 R32 berths are filled", () => {
      const isElim = buildIsEliminated(new Set([1]), 32, { 9: { group: "A", groupRank: 3, complete: true } });
      expect(knockoutPickState(9, "R32", Q([["R32", [1]]]), isElim)).toBe("busted");
    });

    it("never busts a team whose group is still in progress (2 losses with a game to play)", () => {
      const isElim = buildIsEliminated(new Set([1]), 20, { 9: { group: "A", groupRank: 4, complete: false } });
      expect(knockoutPickState(9, "R32", Q([["R32", [1]]]), isElim)).toBe("pending");
    });
  });
});

import { describe, it, expect } from "vitest";
import { scoreParticipant, scoreAll } from "./engine";

const world = {
  matches: [
    { matchNo: 1, status: "FINISHED", actualHome: 2, actualAway: 0 },
    { matchNo: 2, status: "FINISHED", actualHome: 1, actualAway: 1 },
    { matchNo: 3, status: "SCHEDULED", actualHome: null, actualAway: null },
  ],
  qualifiers: { R32: new Set(["Germany"]) },
  bonusActual: { highestScoringTeam: "Germany", worstTeam: "Curaçao", bestThird: null, topScorer: null },
} as any;

const p = {
  slug: "p1",
  group: [
    { matchNo: 1, predHome: 2, predAway: 0 }, // exact => 3
    { matchNo: 2, predHome: 0, predAway: 0 }, // correct draw => 1
    { matchNo: 3, predHome: 1, predAway: 0 }, // unplayed => 0
  ],
  knockout: [{ tier: "R32", team: "Germany" }, { tier: "R32", team: "Brazil" }], // +4
  bonus: { bestScoringTeam: "Germany", worstTeam: "Brazil", bestThird: null, topScorer: null }, // +16
} as any;

describe("engine", () => {
  it("scores group + knockout + bonus", () => {
    expect(scoreParticipant(p, world)).toEqual({ slug: "p1", groupPts: 4, knockoutPts: 4, bonusPts: 16, total: 24 });
  });
  it("ranks the whole field by total (competition ranking)", () => {
    const q = { ...p, slug: "p2", knockout: [], bonus: { bestScoringTeam: null, worstTeam: null, bestThird: null, topScorer: null } };
    const scored = scoreAll([p, q] as any, world);
    expect(scored.find((s) => s.slug === "p1")!.rank).toBe(1); // 24
    expect(scored.find((s) => s.slug === "p2")!.rank).toBe(2); // 4
  });
});

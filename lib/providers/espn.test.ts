import { describe, it, expect } from "vitest";
import { espnAdvancer } from "./espn";

describe("espnAdvancer", () => {
  const base = { finished: true, homeName: "Mexico", awayName: "Spain", homeScore: 1, awayScore: 0 };
  it("returns null for an unfinished fixture", () => {
    expect(espnAdvancer({ ...base, finished: false })).toBeNull();
  });
  it("uses the ESPN winner flag when present", () => {
    expect(espnAdvancer({ ...base, homeScore: 0, awayScore: 0, awayWinner: true })).toBe("Spain");
  });
  it("uses the penalty advancer (already canonical) when scores are level", () => {
    expect(espnAdvancer({ ...base, homeScore: 1, awayScore: 1, penaltyAdvancer: "Spain" })).toBe("Spain");
  });
  it("falls back to the higher score", () => {
    expect(espnAdvancer({ ...base, homeScore: 2, awayScore: 1 })).toBe("Mexico");
  });
  it("returns null on a level score with no winner flag or penalty note", () => {
    expect(espnAdvancer({ ...base, homeScore: 1, awayScore: 1 })).toBeNull();
  });
});

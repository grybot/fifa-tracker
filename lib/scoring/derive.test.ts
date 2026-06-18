import { describe, it, expect } from "vitest";
import { highestScoringTeam, worstTeam, bestThird } from "./derive";

const fifa = new Map([["Germany", 1730], ["Curaçao", 1294], ["Brazil", 1761], ["Haiti", 1291]]);
const standings = [
  { team: "Germany", group: "E", played: 1, won: 1, draw: 0, lost: 0, gf: 7, ga: 0, gd: 7, points: 3 },
  { team: "Brazil", group: "C", played: 1, won: 1, draw: 0, lost: 0, gf: 2, ga: 0, gd: 2, points: 3 },
  { team: "Curaçao", group: "E", played: 1, won: 0, draw: 0, lost: 1, gf: 0, ga: 7, gd: -7, points: 0 },
  { team: "Haiti", group: "C", played: 1, won: 0, draw: 0, lost: 1, gf: 0, ga: 1, gd: -1, points: 0 },
];

describe("bonus-actual derivation", () => {
  it("highest-scoring = most GF (Germany 7)", () => {
    expect(highestScoringTeam(standings as any, fifa)).toBe("Germany");
  });
  it("worst = fewest pts, then worst GD (Curaçao -7 below Haiti -1)", () => {
    expect(worstTeam(standings as any, fifa)).toBe("Curaçao");
  });
  it("best-third ranks each group's 3rd team by pts/gd/gf/fifa", () => {
    // Build two groups of 4 with a clear 3rd-placed team each; assert the better one wins.
    const rows = [
      { team: "G1a", group: "X", points: 9, gd: 5, gf: 6, played: 3, won: 3, draw: 0, lost: 0, ga: 1 },
      { team: "G1b", group: "X", points: 6, gd: 2, gf: 4, played: 3, won: 2, draw: 0, lost: 1, ga: 2 },
      { team: "G1c", group: "X", points: 4, gd: 1, gf: 3, played: 3, won: 1, draw: 1, lost: 1, ga: 2 }, // 3rd in X
      { team: "G1d", group: "X", points: 0, gd: -8, gf: 0, played: 3, won: 0, draw: 0, lost: 3, ga: 8 },
      { team: "G2a", group: "Y", points: 9, gd: 5, gf: 6, played: 3, won: 3, draw: 0, lost: 0, ga: 1 },
      { team: "G2b", group: "Y", points: 6, gd: 2, gf: 4, played: 3, won: 2, draw: 0, lost: 1, ga: 2 },
      { team: "G2c", group: "Y", points: 3, gd: 0, gf: 2, played: 3, won: 1, draw: 0, lost: 2, ga: 2 }, // 3rd in Y (worse than G1c)
      { team: "G2d", group: "Y", points: 1, gd: -7, gf: 1, played: 3, won: 0, draw: 1, lost: 2, ga: 8 },
    ];
    expect(bestThird(rows as any, new Map())).toBe("G1c");
  });
});

import { describe, it, expect } from "vitest";
import { computeStandings } from "./standings";

const teams = [
  { name: "Germany", group: "E" }, { name: "Curaçao", group: "E" },
  { name: "Ivory Coast", group: "E" }, { name: "Ecuador", group: "E" },
];
const matches = [
  { matchNo: 10, status: "FINISHED", home: "Germany", away: "Curaçao", actualHome: 7, actualAway: 0 },
  { matchNo: 9, status: "FINISHED", home: "Ivory Coast", away: "Ecuador", actualHome: 1, actualAway: 1 },
  { matchNo: 33, status: "SCHEDULED", home: "Germany", away: "Ivory Coast", actualHome: null, actualAway: null },
];

describe("computeStandings", () => {
  it("aggregates W/D/L, GF/GA/GD and points from finished matches only", () => {
    const s = Object.fromEntries(computeStandings(matches as any, teams as any).map((r) => [r.team, r]));
    expect(s["Germany"]).toMatchObject({ group: "E", played: 1, won: 1, draw: 0, lost: 0, gf: 7, ga: 0, gd: 7, points: 3 });
    expect(s["Curaçao"]).toMatchObject({ played: 1, lost: 1, gf: 0, ga: 7, gd: -7, points: 0 });
    expect(s["Ivory Coast"]).toMatchObject({ played: 1, draw: 1, gf: 1, ga: 1, gd: 0, points: 1 });
    expect(s["Ecuador"]).toMatchObject({ points: 1 });
  });
});

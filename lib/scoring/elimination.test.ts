import { describe, it, expect } from "vitest";
import { eliminatedTeams, canReachThird, type ElimStanding, type ElimMatch } from "./elimination";
import { knockoutPickState } from "@/lib/db/participant";

const st = (teamId: number, group: string, points: number): ElimStanding => ({ teamId, group, points });
const gm = (homeTeamId: number, awayTeamId: number, status = "FINISHED"): ElimMatch => ({
  stage: "GROUP", status, homeTeamId, awayTeamId, winnerTeamId: null, advancedTeamId: null,
});
const ko = (stage: string, homeTeamId: number, awayTeamId: number, advancedTeamId: number): ElimMatch => ({
  stage, status: "FINISHED", homeTeamId, awayTeamId, winnerTeamId: advancedTeamId, advancedTeamId,
});
// A complete 4-team group's 6 round-robin fixtures, all finished.
const completeGroupFixtures = (a: number, b: number, c: number, d: number, status = "FINISHED"): ElimMatch[] => [
  gm(a, b, status), gm(c, d, status), gm(a, c, status), gm(b, d, status), gm(a, d, status), gm(b, c, status),
];

describe("canReachThird", () => {
  it("is false when the team is locked to 4th (no scenario lifts it above 4th)", () => {
    const teams = [st(1, "A", 9), st(2, "A", 9), st(3, "A", 9), st(4, "A", 0)];
    expect(canReachThird(4, teams, [])).toBe(false); // 3 teams strictly above, no games left
  });

  it("is true for the 3rd-placed team (ties broken in its favour)", () => {
    const teams = [st(1, "A", 9), st(2, "A", 6), st(3, "A", 3), st(4, "A", 0)];
    expect(canReachThird(3, teams, [])).toBe(true);  // only 2 strictly above
  });

  it("is true when a remaining win still lifts a bottom team to >=3rd", () => {
    const teams = [st(5, "B", 3), st(6, "B", 3), st(7, "B", 1), st(8, "B", 0)];
    // 8 can beat 7 (→3) while 5 beats 6 (→6,3): then only 5 is strictly above 8.
    expect(canReachThird(8, teams, [gm(7, 8, "SCHEDULED"), gm(5, 6, "SCHEDULED")])).toBe(true);
  });
});

describe("eliminatedTeams", () => {
  it("busts the loser of a finished knockout match, not the advancer", () => {
    const set = eliminatedTeams([], [ko("R16", 5, 6, 5)], new Set([5, 6]));
    expect(set.has(6)).toBe(true);
    expect(set.has(5)).toBe(false);
  });

  it("eliminates the group 4th but leaves the 3rd alive (conservative), skips top-2", () => {
    const standings = [st(1, "A", 9), st(2, "A", 6), st(3, "A", 3), st(4, "A", 0)];
    const set = eliminatedTeams(standings, completeGroupFixtures(1, 2, 3, 4), new Set([1, 2]));
    expect([...set].sort()).toEqual([4]); // only the 4th-placed team
  });

  it("eliminates a non-qualifying 3rd once the R32 field is full (32 qualified)", () => {
    const standings = [st(1, "A", 9), st(2, "A", 6), st(3, "A", 3), st(4, "A", 0)];
    const r32 = new Set<number>([1, 2, ...Array.from({ length: 30 }, (_, i) => 100 + i)]); // size 32
    const set = eliminatedTeams(standings, completeGroupFixtures(1, 2, 3, 4), r32);
    expect(set.has(3)).toBe(true);  // 3rd is out — field is full
    expect(set.has(4)).toBe(true);
  });

  it("eliminates nobody from a group with incomplete fixture data", () => {
    const standings = [st(1, "A", 9), st(2, "A", 6), st(3, "A", 3), st(4, "A", 0)];
    const onlyFive = completeGroupFixtures(1, 2, 3, 4).slice(0, 5); // 5 of 6 → incomplete
    const set = eliminatedTeams(standings, onlyFive, new Set([1, 2]));
    expect(set.size).toBe(0);
  });

  it("a knockout loser stays banked at reached tiers but busts at deeper tiers", () => {
    const set = eliminatedTeams([], [ko("R16", 5, 6, 5)], new Set([5, 6]));
    const isElim = (id: number) => set.has(id);
    const qualByTier = new Map<string, Set<number>>([
      ["R32", new Set([5, 6])], // both reached R32
      ["R16", new Set([5, 6])], // both reached R16
    ]);
    expect(knockoutPickState(6, "R32", qualByTier, isElim)).toBe("banked"); // reached
    expect(knockoutPickState(6, "R16", qualByTier, isElim)).toBe("banked"); // reached
    expect(knockoutPickState(6, "QF", qualByTier, isElim)).toBe("busted");  // deeper → out
  });
});

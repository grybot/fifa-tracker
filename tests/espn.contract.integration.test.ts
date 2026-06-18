import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { EspnProvider } from "@/lib/providers/espn";
import type { ProviderFixture, ProviderStanding } from "@/lib/providers/types";

// Live ESPN contract + data-consistency check. Tolerant: ESPN's "now" may be ahead
// of the 2026-06-18 PDF snapshot, so we only assert structure + that the matches we
// CAN line up (by canonical home/away) agree on the score.
const espn = new EspnProvider();

type SeedMatch = {
  matchNo: number;
  home: string;
  away: string;
  actualHome: number | null;
  actualAway: number | null;
  status: string;
};

let fixtures: ProviderFixture[];
let standings: ProviderStanding[];
const seed: SeedMatch[] = JSON.parse(
  readFileSync("prisma/seed/reference/matches.json", "utf8"),
);

beforeAll(async () => {
  [fixtures, standings] = await Promise.all([espn.getFixtures(), espn.getStandings()]);
}, 120_000);

describe("ESPN live contract (integration)", () => {
  it("returns 12 groups with 48 teams that all map to canonical names", () => {
    const groups = new Set(standings.map((s) => s.group));
    expect(groups.size).toBe(12);
    expect(standings.length).toBe(48);
    // espnTeamToCanonical already ran inside getStandings without throwing.
  });

  it("returns fixtures including at least one FINISHED match", () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(24);
    expect(fixtures.filter((f) => f.status === "FINISHED").length).toBeGreaterThanOrEqual(1);
  });

  it("agrees with the seed on every finished match we can line up", () => {
    const finishedSeed = seed.filter(
      (m) => m.status === "FINISHED" && m.actualHome != null && m.actualAway != null,
    );
    const byPair = new Map(
      fixtures
        .filter((f) => f.status === "FINISHED" && f.homeGoals != null && f.awayGoals != null)
        .map((f) => [`${f.home}|${f.away}`, f]),
    );

    let compared = 0;
    for (const m of finishedSeed) {
      const f = byPair.get(`${m.home}|${m.away}`);
      if (!f) continue; // ESPN may not expose this exact fixture; skip rather than fail
      compared++;
      expect(f.homeGoals, `${m.home} v ${m.away} home goals`).toBe(m.actualHome);
      expect(f.awayGoals, `${m.home} v ${m.away} away goals`).toBe(m.actualAway);
    }
    // We expect the live ESPN data to match the seed's 24 finished group matches.
    expect(compared).toBeGreaterThanOrEqual(20);
  });
});

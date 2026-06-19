import { describe, it, expect } from "vitest";
import {
  reconcileActuals,
  deriveBonusActual,
  deriveQualifiers,
  buildSyncPlan,
} from "@/lib/sync/run";
import type { ProviderFixture, ProviderStanding } from "@/lib/providers/types";
import type { ParticipantInput } from "@/lib/scoring/engine";
import { normalizePlayer } from "@/lib/providers/names";

describe("sync core", () => {
  it("matches provider fixtures to matchNo by teams", () => {
    const fixtures = [
      {
        externalId: "e1",
        home: "Mexico",
        away: "South Africa",
        homeGoals: 2,
        awayGoals: 0,
        status: "FINISHED",
        dateUtc: "2026-06-11T19:00:00Z",
        round: "",
      },
    ] as ProviderFixture[];
    const ours = [{ matchNo: 1, home: "Mexico", away: "South Africa" }];
    expect(reconcileActuals(fixtures, ours)).toEqual([
      { matchNo: 1, externalId: "e1", homeGoals: 2, awayGoals: 0, status: "FINISHED" },
    ]);
  });

  it("derives highest-scoring bonus from standings", () => {
    const standings = [
      { team: "Germany", group: "E", gf: 7, points: 3, gd: 7, played: 1, won: 1, draw: 0, lost: 0, ga: 0, rank: 1 },
      { team: "Brazil", group: "C", gf: 2, points: 3, gd: 2, played: 1, won: 1, draw: 0, lost: 0, ga: 0, rank: 1 },
    ] as ProviderStanding[];
    const fifa = new Map([
      ["Germany", 1730],
      ["Brazil", 1761],
    ]);
    expect(deriveBonusActual(standings, [], fifa).highestScoringTeam).toBe("Germany");
  });

  it("derives normalized top scorer matching the PDF surname-first form", () => {
    const standings = [
      { team: "Argentina", group: "A", gf: 3, points: 3, gd: 3, played: 1, won: 1, draw: 0, lost: 0, ga: 0, rank: 1 },
    ] as ProviderStanding[];
    const scorers = [
      { name: "Lionel Messi", goals: 3 },
      { name: "Kylian Mbappé", goals: 2 },
    ];
    // Stored bonus picks are PDF-form "SURNAME Firstname"; the actual must normalize
    // to the same token-set so the engine's equality check lands.
    const actual = deriveBonusActual(standings, scorers, new Map());
    // normalizePlayer token-sorts alphabetically: "Lionel Messi" → "lionel messi".
    expect(actual.topScorer).toBe(normalizePlayer("MESSI Lionel"));
  });

  it("auto-derives no qualifiers without complete groups or bracket fixtures", () => {
    // Override passed empty here; the curated-override + completed-group + bracket
    // behaviour is covered in lib/sync/run.test.ts.
    expect(deriveQualifiers([], [], {})).toEqual({});
  });

  it("scores participants and is idempotent (same inputs → identical output)", () => {
    const fixtures = [
      { externalId: "e1", home: "Mexico", away: "South Africa", homeGoals: 2, awayGoals: 0, status: "FINISHED", dateUtc: "2026-06-11T19:00:00Z", round: "" },
    ] as ProviderFixture[];
    const ourMatches = [{ matchNo: 1, home: "Mexico", away: "South Africa" }];
    const standings = [
      { team: "Mexico", group: "A", gf: 2, points: 3, gd: 2, played: 1, won: 1, draw: 0, lost: 0, ga: 0, rank: 1 },
      { team: "South Africa", group: "A", gf: 0, points: 0, gd: -2, played: 1, won: 0, draw: 0, lost: 1, ga: 2, rank: 4 },
    ] as ProviderStanding[];
    const participants: ParticipantInput[] = [
      {
        slug: "alice",
        group: [{ matchNo: 1, predHome: 2, predAway: 0 }], // exact correct → group points
        knockout: [],
        bonus: { bestScoringTeam: "Mexico", worstTeam: null, bestThird: null, topScorer: null },
      },
      {
        slug: "bob",
        group: [{ matchNo: 1, predHome: 1, predAway: 1 }], // wrong
        knockout: [],
        bonus: { bestScoringTeam: null, worstTeam: null, bestThird: null, topScorer: null },
      },
    ];
    const fifa = new Map([
      ["Mexico", 1681],
      ["South Africa", 1429],
    ]);

    const plan1 = buildSyncPlan({ fixtures, standings, scorers: [], ourMatches, participants, fifa });
    const plan2 = buildSyncPlan({ fixtures, standings, scorers: [], ourMatches, participants, fifa });

    // Alice picked the highest-scoring team (Mexico) AND the exact group score → ranks #1.
    const alice = plan1.scored.find((s) => s.slug === "alice")!;
    const bob = plan1.scored.find((s) => s.slug === "bob")!;
    expect(alice.rank).toBe(1);
    expect(alice.total).toBeGreaterThan(bob.total);
    expect(plan1.bonusActual.highestScoringTeam).toBe("Mexico");
    expect(plan1.actuals).toEqual([
      { matchNo: 1, externalId: "e1", homeGoals: 2, awayGoals: 0, status: "FINISHED" },
    ]);

    // Idempotent: re-running with identical inputs yields identical output.
    expect(plan2).toEqual(plan1);
  });
});

import { describe, it, expect } from "vitest";
import { buildSyncPlan, deriveQualifiers, roundToTier, deriveBonusActual } from "./run";
import { roundToStage, deriveKnockoutMatches, hasActiveWindow } from "./run";
import type { ProviderFixture, ProviderStanding, ProviderScorer } from "@/lib/providers/types";
import type { ParticipantInput } from "@/lib/scoring/engine";

const stand = (team: string, group: string, played: number, rank: number): ProviderStanding => ({
  team,
  group,
  played,
  won: 0,
  draw: 0,
  lost: 0,
  gf: 0,
  ga: 0,
  gd: 0,
  points: 0,
  rank,
});

// A complete 4-team group (every team played 3): ranks 1..4.
const completeGroup = (g: string, teams: [string, string, string, string]): ProviderStanding[] =>
  teams.map((t, i) => stand(t, g, 3, i + 1));

const fixture = (round: string, home: string, away: string, extra?: Partial<ProviderFixture>): ProviderFixture => ({
  externalId: `${home}-${away}`,
  dateUtc: "2026-07-01T00:00:00Z",
  status: "SCHEDULED",
  home,
  away,
  homeGoals: null,
  awayGoals: null,
  round,
  ...extra,
});

describe("buildSyncPlan provisional scoring", () => {
  const ourMatches = [{ matchNo: 1, home: "Mexico", away: "Croatia" }];
  const participant: ParticipantInput = {
    slug: "p1",
    group: [{ matchNo: 1, predHome: 2, predAway: 0 }],
    knockout: [],
    bonus: { bestScoringTeam: null, worstTeam: null, bestThird: null, topScorer: null },
  };
  const liveFixture = fixture("group-stage", "Mexico", "Croatia", {
    status: "LIVE",
    homeGoals: 2,
    awayGoals: 0,
  });
  const base = {
    standings: [] as ProviderStanding[],
    scorers: [],
    ourMatches,
    participants: [participant],
    fifa: new Map<string, number>(),
  };

  it("does NOT score an in-progress match by default", () => {
    const plan = buildSyncPlan({ ...base, fixtures: [liveFixture] });
    expect(plan.scored[0].total).toBe(0);
  });

  it("scores an in-progress match as if it ended now when provisional", () => {
    const plan = buildSyncPlan({ ...base, fixtures: [liveFixture], provisional: true });
    expect(plan.scored[0]).toMatchObject({ slug: "p1", groupPts: 3, total: 3 });
  });

  it("keeps the real LIVE status in plan.actuals so persistence is unaffected", () => {
    const plan = buildSyncPlan({ ...base, fixtures: [liveFixture], provisional: true });
    expect(plan.actuals.find((a) => a.matchNo === 1)?.status).toBe("LIVE");
  });

  it("provisionally crowns the leader of a LIVE final CHAMPION (but not by default)", () => {
    const finalFixture = fixture("Final", "Mexico", "Croatia", { status: "LIVE", homeGoals: 2, awayGoals: 1 });
    const standings = [stand("Mexico", "A", 0, 1), stand("Croatia", "A", 0, 2)];
    const prov = buildSyncPlan({ ...base, fixtures: [finalFixture], standings, provisional: true });
    expect(prov.qualifiers.CHAMPION?.has("Mexico")).toBe(true);
    expect(prov.qualifiers.FINALIST?.has("Croatia")).toBe(true);
    const settled = buildSyncPlan({ ...base, fixtures: [finalFixture], standings });
    expect(settled.qualifiers.CHAMPION?.has("Mexico")).toBeFalsy();
    expect(settled.qualifiers.FINALIST?.has("Mexico")).toBe(true); // reached the final regardless
  });
});

describe("roundToTier", () => {
  it("maps round labels to tiers, keeping quarter/semi off the bare-final branch", () => {
    expect(roundToTier("Round of 32")).toBe("R32");
    expect(roundToTier("round-of-16")).toBe("R16");
    expect(roundToTier("Quarterfinals")).toBe("QF");
    expect(roundToTier("Semifinal")).toBe("SF");
    expect(roundToTier("Final")).toBe("FINALIST");
    expect(roundToTier("group-stage")).toBeNull();
    expect(roundToTier("")).toBeNull();
  });
});

describe("deriveQualifiers", () => {
  it("is empty while every group is still in progress and there are no bracket fixtures", () => {
    const standings = [
      stand("Mexico", "A", 1, 1),
      stand("Croatia", "A", 1, 2),
      stand("Ghana", "A", 1, 3),
      stand("Qatar", "A", 1, 4),
    ];
    expect(deriveQualifiers([], standings, {})).toEqual({});
  });

  it("marks any team with 2+ wins as R32, even mid-group (the 2-wins-clinch rule)", () => {
    // Group still in progress (played 2 of 3), but a 2-win team has clinched.
    const standings = [
      { ...stand("Mexico", "A", 2, 1), won: 2 },
      stand("Czech Republic", "A", 2, 2),
      { ...stand("Korea Republic", "A", 2, 3), won: 1 },
      stand("South Africa", "A", 2, 4),
    ];
    const q = deriveQualifiers([], standings, {});
    expect([...(q.R32 ?? [])]).toEqual(["Mexico"]);
  });

  it("marks the top-2 of a fully-played group as R32", () => {
    const standings = completeGroup("A", ["Mexico", "Croatia", "Ghana", "Qatar"]);
    const q = deriveQualifiers([], standings, {});
    expect([...(q.R32 ?? [])].sort()).toEqual(["Croatia", "Mexico"]);
  });

  it("does NOT mark a group that has not finished all matches", () => {
    const standings = [
      stand("Mexico", "A", 2, 1),
      stand("Croatia", "A", 3, 2),
      stand("Ghana", "A", 3, 3),
      stand("Qatar", "A", 2, 4),
    ];
    expect(deriveQualifiers([], standings, {}).R32).toBeUndefined();
  });

  it("unions the curated override on top of auto-derived qualifiers", () => {
    // Group A still in progress (played 1 of 3), but the organizer announced Mexico
    // early — only the override team should appear, not its incomplete-group rivals.
    const standings = [
      stand("Mexico", "A", 1, 1),
      stand("Croatia", "A", 1, 2),
      stand("Ghana", "A", 1, 3),
      stand("Qatar", "A", 1, 4),
    ];
    const q = deriveQualifiers([], standings, { R32: ["Mexico"] });
    expect([...(q.R32 ?? [])]).toEqual(["Mexico"]);
  });

  it("credits a real team appearing in a bracket fixture with the tier it reached, ignoring placeholders", () => {
    const standings = completeGroup("A", ["Mexico", "Croatia", "Ghana", "Qatar"]);
    const fixtures = [
      fixture("Round of 16", "Mexico", "Round of 16 Winner 2"), // away is a placeholder
    ];
    const q = deriveQualifiers(fixtures, standings, {});
    expect(q.R16?.has("Mexico")).toBe(true);
    expect(q.R16?.has("Round of 16 Winner 2")).toBeFalsy();
  });

  it("is cumulative: reaching a higher tier implies all lower tiers", () => {
    const standings = completeGroup("A", ["Mexico", "Croatia", "Ghana", "Qatar"]);
    // Override says Mexico reached the QF — they must also count at R32 and R16.
    const q = deriveQualifiers([], standings, { QF: ["Mexico"] });
    expect(q.R32?.has("Mexico")).toBe(true);
    expect(q.R16?.has("Mexico")).toBe(true);
    expect(q.QF?.has("Mexico")).toBe(true);
    expect(q.SF?.has("Mexico")).toBeFalsy();
  });

  it("awards CHAMPION to the winner of a finished final (and FINALIST to both)", () => {
    const standings = completeGroup("A", ["Mexico", "Croatia", "Ghana", "Qatar"]);
    const fixtures = [
      fixture("Final", "Mexico", "Croatia", { status: "FINISHED", homeGoals: 2, awayGoals: 1 }),
    ];
    const q = deriveQualifiers(fixtures, standings, {});
    expect(q.FINALIST?.has("Mexico")).toBe(true);
    expect(q.FINALIST?.has("Croatia")).toBe(true);
    expect(q.CHAMPION?.has("Mexico")).toBe(true);
    expect(q.CHAMPION?.has("Croatia")).toBeFalsy();
  });
});

const fx = (over: Partial<ProviderFixture>): ProviderFixture => ({
  externalId: "e1", dateUtc: "2026-06-30T18:00:00Z", status: "FINISHED",
  home: "Mexico", away: "Spain", homeGoals: 1, awayGoals: 0, round: "round-of-32", advanced: "Mexico", ...over,
});

describe("roundToStage", () => {
  it("maps knockout round labels to Match stages, group/unknown to null", () => {
    expect(roundToStage("round-of-32")).toBe("R32");
    expect(roundToStage("Round of 16")).toBe("R16");
    expect(roundToStage("quarterfinal")).toBe("QF");
    expect(roundToStage("Semifinals")).toBe("SF");
    expect(roundToStage("third-place")).toBe("THIRD");
    expect(roundToStage("Final")).toBe("FINAL");
    expect(roundToStage("group-stage")).toBeNull();
    expect(roundToStage("")).toBeNull();
  });
});

describe("deriveKnockoutMatches", () => {
  it("emits one input per knockout fixture, skipping group fixtures", () => {
    const out = deriveKnockoutMatches([
      fx({ externalId: "k1", round: "round-of-32", home: "Mexico", away: "Spain", advanced: "Mexico" }),
      fx({ externalId: "g1", round: "group-stage", home: "Brazil", away: "Serbia", advanced: null }),
      fx({ externalId: "k2", round: "round-of-16", home: "France", away: "Ghana", status: "SCHEDULED", homeGoals: null, awayGoals: null, advanced: null }),
    ]);
    expect(out.map((m) => m.externalId)).toEqual(["k1", "k2"]);
    expect(out[0]).toMatchObject({ stage: "R32", home: "Mexico", away: "Spain", advanced: "Mexico", status: "FINISHED" });
    expect(out[1]).toMatchObject({ stage: "R16", status: "SCHEDULED", advanced: null });
  });
});

describe("hasActiveWindow", () => {
  const now = new Date("2026-06-30T12:00:00Z");
  it("is active when a fixture is LIVE or kicks off within the lookahead", () => {
    expect(hasActiveWindow([fx({ status: "LIVE" })], now, 30)).toBe(true);
    expect(hasActiveWindow([fx({ status: "SCHEDULED", dateUtc: "2026-06-30T12:20:00Z" })], now, 30)).toBe(true);
  });
  it("is idle when everything is finished or kicks off beyond the lookahead", () => {
    expect(hasActiveWindow([fx({ status: "FINISHED" })], now, 30)).toBe(false);
    expect(hasActiveWindow([fx({ status: "SCHEDULED", dateUtc: "2026-06-30T18:00:00Z" })], now, 30)).toBe(false);
    expect(hasActiveWindow([], now, 30)).toBe(false);
  });
});

describe("deriveBonusActual with manual overrides", () => {
  const standings: ProviderStanding[] = [];
  const scorers: ProviderScorer[] = [{ name: "Auto Scorer", goals: 5 }];
  const fifa = new Map<string, number>();
  it("a manual bonus value wins over the auto-derived answer", () => {
    const out = deriveBonusActual(standings, scorers, fifa, { TOP_SCORER: "Harry Kane", WORST: "Iraq" });
    expect(out.topScorer).toBe("harry kane"); // normalized
    expect(out.worstTeam).toBe("Iraq");
  });
  it("keys without an override keep the auto answer", () => {
    const out = deriveBonusActual(standings, scorers, fifa, {});
    expect(out.topScorer).toBe("auto scorer");
  });
});

import { hasUnsettledResults } from "./run";

describe("hasUnsettledResults", () => {
  const persisted = (over: Partial<{ externalId: string | null; status: string; homeGoals: number | null; awayGoals: number | null }> = {}) =>
    ({ externalId: "e1", status: "FINISHED", homeGoals: 1, awayGoals: 0, ...over });

  it("is false when every fixture matches its persisted row", () => {
    expect(hasUnsettledResults([fx({ externalId: "e1", status: "FINISHED", homeGoals: 1, awayGoals: 0 })], [persisted()])).toBe(false);
  });
  it("is true when a fixture finished but the DB still has it LIVE", () => {
    expect(hasUnsettledResults(
      [fx({ externalId: "e1", status: "FINISHED", homeGoals: 1, awayGoals: 4 })],
      [persisted({ status: "LIVE", homeGoals: 1, awayGoals: 3 })],
    )).toBe(true);
  });
  it("is true when the score differs at equal status", () => {
    expect(hasUnsettledResults(
      [fx({ externalId: "e1", status: "LIVE", homeGoals: 2, awayGoals: 0 })],
      [persisted({ status: "LIVE", homeGoals: 1, awayGoals: 0 })],
    )).toBe(true);
  });
  it("is true for a LIVE/FINISHED fixture with no persisted row, false for a SCHEDULED one", () => {
    expect(hasUnsettledResults([fx({ externalId: "new", status: "FINISHED" })], [])).toBe(true);
    expect(hasUnsettledResults([fx({ externalId: "new", status: "LIVE" })], [])).toBe(true);
    expect(hasUnsettledResults([fx({ externalId: "new", status: "SCHEDULED", homeGoals: null, awayGoals: null })], [])).toBe(false);
  });
  it("ignores persisted rows with a null externalId (never a false negative)", () => {
    expect(hasUnsettledResults(
      [fx({ externalId: "x", status: "SCHEDULED", homeGoals: null, awayGoals: null })],
      [persisted({ externalId: null })],
    )).toBe(false);
  });
});

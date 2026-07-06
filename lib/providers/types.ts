export type FixtureStatus = "SCHEDULED" | "LIVE" | "FINISHED";

export type ProviderFixture = {
  externalId: string;
  dateUtc: string; // ISO
  status: FixtureStatus;
  home: string; // canonical team name
  away: string; // canonical team name
  homeGoals: number | null;
  awayGoals: number | null;
  round: string; // e.g. "group-stage", "Round of 32"
  /** Canonical team that PROGRESSES from a finished knockout tie (penalty winner or
   *  regulation winner); null for group / undecided / unknown. Optional so existing
   *  fixture constructors (mocks) need no change. */
  advanced?: string | null;
};

export type ProviderStanding = {
  team: string;
  group: string;
  played: number;
  won: number;
  draw: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  points: number;
  rank: number;
};

export type ProviderScorer = { name: string; goals: number };

export interface ResultsProvider {
  readonly name: string;
  getFixtures(): Promise<ProviderFixture[]>;
  getStandings(): Promise<ProviderStanding[]>;
  getScorers(): Promise<ProviderScorer[]>;
}

import type { ProviderFixture, ProviderStanding, ProviderScorer } from "@/lib/providers/types";
import type { StandingRow } from "@/lib/scoring/standings";
import { highestScoringTeam, worstTeam, bestThird } from "@/lib/scoring/derive";
import type { BonusActual } from "@/lib/scoring/bonus";
import type { Qualifiers } from "@/lib/scoring/knockout";
import { scoreAll, type ParticipantInput, type WorldState, type Scored } from "@/lib/scoring/engine";
import { normalizePlayer } from "@/lib/providers/names";

export type OurMatch = { matchNo: number; home: string; away: string };
export type ReconciledActual = {
  matchNo: number;
  externalId: string;
  homeGoals: number | null;
  awayGoals: number | null;
  status: ProviderFixture["status"];
};

/** Match provider fixtures to our matchNos by canonical (home, away) pair.
 *  Only emits actuals for fixtures we recognize; unknown fixtures are ignored. */
export function reconcileActuals(
  fixtures: ProviderFixture[],
  ourMatches: OurMatch[],
): ReconciledActual[] {
  const byPair = new Map(fixtures.map((f) => [`${f.home}|${f.away}`, f]));
  const out: ReconciledActual[] = [];
  for (const m of ourMatches) {
    const f = byPair.get(`${m.home}|${m.away}`);
    if (!f) continue;
    out.push({
      matchNo: m.matchNo,
      externalId: f.externalId,
      homeGoals: f.homeGoals,
      awayGoals: f.awayGoals,
      status: f.status,
    });
  }
  return out;
}

function toStandingRows(standings: ProviderStanding[]): StandingRow[] {
  return standings.map((s) => ({
    team: s.team,
    group: s.group,
    played: s.played,
    won: s.won,
    draw: s.draw,
    lost: s.lost,
    gf: s.gf,
    ga: s.ga,
    gd: s.gd,
    points: s.points,
  }));
}

/** Derive the four bonus actuals. Team bonuses come from `derive.ts`; the top
 *  scorer is the highest provider tally, NORMALIZED so it compares equal to the
 *  (also normalized) stored picks regardless of name order/accents. */
export function deriveBonusActual(
  standings: ProviderStanding[],
  scorers: ProviderScorer[],
  fifa: Map<string, number>,
): BonusActual {
  const rows = toStandingRows(standings);
  const top = scorers.length ? [...scorers].sort((a, b) => b.goals - a.goals)[0] : null;
  return {
    highestScoringTeam: highestScoringTeam(rows, fifa),
    worstTeam: worstTeam(rows, fifa),
    bestThird: bestThird(rows, fifa),
    topScorer: top ? normalizePlayer(top.name) : null,
  };
}

/** Knockout qualifiers per tier. Empty until ESPN exposes resolved knockout
 *  results; wired here so the engine can consume them once they exist. */
export function deriveQualifiers(knockoutFixtures: ProviderFixture[]): Qualifiers {
  void knockoutFixtures; // reserved for Plan 5/6 once knockouts resolve
  return {};
}

/** Normalize a participant's bonus picks so equality with the derived actuals
 *  holds across name-order/accent differences (PDF "SURNAME Firstname" vs
 *  provider "Firstname Surname"). Team names are already canonical. */
function normalizePicks(participants: ParticipantInput[]): ParticipantInput[] {
  return participants.map((p) => ({
    ...p,
    bonus: {
      ...p.bonus,
      topScorer: p.bonus.topScorer ? normalizePlayer(p.bonus.topScorer) : null,
    },
  }));
}

export type SyncPlan = {
  actuals: ReconciledActual[];
  standings: ProviderStanding[];
  scorers: ProviderScorer[];
  bonusActual: BonusActual;
  qualifiers: Qualifiers;
  scored: Scored[];
};

/** Pure orchestration: provider data + loaded predictions → a write-plan plus the
 *  recomputed scores. Deterministic — identical inputs yield identical output. */
export function buildSyncPlan(input: {
  fixtures: ProviderFixture[];
  standings: ProviderStanding[];
  scorers: ProviderScorer[];
  ourMatches: OurMatch[];
  participants: ParticipantInput[];
  fifa: Map<string, number>;
}): SyncPlan {
  const { fixtures, standings, scorers, ourMatches, participants, fifa } = input;
  const actuals = reconcileActuals(fixtures, ourMatches);
  const bonusActual = deriveBonusActual(standings, scorers, fifa);
  const qualifiers = deriveQualifiers(fixtures);

  const world: WorldState = {
    matches: actuals.map((a) => ({
      matchNo: a.matchNo,
      status: a.status,
      actualHome: a.homeGoals,
      actualAway: a.awayGoals,
    })),
    qualifiers,
    bonusActual,
  };
  const scored = scoreAll(normalizePicks(participants), world);

  return { actuals, standings, scorers, bonusActual, qualifiers, scored };
}

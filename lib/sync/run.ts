import type { MatchStage } from "@prisma/client";
import type { ProviderFixture, ProviderStanding, ProviderScorer } from "@/lib/providers/types";
import type { StandingRow } from "@/lib/scoring/standings";
import { highestScoringTeam, worstTeam, bestThird } from "@/lib/scoring/derive";
import type { BonusActual } from "@/lib/scoring/bonus";
import type { Qualifiers } from "@/lib/scoring/knockout";
import { scoreAll, type ParticipantInput, type WorldState, type Scored } from "@/lib/scoring/engine";
import { normalizePlayer } from "@/lib/providers/names";
import { TIERS, type Tier } from "@/lib/seed/schema";
import type { BonusKey } from "@/lib/db/participant";
import { splitOverrides } from "./overrides";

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
  bonusOverride: Partial<Record<BonusKey, string>> = {},
): BonusActual {
  const rows = toStandingRows(standings);
  const top = scorers.length ? [...scorers].sort((a, b) => b.goals - a.goals)[0] : null;
  return {
    highestScoringTeam: bonusOverride.HIGHEST_SCORING ?? highestScoringTeam(rows, fifa),
    worstTeam: bonusOverride.WORST ?? worstTeam(rows, fifa),
    bestThird: bonusOverride.BEST_THIRD ?? bestThird(rows, fifa),
    topScorer:
      bonusOverride.TOP_SCORER != null
        ? normalizePlayer(bonusOverride.TOP_SCORER)
        : top
          ? normalizePlayer(top.name)
          : null,
  };
}

/** Map a provider fixture `round` label to the tier a team REACHES by appearing in
 *  that round's fixture. Tolerant to label variants ("Round of 32", "round-of-16",
 *  "Quarterfinals", season slugs). Returns null for group-stage / unrecognized
 *  rounds. Order matters: quarter/semi are checked before the bare "final" so
 *  "quarterfinal"/"semifinal" don't fall through to FINALIST. */
export function roundToTier(round: string): Tier | null {
  const r = round.toLowerCase();
  if (/round.?of.?32|last.?32|\br32\b/.test(r)) return "R32";
  if (/round.?of.?16|last.?16|\br16\b/.test(r)) return "R16";
  if (/quarter|\bqf\b/.test(r)) return "QF";
  if (/semi|\bsf\b/.test(r)) return "SF";
  if (/final/.test(r)) return "FINALIST"; // reaching the final == finalist
  return null;
}

/** Map a provider fixture `round` label to the DB Match stage. Distinct from
 *  `roundToTier` (prediction tiers): here the final is FINAL and the 3rd-place
 *  playoff is THIRD. Group/unrecognized → null. */
export function roundToStage(round: string): MatchStage | null {
  const r = round.toLowerCase();
  if (/round.?of.?32|last.?32|\br32\b/.test(r)) return "R32";
  if (/round.?of.?16|last.?16|\br16\b/.test(r)) return "R16";
  if (/quarter|\bqf\b/.test(r)) return "QF";
  if (/semi|\bsf\b/.test(r)) return "SF";
  if (/third|3rd/.test(r)) return "THIRD";
  if (/final/.test(r)) return "FINAL";
  return null;
}

export type KnockoutMatchInput = {
  externalId: string;
  stage: MatchStage;
  kickoffUtc: string; // ISO
  home: string; away: string; // canonical names
  homeGoals: number | null; awayGoals: number | null;
  status: ProviderFixture["status"];
  advanced: string | null; // canonical team that progresses, if known
};

/** Every knockout provider fixture as a persistable input (group fixtures dropped). */
export function deriveKnockoutMatches(fixtures: ProviderFixture[]): KnockoutMatchInput[] {
  const out: KnockoutMatchInput[] = [];
  for (const f of fixtures) {
    const stage = roundToStage(f.round);
    if (!stage) continue;
    out.push({
      externalId: f.externalId, stage, kickoffUtc: f.dateUtc,
      home: f.home, away: f.away, homeGoals: f.homeGoals, awayGoals: f.awayGoals,
      status: f.status, advanced: f.advanced ?? null,
    });
  }
  return out;
}

/** Whether the provider schedule has anything worth syncing now: a LIVE fixture, or a
 *  not-yet-finished fixture kicking off within `lookaheadMin`. Reads the real schedule
 *  (incl. the bracket) so the idle-skip can't go blind once group matches are all done. */
export function hasActiveWindow(fixtures: ProviderFixture[], now: Date, lookaheadMin: number): boolean {
  const horizon = now.getTime() + lookaheadMin * 60_000;
  return fixtures.some(
    (f) => f.status === "LIVE" || (f.status !== "FINISHED" && Date.parse(f.dateUtc) <= horizon),
  );
}

export type PersistedResult = {
  externalId: string | null;
  status: string;
  homeGoals: number | null;
  awayGoals: number | null;
};

/** True when the provider reports a result the DB hasn't captured yet: a persisted
 *  match (keyed by externalId) whose status or score differs from the provider
 *  fixture, or a LIVE/FINISHED fixture with no persisted row at all. Lets the
 *  idle-skip fire only when provider and DB already agree — so the sync that must
 *  record a just-finished match (the tail of a knockout cluster, next kickoff hours
 *  out) is never skipped, and once captured, idle ticks return to skipping. */
export function hasUnsettledResults(fixtures: ProviderFixture[], persisted: PersistedResult[]): boolean {
  const byId = new Map<string, PersistedResult>();
  for (const p of persisted) if (p.externalId != null) byId.set(p.externalId, p);
  return fixtures.some((f) => {
    const p = byId.get(f.externalId);
    if (!p) return f.status === "LIVE" || f.status === "FINISHED";
    return p.status !== f.status || p.homeGoals !== f.homeGoals || p.awayGoals !== f.awayGoals;
  });
}

/** Hybrid knockout qualifiers per tier.
 *
 *  AUTO (conservative — never marks a team that hasn't demonstrably advanced, so it
 *  cannot invent a phantom point):
 *    - any team with 2+ wins → R32 (single-leg group play: 2 wins clinches a
 *      knockout berth — the organizer's rule, and what put Mexico through first)
 *    - top-2 of every FULLY-PLAYED group → R32
 *    - any real team appearing in a bracket fixture → the tier it reached
 *    - the final's winner → CHAMPION (the leader of a LIVE final when `provisional`,
 *      so the War Room's "if it ended now" board is consistent — both teams already
 *      get FINALIST credit for reaching the final)
 *  OVERRIDE: the curated list is unioned on top, so organizer-announced early
 *  clinchers (and hand-picked best-thirds) match the official sheet before the auto
 *  layer can see them.
 *
 *  Qualifiers are made cumulative as a final step: reaching a tier implies reaching
 *  every earlier one (a finalist also scores R32/R16/QF/SF picks), mirroring how
 *  participants list a team at every tier up to where they expect it to go. */
export function deriveQualifiers(
  fixtures: ProviderFixture[],
  standings: ProviderStanding[],
  override: Partial<Record<Tier, string[]>> = {},
  provisional = false,
): Qualifiers {
  const out: Qualifiers = {};
  const add = (tier: Tier, team: string) => (out[tier] ??= new Set<string>()).add(team);
  // Real teams are exactly those on the group standings; bracket fixtures for
  // unplayed rounds carry placeholder competitors ("Round of 32 1") that won't match.
  const realTeams = new Set(standings.map((s) => s.team));

  // AUTO 0 — 2 wins clinches a knockout berth in single-leg group play (the
  // organizer's rule). Catches early clinchers (e.g. Mexico) before their group
  // finishes, so the override is only needed for cases ESPN can't show yet.
  for (const s of standings) if (s.won >= 2) add("R32", s.team);

  // AUTO 1 — top-2 of each fully-played group → R32.
  const byGroup = new Map<string, ProviderStanding[]>();
  for (const s of standings) {
    if (!s.group) continue;
    (byGroup.get(s.group) ?? byGroup.set(s.group, []).get(s.group)!).push(s);
  }
  for (const rows of byGroup.values()) {
    const size = rows.length;
    if (size < 2) continue;
    // A round-robin group is done once every team has played (size - 1) games.
    if (!rows.every((r) => r.played >= size - 1)) continue;
    for (const r of [...rows].sort((a, b) => a.rank - b.rank).slice(0, 2)) add("R32", r.team);
  }

  // AUTO 2 — bracket fixtures → the tier each real participating team reached; the
  //          final's winner → CHAMPION (its current leader too, in provisional mode).
  for (const f of fixtures) {
    const tier = roundToTier(f.round);
    if (!tier) continue;
    if (realTeams.has(f.home)) add(tier, f.home);
    if (realTeams.has(f.away)) add(tier, f.away);
    const finalDecided = f.status === "FINISHED" || (provisional && f.status === "LIVE");
    if (tier === "FINALIST" && finalDecided && f.homeGoals != null && f.awayGoals != null) {
      const winner = f.homeGoals > f.awayGoals ? f.home : f.awayGoals > f.homeGoals ? f.away : null;
      if (winner && realTeams.has(winner)) add("CHAMPION", winner);
    }
  }

  // OVERRIDE — union curated qualifiers on top (parity with the official sheet).
  for (const tier of TIERS) for (const team of override[tier] ?? []) add(tier, team);

  // CUMULATIVE — propagate each tier's teams down to the tier below. One descending
  // pass suffices: CHAMPION→FINALIST→…→R32, each step carrying forward what it gained.
  for (let i = TIERS.length - 1; i > 0; i--) {
    const teams = out[TIERS[i]];
    if (teams) for (const team of teams) add(TIERS[i - 1], team);
  }

  return out;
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
  knockoutMatches: KnockoutMatchInput[];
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
  /** Score in-progress (LIVE) matches as if they had ended at the current scoreline
   *  — the War Room provisional board. The persisting sync path leaves this off so
   *  only FINISHED results count. `plan.actuals` keeps the real statuses regardless,
   *  so persistence is unaffected. */
  provisional?: boolean;
  manualOverrides?: { kind: string; key: string; value: string }[];
}): SyncPlan {
  const { fixtures, standings, scorers, ourMatches, participants, fifa, provisional } = input;
  const ov = splitOverrides(input.manualOverrides ?? []);
  const actuals = reconcileActuals(fixtures, ourMatches);
  const bonusActual = deriveBonusActual(standings, scorers, fifa, ov.bonus);
  const qualifiers = deriveQualifiers(fixtures, standings, ov.qualifiers, provisional);
  const knockoutMatches = deriveKnockoutMatches(fixtures);

  const world: WorldState = {
    matches: actuals.map((a) => ({
      matchNo: a.matchNo,
      status: provisional && a.status === "LIVE" ? "FINISHED" : a.status,
      actualHome: a.homeGoals,
      actualAway: a.awayGoals,
    })),
    qualifiers,
    bonusActual,
  };
  const scored = scoreAll(normalizePicks(participants), world);

  return { actuals, standings, scorers, bonusActual, qualifiers, knockoutMatches, scored };
}

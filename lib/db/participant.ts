import { readFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { groupPoints } from "@/lib/scoring/group";
import { TIER_POINTS } from "@/lib/scoring/tiers";
import { BONUS_POINTS } from "@/lib/scoring/bonus";
import { prizesByRank, ENTRY_FEE } from "@/lib/prizes";
import { rankTitle, ifItEndedNow } from "@/lib/quirk";
import { flagForCode } from "@/lib/flags";
import type { Tier } from "@/lib/seed/schema";
import { TIERS } from "@/lib/seed/schema";

export type GroupResult = "exact" | "outcome" | "miss" | "pending";

export type GroupRow = {
  matchNo: number;
  kickoffUtc: string; // ISO; sort key for the ledger
  home: string;
  away: string;
  homeFlag: string | null;
  awayFlag: string | null;
  homeCode: string | null;
  awayCode: string | null;
  predHome: number;
  predAway: number;
  actualHome: number | null;
  actualAway: number | null;
  status: string;
  result: GroupResult;
  pts: number;
};

export type KnockoutState = "banked" | "busted" | "pending";

export type KnockoutPickView = { team: string; flag: string | null; code: string | null; state: KnockoutState };
export type KnockoutTier = { tier: Tier; label: string; pointsEach: number; picks: KnockoutPickView[] };

/** Status of one knockout pick:
 *   - BANKED  — the team is in this tier's qualifier set → points are awarded.
 *   - BUSTED  — the team is eliminated (`isEliminated`) → can't reach this tier.
 *   - PENDING — still in contention, or this tier hasn't been decided yet.
 *  Elimination is decided by the caller: 2 losses alone is NOT out (a 3rd-place
 *  finish can still grab a best-third berth), so it can't be the mirror of the
 *  2-wins-clinch rule. Knockout-round eliminations arrive once bracket fixtures
 *  resolve; until then a qualified team's higher-tier picks read as pending. */
export function knockoutPickState(
  teamId: number,
  tier: Tier,
  qualByTier: Map<string, Set<number>>,
  isEliminated: (teamId: number) => boolean,
): KnockoutState {
  if (qualByTier.get(tier)?.has(teamId)) return "banked";
  if (isEliminated(teamId)) return "busted";
  return "pending";
}

export type BonusKey = "TOP_SCORER" | "BEST_THIRD" | "HIGHEST_SCORING" | "WORST";
export type BonusEntry = {
  key: BonusKey;
  label: string;
  myPick: string | null;
  myPickFlag: string | null;
  actual: string | null;
  actualFlag: string | null;
  hit: boolean | null; // null = not yet decided
  decidedAt: string | null; // ISO when this bonus settled; ledger sort key
  provisional: boolean; // false only once the answer is FINAL; provisional/open answers stay attainable
  pts: number;
};

export type CardHeader = {
  rank: number;
  prevRank: number | null;
  total: number;
  groupPts: number;
  knockoutPts: number;
  bonusPts: number;
  title: string;
  prize: number;
  refund: boolean;
  /** Refund value (entry fee) when on the refund seat, else 0. */
  refundValue: number;
  ifItEndedNow: string;
  /** Points behind the 10th-place (last paid) seat; 0 if in the money. */
  distanceToCutoff: number;
  inTheMoney: boolean;
};

export type GroupSummary = {
  rows: GroupRow[];
  played: number;
  biggestHit: GroupRow | null;
  biggestMiss: GroupRow | null;
};

export type ParticipantCard = {
  slug: string;
  name: string;
  company: string | null;
  fieldSize: number;
  header: CardHeader;
  group: GroupSummary;
  knockout: KnockoutTier[];
  knockoutStarted: boolean;
  bonus: BonusEntry[];
  rivalsAvailable: { slug: string; name: string }[];
};

// ---------------------------------------------------------------------------
// Head-to-head comparison shapes. The redesigned player page renders rows in
// columns: [viewed player | ACTUAL | rival?]. These types align both cards by
// stable key (bonus key / fixture matchNo) so the page can map over one list.
// ---------------------------------------------------------------------------

/** One side's group-fixture cell (a player's scoreline + how it scored). */
export type GroupCell = {
  predHome: number;
  predAway: number;
  result: GroupResult;
  pts: number;
};

/** One aligned fixture row: the fixture identity, the shared actual result,
 *  the viewed player's cell, and the rival's cell when comparing. */
export type CompareMatchRow = {
  matchNo: number;
  home: string;
  away: string;
  homeFlag: string | null;
  awayFlag: string | null;
  actualHome: number | null;
  actualAway: number | null;
  /** "pending" when the fixture has not finished. */
  status: GroupResult;
  mine: GroupCell;
  rival: GroupCell | null;
};

/** One side's bonus cell (pick + whether it landed + pts). */
export type BonusCell = {
  pick: string | null;
  pickFlag: string | null;
  hit: boolean | null;
  pts: number;
};

/** One aligned bonus row: label/worth, shared actual answer, then per side. */
export type CompareBonusRow = {
  key: BonusKey;
  label: string;
  worth: number;
  actual: string | null;
  actualFlag: string | null;
  mine: BonusCell;
  rival: BonusCell | null;
};

/** One aligned knockout tier: the tier's worth plus each side's picks (with state). */
export type ComparePlayoffTier = {
  tier: Tier;
  label: string;
  pointsEach: number;
  mine: KnockoutPickView[];
  rival: KnockoutPickView[] | null;
};

export type Comparison = {
  /** True when a valid rival is being compared (drives 2- vs 3-column layout). */
  hasRival: boolean;
  bonuses: CompareBonusRow[];
  matches: CompareMatchRow[];
  playoffs: ComparePlayoffTier[];
};

/**
 * Align a viewed player's card with an optional rival card into column-ready
 * rows. The "actual" columns are identical across players (same real results),
 * so they are read once from the viewed card. Both cards come from
 * {@link getParticipantCard}; this helper is pure and does no I/O.
 */
export function buildComparison(
  mine: ParticipantCard,
  rival: ParticipantCard | null,
): Comparison {
  const rivalBonusByKey = rival ? new Map(rival.bonus.map((b) => [b.key, b])) : null;
  const bonuses: CompareBonusRow[] = mine.bonus.map((b) => {
    const r = rivalBonusByKey?.get(b.key) ?? null;
    return {
      key: b.key,
      label: b.label,
      worth: BONUS_POINTS,
      actual: b.actual,
      actualFlag: b.actualFlag,
      mine: { pick: b.myPick, pickFlag: b.myPickFlag, hit: b.hit, pts: b.pts },
      rival: r
        ? { pick: r.myPick, pickFlag: r.myPickFlag, hit: r.hit, pts: r.pts }
        : null,
    };
  });

  const rivalRowByMatch = rival ? new Map(rival.group.rows.map((g) => [g.matchNo, g])) : null;
  const matches: CompareMatchRow[] = mine.group.rows.map((g) => {
    const r = rivalRowByMatch?.get(g.matchNo) ?? null;
    return {
      matchNo: g.matchNo,
      home: g.home,
      away: g.away,
      homeFlag: g.homeFlag,
      awayFlag: g.awayFlag,
      actualHome: g.actualHome,
      actualAway: g.actualAway,
      status: g.result,
      mine: { predHome: g.predHome, predAway: g.predAway, result: g.result, pts: g.pts },
      rival: r
        ? { predHome: r.predHome, predAway: r.predAway, result: r.result, pts: r.pts }
        : null,
    };
  });

  const rivalKoByTier = rival ? new Map(rival.knockout.map((k) => [k.tier, k])) : null;
  const playoffs: ComparePlayoffTier[] = mine.knockout
    .map((k) => ({
      tier: k.tier,
      label: k.label,
      pointsEach: k.pointsEach,
      mine: k.picks,
      rival: rivalKoByTier?.get(k.tier)?.picks ?? null,
    }))
    .filter((t) => t.mine.length > 0 || (t.rival?.length ?? 0) > 0);

  return { hasRival: rival != null, bonuses, matches, playoffs };
}

const TIER_LABEL: Record<Tier, string> = {
  R32: "Round of 32",
  R16: "Round of 16",
  QF: "Quarter-finals",
  SF: "Semi-finals",
  FINALIST: "Finalists",
  CHAMPION: "Champion",
};

const BONUS_LABEL: Record<BonusKey, string> = {
  TOP_SCORER: "Top Scorer",
  BEST_THIRD: "Best 3rd Place",
  HIGHEST_SCORING: "Highest-Scoring Team",
  WORST: "Worst Team",
};

type BonusActuals = {
  topScorer: string | null;
  bestThird: string | null;
  highestScoringTeam: string | null;
  worstTeam: string | null;
  decidedAt: Record<BonusKey, string | null>;
  provisional: Record<BonusKey, boolean>;
};

/**
 * Resolve the settled bonus actuals. The live-sync path populates the BonusActual
 * table (key → notes = team/player name); the seed-snapshot path leaves it empty
 * and scores from a reference JSON instead. Prefer the table, fall back to the
 * snapshot file so the card stays consistent with whatever produced the scores.
 */
async function resolveBonusActuals(): Promise<BonusActuals> {
  const rows = await prisma.bonusActual.findMany();
  if (rows.length > 0) {
    const byKey = new Map(rows.map((r) => [r.key, r.notes ?? null]));
    const decidedByKey = new Map(rows.map((r) => [r.key, r.decidedAt ? r.decidedAt.toISOString() : null]));
    // A bonus stays attainable until its answer is FINAL (provisional === false). A key
    // with no row hasn't been answered at all, so it's still open (default true).
    const provByKey = new Map(rows.map((r) => [r.key, r.provisional]));
    const prov = (key: BonusKey) => provByKey.get(key) ?? true;
    return {
      topScorer: byKey.get("TOP_SCORER") ?? null,
      bestThird: byKey.get("BEST_THIRD") ?? null,
      highestScoringTeam: byKey.get("HIGHEST_SCORING") ?? null,
      worstTeam: byKey.get("WORST") ?? null,
      decidedAt: {
        TOP_SCORER: decidedByKey.get("TOP_SCORER") ?? null,
        BEST_THIRD: decidedByKey.get("BEST_THIRD") ?? null,
        HIGHEST_SCORING: decidedByKey.get("HIGHEST_SCORING") ?? null,
        WORST: decidedByKey.get("WORST") ?? null,
      },
      provisional: {
        TOP_SCORER: prov("TOP_SCORER"),
        BEST_THIRD: prov("BEST_THIRD"),
        HIGHEST_SCORING: prov("HIGHEST_SCORING"),
        WORST: prov("WORST"),
      },
    };
  }
  try {
    const file = path.join(process.cwd(), "prisma/seed/reference/bonus_actuals_snapshot.json");
    const snap = JSON.parse(readFileSync(file, "utf8")) as Partial<BonusActuals>;
    return {
      topScorer: snap.topScorer ?? null,
      bestThird: snap.bestThird ?? null,
      highestScoringTeam: snap.highestScoringTeam ?? null,
      worstTeam: snap.worstTeam ?? null,
      decidedAt: { TOP_SCORER: null, BEST_THIRD: null, HIGHEST_SCORING: null, WORST: null },
      provisional: {
        TOP_SCORER: snap.topScorer == null,
        BEST_THIRD: snap.bestThird == null,
        HIGHEST_SCORING: snap.highestScoringTeam == null,
        WORST: snap.worstTeam == null,
      },
    };
  } catch {
    return { topScorer: null, bestThird: null, highestScoringTeam: null, worstTeam: null, decidedAt: { TOP_SCORER: null, BEST_THIRD: null, HIGHEST_SCORING: null, WORST: null }, provisional: { TOP_SCORER: true, BEST_THIRD: true, HIGHEST_SCORING: true, WORST: true } };
  }
}

function classifyGroup(
  pred: { home: number; away: number },
  actual: { home: number; away: number } | null,
): { result: GroupResult; pts: number } {
  if (!actual) return { result: "pending", pts: 0 };
  const pts = groupPoints(pred, actual);
  if (pts === 3) return { result: "exact", pts };
  if (pts === 1) return { result: "outcome", pts };
  return { result: "miss", pts };
}

/** One player's full "My Results vs Actual" card, or null if the slug is unknown. */
export async function getParticipantCard(slug: string): Promise<ParticipantCard | null> {
  const participant = await prisma.participant.findUnique({
    where: { slug },
    include: {
      company: true,
      score: true,
      bonusPred: true,
      knockoutPreds: true,
      groupPreds: { include: { match: true } },
    },
  });
  if (!participant || !participant.score) return null;

  const [teams, qualifiers, allScores, roster, bonusActual, standings] = await Promise.all([
    prisma.team.findMany(),
    prisma.stageQualifier.findMany(),
    prisma.participantScore.findMany({ select: { rank: true, total: true } }),
    prisma.participant.findMany({
      where: { score: { isNot: null } },
      select: { slug: true, displayName: true },
      orderBy: { displayName: "asc" },
    }),
    resolveBonusActuals(),
    prisma.groupStanding.findMany({ select: { teamId: true, group: true, played: true, groupRank: true } }),
  ]);

  const team = new Map(teams.map((t) => [t.id, t]));
  const teamByName = new Map(teams.map((t) => [t.name, t]));
  const score = participant.score;
  const fieldSize = allScores.length;

  // ---- header (prize via pooled tie-split over the whole field) ----
  const prizes = prizesByRank(allScores.map((s) => ({ rank: s.rank })));
  const prize = prizes.get(score.rank) ?? 0;
  const inTheMoney = score.rank <= 10;
  const cutoffTotal = allScores.find((s) => s.rank === 10)?.total ?? null;
  const distanceToCutoff =
    inTheMoney || cutoffTotal == null ? 0 : Math.max(0, cutoffTotal - score.total);

  const header: CardHeader = {
    rank: score.rank,
    prevRank: score.prevRank,
    total: score.total,
    groupPts: score.groupPts,
    knockoutPts: score.knockoutPts,
    bonusPts: score.bonusPts,
    title: rankTitle(score.rank, fieldSize),
    prize,
    refund: prize === 0 && score.rank === 10,
    refundValue: score.rank === 10 ? ENTRY_FEE : 0,
    ifItEndedNow: ifItEndedNow(prize),
    distanceToCutoff,
    inTheMoney,
  };

  // ---- group grid ----
  const groupRows: GroupRow[] = participant.groupPreds
    .filter((g) => g.match.matchNo != null)
    .sort((a, b) => (a.match.matchNo ?? 0) - (b.match.matchNo ?? 0))
    .map((g) => {
      const home = team.get(g.match.homeTeamId);
      const away = team.get(g.match.awayTeamId);
      const actual =
        g.match.status === "FINISHED" && g.match.homeGoals != null && g.match.awayGoals != null
          ? { home: g.match.homeGoals, away: g.match.awayGoals }
          : null;
      const { result, pts } = classifyGroup({ home: g.predHome, away: g.predAway }, actual);
      return {
        matchNo: g.match.matchNo!,
        kickoffUtc: g.match.kickoffUtc.toISOString(),
        home: home?.name ?? "TBD",
        away: away?.name ?? "TBD",
        homeFlag: flagForCode(home?.code),
        awayFlag: flagForCode(away?.code),
        homeCode: home?.code ?? null,
        awayCode: away?.code ?? null,
        predHome: g.predHome,
        predAway: g.predAway,
        actualHome: actual?.home ?? null,
        actualAway: actual?.away ?? null,
        status: g.match.status,
        result,
        pts,
      };
    });

  const played = groupRows.filter((r) => r.result !== "pending").length;
  const scoredRows = groupRows.filter((r) => r.result !== "pending");
  const biggestHit = scoredRows.filter((r) => r.pts > 0).sort((a, b) => b.pts - a.pts)[0] ?? null;
  const biggestMiss = scoredRows.find((r) => r.result === "miss") ?? null;

  const group: GroupSummary = { rows: groupRows, played, biggestHit, biggestMiss };

  // ---- knockout (grouped by tier; per-pick state via knockoutPickState) ----
  const knockoutStarted = qualifiers.length > 0;
  const qualByTier = new Map<string, Set<number>>();
  for (const q of qualifiers) {
    if (!qualByTier.has(q.tier)) qualByTier.set(q.tier, new Set());
    qualByTier.get(q.tier)!.add(q.teamId);
  }

  // A group is "complete" once every team in it has played all its group games
  // (size − 1). Only then can a non-qualifier from that group be ruled out.
  const standingByTeam = new Map(standings.map((s) => [s.teamId, s]));
  // Expected teams per group from the roster, so a partially-synced group (fewer
  // standing rows than teams) can't be mistaken for complete.
  const expectedByGroup = new Map<string, number>();
  for (const t of teams) if (t.group) expectedByGroup.set(t.group, (expectedByGroup.get(t.group) ?? 0) + 1);
  const playedByGroup = new Map<string, number[]>();
  for (const s of standings) {
    if (!s.group) continue;
    if (!playedByGroup.has(s.group)) playedByGroup.set(s.group, []);
    playedByGroup.get(s.group)!.push(s.played);
  }
  const completeGroups = new Set<string>();
  for (const [g, played] of playedByGroup) {
    const size = expectedByGroup.get(g) ?? played.length;
    if (played.length >= size && size > 0 && played.every((p) => p >= size - 1)) completeGroups.add(g);
  }
  // A team is eliminated from the R32 when its group has finished and either it
  // came below 3rd (4th can never be a best-third) or all 32 R32 berths are filled
  // (so the best-third race that a 3rd-placer was waiting on is settled). Teams that
  // already reached the R32 are never group-stage eliminated.
  const r32 = qualByTier.get("R32");
  const r32Count = r32?.size ?? 0;
  const isEliminated = (teamId: number): boolean => {
    if (r32?.has(teamId)) return false;
    const s = standingByTeam.get(teamId);
    if (!s || !completeGroups.has(s.group)) return false;
    return s.groupRank > 3 || r32Count >= 32;
  };

  const picksByTier = new Map<string, number[]>();
  for (const k of participant.knockoutPreds) {
    if (!picksByTier.has(k.tier)) picksByTier.set(k.tier, []);
    picksByTier.get(k.tier)!.push(k.teamId);
  }
  const knockout: KnockoutTier[] = TIERS.map((tier) => {
    const teamIds = picksByTier.get(tier) ?? [];
    const picks: KnockoutPickView[] = teamIds
      .map((id) => team.get(id))
      .filter((t): t is NonNullable<typeof t> => t != null)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((t) => ({
        team: t.name,
        flag: flagForCode(t.code),
        code: t.code,
        state: knockoutPickState(t.id, tier, qualByTier, isEliminated),
      }));
    return { tier, label: TIER_LABEL[tier], pointsEach: TIER_POINTS[tier], picks };
  });

  // ---- bonus board ----
  const bp = participant.bonusPred;
  const bonusName = (teamId: number | null | undefined, name: string | null | undefined) =>
    teamId != null ? (team.get(teamId)?.name ?? null) : (name ?? null);
  const flagForTeamName = (name: string | null) => (name ? flagForCode(teamByName.get(name)?.code) : null);

  const bonusDefs: { key: BonusKey; myPick: string | null; actual: string | null }[] = [
    { key: "TOP_SCORER", myPick: bp?.topScorerName ?? null, actual: bonusActual.topScorer },
    { key: "BEST_THIRD", myPick: bonusName(bp?.bestThirdTeamId, null), actual: bonusActual.bestThird },
    {
      key: "HIGHEST_SCORING",
      myPick: bonusName(bp?.bestScoringTeamId, null),
      actual: bonusActual.highestScoringTeam,
    },
    { key: "WORST", myPick: bonusName(bp?.worstTeamId, null), actual: bonusActual.worstTeam },
  ];

  const bonus: BonusEntry[] = bonusDefs.map((d) => {
    const decided = d.actual != null;
    const hit = decided ? d.myPick != null && d.myPick === d.actual : null;
    const isTeam = d.key !== "TOP_SCORER";
    return {
      key: d.key,
      label: BONUS_LABEL[d.key],
      myPick: d.myPick,
      myPickFlag: isTeam ? flagForTeamName(d.myPick) : null,
      actual: d.actual,
      actualFlag: isTeam ? flagForTeamName(d.actual) : null,
      hit,
      decidedAt: bonusActual.decidedAt[d.key],
      provisional: bonusActual.provisional[d.key],
      pts: hit ? BONUS_POINTS : 0,
    };
  });

  const rivalsAvailable = roster
    .filter((r) => r.slug !== slug)
    .map((r) => ({ slug: r.slug, name: r.displayName }));

  return {
    slug: participant.slug,
    name: participant.displayName,
    company: participant.company?.name ?? null,
    fieldSize,
    header,
    group,
    knockout,
    knockoutStarted,
    bonus,
    rivalsAvailable,
  };
}

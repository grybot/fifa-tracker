import type { Prisma, PrismaClient } from "@prisma/client";
import type { ParticipantInput } from "@/lib/scoring/engine";
import type { OurMatch, SyncPlan } from "./run";

type Tx = Prisma.TransactionClient;

/** Everything the pure sync core needs, loaded once from the DB. */
export type LoadedState = {
  ourMatches: OurMatch[];
  participants: ParticipantInput[];
  fifa: Map<string, number>;
  /** participant slug -> id, for persisting scores. */
  participantIdBySlug: Map<string, number>;
  /** canonical team name -> id, for upserting standings / bonus actuals. */
  teamIdByName: Map<string, number>;
  manualOverrides: { kind: string; key: string; value: string }[];
};

const mapStatus = (s: string): "SCHEDULED" | "LIVE" | "FINISHED" =>
  s === "LIVE" ? "LIVE" : s === "FINISHED" ? "FINISHED" : "SCHEDULED";

/** Load predictions + reference data needed to recompute and persist. Mirrors
 *  scripts/score-snapshot.ts but returns the data instead of scoring inline. */
export async function loadState(prisma: PrismaClient): Promise<LoadedState> {
  const [participants, matches, gp, kp, bp, teams, overrides] = await Promise.all([
    prisma.participant.findMany(),
    prisma.match.findMany(),
    prisma.groupPrediction.findMany(),
    prisma.knockoutPrediction.findMany(),
    prisma.bonusPrediction.findMany(),
    prisma.team.findMany(),
    prisma.manualOverride.findMany(),
  ]);

  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const teamIdByName = new Map(teams.map((t) => [t.name, t.id]));
  const fifa = new Map(teams.map((t) => [t.name, t.fifaRating ?? 0]));
  const matchNoById = new Map(matches.map((m) => [m.id, m.matchNo]));
  const pSlug = new Map(participants.map((p) => [p.id, p.slug]));

  const groupBySlug = new Map<string, ParticipantInput["group"]>();
  for (const g of gp) {
    const slug = pSlug.get(g.participantId)!;
    const matchNo = matchNoById.get(g.matchId);
    if (matchNo == null) continue;
    (groupBySlug.get(slug) ?? groupBySlug.set(slug, []).get(slug)!).push({
      matchNo,
      predHome: g.predHome,
      predAway: g.predAway,
    });
  }
  const koBySlug = new Map<string, ParticipantInput["knockout"]>();
  for (const k of kp) {
    const slug = pSlug.get(k.participantId)!;
    (koBySlug.get(slug) ?? koBySlug.set(slug, []).get(slug)!).push({
      tier: k.tier,
      team: teamName.get(k.teamId)!,
    });
  }
  const bonusBySlug = new Map(
    bp.map((b) => [
      pSlug.get(b.participantId)!,
      {
        bestScoringTeam: b.bestScoringTeamId ? teamName.get(b.bestScoringTeamId)! : null,
        worstTeam: b.worstTeamId ? teamName.get(b.worstTeamId)! : null,
        bestThird: b.bestThirdTeamId ? teamName.get(b.bestThirdTeamId)! : null,
        topScorer: b.topScorerName ?? null,
      },
    ]),
  );

  const participantInputs: ParticipantInput[] = participants.map((p) => ({
    slug: p.slug,
    group: groupBySlug.get(p.slug) ?? [],
    knockout: koBySlug.get(p.slug) ?? [],
    bonus:
      bonusBySlug.get(p.slug) ?? {
        bestScoringTeam: null,
        worstTeam: null,
        bestThird: null,
        topScorer: null,
      },
  }));

  const ourMatches: OurMatch[] = matches
    .filter((m) => m.matchNo != null)
    .map((m) => ({
      matchNo: m.matchNo!,
      home: teamName.get(m.homeTeamId)!,
      away: teamName.get(m.awayTeamId)!,
    }));

  return {
    ourMatches,
    participants: participantInputs,
    fifa,
    participantIdBySlug: new Map(participants.map((p) => [p.slug, p.id])),
    teamIdByName,
    manualOverrides: overrides.map((o) => ({ kind: o.kind, key: o.key, value: o.value })),
  };
}

/** Persist a computed plan inside a single transaction: match actuals, standings,
 *  scorers, bonus actuals, qualifiers, then participant scores + a rank snapshot.
 *  `prevRankBySlug` carries each participant's rank from the prior successful run. */
export async function persistSyncPlan(
  tx: Tx,
  plan: SyncPlan,
  loaded: LoadedState,
  opts: { runId: number; ranAt: Date; prevRankBySlug: Map<string, number> },
): Promise<void> {
  const { teamIdByName, participantIdBySlug } = loaded;

  // 1. Match actuals (only ones we recognized). Match status drives engine scoring.
  for (const a of plan.actuals) {
    await tx.match.update({
      where: { matchNo: a.matchNo },
      data: {
        externalId: a.externalId,
        homeGoals: a.homeGoals,
        awayGoals: a.awayGoals,
        status: mapStatus(a.status),
      },
    });
  }

  // 1b. Knockout bracket matches (matchNo stays null so they never enter ourMatches /
  //     reconcileActuals / group scoring). Keyed by externalId. Skips placeholder
  //     fixtures whose competitors don't resolve to real teams.
  for (const km of plan.knockoutMatches) {
    const homeTeamId = teamIdByName.get(km.home);
    const awayTeamId = teamIdByName.get(km.away);
    if (homeTeamId == null || awayTeamId == null) continue;
    const winnerTeamId =
      km.homeGoals != null && km.awayGoals != null
        ? km.homeGoals > km.awayGoals
          ? homeTeamId
          : km.awayGoals > km.homeGoals
            ? awayTeamId
            : null
        : null;
    const advancedTeamId = km.advanced ? (teamIdByName.get(km.advanced) ?? null) : null;
    const data = {
      stage: km.stage,
      kickoffUtc: new Date(km.kickoffUtc),
      homeTeamId,
      awayTeamId,
      homeGoals: km.homeGoals,
      awayGoals: km.awayGoals,
      status: mapStatus(km.status),
      winnerTeamId,
      advancedTeamId,
    };
    await tx.match.upsert({
      where: { externalId: km.externalId },
      update: data,
      create: { externalId: km.externalId, matchNo: null, ...data },
    });
  }

  // 2. Group standings (by teamId).
  for (const s of plan.standings) {
    const teamId = teamIdByName.get(s.team);
    if (teamId == null) continue;
    await tx.groupStanding.upsert({
      where: { teamId },
      update: {
        group: s.group,
        played: s.played,
        won: s.won,
        draw: s.draw,
        lost: s.lost,
        gf: s.gf,
        ga: s.ga,
        gd: s.gd,
        points: s.points,
        groupRank: s.rank,
      },
      create: {
        teamId,
        group: s.group,
        played: s.played,
        won: s.won,
        draw: s.draw,
        lost: s.lost,
        gf: s.gf,
        ga: s.ga,
        gd: s.gd,
        points: s.points,
        groupRank: s.rank,
      },
    });
  }

  // 3. Top scorers. Provider scorer names have no stable id, so hash name->playerId
  //    deterministically (negative space avoids colliding with seeded ids).
  for (const sc of plan.scorers) {
    const playerId = scorerId(sc.name);
    await tx.topScorer.upsert({
      where: { playerId },
      update: { name: sc.name, goals: sc.goals },
      create: { playerId, name: sc.name, goals: sc.goals },
    });
  }

  // 4. Bonus actuals (team-keyed where applicable; top scorer is name-only).
  const bonus = plan.bonusActual;
  await upsertBonus(tx, "HIGHEST_SCORING", bonus.highestScoringTeam, teamIdByName, opts.ranAt);
  await upsertBonus(tx, "WORST", bonus.worstTeam, teamIdByName, opts.ranAt);
  await upsertBonus(tx, "BEST_THIRD", bonus.bestThird, teamIdByName, opts.ranAt);
  await tx.bonusActual.upsert({
    where: { key: "TOP_SCORER" },
    update: {
      teamId: null,
      playerId: bonus.topScorer ? scorerId(bonus.topScorer) : null,
      notes: bonus.topScorer,
      decidedAt: bonus.topScorer ? opts.ranAt : null,
    },
    create: {
      key: "TOP_SCORER",
      playerId: bonus.topScorer ? scorerId(bonus.topScorer) : null,
      notes: bonus.topScorer,
      decidedAt: bonus.topScorer ? opts.ranAt : null,
    },
  });

  // 5. Knockout qualifiers (empty until knockouts resolve). Replace wholesale.
  await tx.stageQualifier.deleteMany({});
  for (const [tier, teams] of Object.entries(plan.qualifiers)) {
    for (const team of teams ?? []) {
      const teamId = teamIdByName.get(team);
      if (teamId == null) continue;
      await tx.stageQualifier.create({
        data: { tier: tier as never, teamId, source: "sync" },
      });
    }
  }

  // 6. Participant scores + rank snapshot.
  for (const s of plan.scored) {
    const participantId = participantIdBySlug.get(s.slug)!;
    const prevRank = opts.prevRankBySlug.get(s.slug) ?? null;
    await tx.participantScore.upsert({
      where: { participantId },
      update: {
        groupPts: s.groupPts,
        knockoutPts: s.knockoutPts,
        bonusPts: s.bonusPts,
        total: s.total,
        projectedTotal: s.total,
        rank: s.rank,
        prevRank,
      },
      create: {
        participantId,
        groupPts: s.groupPts,
        knockoutPts: s.knockoutPts,
        bonusPts: s.bonusPts,
        total: s.total,
        projectedTotal: s.total,
        rank: s.rank,
        prevRank,
      },
    });
    await tx.rankSnapshot.upsert({
      where: { participantId_syncRunId: { participantId, syncRunId: opts.runId } },
      update: {},
      create: {
        participantId,
        syncRunId: opts.runId,
        rank: s.rank,
        total: s.total,
        groupPts: s.groupPts,
        knockoutPts: s.knockoutPts,
        bonusPts: s.bonusPts,
        capturedAt: opts.ranAt,
      },
    });
  }
}

async function upsertBonus(
  tx: Tx,
  key: string,
  team: string | null,
  teamIdByName: Map<string, number>,
  decidedAt: Date,
): Promise<void> {
  const teamId = team ? (teamIdByName.get(team) ?? null) : null;
  await tx.bonusActual.upsert({
    where: { key },
    update: { teamId, playerId: null, notes: team, decidedAt: team ? decidedAt : null },
    create: { key, teamId, notes: team, decidedAt: team ? decidedAt : null },
  });
}

/** Deterministic, collision-resistant id from a scorer name. Seeded players use
 *  positive ids from the seed; provider-derived scorers use a negative hash so the
 *  two id spaces never overlap. */
export function scorerId(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) | 0;
  }
  return -Math.abs(h) - 1;
}

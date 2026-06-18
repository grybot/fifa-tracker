import { PrismaClient } from "@prisma/client";
import { scoreAll, type ParticipantInput, type WorldState } from "@/lib/scoring/engine";
import { readFileSync } from "node:fs";

const prisma = new PrismaClient();

async function main() {
  const snapshot = JSON.parse(readFileSync("prisma/seed/reference/bonus_actuals_snapshot.json", "utf8"));
  const [participants, matches, gp, kp, bp, teams] = await Promise.all([
    prisma.participant.findMany(),
    prisma.match.findMany(),
    prisma.groupPrediction.findMany(),
    prisma.knockoutPrediction.findMany(),
    prisma.bonusPrediction.findMany(),
    prisma.team.findMany(),
  ]);
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const matchNoById = new Map(matches.map((m) => [m.id, m.matchNo!]));
  const pSlug = new Map(participants.map((p) => [p.id, p.slug]));

  const groupBySlug = new Map<string, any[]>();
  for (const g of gp) (groupBySlug.get(pSlug.get(g.participantId)!) ?? groupBySlug.set(pSlug.get(g.participantId)!, []).get(pSlug.get(g.participantId)!)!).push({ matchNo: matchNoById.get(g.matchId)!, predHome: g.predHome, predAway: g.predAway });
  const koBySlug = new Map<string, any[]>();
  for (const k of kp) (koBySlug.get(pSlug.get(k.participantId)!) ?? koBySlug.set(pSlug.get(k.participantId)!, []).get(pSlug.get(k.participantId)!)!).push({ tier: k.tier, team: teamName.get(k.teamId)! });
  const bonusBySlug = new Map(bp.map((b) => [pSlug.get(b.participantId)!, {
    bestScoringTeam: b.bestScoringTeamId ? teamName.get(b.bestScoringTeamId)! : null,
    worstTeam: b.worstTeamId ? teamName.get(b.worstTeamId)! : null,
    bestThird: b.bestThirdTeamId ? teamName.get(b.bestThirdTeamId)! : null,
    topScorer: b.topScorerName ?? null,
  }]));

  const inputs: ParticipantInput[] = participants.map((p) => ({
    slug: p.slug,
    group: groupBySlug.get(p.slug) ?? [],
    knockout: koBySlug.get(p.slug) ?? [],
    bonus: bonusBySlug.get(p.slug) ?? { bestScoringTeam: null, worstTeam: null, bestThird: null, topScorer: null },
  }));
  const world: WorldState = {
    matches: matches.map((m) => ({ matchNo: m.matchNo!, status: m.status, actualHome: m.homeGoals, actualAway: m.awayGoals })),
    qualifiers: {},
    bonusActual: snapshot,
  };

  const scored = scoreAll(inputs, world);
  const pid = new Map(participants.map((p) => [p.slug, p.id]));
  const run = await prisma.syncRun.create({ data: { ranAt: new Date(), provider: "seed-snapshot", status: "success", engineVersion: "p3" } });

  for (const s of scored) {
    const participantId = pid.get(s.slug)!;
    await prisma.participantScore.upsert({
      where: { participantId },
      update: { groupPts: s.groupPts, knockoutPts: s.knockoutPts, bonusPts: s.bonusPts, total: s.total, projectedTotal: s.total, rank: s.rank },
      create: { participantId, groupPts: s.groupPts, knockoutPts: s.knockoutPts, bonusPts: s.bonusPts, total: s.total, projectedTotal: s.total, rank: s.rank },
    });
    await prisma.rankSnapshot.upsert({
      where: { participantId_syncRunId: { participantId, syncRunId: run.id } },
      update: {},
      create: { participantId, syncRunId: run.id, rank: s.rank, total: s.total, groupPts: s.groupPts, knockoutPts: s.knockoutPts, bonusPts: s.bonusPts, capturedAt: run.ranAt },
    });
  }
  console.log(`scored & persisted ${scored.length} participants (rank 1 total = ${scored.find((s) => s.rank === 1)!.total})`);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });

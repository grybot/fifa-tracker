import { PrismaClient } from "@prisma/client";
import { loadSeed } from "../lib/seed/load";

const prisma = new PrismaClient();

async function main() {
  const seed = loadSeed();

  // Teams (idempotent upsert by unique name)
  for (const t of seed.teams) {
    await prisma.team.upsert({
      where: { name: t.name },
      update: { code: t.code, group: t.group, fifaRating: t.fifaRating, aliases: t.aliases },
      create: { name: t.name, code: t.code, group: t.group, fifaRating: t.fifaRating, aliases: t.aliases },
    });
  }
  const teamId = new Map((await prisma.team.findMany()).map((t) => [t.name, t.id]));

  // Companies (unique names from participants)
  const companies = [...new Set(seed.participants.map((p) => p.company).filter(Boolean) as string[])];
  for (const name of companies) {
    await prisma.company.upsert({ where: { name }, update: {}, create: { name } });
  }
  const companyId = new Map((await prisma.company.findMany()).map((c) => [c.name, c.id]));

  // Matches (idempotent by unique matchNo)
  for (const m of seed.matches) {
    await prisma.match.upsert({
      where: { matchNo: m.matchNo },
      update: {
        kickoffUtc: new Date(m.kickoffUtc), homeTeamId: teamId.get(m.home)!, awayTeamId: teamId.get(m.away)!,
        homeGoals: m.actualHome, awayGoals: m.actualAway, status: m.status as any,
      },
      create: {
        matchNo: m.matchNo, stage: "GROUP", kickoffUtc: new Date(m.kickoffUtc),
        homeTeamId: teamId.get(m.home)!, awayTeamId: teamId.get(m.away)!,
        homeGoals: m.actualHome, awayGoals: m.actualAway, status: m.status as any,
      },
    });
  }
  const matchId = new Map((await prisma.match.findMany()).map((m) => [m.matchNo!, m.id]));

  // Participants (idempotent by unique slug) — predictions are immutable, so create-or-update identity only
  for (const p of seed.participants) {
    await prisma.participant.upsert({
      where: { slug: p.slug },
      update: { name: p.name, displayName: p.displayName, companyId: p.company ? companyId.get(p.company) : null, pdfRank: p.pdfRank ?? null, pdfTotal: p.pdfTotal ?? null, seedStatus: p.seedStatus },
      create: { name: p.name, displayName: p.displayName, slug: p.slug, companyId: p.company ? companyId.get(p.company) : null, pdfRank: p.pdfRank ?? null, pdfTotal: p.pdfTotal ?? null, seedStatus: p.seedStatus },
    });
  }
  const pid = new Map((await prisma.participant.findMany()).map((p) => [p.slug, p.id]));

  // Group predictions (composite PK [participantId, matchId])
  for (const g of seed.groupPreds) {
    const participantId = pid.get(g.slug)!, mId = matchId.get(g.matchNo)!;
    await prisma.groupPrediction.upsert({
      where: { participantId_matchId: { participantId, matchId: mId } },
      update: { predHome: g.predHome, predAway: g.predAway, pdfPts: g.pdfPts ?? null },
      create: { participantId, matchId: mId, predHome: g.predHome, predAway: g.predAway, pdfPts: g.pdfPts ?? null },
    });
  }

  // Knockout predictions (composite PK [participantId, tier, teamId])
  for (const k of seed.knockoutPreds) {
    const participantId = pid.get(k.slug)!, tId = teamId.get(k.team)!;
    await prisma.knockoutPrediction.upsert({
      where: { participantId_tier_teamId: { participantId, tier: k.tier as any, teamId: tId } },
      update: {}, create: { participantId, tier: k.tier as any, teamId: tId },
    });
  }

  // Bonus predictions (PK participantId)
  for (const b of seed.bonusPreds) {
    const participantId = pid.get(b.slug)!;
    await prisma.bonusPrediction.upsert({
      where: { participantId },
      update: { topScorerName: b.topScorer, bestThirdTeamId: b.bestThird ? teamId.get(b.bestThird) : null, bestScoringTeamId: b.bestScoringTeam ? teamId.get(b.bestScoringTeam) : null, worstTeamId: b.worstTeam ? teamId.get(b.worstTeam) : null },
      create: { participantId, topScorerName: b.topScorer, bestThirdTeamId: b.bestThird ? teamId.get(b.bestThird) : null, bestScoringTeamId: b.bestScoringTeam ? teamId.get(b.bestScoringTeam) : null, worstTeamId: b.worstTeam ? teamId.get(b.worstTeam) : null },
    });
  }

  console.log(`seeded: ${seed.teams.length} teams, ${seed.matches.length} matches, ${seed.participants.length} participants`);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });

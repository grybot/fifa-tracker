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

  // Group predictions — bulk insert. Predictions are immutable, so skipDuplicates
  // keeps this idempotent while being fast/robust over a remote DB connection.
  await prisma.groupPrediction.createMany({
    data: seed.groupPreds.map((g) => ({
      participantId: pid.get(g.slug)!, matchId: matchId.get(g.matchNo)!,
      predHome: g.predHome, predAway: g.predAway, pdfPts: g.pdfPts ?? null,
    })),
    skipDuplicates: true,
  });

  // Knockout predictions — bulk insert (immutable; skipDuplicates keeps it idempotent).
  await prisma.knockoutPrediction.createMany({
    data: seed.knockoutPreds.map((k) => ({
      participantId: pid.get(k.slug)!, tier: k.tier as any, teamId: teamId.get(k.team)!,
    })),
    skipDuplicates: true,
  });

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

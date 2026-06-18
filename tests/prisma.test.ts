import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";

async function clean() {
  await prisma.groupPrediction.deleteMany();
  await prisma.knockoutPrediction.deleteMany();
  await prisma.bonusPrediction.deleteMany();
  await prisma.participantScore.deleteMany();
  await prisma.match.deleteMany();
  await prisma.participant.deleteMany();
  await prisma.company.deleteMany();
  await prisma.groupStanding.deleteMany();
  await prisma.stageQualifier.deleteMany();
  await prisma.bonusActual.deleteMany();
  await prisma.team.deleteMany();
}

describe("prisma schema round-trip", () => {
  beforeEach(clean);
  afterAll(async () => {
    await clean();
    await prisma.$disconnect();
  });

  it("creates and reads a participant with a group prediction", async () => {
    const home = await prisma.team.create({ data: { name: "Mexico", group: "A" } });
    const away = await prisma.team.create({ data: { name: "South Africa", group: "A" } });
    const company = await prisma.company.create({ data: { name: "Heidmar" } });
    const p = await prisma.participant.create({
      data: {
        name: "Anastasis Grympogiannis",
        displayName: "Anastasis Grympogiannis",
        slug: "anastasis-grympogiannis",
        companyId: company.id,
      },
    });
    const match = await prisma.match.create({
      data: {
        stage: "GROUP",
        matchNo: 1,
        kickoffUtc: new Date("2026-06-11T19:00:00Z"),
        homeTeamId: home.id,
        awayTeamId: away.id,
      },
    });
    await prisma.groupPrediction.create({
      data: { participantId: p.id, matchId: match.id, predHome: 2, predAway: 0 },
    });

    const loaded = await prisma.participant.findUniqueOrThrow({
      where: { id: p.id },
      include: { groupPreds: true, company: true },
    });
    expect(loaded.company?.name).toBe("Heidmar");
    expect(loaded.groupPreds).toHaveLength(1);
    expect(loaded.groupPreds[0].predHome).toBe(2);
  });
});

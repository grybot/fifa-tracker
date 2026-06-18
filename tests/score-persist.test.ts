import { describe, it, expect, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
afterAll(async () => { await prisma.$disconnect(); });

describe("snapshot scores persisted", () => {
  it("has a ParticipantScore for every participant and a consistent #1", async () => {
    const [participants, scores] = await Promise.all([prisma.participant.count(), prisma.participantScore.count()]);
    expect(scores).toBe(participants);
    const top = await prisma.participantScore.findFirst({ orderBy: { rank: "asc" }, include: { participant: true } });
    expect(top?.rank).toBe(1);
    expect(top?.total).toBeGreaterThan(0);
  });
});

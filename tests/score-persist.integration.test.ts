import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// Self-seed so this test is runnable standalone (local or CI) regardless of prior
// DB state — loads the seed dataset and computes the snapshot scores.
beforeAll(() => {
  execSync("npm run seed:load && npm run score:snapshot", { stdio: "inherit" });
}, 180_000);

afterAll(async () => {
  await prisma.$disconnect();
});

describe("snapshot scores persisted (integration)", () => {
  it("has a ParticipantScore for every participant and a consistent #1", async () => {
    const [participants, scores] = await Promise.all([
      prisma.participant.count(),
      prisma.participantScore.count(),
    ]);
    expect(participants).toBeGreaterThan(0);
    expect(scores).toBe(participants);

    const top = await prisma.participantScore.findFirst({
      orderBy: { rank: "asc" },
      include: { participant: true },
    });
    expect(top?.rank).toBe(1);
    expect(top?.total).toBeGreaterThan(0);
  });
});

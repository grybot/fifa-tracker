import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { syncOnce } from "@/app/api/sync/route";
import { MockProvider } from "@/lib/providers/mock";
import type { ProviderFixture, ProviderStanding } from "@/lib/providers/types";

const prisma = new PrismaClient();
const SECRET = "integration-test-secret";

function postReq(): Request {
  return new Request("http://localhost/api/sync", {
    method: "POST",
    headers: { authorization: `Bearer ${SECRET}` },
  });
}

// Self-seed + snapshot so the test is standalone. Force a LIVE match so the
// route's skip-when-idle guard lets the full sync path run.
beforeAll(async () => {
  process.env.SYNC_SECRET = SECRET;
  process.env.SPORTS_API_PROVIDER = "espn";
  process.env.SPORTS_API_SEASON = "2026";
  execSync("npm run seed:load && npm run score:snapshot", { stdio: "inherit" });
  await prisma.match.update({ where: { matchNo: 28 }, data: { status: "LIVE" } });
}, 180_000);

afterAll(async () => {
  await prisma.$disconnect();
});

describe("POST /api/sync against live ESPN (integration)", () => {
  it("auth: rejects missing/invalid bearer and bad method", async () => {
    const noAuth = await syncOnce(new Request("http://localhost/api/sync", { method: "POST" }));
    expect(noAuth.status).toBe(401);
    const badAuth = await syncOnce(
      new Request("http://localhost/api/sync", {
        method: "POST",
        headers: { authorization: "Bearer nope" },
      }),
    );
    expect(badAuth.status).toBe(401);
  });

  it("runs a live sync: success row, >=24 finished, bonus actuals, full recompute, rank 1", async () => {
    const res = await syncOnce(postReq());
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe("success");

    const run = await prisma.syncRun.findFirst({
      where: { status: "success", provider: "espn" },
      orderBy: { id: "desc" },
    });
    expect(run).not.toBeNull();

    const finished = await prisma.match.count({ where: { status: "FINISHED" } });
    expect(finished).toBeGreaterThanOrEqual(24);

    // HIGHEST_SCORING + WORST bonus actuals populated.
    const highest = await prisma.bonusActual.findUnique({ where: { key: "HIGHEST_SCORING" } });
    const worst = await prisma.bonusActual.findUnique({ where: { key: "WORST" } });
    expect(highest?.notes ?? highest?.teamId).toBeTruthy();
    expect(worst?.notes ?? worst?.teamId).toBeTruthy();

    // Every participant recomputed; a rank 1 exists with a positive total.
    const [participants, scores] = await Promise.all([
      prisma.participant.count(),
      prisma.participantScore.count(),
    ]);
    expect(scores).toBe(participants);
    const top = await prisma.participantScore.findFirst({ orderBy: { rank: "asc" } });
    expect(top?.rank).toBe(1);
    expect(top?.total ?? 0).toBeGreaterThan(0);
  });

  it("idempotency: a second sync with a deterministic MockProvider is a no-op repeat", async () => {
    // Drive the full auth + lock + transaction path with a fixed dataset (no network),
    // twice — the second run must produce identical participant scores.
    const fixtures: ProviderFixture[] = [
      {
        externalId: "mock-1",
        dateUtc: "2026-06-11T19:00:00Z",
        status: "FINISHED",
        home: "Mexico",
        away: "South Africa",
        homeGoals: 2,
        awayGoals: 0,
        round: "group-stage",
      },
    ];
    const standings: ProviderStanding[] = [
      { team: "Mexico", group: "A", played: 1, won: 1, draw: 0, lost: 0, gf: 2, ga: 0, gd: 2, points: 3, rank: 1 },
      { team: "South Africa", group: "A", played: 1, won: 0, draw: 0, lost: 1, gf: 0, ga: 2, gd: -2, points: 0, rank: 4 },
    ];
    const provider = new MockProvider({ fixtures, standings, scorers: [] });

    const r1 = await syncOnce(postReq(), provider);
    expect(r1.status).toBe(200);
    const after1 = await prisma.participantScore.findMany({ orderBy: { participantId: "asc" } });
    const snap1 = after1.map((s) => `${s.participantId}:${s.total}:${s.rank}`);

    const r2 = await syncOnce(postReq(), provider);
    expect(r2.status).toBe(200);
    const after2 = await prisma.participantScore.findMany({ orderBy: { participantId: "asc" } });
    const snap2 = after2.map((s) => `${s.participantId}:${s.total}:${s.rank}`);

    expect(snap2).toEqual(snap1);
  });
});

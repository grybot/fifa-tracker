import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { getLeaderboard } from "@/lib/db/leaderboard";
import { getParticipantCard } from "@/lib/db/participant";

const prisma = new PrismaClient();

// Self-seed so this test is runnable standalone (local or CI) regardless of prior
// DB state — loads the seed dataset and computes the snapshot scores.
beforeAll(() => {
  execSync("npm run seed:load && npm run score:snapshot", { stdio: "inherit" });
}, 180_000);

afterAll(async () => {
  await prisma.$disconnect();
});

describe("getLeaderboard (integration)", () => {
  it("ranks the whole field with the expected top of the board", async () => {
    const { rows, meta } = await getLeaderboard();

    expect(rows.length).toBe(116);
    expect(meta.totalParticipants).toBe(116);

    expect(rows[0]).toMatchObject({ rank: 1, name: "Periklis Gkotsis", total: 67, prize: 900 });
    expect(rows[1]).toMatchObject({ rank: 2, name: "Bimperis Giorgos", total: 54, prize: 400 });
    expect(rows[2]).toMatchObject({ rank: 3, name: "Nic Otheitis", total: 53, prize: 220 });
    expect(rows[3]).toMatchObject({ rank: 4, name: "DPG GATE7", total: 51, prize: 140 });
  });

  it("pools the five-way rank-5 tie into a €64 split", async () => {
    const { rows } = await getLeaderboard();
    const tied = rows.filter((r) => r.rank === 5);
    expect(tied.length).toBe(5);
    for (const r of tied) {
      expect(r.total).toBe(49);
      expect(r.prize).toBe(64);
      expect(r.tied).toBe(true);
    }
  });
});

describe("getParticipantCard (integration)", () => {
  it("returns the My-vs-Actual card for anastasis-grympogiannis", async () => {
    const card = await getParticipantCard("anastasis-grympogiannis");
    expect(card).not.toBeNull();
    if (!card) return;

    expect(card.header).toMatchObject({ rank: 5, total: 49, groupPts: 17, knockoutPts: 0, bonusPts: 32 });
    expect(card.header.prize).toBe(64);

    const m1 = card.group.rows.find((r) => r.matchNo === 1);
    expect(m1).toBeDefined();
    expect(m1).toMatchObject({ result: "exact", pts: 3 });

    const byKey = new Map(card.bonus.map((b) => [b.key, b]));
    expect(byKey.get("HIGHEST_SCORING")?.hit).toBe(true); // Germany
    expect(byKey.get("WORST")?.hit).toBe(true); // Curaçao
    expect(byKey.get("TOP_SCORER")?.hit).toBe(false); // MBAPPE vs actual
    expect(byKey.get("BEST_THIRD")?.hit).toBe(false); // Egypt vs Japan

    // bonus total is exactly the two hits at 16 each
    expect(card.bonus.filter((b) => b.hit).length).toBe(2);
  });

  it("returns null for an unknown slug", async () => {
    expect(await getParticipantCard("nobody-here")).toBeNull();
  });
});

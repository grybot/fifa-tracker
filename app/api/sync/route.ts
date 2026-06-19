import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getProvider } from "@/lib/providers";
import type { ResultsProvider } from "@/lib/providers/types";
import { buildSyncPlan } from "@/lib/sync/run";
import { loadState, persistSyncPlan } from "@/lib/sync/persist";

export const dynamic = "force-dynamic";

const ENGINE_VERSION = "p4";
// Stable key for pg_try_advisory_xact_lock — one global sync at a time. We use a
// TRANSACTION-scoped lock so it auto-releases on commit/rollback and is always
// taken/released on the same pooled connection (a session lock leaks under
// Prisma's connection pool, where acquire and release can land on different conns).
const LOCK_KEY = BigInt(778899);
// Skip a sync when nothing is live and the next kickoff is further out than this.
const IDLE_LOOKAHEAD_MIN = 30;

/** Thrown inside the write transaction when the advisory lock is already held,
 *  so the outer handler can map it to a 409 (and the transaction rolls back). */
class LockedError extends Error {}

function authorized(req: Request): boolean {
  const secret = process.env.SYNC_SECRET;
  if (!secret) throw new Error("SYNC_SECRET is not set");
  const header = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/.exec(header);
  if (!m) return false;
  const provided = Buffer.from(m[1]);
  const expected = Buffer.from(secret);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

async function prevRankBySlug(): Promise<Map<string, number>> {
  // Carry prevRank from the most recent successful run that actually snapshotted ranks.
  const lastRun = await prisma.syncRun.findFirst({
    where: { status: "success" },
    orderBy: { id: "desc" },
  });
  if (!lastRun) return new Map();
  // RankSnapshot has no Participant relation in the schema; join slugs manually.
  const [snaps, participants] = await Promise.all([
    prisma.rankSnapshot.findMany({ where: { syncRunId: lastRun.id } }),
    prisma.participant.findMany({ select: { id: true, slug: true } }),
  ]);
  const slugById = new Map(participants.map((p) => [p.id, p.slug]));
  const out = new Map<string, number>();
  for (const s of snaps) {
    const slug = slugById.get(s.participantId);
    if (slug) out.set(slug, s.rank);
  }
  return out;
}

export async function POST(req: Request): Promise<Response> {
  return syncOnce(req);
}

/** Core handler. `providerOverride` lets tests drive a deterministic MockProvider
 *  through the full auth + advisory-lock + transaction path without hitting ESPN. */
export async function syncOnce(
  req: Request,
  providerOverride?: ResultsProvider,
): Promise<Response> {
  // --- Auth: fail closed when unconfigured, 401 on mismatch. ---
  let isAuthed: boolean;
  try {
    isAuthed = authorized(req);
  } catch {
    return NextResponse.json({ status: "error", error: "sync not configured" }, { status: 500 });
  }
  if (!isAuthed) {
    return NextResponse.json({ status: "unauthorized" }, { status: 401 });
  }

  const ranAt = new Date();

  // `?force=1` (still auth-gated) bypasses the idle-skip below — for applying a
  // settled change (a new knockout qualifier, a fresh deploy) without waiting for
  // the next match window.
  const force = new URL(req.url).searchParams.get("force") === "1";

  // --- Skip-when-idle: only when every kicked-off match is already finalized in
  //     our DB AND the next kickoff is still beyond the lookahead. A match that has
  //     kicked off but isn't FINISHED here (the "match ended, not synced yet" case)
  //     keeps us syncing so results get backfilled promptly. ESPN has no quota, so
  //     we err toward syncing. ---
  if (!force) {
    const horizon = new Date(ranAt.getTime() + IDLE_LOOKAHEAD_MIN * 60_000);
    const pending = await prisma.match.count({
      where: { kickoffUtc: { lte: horizon }, status: { notIn: ["FINISHED", "VOID"] } },
    });
    if (pending === 0) {
      const run = await prisma.syncRun.create({
        data: {
          ranAt,
          provider: process.env.SPORTS_API_PROVIDER ?? "espn",
          status: "skipped",
          engineVersion: ENGINE_VERSION,
          notes: "idle: all kicked-off matches finalized; next kickoff beyond lookahead",
        },
      });
      return NextResponse.json({ status: "skipped", syncRunId: run.id });
    }
  }

  // --- Fetch live provider data BEFORE the lock/transaction (network I/O must not
  //     hold a DB transaction open). Provider errors keep last-good scores. ---
  const provider = providerOverride ?? getProvider();
  let fixtures, standings, scorers;
  try {
    [fixtures, standings, scorers] = await Promise.all([
      provider.getFixtures(),
      provider.getStandings(),
      provider.getScorers(),
    ]);
  } catch (e) {
    const run = await prisma.syncRun.create({
      data: {
        ranAt,
        provider: provider.name,
        status: "error",
        engineVersion: ENGINE_VERSION,
        notes: `provider error: ${(e as Error).message}`.slice(0, 500),
      },
    });
    return NextResponse.json(
      { status: "error", syncRunId: run.id, error: "provider fetch failed" },
      { status: 502 },
    );
  }

  // --- Recompute (pure) then persist atomically under a transaction-scoped lock. ---
  const loaded = await loadState(prisma);
  const plan = buildSyncPlan({
    fixtures,
    standings,
    scorers,
    ourMatches: loaded.ourMatches,
    participants: loaded.participants,
    fifa: loaded.fifa,
  });
  const prev = await prevRankBySlug();

  try {
    const summary = await prisma.$transaction(async (tx) => {
      // First statement: try to take the lock. It auto-releases when this
      // transaction ends, so there is no leak path. 409 if another sync holds it.
      const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(${LOCK_KEY}) AS locked
      `;
      if (!locked) throw new LockedError();

      const run = await tx.syncRun.create({
        data: { ranAt, provider: provider.name, status: "success", engineVersion: ENGINE_VERSION },
      });
      await persistSyncPlan(tx, plan, loaded, { runId: run.id, ranAt, prevRankBySlug: prev });
      return {
        syncRunId: run.id,
        matchesReconciled: plan.actuals.length,
        finished: plan.actuals.filter((a) => a.status === "FINISHED").length,
        standings: plan.standings.length,
        scorers: plan.scorers.length,
        participantsScored: plan.scored.length,
        topRankTotal: plan.scored.find((s) => s.rank === 1)?.total ?? null,
        bonus: {
          highestScoringTeam: plan.bonusActual.highestScoringTeam,
          worstTeam: plan.bonusActual.worstTeam,
          bestThird: plan.bonusActual.bestThird,
          topScorer: plan.bonusActual.topScorer,
        },
      };
    });
    return NextResponse.json({ status: "success", ...summary });
  } catch (e) {
    if (e instanceof LockedError) {
      return NextResponse.json({ status: "locked" }, { status: 409 });
    }
    const run = await prisma.syncRun.create({
      data: {
        ranAt,
        provider: provider.name,
        status: "error",
        engineVersion: ENGINE_VERSION,
        notes: `sync error: ${(e as Error).message}`.slice(0, 500),
      },
    });
    return NextResponse.json(
      { status: "error", syncRunId: run.id, error: "sync failed" },
      { status: 500 },
    );
  }
}

export async function GET(): Promise<Response> {
  return NextResponse.json({ status: "method not allowed" }, { status: 405 });
}

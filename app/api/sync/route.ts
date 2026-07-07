import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getProvider } from "@/lib/providers";
import type { ResultsProvider } from "@/lib/providers/types";
import { buildSyncPlan, hasActiveWindow, hasUnsettledResults } from "@/lib/sync/run";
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

  // --- Fetch live provider data BEFORE the lock/transaction (network I/O must not
  //     hold a DB transaction open). Provider errors keep last-good scores. ---
  const provider = providerOverride ?? getProvider();

  // Fetch the schedule first (cheap; ESPN has no quota). The wake decision reads the
  // PROVIDER's fixtures — including the knockout bracket — so it can't go blind once
  // our group matches are all finished (they're the only matches seeded in our DB).
  let fixtures;
  try {
    fixtures = await provider.getFixtures();
  } catch (e) {
    const run = await prisma.syncRun.create({
      data: { ranAt, provider: provider.name, status: "error", engineVersion: ENGINE_VERSION,
        notes: `provider error: ${(e as Error).message}`.slice(0, 500) },
    });
    return NextResponse.json({ status: "error", syncRunId: run.id, error: "provider fetch failed" }, { status: 502 });
  }

  // Skip the recompute only when the schedule is idle AND the DB already agrees with the
  // provider. Checking persisted results too means the sync that must record a just-
  // finished match (the tail of a knockout cluster, with the next kickoff hours out) is
  // never skipped — the forward-only window used to race the final whistle. The persisted
  // read runs only on an otherwise-idle tick, so active windows keep their single fetch.
  // `?force=1` bypasses this.
  if (!force && !hasActiveWindow(fixtures, ranAt, IDLE_LOOKAHEAD_MIN)) {
    const persisted = await prisma.match.findMany({
      select: { externalId: true, status: true, homeGoals: true, awayGoals: true },
    });
    if (!hasUnsettledResults(fixtures, persisted)) {
      const run = await prisma.syncRun.create({
        data: { ranAt, provider: provider.name, status: "skipped", engineVersion: ENGINE_VERSION,
          notes: "idle: provider matches persisted; no live or imminent fixture" },
      });
      return NextResponse.json({ status: "skipped", syncRunId: run.id });
    }
  }

  let standings, scorers;
  try {
    [standings, scorers] = await Promise.all([provider.getStandings(), provider.getScorers()]);
  } catch (e) {
    const run = await prisma.syncRun.create({
      data: { ranAt, provider: provider.name, status: "error", engineVersion: ENGINE_VERSION,
        notes: `provider error: ${(e as Error).message}`.slice(0, 500) },
    });
    return NextResponse.json({ status: "error", syncRunId: run.id, error: "provider fetch failed" }, { status: 502 });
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
    manualOverrides: loaded.manualOverrides,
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

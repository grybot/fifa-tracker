import { prisma } from "@/lib/prisma";
import { prizesByRank, ENTRY_FEE } from "@/lib/prizes";

export type Movement = "up" | "down" | "flat";

export type LeaderboardRow = {
  rank: number;
  prevRank: number | null;
  movement: Movement;
  /** How many places moved (absolute), or null when there's no prior snapshot. */
  delta: number | null;
  slug: string;
  name: string;
  company: string | null;
  total: number;
  groupPts: number;
  knockoutPts: number;
  bonusPts: number;
  /** Prize per player at this rank (pooled tie-split across positions). */
  prize: number;
  /** Whether this rank is a refund-only seat (rank 10, €0 prize but entry refunded). */
  refund: boolean;
  /** True when more than one player shares this rank. */
  tied: boolean;
};

export type LeaderboardMeta = {
  totalParticipants: number;
  lastSyncAt: Date | null;
  liveMatchCount: number;
  finishedMatchCount: number;
  scheduledMatchCount: number;
  dataAgeLabel: string;
};

export type Leaderboard = { rows: LeaderboardRow[]; meta: LeaderboardMeta };

const REFUND_RANK = 10;

function movementOf(rank: number, prevRank: number | null): { movement: Movement; delta: number | null } {
  if (prevRank == null) return { movement: "flat", delta: null };
  if (rank < prevRank) return { movement: "up", delta: prevRank - rank };
  if (rank > prevRank) return { movement: "down", delta: rank - prevRank };
  return { movement: "flat", delta: 0 };
}

/** Human "x ago" label for the last successful sync time. */
export function dataAgeLabel(lastSyncAt: Date | null, now: Date = new Date()): string {
  if (!lastSyncAt) return "no sync yet";
  const secs = Math.max(0, Math.round((now.getTime() - lastSyncAt.getTime()) / 1000));
  if (secs < 60) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  return `${days}d ago`;
}

/** The whole field, ranked, with movement + prize + meta for the tote board. */
export async function getLeaderboard(): Promise<Leaderboard> {
  const [scores, lastRun, liveMatchCount, finishedMatchCount, scheduledMatchCount] =
    await Promise.all([
      prisma.participantScore.findMany({
        orderBy: [{ rank: "asc" }, { participant: { displayName: "asc" } }],
        include: { participant: { include: { company: true } } },
      }),
      prisma.syncRun.findFirst({ where: { status: "success" }, orderBy: { ranAt: "desc" } }),
      prisma.match.count({ where: { status: "LIVE" } }),
      prisma.match.count({ where: { status: "FINISHED" } }),
      prisma.match.count({ where: { status: "SCHEDULED" } }),
    ]);

  const prizes = prizesByRank(scores.map((s) => ({ rank: s.rank })));
  const rankCounts = new Map<number, number>();
  for (const s of scores) rankCounts.set(s.rank, (rankCounts.get(s.rank) ?? 0) + 1);

  const rows: LeaderboardRow[] = scores.map((s) => {
    const { movement, delta } = movementOf(s.rank, s.prevRank);
    const prize = prizes.get(s.rank) ?? 0;
    return {
      rank: s.rank,
      prevRank: s.prevRank,
      movement,
      delta,
      slug: s.participant.slug,
      name: s.participant.displayName,
      company: s.participant.company?.name ?? null,
      total: s.total,
      groupPts: s.groupPts,
      knockoutPts: s.knockoutPts,
      bonusPts: s.bonusPts,
      prize,
      refund: prize === 0 && s.rank <= REFUND_RANK,
      tied: (rankCounts.get(s.rank) ?? 0) > 1,
    };
  });

  const lastSyncAt = lastRun?.ranAt ?? null;
  const meta: LeaderboardMeta = {
    totalParticipants: scores.length,
    lastSyncAt,
    liveMatchCount,
    finishedMatchCount,
    scheduledMatchCount,
    dataAgeLabel: dataAgeLabel(lastSyncAt),
  };

  return { rows, meta };
}

export { ENTRY_FEE };

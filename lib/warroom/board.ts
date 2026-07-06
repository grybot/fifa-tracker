import { prisma } from "@/lib/prisma";
import { getProvider } from "@/lib/providers";
import { loadState } from "@/lib/sync/persist";
import { buildSyncPlan } from "@/lib/sync/run";
import { groupPoints } from "@/lib/scoring/group";
import { prizesByRank } from "@/lib/prizes";
import { flagForCode } from "@/lib/flags";

/** One provisional leaderboard row: where the player WOULD sit if every in-progress
 *  match ended at its current scoreline, plus the swing vs the last settled board. */
export type WarRoomRow = {
  rank: number;
  slug: string;
  name: string;
  company: string | null;
  total: number; // provisional total ("if it ended now")
  settledTotal: number; // last committed total
  ptsDelta: number; // total - settledTotal (points the live matches are adding)
  settledRank: number | null;
  rankDelta: number | null; // settledRank - rank; positive = climbed live
  prize: number;
  refund: boolean;
  tied: boolean;
};

/** One player's submitted scoreline for a live match, graded against the live score
 *  ("if it ended now"): exact = on track for +3, outcome = right W/D/L for +1. */
export type WarRoomCall = {
  slug: string;
  predHome: number;
  predAway: number;
  status: "exact" | "outcome" | "out";
  pts: number;
};

export type WarRoomFixture = {
  matchNo: number;
  home: string;
  away: string;
  homeCode: string | null;
  awayCode: string | null;
  homeFlag: string | null;
  awayFlag: string | null;
  homeGoals: number | null;
  awayGoals: number | null;
  /** Every participant's submitted scoreline for this match (group matches only). */
  calls: WarRoomCall[];
};

export type WarRoomBoard = {
  live: boolean; // any match in progress
  feedOk: boolean; // false when the live provider was unreachable (degrades to settled)
  liveFixtures: WarRoomFixture[];
  rows: WarRoomRow[];
  cutoffRank: number; // last paid seat (danger-zone line)
  computedAt: string; // ISO timestamp of this computation
};

const REFUND_RANK = 10;
const TTL_MS = 15_000;

// Module-level cache: many office screens may poll every ~25s. On a long-running
// Railway container this de-dupes work to one ESPN + scoring pass per ~15s.
let cache: { at: number; board: WarRoomBoard } | null = null;
let inflight: Promise<WarRoomBoard> | null = null;

// loadState pulls ~16k FROZEN predictions plus the static match/team tables — none
// of which change during play (live scores come from ESPN, not here) — so cache it
// well past the 15s board TTL to keep cold recomputes cheap.
const STATE_TTL_MS = 5 * 60_000;
let stateCache: { at: number; state: Awaited<ReturnType<typeof loadState>> } | null = null;
async function loadStateCached() {
  if (stateCache && Date.now() - stateCache.at < STATE_TTL_MS) return stateCache.state;
  const state = await loadState(prisma);
  stateCache = { at: Date.now(), state };
  return state;
}

export async function getWarRoomBoard(): Promise<WarRoomBoard> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.board;
  if (inflight) return inflight;
  inflight = computeBoard()
    .then((board) => {
      cache = { at: Date.now(), board };
      inflight = null;
      return board;
    })
    .catch((e) => {
      inflight = null;
      if (cache) return cache.board; // serve stale rather than erroring the page
      throw e;
    });
  return inflight;
}

async function computeBoard(): Promise<WarRoomBoard> {
  const provider = getProvider();
  // Everything concurrently: cached frozen predictions, the live baseline scores,
  // team codes, and the 3 ESPN feeds. Previously the DB load and the ESPN fetch ran
  // sequentially (the ~5s cold cost); now the cold time is max(DB, ESPN), not sum.
  const [loaded, persisted, teams, espn] = await Promise.all([
    loadStateCached(),
    prisma.participantScore.findMany({ include: { participant: { include: { company: true } } } }),
    prisma.team.findMany({ select: { name: true, code: true } }),
    Promise.all([provider.getFixtures(), provider.getStandings(), provider.getScorers()])
      .then(([fixtures, standings, scorers]) => ({ fixtures, standings, scorers }))
      .catch(() => null),
  ]);

  const settled = new Map(
    persisted.map((p) => [
      p.participant.slug,
      {
        rank: p.rank,
        total: p.total,
        name: p.participant.displayName,
        company: p.participant.company?.name ?? null,
      },
    ]),
  );
  const codeByName = new Map(teams.map((t) => [t.name, t.code]));
  const matchByNo = new Map(loaded.ourMatches.map((m) => [m.matchNo, m]));

  // Provisional scoring from the live ESPN feeds fetched above. If the feed was
  // unavailable (espn === null), degrade to the settled board (zero swing, no live
  // fixtures) so the page always renders.
  let provScored: Map<string, { rank: number; total: number }> | null = null;
  let liveFixtures: WarRoomFixture[] = [];
  const feedOk = espn !== null;
  if (espn) {
    const plan = buildSyncPlan({
      fixtures: espn.fixtures,
      standings: espn.standings,
      scorers: espn.scorers,
      ourMatches: loaded.ourMatches,
      participants: loaded.participants,
      fifa: loaded.fifa,
      provisional: true,
      manualOverrides: loaded.manualOverrides,
    });
    provScored = new Map(plan.scored.map((s) => [s.slug, { rank: s.rank, total: s.total }]));
    liveFixtures = plan.actuals
      .filter((a) => a.status === "LIVE" && a.homeGoals != null && a.awayGoals != null)
      .map((a) => {
        const m = matchByNo.get(a.matchNo);
        const live = { home: a.homeGoals ?? 0, away: a.awayGoals ?? 0 };
        // Grade every player's submitted scoreline for this match against the live
        // score (group matches only — knockout picks aren't scorelines).
        const calls: WarRoomCall[] = [];
        for (const p of loaded.participants) {
          const g = p.group.find((x) => x.matchNo === a.matchNo);
          if (!g) continue;
          const pts = groupPoints({ home: g.predHome, away: g.predAway }, live);
          calls.push({
            slug: p.slug,
            predHome: g.predHome,
            predAway: g.predAway,
            status: pts === 3 ? "exact" : pts === 1 ? "outcome" : "out",
            pts,
          });
        }
        return {
          matchNo: a.matchNo,
          home: m?.home ?? "TBD",
          away: m?.away ?? "TBD",
          homeCode: m ? (codeByName.get(m.home) ?? null) : null,
          awayCode: m ? (codeByName.get(m.away) ?? null) : null,
          homeFlag: flagForCode(m ? codeByName.get(m.home) : null),
          awayFlag: flagForCode(m ? codeByName.get(m.away) : null),
          homeGoals: live.home,
          awayGoals: live.away,
          calls,
        };
      })
      .sort((x, y) => x.matchNo - y.matchNo);
  }

  const provList = provScored
    ? [...provScored.entries()].map(([slug, v]) => ({ slug, rank: v.rank, total: v.total }))
    : [...settled.entries()].map(([slug, v]) => ({ slug, rank: v.rank, total: v.total }));

  const prizes = prizesByRank(provList.map((p) => ({ rank: p.rank })));
  const rankCounts = new Map<number, number>();
  for (const p of provList) rankCounts.set(p.rank, (rankCounts.get(p.rank) ?? 0) + 1);

  const rows: WarRoomRow[] = provList
    .map((p) => {
      const base = settled.get(p.slug);
      const prize = prizes.get(p.rank) ?? 0;
      return {
        rank: p.rank,
        slug: p.slug,
        name: base?.name ?? p.slug,
        company: base?.company ?? null,
        total: p.total,
        settledTotal: base?.total ?? p.total,
        ptsDelta: p.total - (base?.total ?? p.total),
        settledRank: base?.rank ?? null,
        rankDelta: base ? base.rank - p.rank : null,
        prize,
        refund: prize === 0 && p.rank <= REFUND_RANK,
        tied: (rankCounts.get(p.rank) ?? 0) > 1,
      };
    })
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));

  return {
    live: liveFixtures.length > 0,
    feedOk,
    liveFixtures,
    rows,
    cutoffRank: REFUND_RANK,
    computedAt: new Date().toISOString(),
  };
}

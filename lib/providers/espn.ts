import type {
  ResultsProvider,
  ProviderFixture,
  ProviderStanding,
  ProviderScorer,
  FixtureStatus,
} from "./types";
import { espnTeamToCanonical, tryEspnTeamToCanonical } from "./teamMap";

const SITE = "https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.world";
const CORE = "https://site.api.espn.com/apis/v2/sports/soccer/fifa.world";
const SEASON = process.env.SPORTS_API_SEASON ?? "2026";

const STATE: Record<string, FixtureStatus> = { pre: "SCHEDULED", in: "LIVE", post: "FINISHED" };

// --- Minimal ESPN response shapes (only the fields we read). ---
type EspnTeam = { displayName: string };
type EspnCompetitor = { homeAway?: string; score?: string | number; team: EspnTeam };
type EspnStatusType = { state: string; completed?: boolean };
type EspnNote = { headline?: string };
type EspnCompetition = { competitors: EspnCompetitor[]; notes?: EspnNote[] };
type EspnEvent = {
  id: string | number;
  date: string;
  status: { type: EspnStatusType };
  competitions: EspnCompetition[];
  season?: { slug?: string };
  league?: { round?: string };
};
type EspnScoreboard = { events?: EspnEvent[] };

type EspnStat = { name: string; value: number };
type EspnStandingEntry = { team: EspnTeam; stats: EspnStat[] };
type EspnGroup = { name?: string; standings?: { entries?: EspnStandingEntry[] } };
type EspnStandings = { children?: EspnGroup[] };

type EspnKeyEvent = {
  type?: { text?: string };
  scoringPlay?: boolean;
  participants?: { athlete?: { displayName?: string } }[];
};
type EspnSummary = { keyEvents?: EspnKeyEvent[] };

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { headers: { "user-agent": "fifa-tracker" } });
  if (!r.ok) throw new Error(`ESPN ${r.status} ${url}`);
  return r.json() as Promise<T>;
}

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

/** ESPN's scoreboard caps each response at ~100 events, so we page the tournament
 *  window in <=100-event chunks and dedupe by event id. */
function* dateWindows(startYmd: string, endYmd: string, days: number): Generator<[string, string]> {
  const toDate = (s: string) =>
    new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T00:00:00Z`);
  const end = toDate(endYmd);
  let cur = toDate(startYmd);
  while (cur <= end) {
    const winEnd = new Date(cur);
    winEnd.setUTCDate(winEnd.getUTCDate() + days - 1);
    const clamped = winEnd > end ? end : winEnd;
    yield [ymd(cur), ymd(clamped)];
    cur = new Date(clamped);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
}

export class EspnProvider implements ResultsProvider {
  readonly name = "espn";
  // Tournament window covering group stage through the final. A future "rolling
  // window" sync can narrow this; for now we page the whole tournament.
  constructor(
    private startYmd = `${SEASON}0611`,
    private endYmd = `${SEASON}0719`,
  ) {}

  async getFixtures(): Promise<ProviderFixture[]> {
    const byId = new Map<string, ProviderFixture>();
    for (const [a, b] of dateWindows(this.startYmd, this.endYmd, 10)) {
      const data = await fetchJson<EspnScoreboard>(`${SITE}/scoreboard?dates=${a}-${b}`);
      for (const e of data.events ?? []) {
        const c = e.competitions[0];
        const home = c.competitors.find((x) => x.homeAway === "home");
        const away = c.competitors.find((x) => x.homeAway === "away");
        if (!home || !away) continue;
        // Unplayed knockout fixtures carry placeholder competitors ("Round of 32 1
        // Winner", "Group A 2nd Place") that aren't real teams — skip until filled.
        const homeName = tryEspnTeamToCanonical(home.team.displayName);
        const awayName = tryEspnTeamToCanonical(away.team.displayName);
        if (!homeName || !awayName) continue;
        const st = e.status.type;
        const hasScore = st.completed === true || st.state === "in";
        byId.set(String(e.id), {
          externalId: String(e.id),
          dateUtc: e.date,
          status: STATE[st.state] ?? "SCHEDULED",
          home: homeName,
          away: awayName,
          homeGoals: hasScore ? Number(home.score) : null,
          awayGoals: hasScore ? Number(away.score) : null,
          round: e.season?.slug ?? c.notes?.[0]?.headline ?? e.league?.round ?? "",
        });
      }
    }
    return [...byId.values()];
  }

  async getStandings(): Promise<ProviderStanding[]> {
    const data = await fetchJson<EspnStandings>(`${CORE}/standings?season=${SEASON}`);
    const out: ProviderStanding[] = [];
    for (const g of data.children ?? []) {
      const group = (g.name ?? "").replace(/^Group\s+/i, "");
      for (const e of g.standings?.entries ?? []) {
        const s: Record<string, number> = Object.fromEntries(
          e.stats.map((x) => [x.name, x.value]),
        );
        out.push({
          team: espnTeamToCanonical(e.team.displayName),
          group,
          played: s.gamesPlayed ?? 0,
          won: s.wins ?? 0,
          draw: s.ties ?? 0,
          lost: s.losses ?? 0,
          gf: s.pointsFor ?? 0,
          ga: s.pointsAgainst ?? 0,
          gd: s.pointDifferential ?? 0,
          points: s.points ?? 0,
          rank: s.rank ?? 0,
        });
      }
    }
    return out;
  }

  async getScorers(): Promise<ProviderScorer[]> {
    const fixtures = await this.getFixtures();
    const finished = fixtures.filter((x) => x.status === "FINISHED");
    const tally = new Map<string, number>();
    // Fetch match summaries in bounded-concurrency batches. A sequential per-match
    // loop here was the War Room's cold bottleneck (~5s for ~28 matches, and it grows
    // every round); batching cuts it to a few round-trips. A failed summary degrades
    // to null rather than sinking the whole tally.
    const CONCURRENCY = 8;
    for (let i = 0; i < finished.length; i += CONCURRENCY) {
      const summaries = await Promise.all(
        finished
          .slice(i, i + CONCURRENCY)
          .map((f) =>
            fetchJson<EspnSummary>(`${SITE}/summary?event=${f.externalId}`).catch(() => null),
          ),
      );
      for (const sum of summaries) {
        for (const ev of sum?.keyEvents ?? []) {
          const typeText = ev.type?.text ?? "";
          const isGoal = ev.scoringPlay === true || /goal/i.test(typeText);
          // Own goals credit the scorer's own team, not a striker tally; exclude them
          // along with missed/saved penalties.
          if (!isGoal || /own goal|penalty (missed|saved)/i.test(typeText)) continue;
          // ESPN puts the goalscorer first in `participants[]` (assister second).
          const scorer = ev.participants?.[0]?.athlete?.displayName;
          if (scorer) tally.set(scorer, (tally.get(scorer) ?? 0) + 1);
        }
      }
    }
    return [...tally]
      .map(([name, goals]) => ({ name, goals }))
      .sort((a, b) => b.goals - a.goals);
  }
}

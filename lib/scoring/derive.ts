import type { StandingRow } from "./standings";

type Fifa = Map<string, number>;
const fifaOf = (name: string, fifa: Fifa) => fifa.get(name) ?? 0;

/** Comparator factory: returns negative when `a` should rank ABOVE `b`. `dir` = -1 desc, +1 asc. */
function byKeys(keys: ((r: StandingRow) => number)[], fifa: Fifa, dir: -1 | 1) {
  return (a: StandingRow, b: StandingRow): number => {
    for (const k of keys) { const d = k(b) - k(a); if (d) return dir === -1 ? d : -d; }
    const f = fifaOf(b.team, fifa) - fifaOf(a.team, fifa);
    return dir === -1 ? f : -f;
  };
}

const GF = (r: StandingRow) => r.gf, PTS = (r: StandingRow) => r.points, GD = (r: StandingRow) => r.gd;

export function highestScoringTeam(standings: StandingRow[], fifa: Fifa): string | null {
  if (!standings.length) return null;
  return [...standings].sort(byKeys([GF, PTS, GD], fifa, -1))[0].team;
}

export function worstTeam(standings: StandingRow[], fifa: Fifa): string | null {
  if (!standings.length) return null;
  return [...standings].sort(byKeys([PTS, GD, GF], fifa, 1))[0].team;
}

export function bestThird(standings: StandingRow[], fifa: Fifa): string | null {
  const byGroup = new Map<string, StandingRow[]>();
  for (const r of standings) {
    if (!r.group) continue;
    (byGroup.get(r.group) ?? byGroup.set(r.group, []).get(r.group)!).push(r);
  }
  const thirds: StandingRow[] = [];
  for (const rows of byGroup.values()) {
    const sorted = [...rows].sort(byKeys([PTS, GD, GF], fifa, -1));
    if (sorted[2]) thirds.push(sorted[2]); // 3rd-placed
  }
  if (!thirds.length) return null;
  return thirds.sort(byKeys([PTS, GD, GF], fifa, -1))[0].team;
}

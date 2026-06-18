export type TeamRef = { name: string; group: string | null };
export type MatchResult = {
  matchNo: number; status: string; home: string; away: string;
  actualHome: number | null; actualAway: number | null;
};
export type StandingRow = {
  team: string; group: string | null;
  played: number; won: number; draw: number; lost: number;
  gf: number; ga: number; gd: number; points: number;
};

export function computeStandings(matches: MatchResult[], teams: TeamRef[]): StandingRow[] {
  const rows = new Map<string, StandingRow>();
  for (const t of teams) {
    rows.set(t.name, { team: t.name, group: t.group, played: 0, won: 0, draw: 0, lost: 0, gf: 0, ga: 0, gd: 0, points: 0 });
  }
  for (const m of matches) {
    if (m.status !== "FINISHED" || m.actualHome == null || m.actualAway == null) continue;
    const h = rows.get(m.home), a = rows.get(m.away);
    if (!h || !a) continue;
    h.played++; a.played++;
    h.gf += m.actualHome; h.ga += m.actualAway;
    a.gf += m.actualAway; a.ga += m.actualHome;
    if (m.actualHome > m.actualAway) { h.won++; h.points += 3; a.lost++; }
    else if (m.actualHome < m.actualAway) { a.won++; a.points += 3; h.lost++; }
    else { h.draw++; a.draw++; h.points++; a.points++; }
  }
  for (const r of rows.values()) r.gd = r.gf - r.ga;
  return [...rows.values()];
}

export type ElimStanding = { teamId: number; group: string; points: number };
export type ElimMatch = {
  stage: string;
  status: string;
  homeTeamId: number;
  awayTeamId: number;
  winnerTeamId: number | null;
  advancedTeamId: number | null;
};

const KO_STAGES = new Set(["R32", "R16", "QF", "SF", "FINAL"]);
const GROUP_SIZE = 4;
const GROUP_FIXTURES = 6; // round-robin among 4 teams

/** True if SOME remaining-results scenario leaves `teamId` >= 3rd in its group — i.e. at
 *  most 2 teammates finish with strictly more points (ties broken in its favour). The
 *  team's own remaining games are enumerated alongside the rest; favourable tie-breaks
 *  mean we never wrongly declare a still-reachable team out. */
export function canReachThird(teamId: number, teams: ElimStanding[], rem: ElimMatch[]): boolean {
  const base = new Map(teams.map((t) => [t.teamId, t.points]));
  const total = 3 ** rem.length;
  for (let mask = 0; mask < total; mask++) {
    const pts = new Map(base);
    let m = mask;
    for (const fx of rem) {
      const outcome = m % 3;
      m = (m / 3) | 0;
      if (outcome === 0) pts.set(fx.homeTeamId, (pts.get(fx.homeTeamId) ?? 0) + 3);
      else if (outcome === 1) {
        pts.set(fx.homeTeamId, (pts.get(fx.homeTeamId) ?? 0) + 1);
        pts.set(fx.awayTeamId, (pts.get(fx.awayTeamId) ?? 0) + 1);
      } else pts.set(fx.awayTeamId, (pts.get(fx.awayTeamId) ?? 0) + 3);
    }
    const mine = pts.get(teamId) ?? 0;
    let above = 0;
    for (const t of teams) if (t.teamId !== teamId && (pts.get(t.teamId) ?? 0) > mine) above++;
    if (above <= 2) return true; // finishes >= 3rd in this scenario
  }
  return false;
}

/** Definitively-eliminated team IDs: knockout-round losers (out of deeper tiers) plus
 *  group-stage teams that can no longer reach 3rd in their own group. Certain-OUT only;
 *  degrades to "not eliminated" on missing/partial data. */
export function eliminatedTeams(
  standings: ElimStanding[],
  matches: ElimMatch[],
  r32Qualified: Set<number>,
): Set<number> {
  const out = new Set<number>();

  // (a) Knockout-round losers — lost a finished bracket match.
  for (const mt of matches) {
    if (!KO_STAGES.has(mt.stage) || mt.status !== "FINISHED") continue;
    const advanced = mt.advancedTeamId ?? mt.winnerTeamId;
    if (advanced == null) continue;
    const loser =
      advanced === mt.homeTeamId ? mt.awayTeamId : advanced === mt.awayTeamId ? mt.homeTeamId : null;
    if (loser != null) out.add(loser);
  }

  // (b) Group-stage certain-outs.
  const groupOf = new Map(standings.map((s) => [s.teamId, s.group]));
  const byGroup = new Map<string, ElimStanding[]>();
  for (const s of standings) {
    if (!byGroup.has(s.group)) byGroup.set(s.group, []);
    byGroup.get(s.group)!.push(s);
  }
  const remByGroup = new Map<string, ElimMatch[]>();
  const totalByGroup = new Map<string, number>();
  for (const mt of matches) {
    if (mt.stage !== "GROUP") continue;
    const g = groupOf.get(mt.homeTeamId);
    if (g == null || groupOf.get(mt.awayTeamId) !== g) continue; // both teams must be in the group
    totalByGroup.set(g, (totalByGroup.get(g) ?? 0) + 1);
    if (mt.status !== "FINISHED") {
      if (!remByGroup.has(g)) remByGroup.set(g, []);
      remByGroup.get(g)!.push(mt);
    }
  }

  for (const [g, teams] of byGroup) {
    if (teams.length !== GROUP_SIZE) continue; // partial standings → skip (conservative)
    if ((totalByGroup.get(g) ?? 0) !== GROUP_FIXTURES) continue; // partial fixtures → skip
    const rem = remByGroup.get(g) ?? [];
    for (const t of teams) {
      if (r32Qualified.has(t.teamId)) continue; // already through; source (a) handles a later loss
      if (r32Qualified.size >= 32) {
        out.add(t.teamId); // R32 field full and this team isn't in it
        continue;
      }
      if (!canReachThird(t.teamId, teams, rem)) out.add(t.teamId);
    }
  }

  return out;
}

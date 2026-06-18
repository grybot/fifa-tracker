import { groupPoints } from "./group";
import { knockoutPoints, type KnockoutPick, type Qualifiers } from "./knockout";
import { bonusPoints, type BonusPick, type BonusActual } from "./bonus";
import { assignRanks } from "./ranking";

export type MatchActual = { matchNo: number; status: string; actualHome: number | null; actualAway: number | null };
export type GroupPick = { matchNo: number; predHome: number; predAway: number };
export type ParticipantInput = { slug: string; group: GroupPick[]; knockout: KnockoutPick[]; bonus: BonusPick };
export type WorldState = { matches: MatchActual[]; qualifiers: Qualifiers; bonusActual: BonusActual };
export type ScoreParts = { slug: string; groupPts: number; knockoutPts: number; bonusPts: number; total: number };
export type Scored = ScoreParts & { rank: number };

export function scoreParticipant(p: ParticipantInput, world: WorldState): ScoreParts {
  const byNo = new Map(world.matches.map((m) => [m.matchNo, m]));
  let groupPts = 0;
  for (const g of p.group) {
    const m = byNo.get(g.matchNo);
    if (!m || m.status !== "FINISHED" || m.actualHome == null || m.actualAway == null) continue;
    groupPts += groupPoints({ home: g.predHome, away: g.predAway }, { home: m.actualHome, away: m.actualAway });
  }
  const knockoutPts = knockoutPoints(p.knockout, world.qualifiers);
  const bonusPts = bonusPoints(p.bonus, world.bonusActual);
  return { slug: p.slug, groupPts, knockoutPts, bonusPts, total: groupPts + knockoutPts + bonusPts };
}

export function scoreAll(participants: ParticipantInput[], world: WorldState): Scored[] {
  const parts = participants.map((p) => scoreParticipant(p, world));
  const rankBySlug = new Map(assignRanks(parts.map((s) => ({ slug: s.slug, total: s.total }))).map((r) => [r.slug, r.rank]));
  return parts.map((s) => ({ ...s, rank: rankBySlug.get(s.slug)! }));
}

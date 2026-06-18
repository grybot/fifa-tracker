import { groupPoints } from "@/lib/scoring/group";

type MatchLite = { matchNo: number; status: string; actualHome: number | null; actualAway: number | null };
type PredLite = { slug: string; matchNo: number; predHome: number; predAway: number };
type BonusLite = {
  slug: string;
  bestScoringTeam: string | null;
  worstTeam: string | null;
  bestThird: string | null;
  topScorer: string | null;
};
type SnapshotLite = {
  highestScoringTeam: string | null;
  worstTeam: string | null;
  bestThird: string | null;
  topScorer: string | null;
};
type ParticipantLite = { slug: string; pdfTotal?: number | null };

const BONUS = 16;

export function computeGroupLayerTotal(
  slug: string,
  preds: PredLite[],
  matches: MatchLite[],
  bonus: BonusLite | undefined,
  snapshot: SnapshotLite
): number {
  const byNo = new Map(matches.map((m) => [m.matchNo, m]));
  let total = 0;
  for (const p of preds) {
    if (p.slug !== slug) continue;
    const m = byNo.get(p.matchNo);
    if (!m || m.status !== "FINISHED" || m.actualHome == null || m.actualAway == null) continue;
    total += groupPoints({ home: p.predHome, away: p.predAway }, { home: m.actualHome, away: m.actualAway });
  }
  if (bonus) {
    // Each bonus already settled in the snapshot scores +16 when the player's pick matches.
    if (snapshot.highestScoringTeam && bonus.bestScoringTeam === snapshot.highestScoringTeam) total += BONUS;
    if (snapshot.worstTeam && bonus.worstTeam === snapshot.worstTeam) total += BONUS;
    if (snapshot.bestThird && bonus.bestThird === snapshot.bestThird) total += BONUS;
    if (snapshot.topScorer && bonus.topScorer === snapshot.topScorer) total += BONUS;
  }
  return total;
}

export type ReconcileRow = { slug: string; computed: number; pdfTotal: number | null; ok: boolean };

export function reconcile(
  participants: ParticipantLite[],
  preds: PredLite[],
  matches: MatchLite[],
  bonuses: BonusLite[],
  snapshot: SnapshotLite
): ReconcileRow[] {
  const bonusBySlug = new Map(bonuses.map((b) => [b.slug, b]));
  return participants.map((pt) => {
    const computed = computeGroupLayerTotal(pt.slug, preds, matches, bonusBySlug.get(pt.slug), snapshot);
    const pdfTotal = pt.pdfTotal ?? null;
    return { slug: pt.slug, computed, pdfTotal, ok: pdfTotal != null && computed === pdfTotal };
  });
}

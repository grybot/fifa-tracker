import { groupPoints } from "@/lib/scoring/group";

type MatchLite = { matchNo: number; status: string; actualHome: number | null; actualAway: number | null };
type PredLite = { slug: string; matchNo: number; predHome: number; predAway: number };
type BonusLite = { slug: string; bestScoringTeam: string | null; worstTeam: string | null };
type SnapshotLite = { highestScoringTeam: string | null; worstTeam: string | null };
type ParticipantLite = { slug: string; pdfTotal?: number | null };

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
    if (snapshot.highestScoringTeam && bonus.bestScoringTeam === snapshot.highestScoringTeam) total += 16;
    if (snapshot.worstTeam && bonus.worstTeam === snapshot.worstTeam) total += 16;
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

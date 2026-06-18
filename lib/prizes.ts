/**
 * Prize pool for the office tote (§2 / §8.6). Top 10 are paid (the field is > 100).
 * A tied block pools the prize money for every position it spans and splits it
 * equally across the tied players. Rank 10 wins €0 from the table but is refunded
 * its entry fee (tracked separately via {@link ENTRY_FEE}).
 */
export const PRIZE_TABLE: Record<number, number> = {
  1: 900,
  2: 400,
  3: 220,
  4: 140,
  5: 100,
  6: 80,
  7: 60,
  8: 40,
  9: 40,
  10: 0,
};

/** Rank 10 is refunded the entry fee (not paid from the prize table). */
export const ENTRY_FEE = 20;

/**
 * Map each distinct rank → prize per player, pooling tied blocks across the
 * positions they occupy. Standard competition ranking is assumed: N players tied
 * at rank R occupy positions R .. R+N-1, so their shared pool is the sum of the
 * table entries for those positions, divided evenly.
 */
export function prizesByRank(rows: { rank: number }[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const r of rows) counts.set(r.rank, (counts.get(r.rank) ?? 0) + 1);

  const out = new Map<number, number>();
  for (const [rank, n] of counts) {
    // Positions this tied block occupies: rank .. rank + n - 1.
    let pool = 0;
    for (let pos = rank; pos < rank + n; pos++) pool += PRIZE_TABLE[pos] ?? 0;
    out.set(rank, Math.round(pool / n));
  }
  return out;
}

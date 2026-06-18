export type Rankable = { slug: string; total: number };
export type Ranked = Rankable & { rank: number };

/** Standard competition ranking: rank = 1 + number of entries with a strictly greater total. */
export function assignRanks(entries: Rankable[]): Ranked[] {
  return entries
    .map((e) => ({ ...e, rank: 1 + entries.filter((o) => o.total > e.total).length }))
    .sort((a, b) => a.rank - b.rank || a.slug.localeCompare(b.slug));
}

export type Score = { home: number; away: number };

const outcome = (s: Score): -1 | 0 | 1 => (s.home > s.away ? 1 : s.home < s.away ? -1 : 0);

/** Group-stage points: +1 for correct outcome (W/D/L), +2 more for an exact score. */
export function groupPoints(pred: Score, actual: Score): number {
  if (outcome(pred) !== outcome(actual)) return 0;
  const exact = pred.home === actual.home && pred.away === actual.away;
  return exact ? 3 : 1;
}

export type BonusPick = {
  bestScoringTeam: string | null; worstTeam: string | null;
  bestThird: string | null; topScorer: string | null;
};
export type BonusActual = {
  highestScoringTeam: string | null; worstTeam: string | null;
  bestThird: string | null; topScorer: string | null;
};
export const BONUS_POINTS = 16;

/** +16 for each bonus that is settled (actual non-null) and matches the player's pick. */
export function bonusPoints(pick: BonusPick, actual: BonusActual): number {
  let t = 0;
  if (actual.highestScoringTeam && pick.bestScoringTeam === actual.highestScoringTeam) t += BONUS_POINTS;
  if (actual.worstTeam && pick.worstTeam === actual.worstTeam) t += BONUS_POINTS;
  if (actual.bestThird && pick.bestThird === actual.bestThird) t += BONUS_POINTS;
  if (actual.topScorer && pick.topScorer === actual.topScorer) t += BONUS_POINTS;
  return t;
}

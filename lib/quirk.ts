/**
 * Quirky, deterministic flavour text derived only from a player's rank (and field
 * size). No name parsing — titles work for pseudonyms. Everything here is pure so
 * it renders identically on the server and in tests.
 */

/** A quirky title for a rank. Distinct bands for podium, the money, the 10th-place
 *  cutoff, and the tail of the field. */
export function rankTitle(rank: number, fieldSize: number): string {
  if (rank === 1) return "Crown Holder";
  if (rank <= 3) return "On the Podium";
  if (rank === 10) return "Cutoff Hugger — last paid seat";
  if (rank <= 9) return "In the Money";
  if (rank <= 15) return "Sniffing the Cash";
  if (rank <= Math.ceil(fieldSize / 2)) return "Mid-Table Maven";
  if (rank >= fieldSize) return "Wooden Spoon";
  return "Chasing the Pack";
}

/** Banner copy for the "if it ended right now" projection on the player card. */
export function ifItEndedNow(prize: number): string {
  if (prize > 0) return `IF IT ENDED NOW → YOU WIN €${prize}`;
  return "IF IT ENDED NOW → NO PAYOUT — KEEP CLIMBING";
}

/** A short streak badge, or null when there's no streak worth bragging about. */
export function streakNote(consecutiveHits: number): string | null {
  if (consecutiveHits >= 2) return `${consecutiveHits}-match hit streak`;
  return null;
}

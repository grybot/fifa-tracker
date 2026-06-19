import type { Tier } from "@/lib/seed/schema";

/** Curated knockout qualifiers — the parity layer of the hybrid model.
 *
 *  `deriveQualifiers` auto-detects a team once its group fully resolves (top-2 → R32)
 *  or it appears in a bracket fixture. But the organizer announces some clinchers
 *  EARLY — before a group is mathematically closed — and decides the best-third
 *  spots by hand. Those go here and are unioned on top of the auto-derived set so the
 *  live engine matches the official sheet exactly.
 *
 *  Team names MUST be canonical (match prisma/seed/reference/teams.json). Entries are
 *  cumulative-by-tier automatically: listing a team at QF also credits R32/R16 picks.
 *
 *  Source: organizer "The Bet" updates. Append as new teams are announced.
 *  2026-06-19 (update #6): "Mexico … have made it through to the next round and are
 *  the first ones to do so." → first R32 qualifier. */
export const QUALIFIER_OVERRIDE: Partial<Record<Tier, string[]>> = {
  R32: ["Mexico"],
};

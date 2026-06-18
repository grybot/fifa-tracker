import type { Tier } from "@/lib/seed/schema";
import { TIER_POINTS } from "./tiers";

export type KnockoutPick = { tier: Tier; team: string };
export type Qualifiers = Partial<Record<Tier, Set<string>>>;

/** Each pick scores its tier's points iff the picked team is in that tier's actual set.
 *  Tiers are independent and cumulative (a team can score at R32, R16, … separately). */
export function knockoutPoints(picks: KnockoutPick[], qualifiers: Qualifiers): number {
  let total = 0;
  for (const p of picks) {
    if (qualifiers[p.tier]?.has(p.team)) total += TIER_POINTS[p.tier];
  }
  return total;
}

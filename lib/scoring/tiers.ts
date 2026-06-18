import type { Tier } from "@/lib/seed/schema";

/** "Additional points per correct pick" per knockout tier (from the organizer's rules). */
export const TIER_POINTS: Record<Tier, number> = {
  R32: 4, R16: 8, QF: 16, SF: 32, FINALIST: 32, CHAMPION: 32,
};

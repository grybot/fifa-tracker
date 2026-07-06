import { TIERS } from "@/lib/seed/schema";
import type { Tier } from "@/lib/seed/schema";
import type { BonusKey } from "@/lib/db/participant";

export type ManualOverrideRow = { kind: string; key: string; value: string };
export type SplitOverrides = {
  bonus: Partial<Record<BonusKey, string>>;
  qualifiers: Partial<Record<Tier, string[]>>;
};

/** Split the flat ManualOverride rows into the shapes the recompute consumes:
 *  one value per bonus key, and a team list per knockout tier. */
export function splitOverrides(rows: ManualOverrideRow[]): SplitOverrides {
  const bonus: Partial<Record<BonusKey, string>> = {};
  const qualifiers: Partial<Record<Tier, string[]>> = {};
  for (const r of rows) {
    if (r.kind === "BONUS") bonus[r.key as BonusKey] = r.value;
    else if (r.kind === "QUALIFIER") (qualifiers[r.key as Tier] ??= []).push(r.value);
  }
  return { bonus, qualifiers };
}

const BONUS_KEYS = new Set(["TOP_SCORER", "BEST_THIRD", "HIGHEST_SCORING", "WORST"]);

/** Returns an error string if the override is invalid, else null. `teamNames` is the
 *  set of canonical team names. TOP_SCORER is free text (a player); other bonuses and
 *  all qualifiers must name a real team. */
export function validateOverride(
  o: { kind: string; key: string; value: string },
  teamNames: Set<string>,
): string | null {
  if (!o.value.trim()) return "Value is required.";
  if (o.kind === "QUALIFIER") {
    if (!(TIERS as readonly string[]).includes(o.key)) return `Invalid tier "${o.key}".`;
    if (!teamNames.has(o.value)) return `"${o.value}" is not a known team.`;
    return null;
  }
  if (o.kind === "BONUS") {
    if (!BONUS_KEYS.has(o.key)) return `Invalid bonus "${o.key}".`;
    if (o.key !== "TOP_SCORER" && !teamNames.has(o.value)) return `"${o.value}" is not a known team.`;
    return null;
  }
  return `Invalid kind "${o.kind}".`;
}

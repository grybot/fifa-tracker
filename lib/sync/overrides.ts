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

import { readFileSync } from "node:fs";

type CanonTeam = { name: string };

// ESPN displayName -> our canonical team name. Only names that differ need entries;
// identical names fall through. Built from the live ESPN standings dump via
// scripts/build-team-map.ts (48 teams, 5 differ as of WC-2026 season).
const ESPN_OVERRIDES: Record<string, string> = {
  "Bosnia-Herzegovina": "Bosnia and Herzegovina",
  "Congo DR": "DR Congo",
  Czechia: "Czech Republic",
  "South Korea": "Korea Republic",
  Türkiye: "Turkey",
};

const canonical = new Set<string>(
  (JSON.parse(readFileSync("prisma/seed/reference/teams.json", "utf8")) as CanonTeam[]).map(
    (t) => t.name,
  ),
);

export function espnTeamToCanonical(espnName: string): string {
  const mapped = ESPN_OVERRIDES[espnName] ?? espnName;
  if (!canonical.has(mapped)) {
    throw new Error(`Unmapped ESPN team: "${espnName}" -> "${mapped}"`);
  }
  return mapped;
}

/** Non-throwing variant. Returns null for names that don't resolve — used for
 *  knockout fixtures whose competitors are still placeholder bracket slots
 *  (e.g. "Round of 32 1 Winner", "Group A 2nd Place") rather than real teams. */
export function tryEspnTeamToCanonical(espnName: string): string | null {
  const mapped = ESPN_OVERRIDES[espnName] ?? espnName;
  return canonical.has(mapped) ? mapped : null;
}

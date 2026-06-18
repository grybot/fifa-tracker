import { readFileSync } from "node:fs";

// One-off: dump every ESPN standings team name next to its canonical match (if any),
// so unmapped names are obvious. Resolve each "??? NEEDS MAPPING" by hand into
// ESPN_OVERRIDES in lib/providers/teamMap.ts. Run: npx tsx scripts/build-team-map.ts
async function main() {
  const canonical: string[] = JSON.parse(
    readFileSync("prisma/seed/reference/teams.json", "utf8"),
  ).map((t: any) => t.name);

  const res = await fetch(
    "https://site.api.espn.com/apis/v2/sports/soccer/fifa.world/standings?season=2026",
    { headers: { "user-agent": "fifa-tracker" } },
  );
  const data = await res.json();
  const espnNames: string[] = (data.children ?? []).flatMap((g: any) =>
    (g.standings?.entries ?? []).map((e: any) => e.team.displayName),
  );

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  const canonByNorm = new Map(canonical.map((c) => [norm(c), c]));

  let unmatched = 0;
  for (const n of [...espnNames].sort()) {
    const match = canonByNorm.get(norm(n));
    if (!match) unmatched++;
    console.log(`${n}\t-> ${match ?? "??? NEEDS MAPPING"}`);
  }
  console.log(`\n${espnNames.length} ESPN teams, ${unmatched} need manual mapping`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

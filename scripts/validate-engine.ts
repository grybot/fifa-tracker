import { readFileSync } from "node:fs";
import { scoreAll, type ParticipantInput, type WorldState } from "@/lib/scoring/engine";

const read = (p: string) => JSON.parse(readFileSync(`prisma/seed/${p}`, "utf8"));
const matchesRaw = read("reference/matches.json");
const fixtureByNo = new Map<number, any>(matchesRaw.map((m: any) => [m.matchNo, m]));
void fixtureByNo; // used for reference; actual matches passed directly

const participants = read("participants.json");
const group = read("group_predictions.json");
const knockout = read("knockout_predictions.json");
const bonus = read("bonus_predictions.json");
const snapshot = read("reference/bonus_actuals_snapshot.json");

const groupBySlug = new Map<string, any[]>();
for (const g of group) (groupBySlug.get(g.slug) ?? groupBySlug.set(g.slug, []).get(g.slug)!).push(g);
const koBySlug = new Map<string, any[]>();
for (const k of knockout) (koBySlug.get(k.slug) ?? koBySlug.set(k.slug, []).get(k.slug)!).push(k);
const bonusBySlug = new Map<string, any>(bonus.map((b: any) => [b.slug, b]));

const inputs: ParticipantInput[] = participants.map((p: any) => ({
  slug: p.slug,
  group: (groupBySlug.get(p.slug) ?? []).map((g) => ({ matchNo: g.matchNo, predHome: g.predHome, predAway: g.predAway })),
  knockout: (koBySlug.get(p.slug) ?? []).map((k) => ({ tier: k.tier, team: k.team })),
  bonus: bonusBySlug.get(p.slug) ?? { bestScoringTeam: null, worstTeam: null, bestThird: null, topScorer: null },
}));

const world: WorldState = {
  matches: matchesRaw.map((m: any) => ({ matchNo: m.matchNo, status: m.status, actualHome: m.actualHome, actualAway: m.actualAway })),
  qualifiers: {}, // knockouts unplayed at snapshot
  bonusActual: snapshot,
};

const scored = new Map(scoreAll(inputs, world).map((s) => [s.slug, s]));
const statusBySlug = new Map<string, string>(participants.map((p: any) => [p.slug, p.seedStatus]));
const checked = participants.filter((p: any) => statusBySlug.get(p.slug) !== "unreconciled");
const failed = checked.filter((p: any) => scored.get(p.slug)!.total !== p.pdfTotal);

console.log(`engine reproduces pdfTotal: ${checked.length - failed.length}/${checked.length}`);
if (failed.length) {
  console.error("MISMATCHES:", failed.slice(0, 20).map((p: any) => `${p.slug}: ${scored.get(p.slug)!.total}!=${p.pdfTotal}`).join(", "));
  process.exit(1);
}

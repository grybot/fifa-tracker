import { readFileSync, writeFileSync } from "node:fs";
import { reconcile } from "@/lib/seed/validate";

const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const base = "prisma/seed";
const participants = read(`${base}/participants.json`);
const preds = read(`${base}/group_predictions.json`);
const matches = read(`${base}/reference/matches.json`);
const bonuses = read(`${base}/bonus_predictions.json`);
const snapshot = read(`${base}/reference/bonus_actuals_snapshot.json`);

const statusBySlug = new Map<string, string>(participants.map((p: any) => [p.slug, p.seedStatus]));
const rows = reconcile(participants, preds, matches, bonuses, snapshot);

// Players explicitly flagged "unreconciled" (e.g. a corrupt pdfTotal in the source sheet)
// are excluded from the pass/fail gate — they are known and recorded, not extraction errors.
const flagged = rows.filter((r) => statusBySlug.get(r.slug) === "unreconciled");
const checked = rows.filter((r) => statusBySlug.get(r.slug) !== "unreconciled");
const failed = checked.filter((r) => !r.ok);

const lines = [
  `# Seed reconciliation (group layer) — ${rows.length} participants`,
  ``,
  `Checked: **${checked.length}** · reconciled: **${checked.length - failed.length}/${checked.length}** · ` +
    `flagged unreconciled (excluded): **${flagged.length}** (${flagged.map((f) => f.slug).join(", ") || "none"})`,
  ``,
  ...(failed.length
    ? ["## Mismatches", "", "| slug | computed | pdfTotal |", "|---|---|---|",
       ...failed.map((r) => `| ${r.slug} | ${r.computed} | ${r.pdfTotal} |`)]
    : ["All checked participants reconcile against their printed PDF total. ✅"]),
];
writeFileSync("docs/seed-reconciliation-report.md", lines.join("\n") + "\n");
console.log(`reconciled ${checked.length - failed.length}/${checked.length} (flagged ${flagged.length}: ${flagged.map((f) => f.slug).join(",") || "none"})`);
if (failed.length) {
  console.error("MISMATCHES:", failed.map((r) => `${r.slug}: ${r.computed}!=${r.pdfTotal}`).join(", "));
  process.exit(1);
}

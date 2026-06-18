# FIFA WC 2026 Tracker — Plan 2: Seed Dataset Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce a clean, validated seed dataset — reference data (teams/groups/72 fixtures/FIFA ratings/frozen actuals) plus every participant's frozen predictions extracted from the monitoring PDF — and an idempotent loader that seeds it into Postgres, with a group-layer checksum that reconciles each participant against their printed PDF total.

**Architecture:** Claude extracts the PDF into JSON seed files under `prisma/seed/`. Pure TS modules score the group layer and validate the extraction against each player's printed total (the checksum). An idempotent `prisma/seed.ts` upserts the JSON into the DB. The heavy per-participant extraction fans out across the PDF's per-participant spreads via a workflow; knockout picks are double-keyed (two independent reads, diffed). Bonus/knockout layers carry no checksum yet (knockouts unplayed) and are validated later as stages resolve.

**Tech Stack:** TypeScript · Zod (seed validation) · tsx (run TS scripts) · Prisma · Vitest · Python+openpyxl (one-off read of the template's FIFA-rating table).

**Spec:** `docs/superpowers/specs/2026-06-18-fifa-world-cup-tracker-design.md` — implements §6 (extraction), §8.1/8.5 (group + settled-bonus scoring used for validation), §10 (golden seed validation), §15 step 2–3 (partial: group-layer gate).

**Source files (read-only):**
- `data/source/World Cup 2026_Monitoring Sheet_260618.pdf` — bracket+results (p1), ranking (p2–3), bonus stats (p4), per-participant detail spreads (p5–34).
- `data/source/World Cup 2026_Final.xlsx` — template; `db_fifarank` = `Settings!B19:C66` (48 teams, FIFA ratings).

**Conventions:** Commit after each task. Seed JSON is the source of truth; the loader is idempotent (re-running never duplicates or overwrites). Extraction values that can't be reconciled are flagged (`seedStatus: "unreconciled"`), never guessed.

---

## Seed file formats (all under `prisma/seed/`)

```jsonc
// reference/teams.json — 48 objects
{ "name": "Germany", "code": "GER", "group": "E", "fifaRating": 1659.0, "aliases": ["Germany"] }

// reference/matches.json — 72 group fixtures (knockout bracket added in a later plan)
{ "matchNo": 1, "stage": "GROUP", "kickoffUtc": "2026-06-11T19:00:00Z",
  "home": "Mexico", "away": "South Africa",
  "actualHome": 2, "actualAway": 0, "status": "FINISHED" }   // actual* null + status SCHEDULED if unplayed as of 2026-06-18

// reference/bonus_actuals_snapshot.json — the bonuses SETTLED as of 2026-06-18 (PDF p4)
{ "highestScoringTeam": "Germany", "worstTeam": "Curaçao",
  "topScorer": null, "bestThird": null }   // top-scorer & best-3rd are provisional (0 pts) at snapshot

// participants.json — ~120 objects
{ "name": "Anastasis Grympogiannis", "displayName": "Anastasis Grympogiannis",
  "company": "Heidmar", "slug": "anastasis-grympogiannis",
  "pdfRank": 5, "pdfTotal": 49, "seedStatus": "ok" }

// group_predictions.json — ~120 × 72 objects
{ "slug": "anastasis-grympogiannis", "matchNo": 1, "predHome": 3, "predAway": 0, "pdfPts": 1 }

// knockout_predictions.json — ~120 × 63 objects (one per picked team per tier)
{ "slug": "anastasis-grympogiannis", "tier": "R32", "team": "Germany" }
// tier ∈ R32(32 picks) | R16(16) | QF(8) | SF(4) | FINALIST(2) | CHAMPION(1)

// bonus_predictions.json — ~120 objects
{ "slug": "anastasis-grympogiannis", "topScorer": "MBAPPE Kylian",
  "bestThird": "Egypt", "bestScoringTeam": "Germany", "worstTeam": "Curaçao" }
```

---

## File Structure

| Path | Responsibility |
|---|---|
| `prisma/seed/reference/teams.json` | 48 teams + group + FIFA rating + aliases |
| `prisma/seed/reference/matches.json` | 72 group fixtures + frozen actuals |
| `prisma/seed/reference/bonus_actuals_snapshot.json` | settled bonus actuals at snapshot |
| `prisma/seed/participants.json` | participant identities + pdfRank/pdfTotal |
| `prisma/seed/group_predictions.json` | per-player group score predictions + pdfPts |
| `prisma/seed/knockout_predictions.json` | per-player knockout team picks |
| `prisma/seed/bonus_predictions.json` | per-player bonus picks |
| `lib/seed/schema.ts` | Zod schemas + TS types for every seed file |
| `lib/seed/schema.test.ts` | schema unit tests |
| `lib/scoring/group.ts` | pure group-stage scorer |
| `lib/scoring/group.test.ts` | group scorer unit tests |
| `lib/seed/validate.ts` | group-layer checksum (predictions+actuals → total vs pdfTotal) |
| `lib/seed/validate.test.ts` | validator unit tests |
| `lib/seed/load.ts` | pure: read+parse+validate all seed files into typed objects |
| `prisma/seed.ts` | idempotent DB loader (upserts) |
| `scripts/validate-seed.ts` | CLI: run the group-layer reconciliation, print + write report |
| `scripts/extract/fifarank.py` | one-off: dump `db_fifarank` → ratings JSON |
| `docs/seed-reconciliation-report.md` | generated reconciliation summary (artifact) |

---

## Task 1: Tooling — Zod, tsx, prisma seed config

**Files:** Modify `package.json`.

- [ ] **Step 1: Install deps**

```bash
cd /Users/anastasisg/Directories/personal-projects/fifa-tracker
npm install zod
npm install -D tsx
```

- [ ] **Step 2: Add the Prisma seed command and a seed script to `package.json`**

Add a top-level `"prisma"` key and two scripts:

```json
"prisma": {
  "seed": "tsx prisma/seed.ts"
},
```
and inside `"scripts"`:
```json
"seed:validate": "tsx scripts/validate-seed.ts",
"seed:load": "prisma db seed",
```

- [ ] **Step 3: Verify**

```bash
npx tsx --eval "console.log('tsx works')"
```
Expected: `tsx works`.

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json
git commit -m "build: add zod + tsx and prisma seed config"
```

---

## Task 2: Seed schemas (Zod) — TDD

**Files:** Create `lib/seed/schema.ts`, `lib/seed/schema.test.ts`.

- [ ] **Step 1: Write the failing test** — `lib/seed/schema.test.ts`

```ts
import { describe, it, expect } from "vitest";
import {
  TeamSchema, MatchSchema, ParticipantSchema, GroupPredictionSchema,
  KnockoutPredictionSchema, BonusPredictionSchema, TIERS,
} from "./schema";

describe("seed schemas", () => {
  it("accepts a valid team", () => {
    expect(() => TeamSchema.parse({ name: "Germany", code: "GER", group: "E", fifaRating: 1659, aliases: ["Germany"] })).not.toThrow();
  });
  it("rejects a team with an invalid group letter", () => {
    expect(() => TeamSchema.parse({ name: "X", group: "Z", aliases: [] })).toThrow();
  });
  it("accepts a finished match and a scheduled match", () => {
    expect(() => MatchSchema.parse({ matchNo: 1, stage: "GROUP", kickoffUtc: "2026-06-11T19:00:00Z", home: "Mexico", away: "South Africa", actualHome: 2, actualAway: 0, status: "FINISHED" })).not.toThrow();
    expect(() => MatchSchema.parse({ matchNo: 9, stage: "GROUP", kickoffUtc: "2026-06-14T00:00:00Z", home: "A", away: "B", actualHome: null, actualAway: null, status: "SCHEDULED" })).not.toThrow();
  });
  it("constrains knockout tier to the six values", () => {
    expect(TIERS).toEqual(["R32", "R16", "QF", "SF", "FINALIST", "CHAMPION"]);
    expect(() => KnockoutPredictionSchema.parse({ slug: "x", tier: "GROUP", team: "Y" })).toThrow();
  });
  it("accepts a participant and a group prediction", () => {
    expect(() => ParticipantSchema.parse({ name: "A B", displayName: "A B", company: "Heidmar", slug: "a-b", pdfRank: 5, pdfTotal: 49, seedStatus: "ok" })).not.toThrow();
    expect(() => GroupPredictionSchema.parse({ slug: "a-b", matchNo: 1, predHome: 3, predAway: 0, pdfPts: 1 })).not.toThrow();
  });
  it("accepts a bonus prediction with nullable fields", () => {
    expect(() => BonusPredictionSchema.parse({ slug: "a-b", topScorer: "MBAPPE Kylian", bestThird: "Egypt", bestScoringTeam: "Germany", worstTeam: "Curaçao" })).not.toThrow();
  });
});
```

- [ ] **Step 2: Run, confirm fail**

```bash
npx vitest run lib/seed/schema.test.ts
```
Expected: FAIL (cannot resolve `./schema`).

- [ ] **Step 3: Implement** — `lib/seed/schema.ts`

```ts
import { z } from "zod";

export const GROUPS = ["A","B","C","D","E","F","G","H","I","J","K","L"] as const;
export const TIERS = ["R32","R16","QF","SF","FINALIST","CHAMPION"] as const;
export type Tier = (typeof TIERS)[number];

export const TeamSchema = z.object({
  name: z.string().min(1),
  code: z.string().optional(),
  group: z.enum(GROUPS).optional(),
  fifaRating: z.number().optional(),
  aliases: z.array(z.string()).default([]),
});

export const MatchSchema = z.object({
  matchNo: z.number().int().positive(),
  stage: z.literal("GROUP"),
  kickoffUtc: z.string().datetime(),
  home: z.string().min(1),
  away: z.string().min(1),
  actualHome: z.number().int().nonnegative().nullable(),
  actualAway: z.number().int().nonnegative().nullable(),
  status: z.enum(["SCHEDULED","LIVE","FINISHED","VOID"]),
});

export const ParticipantSchema = z.object({
  name: z.string().min(1),
  displayName: z.string().min(1),
  company: z.string().nullable().optional(),
  slug: z.string().regex(/^[a-z0-9-]+$/),
  pdfRank: z.number().int().positive().nullable().optional(),
  pdfTotal: z.number().int().nonnegative().nullable().optional(),
  seedStatus: z.enum(["ok","unreconciled"]).default("ok"),
});

export const GroupPredictionSchema = z.object({
  slug: z.string(),
  matchNo: z.number().int().positive(),
  predHome: z.number().int().nonnegative(),
  predAway: z.number().int().nonnegative(),
  pdfPts: z.number().int().nonnegative().nullable().optional(),
});

export const KnockoutPredictionSchema = z.object({
  slug: z.string(),
  tier: z.enum(TIERS),
  team: z.string().min(1),
});

export const BonusPredictionSchema = z.object({
  slug: z.string(),
  topScorer: z.string().nullable(),
  bestThird: z.string().nullable(),
  bestScoringTeam: z.string().nullable(),
  worstTeam: z.string().nullable(),
});

export const BonusActualsSnapshotSchema = z.object({
  highestScoringTeam: z.string().nullable(),
  worstTeam: z.string().nullable(),
  topScorer: z.string().nullable(),
  bestThird: z.string().nullable(),
});

export type Team = z.infer<typeof TeamSchema>;
export type Match = z.infer<typeof MatchSchema>;
export type Participant = z.infer<typeof ParticipantSchema>;
export type GroupPrediction = z.infer<typeof GroupPredictionSchema>;
export type KnockoutPrediction = z.infer<typeof KnockoutPredictionSchema>;
export type BonusPrediction = z.infer<typeof BonusPredictionSchema>;
export type BonusActualsSnapshot = z.infer<typeof BonusActualsSnapshotSchema>;
```

- [ ] **Step 4: Run, confirm pass**

```bash
npx vitest run lib/seed/schema.test.ts
```
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add lib/seed/schema.ts lib/seed/schema.test.ts
git commit -m "feat: zod schemas for seed dataset"
```

---

## Task 2.5: Group-stage scorer — TDD

**Files:** Create `lib/scoring/group.ts`, `lib/scoring/group.test.ts`.

- [ ] **Step 1: Write the failing test** — `lib/scoring/group.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { groupPoints } from "./group";

describe("groupPoints (group-stage rule: +1 correct outcome, +2 more if exact)", () => {
  it("exact correct score = 3", () => {
    expect(groupPoints({ home: 2, away: 0 }, { home: 2, away: 0 })).toBe(3);
  });
  it("right winner, wrong score = 1", () => {
    expect(groupPoints({ home: 3, away: 0 }, { home: 2, away: 0 })).toBe(1);
  });
  it("wrong outcome = 0", () => {
    expect(groupPoints({ home: 0, away: 1 }, { home: 2, away: 0 })).toBe(0);
  });
  it("exact draw = 3", () => {
    expect(groupPoints({ home: 1, away: 1 }, { home: 1, away: 1 })).toBe(3);
  });
  it("correct draw, wrong score = 1", () => {
    expect(groupPoints({ home: 2, away: 2 }, { home: 1, away: 1 })).toBe(1);
  });
  it("away win exact = 3", () => {
    expect(groupPoints({ home: 0, away: 2 }, { home: 0, away: 2 })).toBe(3);
  });
});
```

- [ ] **Step 2: Run, confirm fail**

```bash
npx vitest run lib/scoring/group.test.ts
```
Expected: FAIL (cannot resolve `./group`).

- [ ] **Step 3: Implement** — `lib/scoring/group.ts`

```ts
export type Score = { home: number; away: number };

const outcome = (s: Score): -1 | 0 | 1 => (s.home > s.away ? 1 : s.home < s.away ? -1 : 0);

/** Group-stage points: +1 for correct outcome (W/D/L), +2 more for an exact score. */
export function groupPoints(pred: Score, actual: Score): number {
  if (outcome(pred) !== outcome(actual)) return 0;
  const exact = pred.home === actual.home && pred.away === actual.away;
  return exact ? 3 : 1;
}
```

- [ ] **Step 4: Run, confirm pass**

```bash
npx vitest run lib/scoring/group.test.ts
```
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add lib/scoring/group.ts lib/scoring/group.test.ts
git commit -m "feat: pure group-stage scorer"
```

---

## Task 3: Reference data — FIFA ratings + teams/groups

**Files:** Create `scripts/extract/fifarank.py`, `prisma/seed/reference/teams.json`.

- [ ] **Step 1: Dump the FIFA-rating table from the template** — `scripts/extract/fifarank.py`

```python
import json, sys
import openpyxl

wb = openpyxl.load_workbook(
    "data/source/World Cup 2026_Final.xlsx", data_only=True, read_only=True)
ws = wb["Settings"]
rows = []
for r in range(19, 67):  # db_fifarank = Settings!B19:C66
    name = ws.cell(row=r, column=2).value   # B
    rating = ws.cell(row=r, column=3).value # C
    if name is None:
        continue
    rows.append({"name": str(name).strip(), "fifaRating": float(rating) if rating is not None else None})
json.dump(rows, sys.stdout, ensure_ascii=False, indent=2)
```

Run:
```bash
python3 scripts/extract/fifarank.py > /tmp/fifarank.json && head -8 /tmp/fifarank.json && python3 -c "import json;print(len(json.load(open('/tmp/fifarank.json'))),'teams')"
```
Expected: a JSON array; **48 teams**.

- [ ] **Step 2 (Claude extraction): Build `prisma/seed/reference/teams.json`**

Read PDF p1's group tables (Groups A–L) to get each team's **group letter** and **PDF display name**. Merge with the FIFA ratings from Step 1 (match by name; record any name that doesn't join). For each of the 48 teams emit `{name, code?, group, fifaRating, aliases:[]}`. Use the PDF name as `name`; seed `aliases` with the PDF name (API aliases are added in the Sync plan). Assign `code` from the standard 3-letter FIFA code where obvious; otherwise omit.

- [ ] **Step 3: Verify the reference teams**

```bash
node -e "const t=require('./prisma/seed/reference/teams.json'); const g={}; for(const x of t){g[x.group]=(g[x.group]||0)+1}; console.log('teams',t.length); console.log('groups',g); console.log('missing rating', t.filter(x=>x.fifaRating==null).map(x=>x.name));"
```
Expected: **48 teams**, **12 groups (A–L) with 4 each**, and an empty (or explained) missing-rating list.

- [ ] **Step 4: Commit**

```bash
git add scripts/extract/fifarank.py prisma/seed/reference/teams.json
git commit -m "feat: seed reference teams (groups + FIFA ratings)"
```

---

## Task 4: Reference data — 72 group fixtures + frozen actuals

**Files:** Create `prisma/seed/reference/matches.json`, `prisma/seed/reference/bonus_actuals_snapshot.json`.

- [ ] **Step 1 (Claude extraction): Build `matches.json`**

From PDF p1's "Group Stage" schedule (matches 1–72): for each, emit `{matchNo, stage:"GROUP", kickoffUtc, home, away, actualHome, actualAway, status}`. Kickoff times on p1 are **Athens local** → convert to UTC (Athens = UTC+3 for the whole tournament). For matches already played as of 2026-06-18, read the embedded actual score and set `status:"FINISHED"`; for unplayed matches set `actualHome:null, actualAway:null, status:"SCHEDULED"`. Team names MUST match `teams.json` names exactly (cross-check).

- [ ] **Step 2 (Claude extraction): Build `bonus_actuals_snapshot.json`**

From PDF p4 stats sheet, record the settled group-stage bonuses: `highestScoringTeam` (e.g. "Germany"), `worstTeam` (e.g. "Curaçao"); set `topScorer` and `bestThird` to `null` (provisional/0 pts at snapshot, even though p4 shows current leaders — they are not yet awarded points).

- [ ] **Step 3: Verify**

```bash
node -e "const m=require('./prisma/seed/reference/matches.json'); const teams=new Set(require('./prisma/seed/reference/teams.json').map(t=>t.name)); console.log('fixtures',m.length); console.log('finished',m.filter(x=>x.status==='FINISHED').length); const bad=m.flatMap(x=>[x.home,x.away]).filter(n=>!teams.has(n)); console.log('unknown team names', [...new Set(bad)]);"
```
Expected: **72 fixtures**, a plausible finished count (the played matches as of 2026-06-18), and an **empty** unknown-team-names list.

- [ ] **Step 4: Commit**

```bash
git add prisma/seed/reference/matches.json prisma/seed/reference/bonus_actuals_snapshot.json
git commit -m "feat: seed reference fixtures + frozen actuals + bonus snapshot"
```

---

## Task 5: Group-layer validation harness — TDD

**Files:** Create `lib/seed/validate.ts`, `lib/seed/validate.test.ts`.

The checksum: each player's expected `pdfTotal` (at snapshot) = Σ `groupPoints` over matches they predicted **that are FINISHED** + 16 if their `bestScoringTeam` == snapshot `highestScoringTeam` + 16 if their `worstTeam` == snapshot `worstTeam`. (Knockout/top-scorer/best-3rd contribute 0 at snapshot.)

- [ ] **Step 1: Write the failing test** — `lib/seed/validate.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { computeGroupLayerTotal, reconcile } from "./validate";

const matches = [
  { matchNo: 1, status: "FINISHED", actualHome: 2, actualAway: 0 },
  { matchNo: 2, status: "FINISHED", actualHome: 1, actualAway: 1 },
  { matchNo: 3, status: "SCHEDULED", actualHome: null, actualAway: null },
] as any;

const preds = [
  { slug: "p1", matchNo: 1, predHome: 2, predAway: 0 }, // exact => 3
  { slug: "p1", matchNo: 2, predHome: 0, predAway: 0 }, // correct draw, wrong score => 1
  { slug: "p1", matchNo: 3, predHome: 1, predAway: 0 }, // unplayed => 0
] as any;

const snapshot = { highestScoringTeam: "Germany", worstTeam: "Curaçao", topScorer: null, bestThird: null };

describe("computeGroupLayerTotal", () => {
  it("sums finished-match points and settled bonuses", () => {
    const bonus = { slug: "p1", topScorer: null, bestThird: null, bestScoringTeam: "Germany", worstTeam: "Brazil" } as any;
    // 3 + 1 + 0 + 16 (highest-scoring hit) + 0 (worst miss) = 20
    expect(computeGroupLayerTotal("p1", preds, matches, bonus, snapshot)).toBe(20);
  });
});

describe("reconcile", () => {
  it("flags players whose computed total != pdfTotal", () => {
    const participants = [{ slug: "p1", pdfTotal: 20 }, { slug: "p2", pdfTotal: 99 }] as any;
    const bonuses = [
      { slug: "p1", bestScoringTeam: "Germany", worstTeam: "Brazil", topScorer: null, bestThird: null },
      { slug: "p2", bestScoringTeam: null, worstTeam: null, topScorer: null, bestThird: null },
    ] as any;
    const report = reconcile(participants, preds, matches, bonuses, snapshot);
    expect(report.find((r) => r.slug === "p1")!.ok).toBe(true);
    expect(report.find((r) => r.slug === "p2")!.ok).toBe(false);
  });
});
```

- [ ] **Step 2: Run, confirm fail**

```bash
npx vitest run lib/seed/validate.test.ts
```
Expected: FAIL (cannot resolve `./validate`).

- [ ] **Step 3: Implement** — `lib/seed/validate.ts`

```ts
import { groupPoints } from "@/lib/scoring/group";

type MatchLite = { matchNo: number; status: string; actualHome: number | null; actualAway: number | null };
type PredLite = { slug: string; matchNo: number; predHome: number; predAway: number };
type BonusLite = { slug: string; bestScoringTeam: string | null; worstTeam: string | null };
type SnapshotLite = { highestScoringTeam: string | null; worstTeam: string | null };
type ParticipantLite = { slug: string; pdfTotal?: number | null };

export function computeGroupLayerTotal(
  slug: string,
  preds: PredLite[],
  matches: MatchLite[],
  bonus: BonusLite | undefined,
  snapshot: SnapshotLite
): number {
  const byNo = new Map(matches.map((m) => [m.matchNo, m]));
  let total = 0;
  for (const p of preds) {
    if (p.slug !== slug) continue;
    const m = byNo.get(p.matchNo);
    if (!m || m.status !== "FINISHED" || m.actualHome == null || m.actualAway == null) continue;
    total += groupPoints({ home: p.predHome, away: p.predAway }, { home: m.actualHome, away: m.actualAway });
  }
  if (bonus) {
    if (snapshot.highestScoringTeam && bonus.bestScoringTeam === snapshot.highestScoringTeam) total += 16;
    if (snapshot.worstTeam && bonus.worstTeam === snapshot.worstTeam) total += 16;
  }
  return total;
}

export type ReconcileRow = { slug: string; computed: number; pdfTotal: number | null; ok: boolean };

export function reconcile(
  participants: ParticipantLite[],
  preds: PredLite[],
  matches: MatchLite[],
  bonuses: BonusLite[],
  snapshot: SnapshotLite
): ReconcileRow[] {
  const bonusBySlug = new Map(bonuses.map((b) => [b.slug, b]));
  return participants.map((pt) => {
    const computed = computeGroupLayerTotal(pt.slug, preds, matches, bonusBySlug.get(pt.slug), snapshot);
    const pdfTotal = pt.pdfTotal ?? null;
    return { slug: pt.slug, computed, pdfTotal, ok: pdfTotal != null && computed === pdfTotal };
  });
}
```

- [ ] **Step 4: Run, confirm pass**

```bash
npx vitest run lib/seed/validate.test.ts
```
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add lib/seed/validate.ts lib/seed/validate.test.ts
git commit -m "feat: group-layer checksum validator"
```

---

## Task 6: Participant extraction — predictions for all ~120 players

**Files:** Create `scripts/extract/extract_pdf.py`, `prisma/seed/participants.json`, `group_predictions.json`, `knockout_predictions.json`, `bonus_predictions.json`.

> **APPROACH PIVOT (2026-06-18):** the monitoring PDF turned out to have a clean **text layer**
> (verified with `pdftotext`/`pdfplumber`). So this task is done with a small, exact **pdfplumber
> extractor** rather than vision — the printed per-match `Pts`, per-player totals, and settled-bonus
> answers give multiple built-in cross-checks. This supersedes the earlier "Claude reads by eye /
> fan-out workflow" framing. Exactness matters (real prize money) and the extractor is re-runnable
> for future PDF updates.

This is performed by a pdfplumber extractor over the PDF's per-participant spreads (p5–34,
~7–8 players per 2-page spread; odd page = group grid, even page = knockout + bonus).

- [ ] **Step 1: Map spreads to page ranges and participants**

Read the header row of each odd page (5,7,9,…) to list the participant name + company per column and which 2-page spread covers them. Produce a manifest `[{spreadIndex, pages:[odd,even], players:[{name,company}]}]`. Cross-check the player set/order against the ranking (PDF p2–3) so no participant is missed (~116–120 total).

- [ ] **Step 2: Extract group predictions per spread (with checksum)**

For each spread's **group page**: for each player column, read all 72 matches' predicted `(home, away)` and the printed per-match `Pts`. Emit `group_predictions.json` rows `{slug, matchNo, predHome, predAway, pdfPts}`. Slugs come from Step-1 names via the slug rule (`kebab-case(displayName)`, numeric suffix on collision). Read the printed **bottom total** into `participants.json` `pdfTotal`, and `pdfRank` from the ranking page.

- [ ] **Step 3: Extract knockout + bonus per spread, DOUBLE-KEYED**

For each spread's **knockout/bonus page**: read the six stage lists (R32=32, R16=16, QF=8, SF=4, FINALIST=2, CHAMPION=1) and the four bonus picks per player. Do this **twice independently** (two separate agent reads) and **diff**; any cell that differs gets a third read. Emit `knockout_predictions.json` (one row per `{slug,tier,team}`) and `bonus_predictions.json`. Assert each player has exactly 32/16/8/4/2/1 knockout rows per tier and that every team name matches `teams.json`.

- [ ] **Step 4: Verify structural integrity**

```bash
node -e "
const P=require('./prisma/seed/participants.json'), G=require('./prisma/seed/group_predictions.json'), K=require('./prisma/seed/knockout_predictions.json'), B=require('./prisma/seed/bonus_predictions.json');
const teams=new Set(require('./prisma/seed/reference/teams.json').map(t=>t.name));
const slugs=new Set(P.map(p=>p.slug));
console.log('participants',P.length,'uniqueSlugs',slugs.size);
const gBySlug={}; for(const r of G){gBySlug[r.slug]=(gBySlug[r.slug]||0)+1}
console.log('players w/ !=72 group preds', Object.entries(gBySlug).filter(([,n])=>n!==72));
const need={R32:32,R16:16,QF:8,SF:4,FINALIST:2,CHAMPION:1};
const kc={}; for(const r of K){kc[r.slug]=kc[r.slug]||{};kc[r.slug][r.tier]=(kc[r.slug][r.tier]||0)+1}
let badK=[]; for(const s of slugs){for(const t in need){if((kc[s]?.[t]||0)!==need[t])badK.push([s,t,kc[s]?.[t]||0])}}
console.log('knockout count mismatches', badK.slice(0,20), 'total', badK.length);
const badTeam=K.filter(r=>!teams.has(r.team)).map(r=>r.team);
console.log('unknown knockout teams',[...new Set(badTeam)].slice(0,20));
console.log('bonus rows', B.length);
"
```
Expected: unique slugs == participants; **no** players with ≠72 group preds; **no** knockout count mismatches; **no** unknown team names; bonus rows == participants.

- [ ] **Step 5: Commit**

```bash
git add prisma/seed/participants.json prisma/seed/group_predictions.json prisma/seed/knockout_predictions.json prisma/seed/bonus_predictions.json
git commit -m "feat: extract all participant predictions from monitoring PDF"
```

---

## Task 7: Reconciliation — run the checksum, fix or flag

**Files:** Create `scripts/validate-seed.ts`, `docs/seed-reconciliation-report.md`; possibly modify the seed JSON.

- [ ] **Step 1: Implement the CLI** — `scripts/validate-seed.ts`

```ts
import { readFileSync, writeFileSync } from "node:fs";
import { reconcile } from "@/lib/seed/validate";

const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const base = "prisma/seed";
const participants = read(`${base}/participants.json`);
const preds = read(`${base}/group_predictions.json`);
const matches = read(`${base}/reference/matches.json`);
const bonuses = read(`${base}/bonus_predictions.json`);
const snapshot = read(`${base}/reference/bonus_actuals_snapshot.json`);

const rows = reconcile(participants, preds, matches, bonuses, snapshot);
const failed = rows.filter((r) => !r.ok);
const lines = [
  `# Seed reconciliation (group layer) — ${rows.length} participants`,
  ``,
  `Reconciled: **${rows.length - failed.length}/${rows.length}**`,
  ``,
  ...(failed.length ? ["## Mismatches", "", "| slug | computed | pdfTotal |", "|---|---|---|",
    ...failed.map((r) => `| ${r.slug} | ${r.computed} | ${r.pdfTotal} |`)] : ["All participants reconcile. ✅"]),
];
writeFileSync("docs/seed-reconciliation-report.md", lines.join("\n") + "\n");
console.log(`reconciled ${rows.length - failed.length}/${rows.length}`);
if (failed.length) { console.error("MISMATCHES:", failed.map((r) => `${r.slug}: ${r.computed}≠${r.pdfTotal}`).join(", ")); process.exit(1); }
```

- [ ] **Step 2: Run reconciliation**

```bash
npm run seed:validate
```
Expected (target): `reconciled <N>/<N>` with exit 0.

- [ ] **Step 3: Fix mismatches**

For each mismatched slug, re-read that player's group page + bottom total in the PDF, correct the offending `group_predictions.json` / `participants.json` / `bonus_predictions.json` values, and re-run Step 2. If a player still cannot reconcile after re-reads, set their `seedStatus` to `"unreconciled"` in `participants.json` (do not guess) and leave them listed in the report.

- [ ] **Step 4: Commit**

```bash
git add scripts/validate-seed.ts docs/seed-reconciliation-report.md prisma/seed
git commit -m "feat: seed reconciliation CLI + group-layer validation report"
```

---

## Task 8: Idempotent seed loader

**Files:** Create `lib/seed/load.ts`, `prisma/seed.ts`.

- [ ] **Step 1: Implement the typed loader** — `lib/seed/load.ts`

```ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  TeamSchema, MatchSchema, ParticipantSchema, GroupPredictionSchema,
  KnockoutPredictionSchema, BonusPredictionSchema, BonusActualsSnapshotSchema,
} from "./schema";
import { z } from "zod";

const dir = join(process.cwd(), "prisma", "seed");
const readJson = (p: string) => JSON.parse(readFileSync(join(dir, p), "utf8"));
const arr = <T>(schema: z.ZodType<T>, p: string): T[] => z.array(schema).parse(readJson(p));

export function loadSeed() {
  return {
    teams: arr(TeamSchema, "reference/teams.json"),
    matches: arr(MatchSchema, "reference/matches.json"),
    bonusSnapshot: BonusActualsSnapshotSchema.parse(readJson("reference/bonus_actuals_snapshot.json")),
    participants: arr(ParticipantSchema, "participants.json"),
    groupPreds: arr(GroupPredictionSchema, "group_predictions.json"),
    knockoutPreds: arr(KnockoutPredictionSchema, "knockout_predictions.json"),
    bonusPreds: arr(BonusPredictionSchema, "bonus_predictions.json"),
  };
}
```

- [ ] **Step 2: Implement the DB loader** — `prisma/seed.ts`

```ts
import { PrismaClient } from "@prisma/client";
import { loadSeed } from "../lib/seed/load";

const prisma = new PrismaClient();

async function main() {
  const seed = loadSeed();

  // Teams (idempotent upsert by unique name)
  for (const t of seed.teams) {
    await prisma.team.upsert({
      where: { name: t.name },
      update: { code: t.code, group: t.group, fifaRating: t.fifaRating, aliases: t.aliases },
      create: { name: t.name, code: t.code, group: t.group, fifaRating: t.fifaRating, aliases: t.aliases },
    });
  }
  const teamId = new Map((await prisma.team.findMany()).map((t) => [t.name, t.id]));

  // Companies (unique names from participants)
  const companies = [...new Set(seed.participants.map((p) => p.company).filter(Boolean) as string[])];
  for (const name of companies) {
    await prisma.company.upsert({ where: { name }, update: {}, create: { name } });
  }
  const companyId = new Map((await prisma.company.findMany()).map((c) => [c.name, c.id]));

  // Matches (idempotent by unique matchNo)
  for (const m of seed.matches) {
    await prisma.match.upsert({
      where: { matchNo: m.matchNo },
      update: {
        kickoffUtc: new Date(m.kickoffUtc), homeTeamId: teamId.get(m.home)!, awayTeamId: teamId.get(m.away)!,
        homeGoals: m.actualHome, awayGoals: m.actualAway, status: m.status as any,
      },
      create: {
        matchNo: m.matchNo, stage: "GROUP", kickoffUtc: new Date(m.kickoffUtc),
        homeTeamId: teamId.get(m.home)!, awayTeamId: teamId.get(m.away)!,
        homeGoals: m.actualHome, awayGoals: m.actualAway, status: m.status as any,
      },
    });
  }
  const matchId = new Map((await prisma.match.findMany()).map((m) => [m.matchNo!, m.id]));

  // Participants (idempotent by unique slug) — predictions are immutable, so create-or-update identity only
  for (const p of seed.participants) {
    await prisma.participant.upsert({
      where: { slug: p.slug },
      update: { name: p.name, displayName: p.displayName, companyId: p.company ? companyId.get(p.company) : null, pdfRank: p.pdfRank ?? null, pdfTotal: p.pdfTotal ?? null, seedStatus: p.seedStatus },
      create: { name: p.name, displayName: p.displayName, slug: p.slug, companyId: p.company ? companyId.get(p.company) : null, pdfRank: p.pdfRank ?? null, pdfTotal: p.pdfTotal ?? null, seedStatus: p.seedStatus },
    });
  }
  const pid = new Map((await prisma.participant.findMany()).map((p) => [p.slug, p.id]));

  // Group predictions (composite PK [participantId, matchId])
  for (const g of seed.groupPreds) {
    const participantId = pid.get(g.slug)!, mId = matchId.get(g.matchNo)!;
    await prisma.groupPrediction.upsert({
      where: { participantId_matchId: { participantId, matchId: mId } },
      update: { predHome: g.predHome, predAway: g.predAway, pdfPts: g.pdfPts ?? null },
      create: { participantId, matchId: mId, predHome: g.predHome, predAway: g.predAway, pdfPts: g.pdfPts ?? null },
    });
  }

  // Knockout predictions (composite PK [participantId, tier, teamId])
  for (const k of seed.knockoutPreds) {
    const participantId = pid.get(k.slug)!, tId = teamId.get(k.team)!;
    await prisma.knockoutPrediction.upsert({
      where: { participantId_tier_teamId: { participantId, tier: k.tier as any, teamId: tId } },
      update: {}, create: { participantId, tier: k.tier as any, teamId: tId },
    });
  }

  // Bonus predictions (PK participantId)
  for (const b of seed.bonusPreds) {
    const participantId = pid.get(b.slug)!;
    await prisma.bonusPrediction.upsert({
      where: { participantId },
      update: { topScorerName: b.topScorer, bestThirdTeamId: b.bestThird ? teamId.get(b.bestThird) : null, bestScoringTeamId: b.bestScoringTeam ? teamId.get(b.bestScoringTeam) : null, worstTeamId: b.worstTeam ? teamId.get(b.worstTeam) : null },
      create: { participantId, topScorerName: b.topScorer, bestThirdTeamId: b.bestThird ? teamId.get(b.bestThird) : null, bestScoringTeamId: b.bestScoringTeam ? teamId.get(b.bestScoringTeam) : null, worstTeamId: b.worstTeam ? teamId.get(b.worstTeam) : null },
    });
  }

  console.log(`seeded: ${seed.teams.length} teams, ${seed.matches.length} matches, ${seed.participants.length} participants`);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
```

- [ ] **Step 3: Run the seed against the dev DB**

```bash
npm run seed:load
```
Expected: `seeded: 48 teams, 72 matches, <N> participants`.

- [ ] **Step 4: Run it AGAIN to prove idempotency**

```bash
npm run seed:load && node -e "const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{console.log('teams',await p.team.count(),'matches',await p.match.count(),'participants',await p.participant.count(),'groupPreds',await p.groupPrediction.count(),'knockoutPreds',await p.knockoutPrediction.count());await p.\$disconnect()})()"
```
Expected: identical counts after the second run (no duplication); groupPreds ≈ participants×72, knockoutPreds ≈ participants×63.

- [ ] **Step 5: Commit**

```bash
git add lib/seed/load.ts prisma/seed.ts
git commit -m "feat: idempotent seed loader (json -> postgres)"
```

---

## Task 9: Integration test for the loader

**Files:** Create `tests/seed-load.test.ts`.

- [ ] **Step 1: Write the test**

```ts
import { describe, it, expect, afterAll } from "vitest";
import { loadSeed } from "@/lib/seed/load";

describe("seed dataset integrity", () => {
  const seed = loadSeed();

  it("has 48 teams across 12 groups of 4", () => {
    expect(seed.teams).toHaveLength(48);
    const counts = seed.teams.reduce<Record<string, number>>((a, t) => ((a[t.group ?? "?"] = (a[t.group ?? "?"] || 0) + 1), a), {});
    expect(Object.keys(counts).sort()).toEqual(["A","B","C","D","E","F","G","H","I","J","K","L"]);
    expect(Object.values(counts).every((n) => n === 4)).toBe(true);
  });

  it("has 72 group fixtures with matching team names", () => {
    expect(seed.matches).toHaveLength(72);
    const names = new Set(seed.teams.map((t) => t.name));
    for (const m of seed.matches) { expect(names.has(m.home)).toBe(true); expect(names.has(m.away)).toBe(true); }
  });

  it("has unique participant slugs and 72 group preds each", () => {
    const slugs = seed.participants.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    const byc = seed.groupPreds.reduce<Record<string, number>>((a, g) => ((a[g.slug] = (a[g.slug] || 0) + 1), a), {});
    for (const s of slugs) expect(byc[s]).toBe(72);
  });

  it("has the correct knockout pick counts per tier", () => {
    const need = { R32: 32, R16: 16, QF: 8, SF: 4, FINALIST: 2, CHAMPION: 1 } as const;
    const byc: Record<string, Record<string, number>> = {};
    for (const k of seed.knockoutPreds) { (byc[k.slug] ||= {})[k.tier] = ((byc[k.slug] ||= {})[k.tier] || 0) + 1; }
    for (const p of seed.participants) for (const [t, n] of Object.entries(need)) expect(byc[p.slug]?.[t] ?? 0).toBe(n);
  });
});
```

- [ ] **Step 2: Run**

```bash
npx vitest run tests/seed-load.test.ts
```
Expected: all pass.

- [ ] **Step 3: Commit**

```bash
git add tests/seed-load.test.ts
git commit -m "test: seed dataset integrity checks"
```

---

## Self-Review

- **Spec coverage:** §6 extraction (Tasks 3,4,6 + double-key/checksum), §8.1 group scorer (Task 2.5), §8.5 settled-bonus actuals (Task 4), §10 golden group-layer validation (Tasks 5,7), §7 schema fields populated by the loader (Task 8). Knockout/top-scorer/best-3rd scoring + StageQualifier/BonusActual derivation are **out of scope** (Plan 3, scoring engine).
- **Placeholder scan:** the only non-code tasks (3,4,6) are Claude-performed extraction with concrete verification commands; no TBDs.
- **Type consistency:** `groupPoints(Score,Score)` used by `validate.ts`; `loadSeed()` shape consumed by `prisma/seed.ts` and `tests/seed-load.test.ts`; tier set `{R32,R16,QF,SF,FINALIST,CHAMPION}` consistent across schema, extraction, loader, tests; Prisma upsert `where` names (`participantId_matchId`, `participantId_tier_teamId`) match the composite keys defined in Plan 1's schema.
- **Known caveats:** (a) the checksum validates only the group layer + 2 settled bonuses (knockout/top-scorer/best-3rd are unplayed → 0 pts at snapshot), per spec §6; (b) extraction accuracy on the knockout layer relies on double-keying since it has no checksum yet; (c) `prisma/seed.ts` assumes every prediction's team/match name resolves in the reference maps — the Task 6 Step 4 structural check guarantees this before loading.

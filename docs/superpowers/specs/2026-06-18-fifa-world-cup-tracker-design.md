# FIFA World Cup 2026 — Live Bet Tracker — Design Spec

**Date:** 2026-06-18
**Status:** Draft v2 (hardened by 7-lens adversarial review; pending user review)
**Repo:** `personal-projects/fifa-tracker`

> v2 incorporates a multi-lens review that inspected the source `.xlsx` and PDF directly.
> Key corrections vs v1: knockout picks are per-team lists; bonus tie-breaks come from the
> template's `Bonus Calc` sheet; FIFA ranking is already in the template; Railway cron is a
> one-shot container (not HTTP); schema needs real keys + several new tables.

---

## 1. Goal

A quirky, individually-accessible web app that tracks an office FIFA World Cup 2026 betting pool
**live** — recomputing every participant's standing as real match results arrive, rather than
waiting for the organizer's periodic PDF "monitoring sheet".

Each participant's predictions are **frozen** at the first kickoff (Thu 11 Jun 2026 22:00 Athens).
The only moving input afterwards is the **actual tournament outcome**. Capture every participant's
frozen predictions once (Claude reads the PDF), feed live actuals from a sports API, and recompute
the full leaderboard continuously.

**Freshness target:** leaderboard reflects an API update within ~2 minutes during live windows;
the UI always shows the true data age ("updated 90s ago"). We do **not** promise real-time.

## 2. Context & inputs

- **The bet:** ~116–120 participants (pin exact count from the seed), €20 entry. Prizes apply
  because entrants > 100 → top-10 payout: 1st €900, 2nd €400, 3rd €220, 4th €140, 5th €100,
  6th €80, 7th €60, 8th & 9th €40, 10th = entry-fee refund. Tie-split policy in §8.6.
- **Template** (`World Cup 2026_Final.xlsx`): the blank submission form. Sheets: *Participant
  Info* (full name, **email**, company), *2026 World Cup* (group scores in cols F/G; knockout
  **score** predictions in BM/BT/CA/CH/CO with penalty sub-cols; the **team** advancing is
  *derived* by bracket formulas in BL/BS/BZ/CG/CN — see §8.2), *Bonus Bets*, plus helper sheets
  *Bonus Calc*, *3rd places*, *Settings* (contains `db_fifarank` = `Settings!B19:C66`, the
  48-team FIFA rating table the bonuses use).
- **Monitoring PDF** (`World Cup 2026_Monitoring Sheet_260618.pdf`, 34 pages): organizer snapshot.
  - p1: bracket + actual results to date + a "3rd places" box.
  - p2–3: full ranking (~116 players; standard competition ranking with ties, e.g. 5,5,5,5,5→10).
  - p4: bonus-bet **stats sheet** — current actuals (Top scorer: Messi 3; Worst: Curaçao;
    Best 3rd: Japan; Highest-scoring: Germany 7). This is the ground-truth for the §10 bonus check.
  - p5–34: **per-participant detail spreads** (~7–8 players per 2 pages): full group score
    predictions (per-match Pts printed), the six knockout pick **lists**, the four bonus picks
    (per-row Pts printed), and a single **bottom total**. Actual group results are embedded per row.
- Today (2026-06-18) the tournament is **mid group-stage**; knockouts start ~Jun 28–29. A sports
  API gives genuinely live group data now.

## 3. Locked decisions (from brainstorming)

| Decision | Choice |
|---|---|
| Deliverable | Full-stack web app, individually accessible, full leaderboard, quirky tone |
| "My Results vs Actual Results" | Core feature — per-participant comparison |
| Source of truth | **Live engine is the in-app scorer.** API feeds actuals; PDF seeds frozen predictions + provides validation snapshots only |
| Build approach | Full-stack from the start |
| Extraction | **Claude is the extractor** — reads the PDF directly, emits a clean seed dataset. No parser code |
| Stack | Next.js (App Router) + Prisma + Railway Postgres, single repo; sync triggered by a separate cron service (see §12) |
| Hosting | Railway |

## 4. Non-goals

- Not the *official* scorer — prize money is decided by the organizer's sheet. This is the live
  in-app companion (decision accepted).
- No user accounts. Access = shared-passphrase gate (§11) + per-participant slug URLs.
- No editing of predictions in-app (frozen). No payments.
- No programmatic PDF parsing — Claude re-extracts deltas if a fresh sheet ever arrives.
- No third-place play-off prediction tier (not a bet); that fixture is ingested for display only.

## 5. Architecture

```
ONE-TIME SEED (Claude reads PDF) ─▶ seed dataset (participants, frozen predictions, bonus picks,
                                     reference teams/groups/72 fixtures, FIFA ranks, frozen
                                     PDF actuals for validation)
                                        │ prisma migrate deploy + seed-if-empty
cron service (one-shot) ── POST ──▶ web /api/sync ──▶ Postgres ──▶ React UI
  (every 5 min; curl)    (Bearer)    │ pull API (fixtures, events/scorers, standings)
                                     │ upsert matches/standings/scorers
                                     │ derive StageQualifier + BonusActual
                                     │ run scoring engine (advisory-locked, single txn)
                                     └ snapshot RankSnapshot + ParticipantScore
```

**Modules:** (1) seed dataset, (2) Postgres schema, (3) **scoring engine** (pure function),
(4) **bonus/qualifier derivation** (best-thirds, bonus actuals), (5) **ResultsProvider** (API
abstraction), (6) **sync** (`/api/sync` + cron), (7) **React UI**.

## 6. Data extraction plan (Claude as extractor)

Per player there are ≈ **211 values**: 72 group matches × 2 (home/away) = **144** numbers,
**63** knockout team picks (R32=32, R16=16, QF=8, SF=4, Finalists=2, Champion=1), **4** bonus
picks. ≈ **25,000** values across ~120 players.

**Knockout picks are read from the PDF detail stage lists** (the authoritative, human-readable
six sections), *not* from template score columns. (In the workbook the team is derived by bracket
formulas BL/BS/BZ/CG/CN; BM/BT/CA/CH/CO are predicted scores; column CV is unused — ignore it.)

**Checksum reality (critical).** The PDF prints one bottom total per player. **Today that total
reflects only group-stage points + the two already-settled GROUP bonuses** (highest-scoring team,
worst team); all six knockout sections and the top-scorer/best-3rd bonus rows print **Pts = 0**.
So the printed total checksums only the **group layer (~24% of values)**. The 63 knockout picks +
2 unresolved bonus picks (~76%, and the highest-value data) have **no checksum at seed time**.

**Two-tier extraction + validation:**
- **Tier 1 — group + settled bonuses (checksummed now).** Extract group score predictions and the
  two settled bonus picks. Also extract the PDF's printed **per-match Pts** and the **frozen actual
  group results**. Reconstruct a synthetic subtotal (group + settled-bonus) and assert it equals
  the printed total; additionally diff the engine's recomputed per-match Pts cell-by-cell against
  the PDF's printed per-match Pts. Target: 100% of players reconcile (the group layer is fully
  determined). Unreconciled players → re-read; if still failing, mark `seedStatus='unreconciled'`
  and badge them in the UI. A reconciliation report is a build artifact.
- **Tier 2 — knockout + unsettled bonuses (no checksum yet).** **Double-key** (extract twice and
  diff; third read on mismatches). Bracket order is identical across players, so column position is
  itself a validator. Spot-check a random 10% fully against the PDF. **Deferred validation:** as
  each stage resolves, re-run the engine and confirm cumulative totals still track the organizer's
  then-current printed total; record per-stage validation status per player.

**Privacy:** **do not extract email** into the seed/DB (keeps the public DB clean; link
distribution is handled out-of-band by the organizer's original mailout — see §11).

**Output files:** `participants.json` `{name, displayName, company, slug, pdfRank, pdfTotal,
seedStatus}`; `group_predictions.json` `{slug, matchNo, predHome, predAway, pdfPts}`;
`knockout_predictions.json` one record per `{slug, tier, team}`; `bonus_predictions.json`
`{slug, topScorer, bestThird, bestScoringTeam, worstTeam}`; `reference/teams.json`
(48 teams + group + FIFA rating from `db_fifarank` + name aliases); `reference/matches.json`
(72 group fixtures with numbers/dates + bracket structure + **frozen actual results as of
2026-06-18** for validation).

## 7. Data model (Prisma)

Two enums (do **not** conflate match stages with prediction tiers):

```prisma
enum MatchStage    { GROUP R32 R16 QF SF FINAL THIRD }       // THIRD = 3rd-place play-off (display only)
enum PredictionTier { R32 R16 QF SF FINALIST CHAMPION }       // the six bet tiers
enum MatchStatus    { SCHEDULED LIVE FINISHED VOID }
enum DecidedBy      { REGULAR EXTRA_TIME PENALTIES }

model Team {
  id Int @id @default(autoincrement())
  name String @unique
  code String?
  group String?               // A..L
  fifaRating Float?           // from db_fifarank; bonus tie-breaks
  aliases String[]            // API/PDF name variants, normalized
}

model Company { id Int @id @default(autoincrement()); name String @unique
                participants Participant[] }

model Participant {
  id Int @id @default(autoincrement())
  name String; displayName String
  slug String @unique          // kebab(displayName) + numeric suffix on collision
  companyId Int?; company Company? @relation(fields: [companyId], references: [id])
  pdfRank Int?; pdfTotal Int?   // validation only
  seedStatus String @default("ok")   // ok | unreconciled
  // NO email field (privacy)
  groupPreds GroupPrediction[]; knockoutPreds KnockoutPrediction[]; bonusPred BonusPrediction?
  score ParticipantScore?
}

model Match {
  id Int @id @default(autoincrement())
  externalId String? @unique           // API id; upsert key
  stage MatchStage
  matchNo Int? @unique                 // 1..72 group ordering (PDF)
  kickoffUtc DateTime
  homeTeamId Int; awayTeamId Int
  homeGoals Int?; awayGoals Int?
  status MatchStatus @default(SCHEDULED)
  decidedBy DecidedBy?
  winnerTeamId Int?                    // on-field winner (null = draw/unfinished)
  advancedTeamId Int?                  // knockout: team that progresses (handles penalties)
  @@index([stage]); @@index([status])
}

model GroupPrediction {
  participantId Int; matchId Int; predHome Int; predAway Int; pdfPts Int?
  participant Participant @relation(fields: [participantId], references: [id])
  match Match @relation(fields: [matchId], references: [id])
  @@id([participantId, matchId]); @@index([participantId])
}

model KnockoutPrediction {                 // one row per picked team per tier
  participantId Int; tier PredictionTier; teamId Int
  participant Participant @relation(fields: [participantId], references: [id])
  @@id([participantId, tier, teamId]); @@index([participantId])
  // expect 32/16/8/4/2/1 rows per participant per tier (R32..CHAMPION)
}

model BonusPrediction {                    // one row per participant
  participantId Int @id
  participant Participant @relation(fields: [participantId], references: [id])
  topScorerPlayerId Int?; topScorerName String?
  bestThirdTeamId Int?; bestScoringTeamId Int?; worstTeamId Int?
}

model GroupStanding {                       // from API each sync
  teamId Int @id; group String
  played Int; won Int; draw Int; lost Int; gf Int; ga Int; gd Int; points Int; groupRank Int
}

model StageQualifier {                      // derived actual stage sets (membership tests)
  tier PredictionTier; teamId Int; source String   // 'api' | 'derived'
  @@id([tier, teamId])
}

model TopScorer { playerId Int @id; name String; teamId Int?; goals Int; assists Int?; minutes Int? }

model BonusActual {                         // resolved/provisional bonus winners
  key String @id                            // TOP_SCORER | BEST_THIRD | BEST_SCORING_TEAM | WORST_TEAM
  teamId Int?; playerId Int?
  provisional Boolean @default(true); decidedAt DateTime?; notes String?
}

model ParticipantScore {                    // cached current standing
  participantId Int @id
  groupPts Int; knockoutPts Int; bonusPts Int; total Int
  knockoutPotentialPts Int @default(0)      // tier points for still-alive picks
  projectedTotal Int @default(0)            // "if it ended now"
  rank Int; prevRank Int?                    // prevRank from previous DISTINCT successful sync
  updatedAt DateTime @updatedAt
  @@index([rank])
}

model RankSnapshot {                        // movement history; survives idempotent re-sync
  id Int @id @default(autoincrement())
  participantId Int; syncRunId Int
  rank Int; total Int; groupPts Int; knockoutPts Int; bonusPts Int; capturedAt DateTime
  @@unique([participantId, syncRunId]); @@index([participantId, capturedAt])
}

model SyncRun {
  id Int @id @default(autoincrement())
  ranAt DateTime; provider String; status String   // success | error | skipped | in_progress
  engineVersion String; notes String?
}
```

## 8. Scoring engine & derivations

Pure, deterministic, fully unit-tested. Point values are verbatim from the organizer's email;
structure and bonus tie-breaks are verified against the template + PDF.

### 8.1 Group stage
Per **FINISHED** GROUP match the player predicted (regulation goals, cols F/G; no penalties in
groups): correct outcome (home win / draw / away win) = **+1**; exact score = **+2** more
(exact = 3). Non-finished/VOID matches score 0 and are excluded from standings until final.

### 8.2 Knockout tiers (each pick scored independently and cumulatively)
A pick at a tier scores its tier points iff that team is in the **actual set** reaching that stage
(`StageQualifier` membership). The same team listed at multiple tiers banks each tier separately.

| Tier (PDF section) | Picks | Points each | Actual set = teams reaching… |
|---|---|---|---|
| Round of 32 (qualifier) | 32 | +4 | the 32-team R32 (12 winners + 12 runners-up + 8 best thirds) |
| Round of 16 | 16 | +8 | R16 |
| Quarter Finalists | 8 | +16 | QF |
| Semi Finalists | 4 | +32 | SF |
| Finalists | 2 | +32 | Final |
| World Champion | 1 | +32 | the winner |

**Resolved:** "round of 32 winners" (email prose) = **qualifier** semantics (team is *in* the
R32 set), confirmed by the 32-team R32 list in PDF detail + the template's BL block. THIRD/FINAL
matches contribute nothing to scoring beyond deriving the actual sets (champion = Final winner).

### 8.3 Actual-set derivation (`StageQualifier`)
Prefer the API's knockout fixtures/qualified flags. Fallback from standings:
1. Within each of 12 groups rank by Pts → GD → GF (then FIFA criteria). Winners + runners-up =
   24 auto-qualify.
2. Rank all 12 third-placed teams (Pts → GD → GF → disciplinary → FIFA rating → drawing of lots);
   top 8 advance. **Drawing-of-lots cannot be computed** — seed from official data if it ever bites.
3. R16…Champion = `advancedTeamId` of each knockout match (handles penalties via `decidedBy`).
Unit test: seed PDF p1 standings → assert the 8 thirds match the PDF p1 "3rd places" box.

### 8.4 Knockouts decided on penalties
Group "exact score" uses regulation goals only; **no penalties in the group stage**. In knockouts
the app scores team-in-stage membership only — the advancing team is `advancedTeamId` (from the
API winner/advanced flag); shootout scores never affect any "exact score". Never infer advancement
from `winnerTeamId` when goals are level.

### 8.5 Bonus bets (+16 each) — formulas verified from the template's `Bonus Calc` sheet
FIFA rating = `db_fifarank` (higher = better). All four use the 48-team group-stage table.
- **Highest-scoring team (group stage):** order by **GF → Pts → GD → FIFA rating** (desc). (Template
  `Bonus Calc!K = GF·1e8 + Pts·1e6 + GD·1e4 + FIFA`; winner = MAX.)
- **Worst team (group stage):** order by **fewest Pts → worst GD → fewest GF → lowest FIFA rating**.
  (Template `Bonus Calc!L = −Pts·1e8 − GD·1e6 − GF·1e4 − FIFA`; worst = MAX.)
- **Best 3rd-place qualifier:** among the 12 third-placed teams, best by **Pts → GD → GF → FIFA**.
  (Single team, e.g. PDF p4 = Japan — not a ranked list.)
- **Top goal scorer:** API top scorer; ties → **goals → assists → fewer minutes** (FIFA regs).

> ⚠️ **Email/template discrepancy (flag, don't silently resolve).** The email states the
> highest-scoring tie-break is "non-penalty goals, then most goals in a match"; the template's
> `Bonus Calc` implements Pts → GD → FIFA. We implement the **template formula** (it reproduces the
> PDF stats sheet and validates against p4) and surface the discrepancy to the organizer if a tie
> ever actually decides this bonus. (`nonPenaltyGf` is therefore **not** modeled — no workbook rule
> uses it.)

Mid-tournament, highest-scoring + worst-team are already settled in the PDF; top-scorer and
best-3rd are **provisional** (`BonusActual.provisional`) and labelled "live, not final" in the UI.

### 8.6 Leaderboard ranking & prizes
- **Rank = 1 + count(players with strictly greater total)** (standard "1,2,5,5,5,5,5,10…"
  competition ranking, matching PDF p2). Unit-test against PDF p2 tie blocks. `prevRank` compares
  against the previous **distinct successful** sync (so idempotent re-runs don't zero movement).
- **Prizes:** top-10 table (§2) since N>100. **Tie-split policy:** prize money for all positions
  spanned by a tied block is **pooled and divided equally** among the tied players (standard pool
  approach). Surface "projected prize if it ended now" + a "danger zone" near the 10th cutoff.
  Pin N from the seed; if a recount gives N≤100, request the organizer's smaller-pool table.

## 9. Sports API integration

- **`ResultsProvider` interface:** `getFixtures()`, `getStandings()`, `getTopScorers()`,
  **`getEvents(matchId)`** (goal detail for scorers / penalty classification), plus capability
  flags `{hasScorers, hasStandings, hasGoalDetail}` so the engine disables a specific bonus rather
  than computing it wrong when a provider lacks data.
- **Primary (chosen & built — Plan 4): ESPN free soccer API** (`site.api.espn.com`, league slug
  `fifa.world`). **No key, free, serves live WC-2026 data** — verified against the seed (24/24
  finished matches agree). Covers all three needs: scoreboard (fixtures/scores/status), standings
  v2 (12 groups, full P/W/D/L + GF/GA + pts + rank), and per-match `summary` goal scorers
  (aggregate `keyEvents` across matches for the top scorer). ⚠️ **Unofficial/undocumented** — no
  SLA, can change without notice, no published rate limit → cache responses and self-throttle.
- **Provider scan (2026-06-18) — only three free sources cover all three needs:** ESPN (unofficial,
  chosen), **FotMob** (unofficial; cleaner standings + ready-made top-scorer endpoint), and
  **football-data.org** (the only *official* free option — free token, all three free, but live
  scores **delayed** unless €12/mo, 10 req/min). Not viable: API-Football (2026 paywalled, $19/mo),
  Sportmonks (free = Danish/Scottish only, WC ~€69/mo), TheSportsDB (free data too sparse/incomplete).
- **Fallback:** **football-data.org** is the documented *official* free fallback (corrects an
  earlier spec note — its free tier **does** serve standings + aggregate scorers with a free token,
  only live scores are delayed). Swappable via `getProvider()` behind the `ResultsProvider`
  interface if ESPN ever proves unreliable.
- **Request shape (ESPN):** no published limit, but be polite — fetch a rolling date window +
  standings per sync, fetch per-match `summary` only for newly-FINISHED matches (cache; finished
  matches don't change), and skip-when-idle (no LIVE match / next kickoff far off).
- **Derived in-app (not provided by any endpoint):** best-8-of-12 thirds + best-3rd ranking
  (§8.3/8.5) from the 12 group tables; per-team/per-player penalty vs non-penalty split (if ever
  needed) from `getEvents`. Standings only give per-group rank.
- **Team mapping by stable API team ID** once resolved; alias map keyed on normalized names
  (strip diacritics, lowercase; handle Korea Republic, DR Congo, Bosnia and Herzegovina, Curaçao).
  **Runtime guard:** every team in API fixtures/standings must resolve to a known `Team`; an
  unmapped team logs a `SyncRun` error and surfaces in the UI — never silently dropped. Pre-seed
  all 48 teams + known playoff-slot placeholders; reconcile when slots resolve.

## 10. Validation & testing

- **Scoring engine unit tests** — group outcomes/exact, each knockout tier (independent +
  cumulative), penalties, VOID matches, bonus formulas, ranking ties.
- **Golden seed validation (acceptance gate, group layer):** run the engine on frozen predictions +
  **frozen PDF actuals** (not live API) + **bonus actuals pinned from PDF p4** → each player's
  group+settled-bonus total must equal the PDF printed total. This tests **extraction**, isolated
  from the still-evolving live engine. All players reconcile or are flagged.
- **Bonus aggregate check** — computed bonus actuals match PDF p4.
- **Best-thirds test** — §8.3 step 2 reproduces PDF p1 "3rd places".
- **Concurrent idempotency test** — two `/api/sync` calls **in parallel** yield identical state.
- **Provider contract test** — against recorded API fixtures (no live calls in CI).
- **Deferred per-stage validation** — as stages resolve, recompute and reconcile cumulative totals.

## 11. Frontend

**Access model.** No accounts. A single **shared passphrase** (`SHARED_GATE_SECRET`) checked in
middleware, stored in an httpOnly cookie — keeps no-accounts simplicity while avoiding an
open/indexable URL exposing named individuals + employers + their betting data. Always send
`X-Robots-Tag: noindex` + robots disallow. (Promoted from an open question to default-on because
participant rows tie a real person to a specific shipping company.)

**Slugs.** `slug = kebab-case(displayName)` with a numeric suffix on collision
(`george-aridas`, `george-aridas-2` — both exist in the field). Generated at seed time, uniqueness
asserted as a seed gate, snapshotted into `participants.json` so URLs are stable. Aliases
("GVS", "Thomas A") slugify fine.

**Discoverability.** Every leaderboard row links to its `/p/[slug]` (the `/` page is the directory)
+ a name-search box that routes to the matching slug. Optional one-time email blast is handled by
the organizer out-of-band (we don't store emails).

**Pages**
- `/` **Leaderboard** — full field (~120): rank (with tie semantics), name, company, total,
  movement ▲▼ (vs last distinct sync), prize column (top 10, tie-split), search + company filter
  (with an "Unknown/Other" bucket for `N/A`/missing), live "matches in play" + **data-age**
  indicator from `SyncRun`. Mobile: condensed card rows (rank + name + total + arrow; company as
  secondary line), **tap-to-expand** breakdown (no hover on touch), "jump to me" search.
- `/p/[slug]` **My Results vs Actual** — header (rank, total, breakdown, quirky rank title,
  distance to payout cutoff); **group grid** (✅ exact / 🟡 right outcome / ❌ miss + Pts);
  **knockout picks** — pre-knockouts renders "predictions locked, scoring opens at R32" (show
  picks, suppress 0/possible math); once live, banked vs still-possible; **bonus picks** vs live
  actuals (provisional ones labelled "live, not final"); **"if it ended now"** = group + settled
  bonuses + knockout potential; biggest hit/miss; **head-to-head** vs a chosen rival.
- Quirky layer generated from **rank/points only** (never parsing names, so pseudonymous entries
  don't break titling): rank titles, streaks, danger zone.

## 12. Deployment (Railway)

- **Builder & toolchain pinning (set up in Plan 1):** Railpack's default is **Node 22 → npm 10.9**,
  which rejects our npm-11 lockfile (`npm ci` fails — observed in CI). Pinned via **`.nvmrc=24`**
  (Railpack precedence: `engines.node` > `.nvmrc` > default Node 22) and
  **`packageManager: "npm@11.12.1"`** (Railpack installs npm via Corepack from this field). The same
  pins drive CI (`setup-node node-version-file`) and local — one source of truth for the toolchain.
  **Builder choice (decide in Plan 6):** keep **Railpack** + a small `railpack.json` (install →
  `prisma generate` → `next build`; start = `migrate deploy` + seed + `next start`) — recommended;
  or switch to a **Dockerfile** (`FROM node:24`, pin npm) for maximal determinism.
- **Services (same repo, different start commands):**
  - **web** — Next.js, **always-on** (must answer `/api/sync` + serve ~120 viewers during matches;
    app-sleeping disabled to avoid cold-start lag on the "live" feel). Start command:
    `prisma migrate deploy && node scripts/seed-if-empty.js && next start`.
  - **postgres** — Railway plugin.
  - **cron** — a **separate one-shot service** whose start command fires the sync and exits:
    `curl -fsS -X POST "$WEB_URL/api/sync" -H "Authorization: Bearer $SYNC_SECRET"` (non-zero exit
    on failure so Railway surfaces it). Schedule on **this** service. (Railway cron runs a
    container's start command and expects exit — it does **not** make HTTP calls to the web
    service. Alternative: external scheduler like GitHub Actions / cron-job.org.) Pure curl avoids
    a leaked Prisma pool keeping the container "Active" (which would skip the next run).
- **5-minute cron floor → adaptive logic lives inside `/api/sync`:** fixed `*/5 * * * *`; each run
  checks whether any match is LIVE or kicks off within N minutes — if idle, short-circuit and log
  `SyncRun status='skipped'` (saves API quota). §9's "poll faster" is achieved this way, not by a
  sub-5-min schedule.
- **`/api/sync` auth:** `Authorization: Bearer <SYNC_SECRET>`, constant-time compare
  (`crypto.timingSafeEqual`), 401 on mismatch, 405 on non-POST, **fail closed** if `SYNC_SECRET`
  unset. `SYNC_SECRET = openssl rand -hex 32`, env-only, never logged. Prefer Railway private
  networking (`web.railway.internal`) so `/api/sync` isn't public; if public, rate-limit. Document
  rotation (update env on both services, redeploy).
- **Idempotent seed + migrations:** `migrate deploy` at startup (build has no DB); `seed-if-empty`
  guards on `participant.count()`/upserts by natural key — predictions are immutable, never
  overwrite live-corrected data.
- **Concurrency:** `/api/sync` takes a Postgres **advisory lock** (`pg_try_advisory_lock`), 409s if
  held; all writes are upserts; scoring recompute runs in **one transaction**; hard timeout on the
  upstream fetch so a hung provider can't hold the lock.
- **Observability/failure:** on provider error → `SyncRun status='error'`, **keep last good state**
  (don't overwrite `ParticipantScore`). UI shows "last successful sync" (`MAX(ranAt) WHERE
  status='success'`) + a "data may be stale" banner if newest success > ~15 min old during a live
  window. Retry/backoff on transient 5xx/429. `/api/health` (200 only after DB check) as the
  Railway healthcheck so broken boots don't go live.
- **Time zones:** store UTC (`kickoffUtc`); display `Europe/Athens`. PDF kickoffs are Athens-local
  → convert at seed time, but prefer the API's UTC kickoff once matched. The whole tournament
  (11 Jun–19 Jul 2026) is within Greek summer time → **fixed UTC+3, no DST transition** (still use
  `Europe/Athens` in the UI). Railway cron is UTC; an every-5-min schedule is offset-agnostic.
- **Cost:** an always-on small web + small Postgres + idle-most-of-the-time cron sits in Railway's
  low tier; the sports API runs on the **free tier** (§9), so Railway is essentially the only cost.
  Confirm the Railway plan covers a ~5-week always-on service so the pool doesn't go dark
  mid-tournament.

## 13. Risks & mitigations

| Risk | Mitigation |
|---|---|
| Extraction misreads of knockout picks (no checksum yet, high-value) | Double-key + diff; deferred per-stage validation; 10% spot-check (§6) |
| Compensating misreads net to right total | Synthetic group/bonus subtotal cross-check + per-match Pts diff (§6/§10) |
| Free-tier coverage of `season=2026` live data | Verify before build (the real risk, not the count); engineer ≤100 req/day via live-only throttled polling + post-match refresh + skip-when-idle |
| Fallback provider can't do bonuses | Capability flags; bonuses degrade gracefully on fallback |
| PDF↔API team-name mismatch at runtime | Map by API team ID; normalized alias map; runtime guard surfaces unmapped teams |
| Best-thirds / disciplinary tie-breaks | In-app FIFA ranking; flag drawing-of-lots / disciplinary gaps; seed official if needed |
| Email/template bonus tie-break discrepancy | Implement template formula; flag to organizer (§8.5) |
| Railway cron misuse | Separate one-shot cron service or external scheduler (§12) |
| Concurrent/overlapping sync | Advisory lock + single-txn recompute (§12) |
| Stale data during live matches | Staleness banner + data-age indicator + error-state keeps last good (§12) |
| Live engine diverges from official sheet | Accepted; PDF totals retained as validation snapshots |
| Privacy exposure | Shared-passphrase gate + noindex; no emails stored (§11) |

## 14. Open questions / assumptions

1. **Sports API** — free tier is the plan (low match volume). Hard prerequisite (§15 step 0):
   verify the *free* tier returns `season=2026` **live** fixtures/events/standings/topscorers.
2. **Shared-gate passphrase** — confirm you want the default-on gate (recommended) vs fully open.
3. ~~Pre-tournament FIFA ranking~~ — **resolved:** already in the template (`db_fifarank`).
4. **Exact participant count** — pinned from the full p2–3 extraction; assume the snapshot field
   is final.

## 15. Implementation order (delivery is full-stack)

0. **Prereq:** create a free API-Football key; verify WC-2026 (`league=1, season=2026`) live
   fixtures + events + standings + top-scorers actually return on the *free* tier (the real risk).
1. Scaffold: Next.js + Prisma + Railway Postgres; two enums + full schema + migrations; CI with a
   mocked `ResultsProvider`; `/api/health`.
2. **Seed extraction** (Claude): reference (teams/groups/72 fixtures + FIFA ranks + frozen actuals)
   → Tier-1 group + settled bonuses (checksummed) → Tier-2 knockout + unsettled bonuses
   (double-keyed) → `seed/*.json` → idempotent `seed-if-empty`.
3. **Scoring engine** + **bonus/qualifier derivation** + unit tests + **golden validation** vs PDF
   totals (gate) + best-thirds vs PDF p1.
4. **Sync:** `ResultsProvider` (API-Football) + `/api/sync` (auth, advisory lock, single-txn
   recompute, skip-when-idle) + separate cron service; concurrent idempotency test; runtime
   name-mapping guard.
5. **Frontend:** gate middleware + leaderboard + `/p/[slug]` + bonus board + quirky layer (after a
   UI mock is approved); mobile layout.
6. **Deploy** to Railway (web always-on, cron one-shot, healthcheck); live smoke test + staleness
   banner verification.

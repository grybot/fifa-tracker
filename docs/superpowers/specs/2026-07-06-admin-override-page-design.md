# Admin Override Page (Manual Bypass)

**Date:** 2026-07-06
**Status:** Design (approved direction; pending spec review)

## Problem & intent

Bonus answers (top scorer, best 3rd, highest-scoring team, worst team) and, occasionally, knockout qualifiers are organizer-decided or lag/mis-derive from ESPN. Today the only manual lever is the hard-coded `QUALIFIER_OVERRIDE` constant, which needs a code edit + redeploy. Give the organizer a password-guarded `/admin` page to set these by hand — a manual bypass — with the edits surviving the sync's wholesale re-derive and taking effect immediately.

## Approach

A single persistent `ManualOverride` table is the source of truth for every manual edit. The sync *reads* it each run and applies it during the pure recompute (bonus value replaces the auto-derived answer; qualifier teams are unioned into their tier). The sync never writes this table, so overrides persist across runs without touching the existing wholesale-replace of `StageQualifier`/`BonusActual`. A separate admin password guards the page and the write actions; saving an override triggers a recompute so the board updates at once.

## Components

### 1. Admin auth — separate `ADMIN_SECRET`
A new env var `ADMIN_SECRET`, distinct from the participant gate (`SHARED_GATE_SECRET` is known to all ~116 players). Reuse the `lib/gate.ts` sha256-token pattern in a sibling `lib/admin-auth.ts`: `adminToken(secret) = sha256(secret)`, constant-time compare, cookie name `admin` (httpOnly, sameSite lax, secure in prod).
- `app/admin/login/page.tsx` — a minimal password form; `app/admin/login/submit/route.ts` (POST) compares against `ADMIN_SECRET` and sets the `admin` cookie on success, else bounces back with an error flag.
- `proxy.ts` gains an admin branch: any `/admin` path requires a valid `admin` cookie (redirect to `/admin/login` otherwise); `/admin/login` + its submit are reachable without it. `/admin` is its own auth domain — it does NOT also require the participant gate. Everything else is unchanged (participant gate).
- Fail-closed: if `ADMIN_SECRET` is unset, `/admin` returns 500 "admin not configured" (never open).

### 2. `ManualOverride` table (Prisma)
```
model ManualOverride {
  id        Int      @id @default(autoincrement())
  kind      String   // "BONUS" | "QUALIFIER"
  key       String   // BONUS: bonus key (TOP_SCORER…); QUALIFIER: tier (R32…CHAMPION)
  value     String   // canonical team name, or player name for TOP_SCORER
  createdAt DateTime @default(now())
  @@unique([kind, key, value])
}
```
- **Bonus:** at most one row per `key` (setting a new one replaces it). `value` is the answer.
- **Qualifier:** many rows per `key` (tier). Each row = one manually-credited team.

The sync never writes it; only admin actions do.

### 3. Applying overrides in the pure recompute
`loadState` additionally loads `manualOverrides` (all rows) and returns them on `LoadedState`. `buildSyncPlan` receives them and applies:
- **`deriveBonusActual(standings, scorers, fifa, bonusOverrides)`** — after computing the auto answer for each of the 4 keys, if a `BONUS` override exists for that key its value wins (and the bonus is treated as settled, `provisional=false`, via `decidedAt` set at persist).
- **`deriveQualifiers(fixtures, standings, qualifierOverride, provisional)`** — the `qualifierOverride` argument (today defaulting to the code `QUALIFIER_OVERRIDE`) is instead built from the `QUALIFIER` overrides grouped by tier (`Partial<Record<Tier,string[]>>`). Union + cumulative propagation are unchanged.

`persistSyncPlan` writes `BonusActual`/`StageQualifier` from these applied results exactly as today (no change to the wholesale-replace). Because the overrides are re-applied every run from the persistent table, manual edits are never clobbered.

The code `QUALIFIER_OVERRIDE` constant is **retired**: a data migration seeds its current contents (`R32: ["Mexico"]`) as `ManualOverride` rows, and `deriveQualifiers`'s default is dropped (the caller always passes the DB set).

### 4. Admin UI — `/admin`
A server-rendered page (behind the admin cookie) with two panels:
- **Bonuses:** the 4 keys, each showing the current effective answer + whether it's auto or overridden; an input (team select for the 3 team bonuses, free text for `TOP_SCORER`) to set an override, and a "revert to auto" (delete the override).
- **Knockout:** per tier, the current qualifiers (marking which are manual), a team-select to add a manual qualifier, and a remove control on each manual entry (auto entries are read-only — see out-of-scope).

Writes go through admin-cookie-guarded server actions / API routes that **validate** the target (team name resolves to a real team; bonus key / tier is valid), upsert or delete the `ManualOverride` row, then **trigger a recompute** by invoking the existing `?force=1` sync path (which now reads the overrides), so scores + qualifiers update immediately.

### 5. Recompute
The admin write handlers call the same force-recompute the `/api/sync?force=1` route runs (extract the reusable core if needed). One recompute per save; it applies all current overrides.

## Data flow

admin saves → validate → upsert/delete `ManualOverride` → force recompute → `loadState` reads overrides → `buildSyncPlan` (deriveBonusActual + deriveQualifiers apply them) → `persistSyncPlan` writes `BonusActual`/`StageQualifier` + scores. Ordinary scheduled syncs apply the same overrides automatically.

## Error handling / guards
- No/invalid admin cookie on any `/admin` path or write action → redirect to `/admin/login` (pages) or 401 (actions).
- `ADMIN_SECRET` unset → `/admin` 500 (fail-closed).
- Override value that doesn't resolve to a real team (for team bonuses / qualifiers) → rejected with a message; no row written.
- Reverting an override deletes its row and recomputes → the value falls back to the auto-derived answer.

## Testing
- **Auth (`lib/admin-auth.ts`):** token derivation + constant-time compare; correct password → valid cookie value, wrong → reject.
- **`deriveBonusActual` with overrides:** manual value wins over the auto answer for that key; keys without an override keep the auto answer.
- **`deriveQualifiers` with a DB override set:** manual teams unioned into the tier + cumulative propagation, identical to the retired constant's behavior (the Mexico case).
- **Migration:** after migrating, `Mexico` is present as an `R32` `ManualOverride` and still credited in a recompute.
- **Admin write action:** rejects an unknown team; upserts a valid override; delete reverts to auto. (Validation logic unit-tested; the route wiring build-verified.)
- Full existing suite stays green.

## Out of scope (separate cycles / YAGNI)
- **Suppressing an auto-derived qualifier** — admin can only *add* manual qualifiers (today's union model). Removing a wrong auto entry would need a "manual exclude"; rare, deferred.
- **Audit log / multiple admins** — single shared `ADMIN_SECRET`, no per-user attribution.
- No change to group scoring, the scoring engine, or the knockout-match persistence shipped previously.

# Admin Override Page — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A password-guarded `/admin` page to manually set bonus answers and knockout qualifiers, backed by a `ManualOverride` table the sync reads every run, with a recompute on save.

**Architecture:** A `ManualOverride` table is the persistent source of truth for manual edits. `loadState` reads it; `buildSyncPlan` applies it (bonus value replaces the auto answer; qualifier teams union into their tier). A separate `ADMIN_SECRET` + `admin` cookie (same sha256 pattern as the gate) guards `/admin` in `proxy.ts`. Admin write actions validate + upsert/delete overrides, then recompute by calling the existing `syncOnce` with a synthetic authed `?force=1` request.

**Tech Stack:** Next.js 16 (App Router, server actions), Prisma/Postgres, Vitest, node:crypto.

---

## File structure
- **Create** `lib/admin-auth.ts` (+ `.test.ts`) — `ADMIN_COOKIE`, `adminToken`, `isAdminCookieValid` (mirrors `lib/gate.ts`).
- **Modify** `prisma/schema.prisma` — add `ManualOverride` model.
- **Create** `prisma/migrations/20260706000000_add_manual_override/migration.sql` — table + migrate the Mexico override.
- **Create** `lib/sync/overrides.ts` (+ `.test.ts`) — `splitOverrides(rows)` → `{ bonus, qualifiers }`.
- **Modify** `lib/sync/run.ts` — `deriveBonusActual` gains a bonus-override arg; `buildSyncPlan` threads overrides; retire the `QUALIFIER_OVERRIDE` import.
- **Modify** `lib/sync/persist.ts` — `loadState` reads `manualOverride`; `LoadedState` gains `manualOverrides`.
- **Modify** `proxy.ts` — `/admin` guarded by the `admin` cookie (own auth domain).
- **Create** `app/admin/login/page.tsx` + `app/admin/login/submit/route.ts` — admin login.
- **Create** `app/admin/actions.ts` — validated upsert/delete + recompute (server actions).
- **Create** `app/admin/page.tsx` — the override UI.

---

## Task 1: Admin auth lib + ManualOverride model + migration

**Files:**
- Create: `lib/admin-auth.ts`, `lib/admin-auth.test.ts`
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260706000000_add_manual_override/migration.sql`

- [ ] **Step 1: Write the failing test** — `lib/admin-auth.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { adminToken, isAdminCookieValid, ADMIN_COOKIE } from "./admin-auth";

describe("admin-auth", () => {
  it("cookie name is 'admin'", () => expect(ADMIN_COOKIE).toBe("admin"));
  it("token is the sha256 hex of the secret (64 hex chars, deterministic)", () => {
    const t = adminToken("hunter2");
    expect(t).toMatch(/^[0-9a-f]{64}$/);
    expect(adminToken("hunter2")).toBe(t);
    expect(adminToken("other")).not.toBe(t);
  });
  it("validates a cookie iff it matches the secret's token", () => {
    expect(isAdminCookieValid(adminToken("s3cret"), "s3cret")).toBe(true);
    expect(isAdminCookieValid(adminToken("nope"), "s3cret")).toBe(false);
    expect(isAdminCookieValid(undefined, "s3cret")).toBe(false);
    expect(isAdminCookieValid("", "s3cret")).toBe(false);
  });
});
```

- [ ] **Step 2: Run it, verify FAIL**
Run: `npx vitest run lib/admin-auth.test.ts` → FAIL ("Cannot find module './admin-auth'").

- [ ] **Step 3: Implement `lib/admin-auth.ts`** (reuses `safeEqual` from `lib/gate.ts`):
```ts
import { createHash } from "node:crypto";
import { safeEqual } from "./gate";

/** httpOnly cookie holding the admin token — separate from the participant gate. */
export const ADMIN_COOKIE = "admin";

/** Non-reversible admin token: sha256(secret) as hex. */
export function adminToken(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/** True when `cookieValue` matches the token derived from ADMIN_SECRET. */
export function isAdminCookieValid(cookieValue: string | undefined, secret: string): boolean {
  if (!cookieValue) return false;
  return safeEqual(cookieValue, adminToken(secret));
}
```

- [ ] **Step 4: Run it, verify PASS**
Run: `npx vitest run lib/admin-auth.test.ts` → PASS.

- [ ] **Step 5: Add the `ManualOverride` model** to `prisma/schema.prisma` (after the `BonusActual` model):
```prisma
model ManualOverride {
  id        Int      @id @default(autoincrement())
  kind      String   // "BONUS" | "QUALIFIER"
  key       String   // BONUS: bonus key (TOP_SCORER…); QUALIFIER: tier (R32…CHAMPION)
  value     String   // canonical team name, or player name for TOP_SCORER
  createdAt DateTime @default(now())

  @@unique([kind, key, value])
}
```

- [ ] **Step 6: Create the migration** `prisma/migrations/20260706000000_add_manual_override/migration.sql`:
```sql
-- CreateTable
CREATE TABLE "ManualOverride" (
    "id" SERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ManualOverride_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ManualOverride_kind_key_value_key" ON "ManualOverride"("kind", "key", "value");

-- Migrate the retired code QUALIFIER_OVERRIDE (Mexico → R32) into the DB.
INSERT INTO "ManualOverride" ("kind", "key", "value") VALUES ('QUALIFIER', 'R32', 'Mexico');
```

- [ ] **Step 7: Regenerate the Prisma client** (no DB needed):
Run: `npx prisma generate`
Expected: "Generated Prisma Client". `prisma.manualOverride` is now typed.

- [ ] **Step 8: Typecheck + commit**
Run: `npx tsc --noEmit && npx vitest run lib/admin-auth.test.ts`
```bash
git add lib/admin-auth.ts lib/admin-auth.test.ts prisma/schema.prisma prisma/migrations/20260706000000_add_manual_override
git commit -m "feat(admin): admin-auth token lib + ManualOverride model/migration"
```

---

## Task 2: Read + apply overrides in the recompute

**Files:**
- Create: `lib/sync/overrides.ts`, `lib/sync/overrides.test.ts`
- Modify: `lib/sync/run.ts`, `lib/sync/persist.ts`

- [ ] **Step 1: Write the failing test** — `lib/sync/overrides.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { splitOverrides } from "./overrides";

const row = (kind: string, key: string, value: string) => ({ id: 0, kind, key, value, createdAt: new Date(0) });

describe("splitOverrides", () => {
  it("splits BONUS rows into a per-key map and QUALIFIER rows into per-tier arrays", () => {
    const out = splitOverrides([
      row("BONUS", "TOP_SCORER", "Harry Kane"),
      row("BONUS", "WORST", "Iraq"),
      row("QUALIFIER", "R32", "Mexico"),
      row("QUALIFIER", "R32", "Norway"),
      row("QUALIFIER", "QF", "France"),
    ]);
    expect(out.bonus).toEqual({ TOP_SCORER: "Harry Kane", WORST: "Iraq" });
    expect(out.qualifiers).toEqual({ R32: ["Mexico", "Norway"], QF: ["France"] });
  });
  it("returns empty structures for no rows", () => {
    expect(splitOverrides([])).toEqual({ bonus: {}, qualifiers: {} });
  });
});
```

- [ ] **Step 2: Run it, verify FAIL**
Run: `npx vitest run lib/sync/overrides.test.ts` → FAIL.

- [ ] **Step 3: Implement `lib/sync/overrides.ts`**:
```ts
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
```

- [ ] **Step 4: Write the failing test for the bonus override** — append to `lib/sync/run.test.ts`:
```ts
import { deriveBonusActual } from "./run";
import type { ProviderStanding, ProviderScorer } from "@/lib/providers/types";

describe("deriveBonusActual with manual overrides", () => {
  const standings: ProviderStanding[] = [];
  const scorers: ProviderScorer[] = [{ name: "Auto Scorer", goals: 5 }];
  const fifa = new Map<string, number>();
  it("a manual bonus value wins over the auto-derived answer", () => {
    const out = deriveBonusActual(standings, scorers, fifa, { TOP_SCORER: "Harry Kane", WORST: "Iraq" });
    expect(out.topScorer).toBe("harry kane"); // normalized
    expect(out.worstTeam).toBe("Iraq");
  });
  it("keys without an override keep the auto answer", () => {
    const out = deriveBonusActual(standings, scorers, fifa, {});
    expect(out.topScorer).toBe("auto scorer");
  });
});
```

- [ ] **Step 5: Run it, verify FAIL** (deriveBonusActual takes 3 args today)
Run: `npx vitest run lib/sync/run.test.ts -t "manual overrides"` → FAIL.

- [ ] **Step 6: Add the override arg to `deriveBonusActual`** in `lib/sync/run.ts`.
Add the import at the top: `import type { BonusKey } from "@/lib/db/participant";` and change the function:
```ts
export function deriveBonusActual(
  standings: ProviderStanding[],
  scorers: ProviderScorer[],
  fifa: Map<string, number>,
  bonusOverride: Partial<Record<BonusKey, string>> = {},
): BonusActual {
  const rows = toStandingRows(standings);
  const top = scorers.length ? [...scorers].sort((a, b) => b.goals - a.goals)[0] : null;
  return {
    highestScoringTeam: bonusOverride.HIGHEST_SCORING ?? highestScoringTeam(rows, fifa),
    worstTeam: bonusOverride.WORST ?? worstTeam(rows, fifa),
    bestThird: bonusOverride.BEST_THIRD ?? bestThird(rows, fifa),
    topScorer:
      bonusOverride.TOP_SCORER != null
        ? normalizePlayer(bonusOverride.TOP_SCORER)
        : top
          ? normalizePlayer(top.name)
          : null,
  };
}
```

- [ ] **Step 7: Thread overrides through `loadState` + `buildSyncPlan`**

In `lib/sync/persist.ts` `loadState`: add `prisma.manualOverride.findMany()` to the `Promise.all`, and add `manualOverrides` to the returned `LoadedState`. Add to the `LoadedState` type:
```ts
export type LoadedState = {
  ourMatches: OurMatch[];
  participants: ParticipantInput[];
  fifa: Map<string, number>;
  participantIdBySlug: Map<string, number>;
  teamIdByName: Map<string, number>;
  manualOverrides: { kind: string; key: string; value: string }[];
};
```
In `loadState`, add `prisma.manualOverride.findMany()` to the `Promise.all([...])` destructure (e.g. as `overrides`), and include `manualOverrides: overrides.map((o) => ({ kind: o.kind, key: o.key, value: o.value }))` in the returned object.

In `lib/sync/run.ts`:
- Import: `import { splitOverrides } from "./overrides";` and REMOVE `import { QUALIFIER_OVERRIDE } from "./qualifiers.override";`.
- Change `buildSyncPlan`'s input type to also accept `manualOverrides: { kind: string; key: string; value: string }[]`.
- In `buildSyncPlan`, before deriving: `const ov = splitOverrides(input.manualOverrides ?? []);`
- Change `const bonusActual = deriveBonusActual(standings, scorers, fifa);` → `deriveBonusActual(standings, scorers, fifa, ov.bonus);`
- Change `const qualifiers = deriveQualifiers(fixtures, standings, undefined, provisional);` → `deriveQualifiers(fixtures, standings, ov.qualifiers, provisional);`

In `lib/sync/run.ts`, `deriveQualifiers`'s signature currently defaults `override = QUALIFIER_OVERRIDE`. Change the default to `{}`:
```ts
export function deriveQualifiers(
  fixtures: ProviderFixture[],
  standings: ProviderStanding[],
  override: Partial<Record<Tier, string[]>> = {},
  provisional = false,
): Qualifiers {
```

The two callers of `buildSyncPlan` must pass `manualOverrides`:
- `app/api/sync/route.ts`: it builds the plan from `loaded` — pass `manualOverrides: loaded.manualOverrides`.
- `lib/warroom/board.ts`: it calls `buildSyncPlan` — pass `manualOverrides: loaded.manualOverrides` (loadState now returns it).

- [ ] **Step 8: Run the pure tests + typecheck + full suite + build**
Run: `npx vitest run lib/sync/overrides.test.ts lib/sync/run.test.ts && npx tsc --noEmit && npx vitest run && npx next build`
Expected: pass; clean; build ok. (The `deriveQualifiers` test that referenced the code override — if any asserted the Mexico default — update it to pass `{ R32: ["Mexico"] }` explicitly; the constant is retired.)

- [ ] **Step 9: Delete the retired constant + commit**
Run: `git rm lib/sync/qualifiers.override.ts` (confirm no other importers: `grep -rn QUALIFIER_OVERRIDE lib app` returns nothing).
```bash
git add lib/sync/overrides.ts lib/sync/overrides.test.ts lib/sync/run.ts lib/sync/run.test.ts lib/sync/persist.ts lib/warroom/board.ts app/api/sync/route.ts
git commit -m "feat(sync): read + apply manual overrides (bonus replace, qualifier union); retire code override"
```

---

## Task 3: Admin auth in the proxy + login

**Files:**
- Modify: `proxy.ts`
- Create: `app/admin/login/page.tsx`, `app/admin/login/submit/route.ts`

- [ ] **Step 1: Guard `/admin` in `proxy.ts`**

Add the import: `import { ADMIN_COOKIE, isAdminCookieValid } from "@/lib/admin-auth";`

Inside `proxy(request)`, BEFORE the participant-gate block (`const secret = process.env.SHARED_GATE_SECRET;`), add an admin branch:
```ts
  // Admin is its own auth domain (separate ADMIN_SECRET), independent of the gate.
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    if (pathname === "/admin/login" || pathname.startsWith("/admin/login/")) {
      return noindex(NextResponse.next()); // login is reachable without the cookie
    }
    const adminSecret = process.env.ADMIN_SECRET;
    const adminCookie = request.cookies.get(ADMIN_COOKIE)?.value;
    if (!adminSecret || !isAdminCookieValid(adminCookie, adminSecret)) {
      const url = request.nextUrl.clone();
      url.pathname = "/admin/login";
      url.search = "";
      return noindex(NextResponse.redirect(url));
    }
    return noindex(NextResponse.next());
  }
```
(Place it after `if (isPublic(pathname)) ...`.)

- [ ] **Step 2: Create `app/admin/login/page.tsx`** (mirrors the gate page; posts to `/admin/login/submit`):
```tsx
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Admin · WC26 Big Board", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function AdminLogin({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const hasError = (await searchParams).error === "1";
  return (
    <main className="gate-wrap">
      <div className="gate-card">
        <h1>Admin</h1>
        <div className="gate-sub">WC26 Big Board &middot; Organizer Only</div>
        <form className="gate-form" method="post" action="/admin/login/submit">
          <label htmlFor="password" className="sr-only">Admin password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" autoFocus required placeholder="••••••••••" aria-invalid={hasError} />
          {hasError && <p className="gate-err" role="alert">✕ Wrong password — try again</p>}
          <button type="submit">Unlock Admin</button>
        </form>
      </div>
    </main>
  );
}
```

- [ ] **Step 3: Create `app/admin/login/submit/route.ts`** (mirrors `app/gate/submit/route.ts`):
```ts
import { NextResponse } from "next/server";
import { ADMIN_COOKIE, adminToken } from "@/lib/admin-auth";
import { safeEqual } from "@/lib/gate";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.ADMIN_SECRET;
  const form = await request.formData();
  const password = typeof form.get("password") === "string" ? (form.get("password") as string) : "";
  if (!secret || !safeEqual(password, secret)) {
    return new NextResponse(null, { status: 303, headers: { Location: "/admin/login?error=1" } });
  }
  const res = new NextResponse(null, { status: 303, headers: { Location: "/admin" } });
  res.cookies.set(ADMIN_COOKIE, adminToken(secret), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
```

- [ ] **Step 4: Typecheck + build + commit**
Run: `npx tsc --noEmit && npx next build`
```bash
git add proxy.ts app/admin/login
git commit -m "feat(admin): ADMIN_SECRET-guarded /admin auth domain + login"
```

---

## Task 4: Admin write actions (validate + upsert/delete + recompute)

**Files:**
- Create: `app/admin/actions.ts`
- Test: `lib/sync/overrides.test.ts` (append validation tests)

- [ ] **Step 1: Write the failing validation test** — append to `lib/sync/overrides.test.ts`:
```ts
import { validateOverride } from "./overrides";

describe("validateOverride", () => {
  const teams = new Set(["Mexico", "Norway", "Iraq"]);
  it("accepts a real team for a QUALIFIER tier", () => {
    expect(validateOverride({ kind: "QUALIFIER", key: "R32", value: "Mexico" }, teams)).toBeNull();
  });
  it("rejects an unknown team", () => {
    expect(validateOverride({ kind: "QUALIFIER", key: "R32", value: "Atlantis" }, teams)).toMatch(/not a known team/i);
  });
  it("rejects an invalid tier / bonus key", () => {
    expect(validateOverride({ kind: "QUALIFIER", key: "R99", value: "Mexico" }, teams)).toMatch(/tier/i);
    expect(validateOverride({ kind: "BONUS", key: "NOPE", value: "x" }, teams)).toMatch(/bonus/i);
  });
  it("accepts a team bonus with a real team, and TOP_SCORER as free text", () => {
    expect(validateOverride({ kind: "BONUS", key: "WORST", value: "Iraq" }, teams)).toBeNull();
    expect(validateOverride({ kind: "BONUS", key: "TOP_SCORER", value: "Harry Kane" }, teams)).toBeNull();
  });
  it("rejects a team bonus (non TOP_SCORER) with an unknown team", () => {
    expect(validateOverride({ kind: "BONUS", key: "WORST", value: "Atlantis" }, teams)).toMatch(/not a known team/i);
  });
});
```

- [ ] **Step 2: Run it, verify FAIL**
Run: `npx vitest run lib/sync/overrides.test.ts -t validateOverride` → FAIL.

- [ ] **Step 3: Implement `validateOverride`** — append to `lib/sync/overrides.ts`:
```ts
import { TIERS } from "@/lib/seed/schema";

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
```

- [ ] **Step 4: Run it, verify PASS**
Run: `npx vitest run lib/sync/overrides.test.ts` → PASS (all).

- [ ] **Step 5: Create the server actions** `app/admin/actions.ts`:
```ts
"use server";

import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { isAdminCookieValid, ADMIN_COOKIE } from "@/lib/admin-auth";
import { validateOverride } from "@/lib/sync/overrides";
import { syncOnce } from "@/app/api/sync/route";

async function requireAdmin(): Promise<void> {
  const secret = process.env.ADMIN_SECRET;
  const cookie = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!secret || !isAdminCookieValid(cookie, secret)) throw new Error("unauthorized");
}

/** Recompute now by invoking the sync's force path in-process (admin already authed). */
async function recompute(): Promise<void> {
  const sync = process.env.SYNC_SECRET;
  if (!sync) return; // no secret → skip recompute; the next scheduled sync applies it
  await syncOnce(
    new Request("https://internal/api/sync?force=1", {
      method: "POST",
      headers: { authorization: `Bearer ${sync}` },
    }),
  );
}

/** Set (upsert) a manual override, then recompute. Returns an error message or null. */
export async function setOverride(kind: string, key: string, value: string): Promise<string | null> {
  await requireAdmin();
  const teamNames = new Set((await prisma.team.findMany({ select: { name: true } })).map((t) => t.name));
  const err = validateOverride({ kind, key, value }, teamNames);
  if (err) return err;
  if (kind === "BONUS") {
    // one value per bonus key: clear any existing, then insert
    await prisma.manualOverride.deleteMany({ where: { kind: "BONUS", key } });
  }
  await prisma.manualOverride.upsert({
    where: { kind_key_value: { kind, key, value } },
    update: {},
    create: { kind, key, value },
  });
  await recompute();
  return null;
}

/** Delete a manual override (revert to auto), then recompute. */
export async function clearOverride(kind: string, key: string, value: string): Promise<void> {
  await requireAdmin();
  await prisma.manualOverride.deleteMany({ where: { kind, key, value } });
  await recompute();
}
```
(Note: `syncOnce` is already exported from `app/api/sync/route.ts`. The `kind_key_value` compound unique input name is Prisma's default for `@@unique([kind, key, value])`.)

- [ ] **Step 6: Typecheck + build + commit**
Run: `npx tsc --noEmit && npx next build`
```bash
git add app/admin/actions.ts lib/sync/overrides.ts lib/sync/overrides.test.ts
git commit -m "feat(admin): validated set/clear override actions + recompute on save"
```

---

## Task 5: Admin UI page

**Files:**
- Create: `app/admin/page.tsx`

- [ ] **Step 1: Build the page** `app/admin/page.tsx` — a server component reading current overrides + auto values + teams, rendering forms bound to the actions:
```tsx
import { prisma } from "@/lib/prisma";
import { splitOverrides } from "@/lib/sync/overrides";
import { setOverride, clearOverride } from "./actions";
import { TIERS } from "@/lib/seed/schema";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Overrides", robots: { index: false, follow: false } };

const BONUS_KEYS = ["TOP_SCORER", "BEST_THIRD", "HIGHEST_SCORING", "WORST"] as const;
const BONUS_LABEL: Record<string, string> = {
  TOP_SCORER: "Top Scorer", BEST_THIRD: "Best 3rd Place", HIGHEST_SCORING: "Highest-Scoring Team", WORST: "Worst Team",
};

export default async function AdminPage() {
  const [overrides, teams] = await Promise.all([
    prisma.manualOverride.findMany({ orderBy: { id: "asc" } }),
    prisma.team.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
  ]);
  const { bonus, qualifiers } = splitOverrides(overrides.map((o) => ({ kind: o.kind, key: o.key, value: o.value })));
  const teamNames = teams.map((t) => t.name);

  return (
    <main className="wrap" style={{ maxWidth: 760, margin: "0 auto", padding: 24 }}>
      <h1>Admin · Manual Overrides</h1>
      <p className="cmp-note">Overrides are re-applied on every sync and recompute immediately on save.</p>

      <h2>Bonuses</h2>
      {BONUS_KEYS.map((k) => (
        <div key={k} className="admin-row" style={{ margin: "10px 0" }}>
          <strong>{BONUS_LABEL[k]}</strong> — override: <code>{bonus[k] ?? "— (auto)"}</code>
          <form action={async (fd: FormData) => { "use server"; await setOverride("BONUS", k, String(fd.get("value") ?? "")); }} style={{ display: "inline-flex", gap: 6, marginLeft: 8 }}>
            {k === "TOP_SCORER"
              ? <input name="value" placeholder="Player name" required />
              : (<select name="value" required defaultValue=""><option value="" disabled>Pick team…</option>{teamNames.map((n) => <option key={n} value={n}>{n}</option>)}</select>)}
            <button type="submit">Set</button>
          </form>
          {bonus[k] != null && (
            <form action={async () => { "use server"; await clearOverride("BONUS", k, bonus[k]!); }} style={{ display: "inline" }}>
              <button type="submit">Revert to auto</button>
            </form>
          )}
        </div>
      ))}

      <h2>Knockout qualifiers (manual additions)</h2>
      {TIERS.map((tier) => (
        <div key={tier} className="admin-row" style={{ margin: "10px 0" }}>
          <strong>{tier}</strong> — manual: {(qualifiers[tier] ?? []).length === 0 ? <em>none</em> : (qualifiers[tier] ?? []).map((t) => (
            <span key={t} style={{ marginRight: 6 }}>
              {t}
              <form action={async () => { "use server"; await clearOverride("QUALIFIER", tier, t); }} style={{ display: "inline" }}>
                <button type="submit" aria-label={`remove ${t}`}>✕</button>
              </form>
            </span>
          ))}
          <form action={async (fd: FormData) => { "use server"; await setOverride("QUALIFIER", tier, String(fd.get("value") ?? "")); }} style={{ display: "inline-flex", gap: 6, marginLeft: 8 }}>
            <select name="value" required defaultValue=""><option value="" disabled>Add team…</option>{teamNames.map((n) => <option key={n} value={n}>{n}</option>)}</select>
            <button type="submit">Add</button>
          </form>
        </div>
      ))}
    </main>
  );
}
```

- [ ] **Step 2: Typecheck + build**
Run: `npx tsc --noEmit && npx next build`
Expected: clean; `/admin` compiles as a dynamic route.

- [ ] **Step 3: Commit**
```bash
git add app/admin/page.tsx
git commit -m "feat(admin): override UI (bonuses + per-tier knockout additions)"
```

---

## Notes for the implementer
- `BonusKey` and `TIERS`/`Tier` come from `@/lib/db/participant` and `@/lib/seed/schema` respectively.
- `syncOnce` is exported from `app/api/sync/route.ts`; calling it in-process with a `Bearer ${SYNC_SECRET}` + `?force=1` request reuses the exact fetch→recompute→persist path (auth passes, force bypasses the wake-skip). If `SYNC_SECRET` is unset, `recompute()` no-ops and the next scheduled sync applies the override.
- The recompute reads `manualOverride` via `loadState`, so both the immediate recompute and every future sync reflect the edit.
- **Deploy ordering (handled at finish, not a task):** the `ManualOverride` table must exist in prod BEFORE the new code (which queries it in `loadState`) serves traffic. Apply the migration first: `railway run npm run db:deploy`, then push. Also set `ADMIN_SECRET` in Railway.

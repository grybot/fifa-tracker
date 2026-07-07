# Delta-Aware Idle-Skip Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop `/api/sync` from skipping the sync that must record a just-finished match, by making the idle-skip delta-aware.

**Architecture:** A new pure predicate `hasUnsettledResults(fixtures, persisted)` in `lib/sync/run.ts`; the route skips only when `!hasActiveWindow(...) && !hasUnsettledResults(...)`, loading persisted match state only on an otherwise-idle tick.

**Tech Stack:** Next.js 16 route handler, Prisma, Vitest.

---

## Task 1: `hasUnsettledResults` pure predicate (TDD)

**Files:**
- Modify: `lib/sync/run.ts`
- Test: `lib/sync/run.test.ts`

- [ ] **Step 1: Add the failing tests.** Append this block to the END of `lib/sync/run.test.ts` (the file already defines the `fx` helper used here and imports from `./run`):

```ts
import { hasUnsettledResults } from "./run";

describe("hasUnsettledResults", () => {
  const persisted = (over: Partial<{ externalId: string | null; status: string; homeGoals: number | null; awayGoals: number | null }> = {}) =>
    ({ externalId: "e1", status: "FINISHED", homeGoals: 1, awayGoals: 0, ...over });

  it("is false when every fixture matches its persisted row", () => {
    expect(hasUnsettledResults([fx({ externalId: "e1", status: "FINISHED", homeGoals: 1, awayGoals: 0 })], [persisted()])).toBe(false);
  });
  it("is true when a fixture finished but the DB still has it LIVE", () => {
    expect(hasUnsettledResults(
      [fx({ externalId: "e1", status: "FINISHED", homeGoals: 1, awayGoals: 4 })],
      [persisted({ status: "LIVE", homeGoals: 1, awayGoals: 3 })],
    )).toBe(true);
  });
  it("is true when the score differs at equal status", () => {
    expect(hasUnsettledResults(
      [fx({ externalId: "e1", status: "LIVE", homeGoals: 2, awayGoals: 0 })],
      [persisted({ status: "LIVE", homeGoals: 1, awayGoals: 0 })],
    )).toBe(true);
  });
  it("is true for a LIVE/FINISHED fixture with no persisted row, false for a SCHEDULED one", () => {
    expect(hasUnsettledResults([fx({ externalId: "new", status: "FINISHED" })], [])).toBe(true);
    expect(hasUnsettledResults([fx({ externalId: "new", status: "LIVE" })], [])).toBe(true);
    expect(hasUnsettledResults([fx({ externalId: "new", status: "SCHEDULED", homeGoals: null, awayGoals: null })], [])).toBe(false);
  });
  it("ignores persisted rows with a null externalId (never a false negative)", () => {
    expect(hasUnsettledResults(
      [fx({ externalId: "x", status: "SCHEDULED", homeGoals: null, awayGoals: null })],
      [persisted({ externalId: null })],
    )).toBe(false);
  });
});
```

- [ ] **Step 2: Run, verify FAIL.** `npx vitest run lib/sync/run.test.ts` → FAIL (`hasUnsettledResults` is not exported).

- [ ] **Step 3: Implement.** Add to `lib/sync/run.ts`, directly AFTER the `hasActiveWindow` function:

```ts
export type PersistedResult = {
  externalId: string | null;
  status: string;
  homeGoals: number | null;
  awayGoals: number | null;
};

/** True when the provider reports a result the DB hasn't captured yet: a persisted
 *  match (keyed by externalId) whose status or score differs from the provider
 *  fixture, or a LIVE/FINISHED fixture with no persisted row at all. Lets the
 *  idle-skip fire only when provider and DB already agree — so the sync that must
 *  record a just-finished match (the tail of a knockout cluster, next kickoff hours
 *  out) is never skipped, and once captured, idle ticks return to skipping. */
export function hasUnsettledResults(fixtures: ProviderFixture[], persisted: PersistedResult[]): boolean {
  const byId = new Map<string, PersistedResult>();
  for (const p of persisted) if (p.externalId != null) byId.set(p.externalId, p);
  return fixtures.some((f) => {
    const p = byId.get(f.externalId);
    if (!p) return f.status === "LIVE" || f.status === "FINISHED";
    return p.status !== f.status || p.homeGoals !== f.homeGoals || p.awayGoals !== f.awayGoals;
  });
}
```

(`ProviderFixture` is already imported at the top of `run.ts`.)

- [ ] **Step 4: Run, verify PASS + typecheck.** `npx vitest run lib/sync/run.test.ts && npx tsc --noEmit` → all green.

- [ ] **Step 5: Commit.**
```bash
git add lib/sync/run.ts lib/sync/run.test.ts
git commit -m "feat(sync): hasUnsettledResults — provider-vs-persisted delta predicate"
```

---

## Task 2: Consult the predicate in the idle-skip

**Files:**
- Modify: `app/api/sync/route.ts`

- [ ] **Step 1: Extend the import.** Change:
```ts
import { buildSyncPlan, hasActiveWindow } from "@/lib/sync/run";
```
to:
```ts
import { buildSyncPlan, hasActiveWindow, hasUnsettledResults } from "@/lib/sync/run";
```

- [ ] **Step 2: Widen the skip condition.** Replace this block:
```ts
  // Skip the recompute when the schedule is idle: nothing live and no kickoff within the
  // lookahead. `?force=1` bypasses this.
  if (!force && !hasActiveWindow(fixtures, ranAt, IDLE_LOOKAHEAD_MIN)) {
    const run = await prisma.syncRun.create({
      data: { ranAt, provider: provider.name, status: "skipped", engineVersion: ENGINE_VERSION,
        notes: "idle: no live or imminent fixture on the provider schedule" },
    });
    return NextResponse.json({ status: "skipped", syncRunId: run.id });
  }
```
with:
```ts
  // Skip the recompute only when the schedule is idle AND the DB already agrees with the
  // provider. Checking persisted results too means the sync that must record a just-
  // finished match (the tail of a knockout cluster, with the next kickoff hours out) is
  // never skipped — the forward-only window used to race the final whistle. The persisted
  // read runs only on an otherwise-idle tick, so active windows keep their single fetch.
  // `?force=1` bypasses this.
  if (!force && !hasActiveWindow(fixtures, ranAt, IDLE_LOOKAHEAD_MIN)) {
    const persisted = await prisma.match.findMany({
      select: { externalId: true, status: true, homeGoals: true, awayGoals: true },
    });
    if (!hasUnsettledResults(fixtures, persisted)) {
      const run = await prisma.syncRun.create({
        data: { ranAt, provider: provider.name, status: "skipped", engineVersion: ENGINE_VERSION,
          notes: "idle: provider matches persisted; no live or imminent fixture" },
      });
      return NextResponse.json({ status: "skipped", syncRunId: run.id });
    }
  }
```

- [ ] **Step 3: Full gates.** `npx vitest run && npx tsc --noEmit && npx next build` → all tests pass; typecheck clean; build succeeds.

- [ ] **Step 4: Commit.**
```bash
git add "app/api/sync/route.ts"
git commit -m "fix(sync): idle-skip only when provider results match persisted state"
```

---

## Notes for the implementer
- `prisma.match.status` is the `MatchStatus` enum (values `SCHEDULED`/`LIVE`/`FINISHED`/…); it is assignable to `PersistedResult.status: string`, and comparing it to the provider's `FixtureStatus` union is a plain string compare — no cast needed.
- Do not touch `hasActiveWindow`, `buildSyncPlan`, `persist.ts`, or any scoring code — this change only widens *when* a sync runs, never *what* it writes.
- `force=1` must continue to bypass the whole skip (the block is already gated on `!force`).

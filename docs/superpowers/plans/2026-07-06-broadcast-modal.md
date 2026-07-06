# Commentator Broadcast Modal — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin-authored message every visitor sees once per device in a modal headed "From Our Lord and Savior", with Publish/Retract in the admin and localStorage seen-tracking.

**Architecture:** Append-only `BroadcastMessage` table (latest row = active; id = seen-key). Pure client-safe helpers in `lib/broadcast.ts` (seen decision + body validation); Prisma loader in `lib/db/broadcast.ts` (try/catch → null — the layout must never crash). `BroadcastModal` reads localStorage via a `useSyncExternalStore` store (SSR-safe, no lint-hostile setState-in-effect, no flash) and renders the tote-board modal. Admin gets a Broadcast panel wired to `publishBroadcast`/`retractBroadcast` actions.

**Tech Stack:** Next.js 16 (App Router, server actions), Prisma/Postgres, Vitest, plain CSS.

---

## File structure
- **Modify** `prisma/schema.prisma` + **Create** `prisma/migrations/20260706120000_add_broadcast_message/migration.sql`.
- **Create** `lib/broadcast.ts` (+ `.test.ts`) — `BROADCAST_SEEN_KEY`, `BROADCAST_MAX_LEN`, `shouldShowBroadcast`, `validateBroadcastBody` (pure; NO prisma — client-importable).
- **Create** `lib/db/broadcast.ts` — `getLatestBroadcast()` (prisma; server-only).
- **Modify** `app/admin/actions.ts` — `publishBroadcast`, `retractBroadcast`.
- **Create** `app/(gated)/_components/BroadcastModal.tsx`.
- **Modify** `app/admin/page.tsx` (Broadcast panel), `app/(gated)/layout.tsx` (fetch + render), `app/globals.css` (`.bx-*`).

---

## Task 1: Model + migration + pure helpers (TDD)

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260706120000_add_broadcast_message/migration.sql`
- Create: `lib/broadcast.ts`
- Test: `lib/broadcast.test.ts`

- [ ] **Step 1: Write the failing test** — create `lib/broadcast.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { shouldShowBroadcast, validateBroadcastBody, BROADCAST_SEEN_KEY, BROADCAST_MAX_LEN } from "./broadcast";

describe("shouldShowBroadcast", () => {
  it("never shows without an active message", () => {
    expect(shouldShowBroadcast(null, null)).toBe(false);
    expect(shouldShowBroadcast(null, "3")).toBe(false);
  });
  it("shows an unseen message (nothing stored, or a different id stored)", () => {
    expect(shouldShowBroadcast(4, null)).toBe(true);
    expect(shouldShowBroadcast(4, "3")).toBe(true);
  });
  it("hides a message this device already dismissed", () => {
    expect(shouldShowBroadcast(4, "4")).toBe(false);
  });
  it("exports a stable storage key", () => {
    expect(BROADCAST_SEEN_KEY).toBe("wc26-broadcast-seen");
  });
});

describe("validateBroadcastBody", () => {
  it("rejects empty / whitespace-only bodies", () => {
    expect(validateBroadcastBody("")).toMatch(/required/i);
    expect(validateBroadcastBody("   \n ")).toMatch(/required/i);
  });
  it("rejects bodies over the cap", () => {
    expect(validateBroadcastBody("x".repeat(BROADCAST_MAX_LEN + 1))).toMatch(/too long/i);
  });
  it("accepts a normal message", () => {
    expect(validateBroadcastBody("Blessed are the point-scorers.")).toBeNull();
  });
});
```

- [ ] **Step 2: Run it, verify FAIL**

Run: `npx vitest run lib/broadcast.test.ts` → FAIL ("Cannot find module './broadcast'").

- [ ] **Step 3: Create `lib/broadcast.ts`** (pure — no imports):

```ts
/** localStorage key holding the id of the last-dismissed broadcast (per device —
 *  the only possible "seen" scope for anonymous visitors, who all share one gate
 *  cookie). A new publish gets a new id, so it re-shows once to everyone. */
export const BROADCAST_SEEN_KEY = "wc26-broadcast-seen";

export const BROADCAST_MAX_LEN = 2000;

/** Show the modal iff there is an active message this device hasn't dismissed. */
export function shouldShowBroadcast(activeId: number | null, seenValue: string | null): boolean {
  if (activeId == null) return false;
  return seenValue !== String(activeId);
}

/** Returns an error string for an unpublishable body, else null. */
export function validateBroadcastBody(body: string): string | null {
  if (!body.trim()) return "Message is required.";
  if (body.length > BROADCAST_MAX_LEN) return `Message is too long (max ${BROADCAST_MAX_LEN} characters).`;
  return null;
}
```

- [ ] **Step 4: Run it, verify PASS**

Run: `npx vitest run lib/broadcast.test.ts` → PASS (7 tests).

- [ ] **Step 5: Add the model** to `prisma/schema.prisma`, right after the `model ManualOverride { ... }` block:

```prisma
model BroadcastMessage {
  id        Int      @id @default(autoincrement())
  body      String
  createdAt DateTime @default(now())
}
```

- [ ] **Step 6: Create** `prisma/migrations/20260706120000_add_broadcast_message/migration.sql`:

```sql
-- CreateTable
CREATE TABLE "BroadcastMessage" (
    "id" SERIAL NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BroadcastMessage_pkey" PRIMARY KEY ("id")
);
```

- [ ] **Step 7: Regenerate the client + typecheck**

Run: `npx prisma generate && npx tsc --noEmit`
Expected: "Generated Prisma Client"; tsc clean. (Do NOT run `prisma migrate dev` — no local DB; the deploy's migrate-on-start applies it in prod.)

- [ ] **Step 8: Commit**

```bash
git add lib/broadcast.ts lib/broadcast.test.ts prisma/schema.prisma prisma/migrations/20260706120000_add_broadcast_message
git commit -m "feat(broadcast): BroadcastMessage model + pure seen/validation helpers"
```

---

## Task 2: Loader + admin actions

**Files:**
- Create: `lib/db/broadcast.ts`
- Modify: `app/admin/actions.ts`

- [ ] **Step 1: Create `lib/db/broadcast.ts`:**

```ts
import { prisma } from "@/lib/prisma";

export type Broadcast = { id: number; body: string };

/** Latest commentator broadcast, or null. Never throws — the gated layout renders on
 *  every page and must not crash on a broadcast hiccup. */
export async function getLatestBroadcast(): Promise<Broadcast | null> {
  try {
    const row = await prisma.broadcastMessage.findFirst({ orderBy: { id: "desc" } });
    return row ? { id: row.id, body: row.body } : null;
  } catch {
    return null;
  }
}
```

- [ ] **Step 2: Add the actions** — in `app/admin/actions.ts`, extend the `@/lib/sync/overrides` import line's neighborhood with a new import (place next to the other `@/lib` imports):

```ts
import { validateBroadcastBody } from "@/lib/broadcast";
```

Then APPEND at the end of the file:

```ts
/** Publish a commentator broadcast (modal shown once per device). Error string or null. */
export async function publishBroadcast(body: string): Promise<string | null> {
  await requireAdmin();
  const trimmed = body.trim();
  const err = validateBroadcastBody(trimmed);
  if (err) return err;
  await prisma.broadcastMessage.create({ data: { body: trimmed } });
  return null;
}

/** Retract the active broadcast — no modal anywhere until the next publish. */
export async function retractBroadcast(): Promise<void> {
  await requireAdmin();
  await prisma.broadcastMessage.deleteMany({});
}
```

- [ ] **Step 3: Verify + commit**

Run: `npx tsc --noEmit && npx vitest run`
Expected: clean; all tests pass.

```bash
git add lib/db/broadcast.ts app/admin/actions.ts
git commit -m "feat(broadcast): latest-broadcast loader + publish/retract admin actions"
```

---

## Task 3: BroadcastModal component + CSS

**Files:**
- Create: `app/(gated)/_components/BroadcastModal.tsx`
- Modify: `app/globals.css`

- [ ] **Step 1: Create `app/(gated)/_components/BroadcastModal.tsx`:**

```tsx
"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { BROADCAST_SEEN_KEY, shouldShowBroadcast } from "@/lib/broadcast";

// Tiny external store over localStorage[BROADCAST_SEEN_KEY] — the same device as
// useMeSlug, extended with same-tab notification so dismissing closes instantly.
// The SSR snapshot is a sentinel meaning "unknown → render nothing", so devices
// that have already seen the message get no flash.
const listeners = new Set<() => void>();
const SSR_SENTINEL = "__ssr__";

function subscribe(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === BROADCAST_SEEN_KEY) onChange();
  };
  listeners.add(onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot(): string | null {
  try {
    return localStorage.getItem(BROADCAST_SEEN_KEY);
  } catch {
    return null;
  }
}

function getServerSnapshot(): string {
  return SSR_SENTINEL;
}

function markSeen(id: number): void {
  try {
    localStorage.setItem(BROADCAST_SEEN_KEY, String(id));
  } catch {
    // private mode — the local `closed` state still hides it for this visit
  }
  for (const l of listeners) l();
}

/** The commentator's word, once per device. Heading is fixed by decree. */
export function BroadcastModal({ message }: { message: { id: number; body: string } | null }) {
  const seen = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [closed, setClosed] = useState(false);
  const open =
    message != null && !closed && seen !== SSR_SENTINEL && shouldShowBroadcast(message.id, seen);

  const dismiss = useCallback(() => {
    if (message) markSeen(message.id);
    setClosed(true);
  }, [message]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, dismiss]);

  if (!open) return null;
  return (
    <div className="bx-overlay" onClick={dismiss} role="presentation">
      <div
        className="bx-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bx-head"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="bx-head" className="bx-head">
          From Our Lord and Savior
        </h2>
        <p className="bx-body">{message.body}</p>
        <button type="button" className="admin-btn bx-amen" onClick={dismiss} autoFocus>
          🙏 Amen
        </button>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Append the styles** at the END of `app/globals.css`:

```css
/* ===== commentator broadcast modal ===== */
.bx-overlay { position: fixed; inset: 0; z-index: 90; background: rgba(4, 7, 5, 0.78); backdrop-filter: blur(2px); display: flex; align-items: center; justify-content: center; padding: 20px; }
.bx-modal { background: linear-gradient(180deg, var(--panel2), #0a120d); border: 1px solid var(--amber-dim); border-radius: 6px; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.4), 0 0 30px var(--amber-glow), 0 18px 50px rgba(0, 0, 0, 0.6); max-width: 560px; width: 100%; padding: 26px 24px 22px; text-align: center; }
.bx-head { font-family: var(--display); font-size: clamp(18px, 4vw, 26px); letter-spacing: 0.06em; text-transform: uppercase; color: var(--amber); text-shadow: 0 0 10px var(--amber-glow); margin-bottom: 14px; }
.bx-body { font-family: var(--serif); font-style: italic; font-size: 15px; line-height: 1.6; color: var(--bone); white-space: pre-wrap; margin-bottom: 18px; }
.bx-amen { font-size: 12px; padding: 9px 22px; }
```

- [ ] **Step 3: Verify + commit**

Run: `npx tsc --noEmit && npx eslint "app/(gated)/_components/BroadcastModal.tsx"`
Expected: clean (warnings acceptable — report them; errors are not).

```bash
git add "app/(gated)/_components/BroadcastModal.tsx" app/globals.css
git commit -m "feat(broadcast): tote-board modal with per-device seen store"
```

---

## Task 4: Admin panel + layout wiring

**Files:**
- Modify: `app/admin/page.tsx`
- Modify: `app/(gated)/layout.tsx`

- [ ] **Step 1: Admin page — fetch + panel.** In `app/admin/page.tsx`:

(a) Extend the actions import:
```tsx
import { setOverride, clearOverride, publishBroadcast, retractBroadcast } from "./actions";
```

(b) Extend the data fetch — replace:
```tsx
  const [overrides, teams] = await Promise.all([
    prisma.manualOverride.findMany({ orderBy: { id: "asc" } }),
    prisma.team.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
  ]);
```
with:
```tsx
  const [overrides, teams, broadcast] = await Promise.all([
    prisma.manualOverride.findMany({ orderBy: { id: "asc" } }),
    prisma.team.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    prisma.broadcastMessage.findFirst({ orderBy: { id: "desc" } }),
  ]);
```

(c) Insert the Broadcast panel just BEFORE the closing `</main>`:
```tsx
      <h2>Broadcast</h2>
      <p className="cmp-note">
        Shown to every visitor once per device, in a modal headed “From Our Lord and Savior”.
        Publishing again re-shows it to everyone; Retract removes it everywhere.
      </p>
      <div style={{ margin: "10px 0" }}>
        Current: <code>{broadcast ? broadcast.body : "— none —"}</code>
        {broadcast && (
          <form
            action={async (_fd: FormData) => {
              "use server";
              await retractBroadcast();
            }}
            style={{ display: "inline", marginLeft: 8 }}
          >
            <button type="submit" className="admin-btn ghost">Retract</button>
          </form>
        )}
        <form
          action={async (fd: FormData) => {
            "use server";
            await publishBroadcast(String(fd.get("body") ?? ""));
          }}
          style={{ display: "flex", gap: 6, marginTop: 8, alignItems: "flex-start" }}
        >
          <textarea
            name="body"
            required
            rows={3}
            maxLength={2000}
            placeholder="Words for the flock…"
            className="admin-field"
            style={{ flex: 1, resize: "vertical" }}
          />
          <button type="submit" className="admin-btn">Publish</button>
        </form>
      </div>
```

- [ ] **Step 2: Layout wiring.** In `app/(gated)/layout.tsx`:

(a) Add imports (next to the existing ones):
```tsx
import { getLatestBroadcast } from "@/lib/db/broadcast";
import { BroadcastModal } from "./_components/BroadcastModal";
```

(b) Extend the `Promise.all` — replace:
```tsx
  const [{ rows, meta }, liveCount, facts] = await Promise.all([
    getLeaderboard(),
    getLiveMatchCount(),
    getMastheadFacts(),
  ]);
```
with:
```tsx
  const [{ rows, meta }, liveCount, facts, broadcast] = await Promise.all([
    getLeaderboard(),
    getLiveMatchCount(),
    getMastheadFacts(),
    getLatestBroadcast(),
  ]);
```

(c) Render the modal — directly after the `<Marquee blurbs={blurbs} />` line add:
```tsx
      <BroadcastModal message={broadcast} />
```

- [ ] **Step 3: Full gates**

Run: `npx vitest run && npx tsc --noEmit && npx next build`
Expected: all tests pass; typecheck clean; build succeeds.

- [ ] **Step 4: Commit**

```bash
git add app/admin/page.tsx "app/(gated)/layout.tsx"
git commit -m "feat(broadcast): admin publish/retract panel + modal on arrival"
```

---

## Notes for the implementer
- `requireAdmin` and `prisma` are already imported/defined in `app/admin/actions.ts` — reuse them; do not redefine.
- The modal's hooks (`useSyncExternalStore`, `useState`, `useCallback`, `useEffect`) all run BEFORE the `if (!open) return null` — required by the rules of hooks; do not reorder.
- The body renders as escaped text (`{message.body}` with `white-space: pre-wrap`) — never `dangerouslySetInnerHTML`.
- `.admin-btn`/`.admin-btn.ghost`/`.admin-field`/`.cmp-note` styles already exist.
- Server actions auto-refresh the route after a form submit, so the admin panel shows the new current message without extra plumbing.
- DEPLOY NOTE (handled at finish, not a task): the migration auto-applies via the `prisma migrate deploy &&` start command already wired into package.json.

# Commentator Broadcast Modal ("From Our Lord and Savior")

**Date:** 2026-07-06
**Status:** Design (approved direction; pending spec review)

## Problem & intent

The organizer/commentator wants to address the whole pool: write a short message in the admin, and every visitor sees it in a modal on arrival — once. The heading is always **"From Our Lord and Savior"**. Visitors are anonymous, so we need a way to know whether a given visitor has already seen the current message.

## The anonymous "seen" constraint (design-defining)

All visitors share one gate cookie (`sha256` of the shared passphrase — identical for everyone), so the server **cannot distinguish anonymous visitors**; server-side per-person tracking is impossible by construction. The only viable mechanism is **device-local storage**, which the app already uses for remember-me (`useMeSlug` / localStorage). Chosen semantics:

- localStorage key **`wc26-broadcast-seen`** stores the **id** of the last-dismissed message.
- The modal shows iff an active message exists AND its id ≠ the stored value.
- Publishing a new message creates a new id → everyone sees it once again.
- "Seen" is **per device**: a new device or incognito window shows the message again. This is the ceiling for anonymous users; accepted.

(A cookie-based variant was considered — it would let the server skip rendering the modal — and rejected: extra set-cookie plumbing for no real gain at this scale, and localStorage matches the established pattern.)

## Components

### 1. `BroadcastMessage` table (Prisma)
```
model BroadcastMessage {
  id        Int      @id @default(autoincrement())
  body      String
  createdAt DateTime @default(now())
}
```
Append-only; the **latest row is the active message** and its `id` is the seen-key. Retract deletes all rows (no active message → no modal). Migration is hand-written (same convention as `ManualOverride`) and auto-applies via the migrate-on-start deploy step.

### 2. Admin — "Broadcast" section on `/admin`
Below the existing panels: the current active message (or "— none —"), a multiline `<textarea name="body">` + **Publish** button, and a **Retract** button shown when a message is active. Server actions in `app/admin/actions.ts` (same guard pattern as overrides):
- `publishBroadcast(body)` — `requireAdmin()`; trim; reject empty (return an error string); cap length at 2000 chars; `prisma.broadcastMessage.create`.
- `retractBroadcast()` — `requireAdmin()`; `deleteMany({})`.
No recompute — broadcasts never touch scoring. Styling reuses `.admin-btn` / `.admin-field`.

### 3. Layout fetch — `getLatestBroadcast()`
In `lib/db/broadcast.ts`: `prisma.broadcastMessage.findFirst({ orderBy: { id: "desc" } })` → `{ id, body } | null`, wrapped in try/catch → `null` (the gated layout wraps every page; the broadcast must never crash it — same blast-radius discipline as `getMastheadFacts`). Joins the layout's existing `Promise.all`; the layout renders `<BroadcastModal message={latest} />` (or nothing when null) so the modal appears on any entry page, after the gate.

### 4. `BroadcastModal` — client component
`app/(gated)/_components/BroadcastModal.tsx`, `"use client"`, props `{ message: { id: number; body: string } | null }`:
- Seen check via localStorage (`wc26-broadcast-seen`), read after mount (`useSyncExternalStore` or state-in-effect consistent with `useMeSlug`'s SSR-null pattern) — renders nothing on the server and for seen devices; no flash.
- Unseen → full-screen dark overlay + a tote-board panel: fixed heading **"From Our Lord and Savior"** (display font, amber, uppercase), the body as **plain escaped text** with `white-space: pre-wrap` (line breaks preserved; React escaping — no HTML path, no `dangerouslySetInnerHTML`), rendered in the site's serif-italic "quip" voice, and a **"🙏 Amen"** dismiss button (`.admin-btn`-style amber).
- Dismiss, ESC, and overlay-click all: write the message id to localStorage, close.
- Accessibility: `role="dialog"`, `aria-modal="true"`, `aria-labelledby` on the heading, dismiss button focused on open.
- A pure helper `shouldShowBroadcast(activeId: number | null, seenValue: string | null): boolean` in `lib/broadcast-seen.ts` carries the decision logic (unit-testable without React).

### 5. Styles
`.bx-overlay` (fixed, dim + slight blur), `.bx-modal` (panel bg, amber border + glow, max-width ~560px), `.bx-head`, `.bx-body`, in the existing token vocabulary. No new tokens.

## Data flow
Admin publishes → new `BroadcastMessage` row → next layout render fetches it → `BroadcastModal` compares `id` vs localStorage → shows once → dismiss writes the id. Retract deletes rows → layout passes null → modal never renders.

## Error handling / guards
- `getLatestBroadcast()` failure → null → no modal, page unaffected.
- Empty/whitespace publish → rejected with an error string; >2000 chars rejected.
- localStorage unavailable (private mode edge) → the seen-write is try/caught (as `rememberMe` does); worst case the modal reappears next visit.
- Body rendered as text only — a body containing `<script>` displays literally.

## Testing
- `shouldShowBroadcast`: null message → false; unseen id → true; seen id → false; different id after new publish → true.
- Publish validation: empty/whitespace → error; >2000 chars → error; valid → accepted (validation logic unit-tested; route wiring build-verified).
- Existing suite green; `next build` passes.

## Design-philosophy fit
The modal is a tote-board panel: amber display heading, serif-italic body (the site's established commentary voice), LED-sober chrome, "🙏 Amen" as the single action — consistent with the house tone ("Not gambling advice").

## Out of scope (YAGNI)
- Message history/scheduling, multiple simultaneous messages, per-message analytics ("N people saw it" — impossible for anonymous users anyway), rich text/markdown, server-side seen tracking.

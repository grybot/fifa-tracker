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

"use client";

import { useSyncExternalStore } from "react";

export const ME_KEY = "wc26-me-slug";

// A tiny external store over localStorage[ME_KEY]. useSyncExternalStore is the
// idiomatic way to read client-only state without a setState-in-effect (and it
// returns the server snapshot null during SSR, avoiding hydration mismatch).
function subscribe(onChange: () => void): () => void {
  const handler = (e: StorageEvent) => {
    if (e.key === ME_KEY) onChange();
  };
  window.addEventListener("storage", handler);
  return () => window.removeEventListener("storage", handler);
}

function getSnapshot(): string | null {
  try {
    return localStorage.getItem(ME_KEY);
  } catch {
    return null;
  }
}

function getServerSnapshot(): string | null {
  return null;
}

/** The slug of the last-viewed player card, or null. Reactive to cross-tab writes. */
export function useMeSlug(): string | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Remember the slug of the last player card viewed (called from the card page). */
export function rememberMe(slug: string): void {
  try {
    localStorage.setItem(ME_KEY, slug);
  } catch {
    // ignore (private mode)
  }
}

"use client";

import { useRouter, usePathname } from "next/navigation";
import { useTransition } from "react";

type Rival = { slug: string; name: string };

/**
 * Head-to-head rival selector. Navigation-only: picking a rival pushes
 * `?vs=<slug>` onto the current player page so the Server Component can render
 * the comparison columns; clearing removes the param. No client data fetch.
 */
export function RivalPicker({
  rivals,
  selected,
  rivalName,
}: {
  rivals: Rival[];
  selected: string | null;
  rivalName: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  function go(vs: string) {
    startTransition(() => {
      router.push(vs ? `${pathname}?vs=${encodeURIComponent(vs)}` : pathname, { scroll: false });
    });
  }

  return (
    <div className={`h2h-bar ${pending ? "is-pending" : ""}`.trim()}>
      <span className="h2h-eyebrow">Head-to-Head</span>
      <span className="h2h-sep" aria-hidden="true">·</span>
      <label className="h2h-label" htmlFor="rival-select">
        Compare vs
      </label>
      <span className="h2h-selectwrap">
        <select
          id="rival-select"
          className="h2h-select"
          value={selected ?? ""}
          aria-label="Pick a rival for head-to-head comparison"
          onChange={(e) => go(e.target.value)}
        >
          <option value="">Pick a punter…</option>
          {rivals.map((r) => (
            <option key={r.slug} value={r.slug}>
              {r.name}
            </option>
          ))}
        </select>
        <span className="h2h-caret" aria-hidden="true">
          ▾
        </span>
      </span>
      {selected && (
        <button type="button" className="h2h-clear" onClick={() => go("")} aria-label={`Clear comparison with ${rivalName ?? "rival"}`}>
          ✕ Clear
        </button>
      )}
    </div>
  );
}

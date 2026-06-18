"use client";

import { useState, useTransition } from "react";
import { fetchRivalSummary } from "./actions";
import type { CardSummary } from "@/lib/db/participant";

type Rival = { slug: string; name: string };

function DeltaRow({ label, mine, theirs }: { label: string; mine: number; theirs: number }) {
  const diff = mine - theirs;
  const cls = diff > 0 ? "lead" : diff < 0 ? "trail" : "";
  const sign = diff > 0 ? "+" : "";
  return (
    <>
      <div className="cat">{label}</div>
      <div className="me-side">{mine}</div>
      <div className={`vs ${cls}`}>{diff === 0 ? "level" : `${sign}${diff}`}</div>
      <div className="them-side">{theirs}</div>
    </>
  );
}

/** Head-to-head: pick a rival, pull their totals via a server action, and show
 *  per-category deltas (me on the left, them on the right). */
export function RivalPicker({ me, rivals }: { me: CardSummary; rivals: Rival[] }) {
  const [theirs, setTheirs] = useState<CardSummary | null>(null);
  const [picked, setPicked] = useState("");
  const [pending, startTransition] = useTransition();

  function onPick(slug: string) {
    setPicked(slug);
    if (!slug) {
      setTheirs(null);
      return;
    }
    startTransition(async () => {
      setTheirs(await fetchRivalSummary(slug));
    });
  }

  return (
    <div className="h2h">
      <div className="h2h-pick">
        <label htmlFor="rival-select">Head-to-head vs</label>
        <select
          id="rival-select"
          value={picked}
          aria-label="Pick a rival for head-to-head"
          onChange={(e) => onPick(e.target.value)}
        >
          <option value="">Choose a punter…</option>
          {rivals.map((r) => (
            <option key={r.slug} value={r.slug}>
              {r.name}
            </option>
          ))}
        </select>
      </div>

      {pending && <p className="quip">Pulling the tale of the tape…</p>}

      {theirs && !pending && (
        <div className="h2h-grid" aria-live="polite">
          <div className="cat">
            {me.name} (#{me.rank}) vs {theirs.name} (#{theirs.rank})
          </div>
          <DeltaRow label="Total" mine={me.total} theirs={theirs.total} />
          <DeltaRow label="Group" mine={me.groupPts} theirs={theirs.groupPts} />
          <DeltaRow label="Knockout" mine={me.knockoutPts} theirs={theirs.knockoutPts} />
          <DeltaRow label="Bonus" mine={me.bonusPts} theirs={theirs.bonusPts} />
        </div>
      )}
    </div>
  );
}

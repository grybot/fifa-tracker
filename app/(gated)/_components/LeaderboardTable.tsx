"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { SearchJumpToMe, type CompanyOption } from "./SearchJumpToMe";
import { useMeSlug } from "./useMeSlug";

export type BoardRow = {
  rank: number;
  movement: "up" | "down" | "flat";
  delta: number | null;
  slug: string;
  name: string;
  company: string | null;
  total: number;
  prize: number;
  prizeLabel: string; // "€900", "€20", or "—"
  prizeNote: string | null; // "TIE×N POOL", "ENTRY REFUND", null
  refund: boolean;
  tied: boolean;
  top3: boolean;
};

const ARROWS = { up: "▲", down: "▼", flat: "■" } as const;
const UNKNOWN = "__unknown__";

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

export function LeaderboardTable({ rows }: { rows: BoardRow[] }) {
  const [query, setQuery] = useState("");
  const [company, setCompany] = useState("");
  const meSlug = useMeSlug();

  const companies: CompanyOption[] = useMemo(() => {
    const names = new Set<string>();
    let hasUnknown = false;
    for (const r of rows) {
      if (r.company) names.add(r.company);
      else hasUnknown = true;
    }
    const opts = [...names].sort().map((n) => ({ value: n, label: n }));
    if (hasUnknown) opts.push({ value: UNKNOWN, label: "Unknown / Other" });
    return opts;
  }, [rows]);

  const q = normalize(query.trim());
  const matches = (r: BoardRow): boolean => {
    if (q && !normalize(r.name).includes(q)) return false;
    if (company) {
      if (company === UNKNOWN) return r.company == null;
      return r.company === company;
    }
    return true;
  };

  const filtering = q.length > 0 || company.length > 0;
  const matchCount = filtering ? rows.filter(matches).length : rows.length;

  // The danger divider opens the "danger zone": every seat that wins no cash
  // prize (rank 10 is refund-only, below it nothing) sits beneath it, exactly as
  // in the mockup. It renders once, before the first zero-cash row.
  const dividerIndex = rows.findIndex((r) => r.prize === 0);

  // Search/company narrow the board to matching punters (hide the rest), keeping
  // each punter's real rank. The full standings show when nothing is filtered.
  const visibleRows = filtering ? rows.filter(matches) : rows;

  return (
    <>
      <SearchJumpToMe
        companies={companies}
        matchCount={matchCount}
        total={rows.length}
        onQueryChange={setQuery}
        onCompanyChange={setCompany}
      />

      <div className="board">
        <div className="scroller">
          <table className="tote">
            <thead>
              <tr>
                <th className="c">Pos</th>
                <th>Punter</th>
                <th className="c">24h</th>
                <th className="r">Pts</th>
                <th className="r">Payout</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((r, i) => {
                const isMe = meSlug != null && r.slug === meSlug;
                const rowClass = [
                  "row",
                  r.top3 ? `top3 r${r.rank}` : "",
                  r.tied ? "tie-band" : "",
                  isMe ? "me-row" : "",
                ]
                  .filter(Boolean)
                  .join(" ");

                // The danger divider is a property of the full standings — only the
                // unfiltered view shows it.
                const showDivider = !filtering && i === dividerIndex;

                const totalTone = isMe ? "led led-c" : "led";

                return (
                  <Fragment key={r.slug}>
                    {showDivider && (
                      <tr className="danger-divider" aria-hidden="true">
                        <td colSpan={5}>
                          <div className="bar">
                            <span className="ln" />
                            <span>⚠ Danger Zone · 10th = Last Paid Spot</span>
                            <span className="ln" />
                          </div>
                        </td>
                      </tr>
                    )}
                    <tr
                      className={rowClass}
                      data-slug={r.slug}
                      data-rank={r.rank}
                      style={{ animationDelay: `${Math.min(i, 24) * 45}ms` }}
                    >
                      <td className="rank-cell" style={{ textAlign: "center" }}>
                        <span className="rank-num led">{r.rank}</span>
                      </td>
                      <td>
                        <Link href={`/p/${r.slug}`} className="name">
                          {r.name}
                          {r.company && <span className="company">{r.company}</span>}
                        </Link>
                        {isMe && <span className="me-tag">◀ ME</span>}
                      </td>
                      <td className="move-cell">
                        <span className={`move ${r.movement}`}>
                          {ARROWS[r.movement]}
                          {r.delta != null && r.delta > 0 && <small> {r.delta}</small>}
                        </span>
                      </td>
                      <td className="total-cell">
                        <span className={`total ${totalTone}`}>{r.total}</span>
                      </td>
                      <td className="prize-cell">
                        <span
                          className={`prize ${r.refund ? "refund" : ""} ${r.prizeLabel === "—" ? "none" : ""}`.trim()}
                        >
                          {r.prizeLabel}
                        </span>
                        {r.prizeNote && <span className="prize-note">{r.prizeNote}</span>}
                      </td>
                    </tr>
                  </Fragment>
                );
              })}
              {filtering && visibleRows.length === 0 && (
                <tr>
                  <td colSpan={5} className="no-match">
                    No punters match.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="board-foot">
          <div className="legend">
            <span>
              <i>▲▼</i> 24h movement
            </span>
            <span>
              <i>TIE</i> pooled prize split
            </span>
          </div>
          <div>Prize pool · top 10 paid</div>
        </div>
      </div>
    </>
  );
}

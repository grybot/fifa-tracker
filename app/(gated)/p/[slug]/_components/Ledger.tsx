import type { LedgerEvent } from "@/lib/db/ledger";

const MATCH_ICON = { exact: "🎯", outcome: "✓", miss: "✗", pending: "–" } as const;
const MATCH_WORD = { exact: "exact", outcome: "right outcome", miss: "missed", pending: "pending" } as const;

/** Freshest events shown by default; older ones collapse behind a toggle so the
 *  feed stays compact as the tournament fills in. */
const VISIBLE = 5;

function score(h: number | null, a: number | null): string {
  return h == null || a == null ? "–" : `${h}–${a}`;
}

function LedgerRow({ e }: { e: LedgerEvent }) {
  return (
    <div className={`led-row${e.fresh ? " fresh" : ""}`}>
      {e.kind === "match" && (
        <>
          <div className="fix">
            <span className="teams">
              {e.homeFlag && <span className="flag" aria-hidden="true">{e.homeFlag} </span>}
              {e.home} <span className="res">{score(e.actualHome, e.actualAway)}</span> {e.away}
              {e.awayFlag && <span className="flag" aria-hidden="true"> {e.awayFlag}</span>}
            </span>
            <span className="call">your call {e.predHome}-{e.predAway}</span>
          </div>
          <span className="badge" aria-hidden="true">{MATCH_ICON[e.status]}</span>
          <span className="sr-only">{MATCH_WORD[e.status]}</span>
          <span className={`pts ${e.status}`}>+{e.pts}</span>
        </>
      )}
      {e.kind === "knockout" && (
        <>
          <div className="fix">
            <span className="teams">
              🏆 {e.flag && <span className="flag" aria-hidden="true">{e.flag} </span>}{e.team}
              <span className="res"> through to {e.tierLabel}</span>
            </span>
          </div>
          <span className="badge" aria-hidden="true">✅</span>
          <span className="pts exact">+{e.pts}</span>
        </>
      )}
      {e.kind === "bonus" && (
        <>
          <div className="fix">
            <span className="teams">🥇 {e.label}<span className="res"> {e.actual}</span></span>
          </div>
          <span className="badge" aria-hidden="true">✅</span>
          <span className="pts outcome">+{e.pts}</span>
        </>
      )}
    </div>
  );
}

export function Ledger({ events }: { events: LedgerEvent[] }) {
  if (events.length === 0) {
    return <p className="cmp-note">No points on the board yet — your ledger fills as results land.</p>;
  }
  const head = events.slice(0, VISIBLE);
  const rest = events.slice(VISIBLE);
  return (
    <div className="ledger">
      {head.map((e, i) => (
        <LedgerRow e={e} key={`${e.kind}-${i}`} />
      ))}
      {rest.length > 0 && (
        <details className="led-more">
          <summary className="led-toggle">
            <span className="more-show">▾ Show {rest.length} more</span>
            <span className="more-hide">▴ Show fewer</span>
          </summary>
          {rest.map((e, i) => (
            <LedgerRow e={e} key={`${e.kind}-${VISIBLE + i}`} />
          ))}
        </details>
      )}
    </div>
  );
}

"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { WarRoomBoard, WarRoomCall, WarRoomRow } from "@/lib/warroom/board";
import { useMeSlug } from "../_components/useMeSlug";

const POLL_MS = 25_000;
const ARROW = { up: "▲", down: "▼", flat: "■" } as const;
const CALL_ICON = { exact: "🎯", outcome: "✓", out: "✗" } as const;
const CALL_LABEL = { exact: "exact — on track for +3", outcome: "right outcome — +1", out: "out so far" } as const;

const abbr = (s: string) => s.slice(0, 3).toUpperCase();

/** Live, self-refreshing provisional board. Polls /api/war-room every ~25s, pausing
 *  while the tab is hidden and catching up the moment it's focused again. Focusing a
 *  live match swaps the swing column for every player's submitted call on that game. */
export function WarRoomLive({ initial }: { initial: WarRoomBoard }) {
  const [board, setBoard] = useState<WarRoomBoard>(initial);
  const [flash, setFlash] = useState(0);
  const [focus, setFocus] = useState<"overall" | number>("overall");
  const meSlug = useMeSlug();
  const stopped = useRef(false);

  useEffect(() => {
    stopped.current = false;
    async function tick() {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const res = await fetch("/api/war-room", { cache: "no-store" });
        if (!res.ok) return;
        const next = (await res.json()) as WarRoomBoard;
        if (!stopped.current) {
          setBoard(next);
          setFlash((f) => f + 1);
        }
      } catch {
        /* keep last good board */
      }
    }
    const id = window.setInterval(tick, POLL_MS);
    const onVis = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stopped.current = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const { rows, liveFixtures, live, feedOk, cutoffRank } = board;
  const movers = rows.filter((r) => r.ptsDelta !== 0).length;

  // Focus is valid only while its match is still live; otherwise fall back to the
  // overall swing (derived, so a match ending mid-view never strands the column).
  const liveNos = new Set(liveFixtures.map((f) => f.matchNo));
  const activeFocus = focus !== "overall" && liveNos.has(focus) ? focus : "overall";
  const focal = activeFocus === "overall" ? null : (liveFixtures.find((f) => f.matchNo === activeFocus) ?? null);
  const callsBySlug = focal ? new Map(focal.calls.map((c) => [c.slug, c])) : null;
  const colLabel = focal ? `${focal.homeCode ?? abbr(focal.home)}–${focal.awayCode ?? abbr(focal.away)}` : "Live";

  return (
    <>
      <div className="plate wr-plate">
        <span className={`plate-num wr-num${live ? " is-live" : ""}`}>⚡</span>
        <h2>War Room</h2>
        <span className="rule" />
        <span key={flash} className={`wr-beat${live ? " on" : ""}`} aria-hidden="true" />
      </div>

      <p className="wr-lede">
        Every <b>in-progress</b> match scored as if it ended right now — the board
        reshuffles live. {live ? "Focus a match to see the whole field's calls." : "It wakes up on match day."}
      </p>

      {!feedOk && (
        <p className="cmp-note">⚠ Live feed unavailable — showing the last settled board.</p>
      )}

      {/* LIVE NOW strip */}
      <div className={`wr-livebar${live ? "" : " quiet"}`}>
        <span className="wr-livebar-label">
          {live ? (
            <>
              <span className="dot" aria-hidden="true" /> Live Now
            </>
          ) : (
            "No matches live"
          )}
        </span>
        {live ? (
          <div className="wr-fixtures">
            {liveFixtures.map((f) => (
              <span className="wr-fix" key={f.matchNo}>
                <span className="wr-team">
                  {f.homeFlag && (
                    <span className="flag" aria-hidden="true">
                      {f.homeFlag}{" "}
                    </span>
                  )}
                  {f.home}
                </span>
                <span className="wr-fix-score">
                  {f.homeGoals ?? 0}–{f.awayGoals ?? 0}
                </span>
                <span className="wr-team">
                  {f.away}
                  {f.awayFlag && (
                    <span className="flag" aria-hidden="true">
                      {" "}
                      {f.awayFlag}
                    </span>
                  )}
                </span>
              </span>
            ))}
          </div>
        ) : (
          <span className="wr-settled-note">The board is settled — come back when the football&apos;s on.</span>
        )}
      </div>

      <div className="plate">
        <span className="plate-num">{live ? "▶" : "■"}</span>
        <h2>{live ? "Provisional Standings" : "Standings"}</h2>
        <span className="rule" />
        {live && movers > 0 && <span className="wr-movers">{movers} on the move</span>}
      </div>

      {live && (
        <div className="wr-tabs" role="tablist" aria-label="Focus a live match">
          <button
            type="button"
            role="tab"
            aria-selected={activeFocus === "overall"}
            className={`wr-tab${activeFocus === "overall" ? " on" : ""}`}
            onClick={() => setFocus("overall")}
          >
            Overall swing
          </button>
          {liveFixtures.map((f) => (
            <button
              key={f.matchNo}
              type="button"
              role="tab"
              aria-selected={activeFocus === f.matchNo}
              className={`wr-tab${activeFocus === f.matchNo ? " on" : ""}`}
              onClick={() => setFocus(f.matchNo)}
            >
              {f.homeFlag} {f.homeCode ?? abbr(f.home)} {f.homeGoals ?? 0}–{f.awayGoals ?? 0}{" "}
              {f.awayCode ?? abbr(f.away)} {f.awayFlag}
            </button>
          ))}
        </div>
      )}

      <div className="board">
        <div className="scroller">
          <table className="tote">
            <thead>
              <tr>
                <th className="c">Pos</th>
                <th>Punter</th>
                <th className="c">{colLabel}</th>
                <th className="r">Pts</th>
                <th className="r">Payout</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <WarRoomRowView
                  key={r.slug}
                  r={r}
                  isMe={meSlug != null && r.slug === meSlug}
                  showDivider={i > 0 && rows[i - 1].rank <= cutoffRank && r.rank > cutoffRank}
                  cutoffRank={cutoffRank}
                  call={callsBySlug ? (callsBySlug.get(r.slug) ?? null) : undefined}
                />
              ))}
            </tbody>
          </table>
        </div>
        <div className="board-foot">
          <div className="legend">
            {focal ? (
              <span>
                <i>🎯</i> exact &middot; <i>✓</i> outcome &middot; <i>✗</i> out — if it ended now
              </span>
            ) : (
              <>
                <span>
                  <i>swing</i> since the board last settled
                </span>
                <span>
                  <i>▲▼</i> into / out of the money
                </span>
              </>
            )}
          </div>
          <div>
            Provisional · top {cutoffRank} paid ·{" "}
            <span suppressHydrationWarning>
              refreshed {new Date(board.computedAt).toLocaleTimeString()}
            </span>
          </div>
        </div>
      </div>
    </>
  );
}

function WarRoomRowView({
  r,
  isMe,
  showDivider,
  cutoffRank,
  call,
}: {
  r: WarRoomRow;
  isMe: boolean;
  showDivider: boolean;
  cutoffRank: number;
  /** undefined = show the overall swing; null/value = a focused match is selected. */
  call: WarRoomCall | null | undefined;
}) {
  const crossedIn = r.settledRank != null && r.settledRank > cutoffRank && r.rank <= cutoffRank;
  const crossedOut = r.settledRank != null && r.settledRank <= cutoffRank && r.rank > cutoffRank;
  const dir = r.rankDelta == null || r.rankDelta === 0 ? "flat" : r.rankDelta > 0 ? "up" : "down";
  const focused = call !== undefined;

  const rowClass = [
    "row",
    r.rank <= 3 ? `top3 r${r.rank}` : "",
    isMe ? "me-row" : "",
    !focused && r.ptsDelta !== 0 ? "wr-mover" : "",
    !focused && crossedIn ? "wr-in" : "",
    !focused && crossedOut ? "wr-out" : "",
    focused && call?.status === "exact" ? "wr-nailed" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Fragment>
      {showDivider && (
        <tr className="danger-divider" aria-hidden="true">
          <td colSpan={5}>
            <div className="bar">
              <span className="ln" />
              <span>⚠ Danger Zone · {cutoffRank}th = Last Paid Spot</span>
              <span className="ln" />
            </div>
          </td>
        </tr>
      )}
      <tr className={rowClass} data-slug={r.slug}>
        <td className="rank-cell" style={{ textAlign: "center" }}>
          <span className="rank-num led">{r.rank}</span>
        </td>
        <td>
          <Link href={`/p/${r.slug}`} className="name">
            {r.name}
            {r.company && <span className="company">{r.company}</span>}
          </Link>
          {isMe && <span className="me-tag">◀ ME</span>}
          {!focused && crossedIn && <span className="wr-tag in">▲ Into the money</span>}
          {!focused && crossedOut && <span className="wr-tag out">▼ Out of the money</span>}
        </td>
        <td className="move-cell">
          {focused ? (
            call ? (
              <span className={`wr-call ${call.status}`}>
                <span className="wr-call-score">
                  {call.predHome}-{call.predAway}
                </span>
                <span className="wr-call-badge" aria-hidden="true">
                  {CALL_ICON[call.status]}
                </span>
                <span className="sr-only">{CALL_LABEL[call.status]}</span>
                <span className="wr-call-pts">+{call.pts}</span>
              </span>
            ) : (
              <span className="wr-flat">—</span>
            )
          ) : r.ptsDelta === 0 ? (
            <span className="wr-flat">—</span>
          ) : (
            <span className="wr-swing">
              <span className={`wr-pts ${r.ptsDelta > 0 ? "up" : "down"}`}>
                {r.ptsDelta > 0 ? `+${r.ptsDelta}` : r.ptsDelta}
              </span>
              <span className={`move ${dir}`}>
                {ARROW[dir]}
                {r.rankDelta != null && r.rankDelta !== 0 && <small> {Math.abs(r.rankDelta)}</small>}
              </span>
            </span>
          )}
        </td>
        <td className="total-cell">
          <span className={`total led${isMe ? " led-c" : ""}`}>{r.total}</span>
        </td>
        <td className="prize-cell">
          <span className={`prize ${r.refund ? "refund" : ""} ${r.prize === 0 && !r.refund ? "none" : ""}`.trim()}>
            {r.prize > 0 ? `€${r.prize}` : r.refund ? "€20" : "—"}
          </span>
        </td>
      </tr>
    </Fragment>
  );
}

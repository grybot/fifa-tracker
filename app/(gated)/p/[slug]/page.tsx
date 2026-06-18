import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { getParticipantCard, type GroupRow, type GroupResult } from "@/lib/db/participant";
import { streakNote } from "@/lib/quirk";
import { RivalPicker } from "./_components/RivalPicker";
import { RememberMe } from "./_components/RememberMe";

export const dynamic = "force-dynamic";

const RESULT_ICON: Record<GroupResult, string> = {
  exact: "✅",
  outcome: "🟡",
  miss: "❌",
  pending: "·",
};
const RESULT_CLASS: Record<GroupResult, string> = {
  exact: "hit",
  outcome: "part",
  miss: "miss",
  pending: "pend",
};
const ROW_CLASS: Partial<Record<GroupResult, string>> = { exact: "ok", outcome: "part" };

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const card = await getParticipantCard(slug);
  return {
    title: card ? `${card.name} · My Results vs Actual` : "Player not found · WC26 Office Tote",
    robots: { index: false, follow: false },
  };
}

/** Longest run of consecutive scored matches that were hits (exact or outcome). */
function currentStreak(rows: GroupRow[]): number {
  const played = rows.filter((r) => r.result !== "pending");
  let best = 0;
  let run = 0;
  for (const r of played) {
    if (r.result === "exact" || r.result === "outcome") {
      run += 1;
      best = Math.max(best, run);
    } else {
      run = 0;
    }
  }
  return best;
}

function quip(card: NonNullable<Awaited<ReturnType<typeof getParticipantCard>>>): string {
  const { header } = card;
  if (header.rank === 1) return "Top of the tree — everyone else is playing for second.";
  if (header.rank === 10) return "Clinging to the last paid seat by your fingernails — don't look down.";
  if (header.inTheMoney) return "In the money, but the chasing pack can smell it. Hold the line.";
  if (header.distanceToCutoff > 0)
    return `${header.distanceToCutoff} point${header.distanceToCutoff === 1 ? "" : "s"} off the cash — one good night away.`;
  return "Plenty of football left — the tote board has a long memory.";
}

function scoreText(h: number | null, a: number | null): string {
  return h == null || a == null ? "–" : `${h}-${a}`;
}

const KO_STATE_LABEL = { banked: "✓", busted: "✕", alive: "•", pending: "" } as const;

export default async function PlayerPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const card = await getParticipantCard(slug);
  if (!card) notFound();

  const { header, group, knockout, bonus } = card;
  const streak = streakNote(currentStreak(group.rows));
  const koHasPicks = knockout.some((t) => t.picks.length > 0);

  return (
    <>
      <RememberMe slug={card.slug} />

      <Link href="/" className="backlink">
        ◀ Back to the standings
      </Link>

      <div className="plate">
        <span className="plate-num">02</span>
        <h2>My Results vs Actual</h2>
        <span className="rule" />
      </div>

      {/* ===== MY CARD ===== */}
      <div className="mycard">
        <div className="myhead">
          <div className="rankbig">
            <small>Position</small>#{String(header.rank).padStart(2, "0")}
          </div>
          <div className="who">
            <div className="nm">{card.name}</div>
            <div className="title-q">
              <span className="star">★</span> {header.title}
            </div>
            {card.company && <div className="company">{card.company}</div>}
          </div>
          <div className="ptsbig">
            <span className="n">{header.total}</span>
            <span className="u">Total Points</span>
          </div>
        </div>

        <div className="breakdown">
          <div className="cell g">
            <div className="lab">Group</div>
            <div className="val">{header.groupPts}</div>
            <div className="meta">{group.played} played</div>
          </div>
          <div className="cell k">
            <div className="lab">Knockout</div>
            <div className="val">{header.knockoutPts}</div>
            <div className="meta">{card.knockoutStarted ? "in play" : "not started"}</div>
          </div>
          <div className="cell b">
            <div className="lab">Bonus</div>
            <div className="val">{header.bonusPts}</div>
            <div className="meta">{bonus.filter((b) => b.hit).length} of 4 hit</div>
          </div>
        </div>

        <div className="mystrip">
          {streak && (
            <span className="streak">
              <span className="fire">🔥</span> {streak}
            </span>
          )}
          <span className="quip">&ldquo;{quip(card)}&rdquo;</span>
          <span className={`ifnow ${header.prize === 0 ? "none" : ""}`.trim()}>{header.ifItEndedNow}</span>
        </div>
      </div>

      {/* biggest hit / miss flourish */}
      {(group.biggestHit || group.biggestMiss) && (
        <div className="subhead">
          <span>
            {group.biggestHit && `★ Biggest hit: ${group.biggestHit.home} v ${group.biggestHit.away} (+${group.biggestHit.pts})`}
            {group.biggestHit && group.biggestMiss && "   ·   "}
            {group.biggestMiss && `✕ Biggest miss: ${group.biggestMiss.home} v ${group.biggestMiss.away}`}
          </span>
          <span className="ln" />
        </div>
      )}

      {/* group results */}
      <div className="subhead">
        <span>Group Stage · My Scoreline vs Actual</span>
        <span className="ln" />
      </div>
      <div className="scroller2">
        <table className="results">
          <thead>
            <tr>
              <th>Fixture</th>
              <th className="c">My Call</th>
              <th className="c">Actual</th>
              <th className="c">Res</th>
              <th className="r">Pts</th>
            </tr>
          </thead>
          <tbody>
            {group.rows.map((g) => (
              <tr key={g.matchNo} className={`row ${ROW_CLASS[g.result] ?? ""}`.trim()}>
                <td className="match">
                  <span className="flag" aria-hidden="true">
                    {g.homeFlag ?? ""}
                  </span>
                  {g.home}
                  <span className="vs"> v </span>
                  {g.away}
                  <span className="flag" aria-hidden="true">
                    {g.awayFlag ?? ""}
                  </span>
                </td>
                <td className="sc mine">{g.predHome}-{g.predAway}</td>
                <td className={`sc ${g.result === "pending" ? "pend" : "act"}`}>
                  {g.result === "pending" ? "—" : scoreText(g.actualHome, g.actualAway)}
                </td>
                <td className="res-ico">{RESULT_ICON[g.result]}</td>
                <td className={`res-pts ${RESULT_CLASS[g.result]}`}>
                  {g.result === "pending" ? "—" : `+${g.pts}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* knockout */}
      <div className="subhead">
        <span>Knockout Bracket · My Picks</span>
        <span className="ln" />
      </div>
      {card.knockoutStarted ? (
        <div className="ko-grid">
          {knockout
            .filter((t) => t.picks.length > 0)
            .map((t) => (
              <div key={t.tier} className="ko-tier">
                <div className="ko-head">
                  <span className="ko-name">{t.label}</span>
                  <span className="ko-worth">+{t.pointsEach} each</span>
                </div>
                <div className="ko-picks">
                  {t.picks.map((p) => (
                    <span key={`${t.tier}-${p.team}`} className={`ko-pick ${p.state}`}>
                      <span className="flag" aria-hidden="true">
                        {p.flag ?? ""}
                      </span>
                      {p.team} {KO_STATE_LABEL[p.state]}
                    </span>
                  ))}
                </div>
              </div>
            ))}
        </div>
      ) : (
        <div className="ko-tier">
          <p className="ko-locked">
            🔒 Bracket locked — knockout scoring opens at the Round of 32.
            {koHasPicks && " Your picks are in and waiting."}
          </p>
        </div>
      )}

      {/* bonus board */}
      <div className="subhead">
        <span>Bonus Board · 4 Picks · 16 pts each</span>
        <span className="ln" />
      </div>
      <div className="bonus-grid">
        {bonus.map((b) => {
          const state = b.hit == null ? "pending" : b.hit ? "hit" : "miss";
          const ico = b.hit == null ? "⏳" : b.hit ? "✅" : "❌";
          return (
            <div key={b.key} className={`bonus ${state}`}>
              <span className="worth">WORTH 16</span>
              <div className="cat">{b.label}</div>
              <div className="pickrow">
                <span className="lab">My Pick</span>
                <span className="val mine">
                  {b.myPickFlag && (
                    <span className="flag" aria-hidden="true">
                      {b.myPickFlag}{" "}
                    </span>
                  )}
                  {b.myPick ?? "—"}
                </span>
              </div>
              <div className="pickrow">
                <span className="lab">Actual</span>
                <span className="val act">
                  {b.actualFlag && (
                    <span className="flag" aria-hidden="true">
                      {b.actualFlag}{" "}
                    </span>
                  )}
                  {b.actual ?? "TBD"}
                </span>
              </div>
              <div className="foot">
                <span className="ico">{ico}</span>
                <span className="pts">{b.hit ? "+16" : "+0"}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* head-to-head */}
      <div className="subhead">
        <span>Head-to-Head</span>
        <span className="ln" />
      </div>
      <RivalPicker
        me={{
          slug: card.slug,
          name: card.name,
          rank: header.rank,
          total: header.total,
          groupPts: header.groupPts,
          knockoutPts: header.knockoutPts,
          bonusPts: header.bonusPts,
        }}
        rivals={card.rivalsAvailable}
      />
    </>
  );
}

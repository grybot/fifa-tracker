import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import {
  getParticipantCard,
  buildComparison,
  type GroupRow,
  type GroupResult,
  type GroupCell,
  type BonusCell,
  type KnockoutPickView,
} from "@/lib/db/participant";
import { streakNote } from "@/lib/quirk";
import { RivalPicker } from "./_components/RivalPicker";
import { RememberMe } from "./_components/RememberMe";
import { buildLedger, buildCeiling } from "@/lib/db/ledger";
import { Ledger } from "./_components/Ledger";
import { CeilingCard } from "./_components/CeilingCard";

export const dynamic = "force-dynamic";

const RESULT_ICON: Record<GroupResult, string> = {
  exact: "✅",
  outcome: "🟡",
  miss: "❌",
  pending: "–",
};
const RESULT_CLASS: Record<GroupResult, string> = {
  exact: "hit",
  outcome: "part",
  miss: "miss",
  pending: "pend",
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const card = await getParticipantCard(slug);
  return {
    title: card ? `${card.name} · My Results vs Actual` : "Player not found · WC26 Big Board",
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
  return "Plenty of football left — the big board has a long memory.";
}

function scoreText(h: number | null, a: number | null): string {
  return h == null || a == null ? "–" : `${h}-${a}`;
}

/** A player's predicted scoreline + result badge + pts for one fixture cell. */
function MatchPickCell({ cell, tone }: { cell: GroupCell; tone: "mine" | "rival" }) {
  return (
    <div className={`cmp-cell pick ${tone}`}>
      <span className="cmp-score">
        {cell.predHome}-{cell.predAway}
      </span>
      <span className="cmp-badge" aria-hidden="true">
        {RESULT_ICON[cell.result]}
      </span>
      <span className={`cmp-pts ${RESULT_CLASS[cell.result]}`}>
        {cell.result === "pending" ? "–" : `+${cell.pts}`}
      </span>
    </div>
  );
}

/** A player's bonus pick + hit/miss badge + pts for one bonus cell. */
function BonusPickCell({ cell, tone }: { cell: BonusCell; tone: "mine" | "rival" }) {
  const state = cell.hit == null ? "pending" : cell.hit ? "hit" : "miss";
  const ico = cell.hit == null ? "⏳" : cell.hit ? "✅" : "❌";
  return (
    <div className={`cmp-cell pick ${tone}`}>
      <span className="cmp-pickname">
        {cell.pickFlag && (
          <span className="flag" aria-hidden="true">
            {cell.pickFlag}{" "}
          </span>
        )}
        {cell.pick ?? "—"}
      </span>
      <span className="cmp-badge" aria-hidden="true">
        {ico}
      </span>
      <span className={`cmp-pts ${state}`}>{cell.hit ? "+16" : "+0"}</span>
    </div>
  );
}

const KO_ICON: Record<KnockoutPickView["state"], string> = {
  banked: "✅",
  pending: "⏳",
  busted: "❌",
};
const KO_LABEL: Record<KnockoutPickView["state"], string> = {
  banked: "qualified",
  pending: "pending",
  busted: "out",
};

/** A knockout team pick: flag + name + qualified/pending/out badge (+pts when banked).
 *  The emoji is decorative; an sr-only word carries the state for screen readers. */
function KoPickChip({ pick, pointsEach }: { pick: KnockoutPickView; pointsEach: number }) {
  return (
    <span className={`ko-pick ${pick.state}`} title={pick.team}>
      {pick.flag && (
        <span className="flag" aria-hidden="true">
          {pick.flag}
        </span>
      )}
      {pick.team}
      <span className="ko-badge" aria-hidden="true">
        {KO_ICON[pick.state]}
      </span>
      <span className="sr-only">{KO_LABEL[pick.state]}</span>
      {pick.state === "banked" && <span className="ko-gain">+{pointsEach}</span>}
    </span>
  );
}

export default async function PlayerPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ vs?: string | string[] }>;
}) {
  const { slug } = await params;
  const { vs } = await searchParams;
  const card = await getParticipantCard(slug);
  if (!card) notFound();

  // Resolve the rival from ?vs= — must be a real participant and not the viewed
  // player. Anything invalid is silently ignored (renders the 2-column view).
  const vsSlug = Array.isArray(vs) ? vs[0] : vs;
  const rivalCard =
    vsSlug && vsSlug !== slug ? await getParticipantCard(vsSlug) : null;
  const cmp = buildComparison(card, rivalCard);

  const { header, group, bonus } = card;
  const streak = streakNote(currentStreak(group.rows));
  const ledger = buildLedger(card);
  const ceiling = buildCeiling(card);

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

      {/* ===== HEADER CARD ===== */}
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
          {header.prevRank != null && header.prevRank !== header.rank && (
            <span className={`mymove ${header.rank < header.prevRank ? "up" : "down"}`}>
              {header.rank < header.prevRank ? "▲" : "▼"} {Math.abs(header.prevRank - header.rank)} since the last results
            </span>
          )}
          {streak && (
            <span className="streak">
              <span className="fire">🔥</span> {streak}
            </span>
          )}
          <span className="quip">&ldquo;{quip(card)}&rdquo;</span>
          <span className={`ifnow ${header.prize === 0 ? "none" : ""}`.trim()}>{header.ifItEndedNow}</span>
        </div>
      </div>

      <CeilingCard ceiling={ceiling} />

      <div className="plate">
        <span className="plate-num">03</span>
        <h2>Matchday Ledger</h2>
        <span className="rule" />
        <span className="ledger-meta">newest first</span>
      </div>
      <Ledger events={ledger} />

      {/* ===== HEAD-TO-HEAD PICKER (directly below header) ===== */}
      <RivalPicker
        rivals={card.rivalsAvailable}
        selected={rivalCard ? rivalCard.slug : null}
        rivalName={rivalCard?.name ?? null}
      />

      {/* ===== COMPARISON BODY — column-aligned, collapsible sections ===== */}
      <div className={`cmp ${cmp.hasRival ? "cols-3" : "cols-2"}`}>
        {/* ① BONUSES */}
        <details className="cmp-sec" open>
          <summary className="cmp-summary">
            <span className="cmp-aff" aria-hidden="true" />
            <span className="cmp-sec-title">Bonuses</span>
            <span className="cmp-sec-pts">+{header.bonusPts}</span>
            <span className="cmp-sec-meta">4 picks · 16 pts each</span>
          </summary>

          <div className="cmp-rows" role="table" aria-label="Bonus picks comparison">
            <div className="cmp-row head" role="row">
              <span className="cmp-rowlabel" role="columnheader">
                Bonus
              </span>
              <span className="cmp-colhead mine" role="columnheader">
                {card.name}
              </span>
              <span className="cmp-colhead actual" role="columnheader">
                Actual
              </span>
              {cmp.hasRival && (
                <span className="cmp-colhead rival" role="columnheader">
                  {rivalCard!.name}
                </span>
              )}
            </div>

            {cmp.bonuses.map((b) => (
              <div className="cmp-row" role="row" key={b.key}>
                <span className="cmp-rowlabel" role="rowheader">
                  <span className="lbl">{b.label}</span>
                  <span className="worth">Worth {b.worth}</span>
                </span>
                <span className="cmp-colcell" role="cell">
                  <BonusPickCell cell={b.mine} tone="mine" />
                </span>
                <span className="cmp-colcell" role="cell">
                  <div className="cmp-cell actual">
                    <span className="cmp-pickname">
                      {b.actualFlag && (
                        <span className="flag" aria-hidden="true">
                          {b.actualFlag}{" "}
                        </span>
                      )}
                      {b.actual ?? "TBD"}
                    </span>
                  </div>
                </span>
                {cmp.hasRival && (
                  <span className="cmp-colcell" role="cell">
                    <BonusPickCell cell={b.rival!} tone="rival" />
                  </span>
                )}
              </div>
            ))}
          </div>
        </details>

        {/* ② PLAYOFF TEAMS */}
        {cmp.playoffs.length > 0 && (
          <details className="cmp-sec" open>
            <summary className="cmp-summary">
              <span className="cmp-aff" aria-hidden="true" />
              <span className="cmp-sec-title">Playoff Teams</span>
              <span className="cmp-sec-pts">+{header.knockoutPts}</span>
              <span className="cmp-sec-meta">Knockout · points bank when a pick advances</span>
            </summary>

            <div className="ko-grid">
              {cmp.playoffs.map((t) => {
                const banked = t.mine.filter((p) => p.state === "banked").length;
                return (
                  <div className="ko-tier" key={t.tier}>
                    <div className="ko-head">
                      <span className="ko-name">{t.label}</span>
                      <span className="ko-worth">
                        +{t.pointsEach} each · {banked}/{t.mine.length} through
                      </span>
                    </div>
                    {cmp.hasRival && <span className="ko-who">{card.name}</span>}
                    <div className="ko-picks">
                      {t.mine.length === 0 ? (
                        <span className="ko-empty">No picks</span>
                      ) : (
                        t.mine.map((p) => (
                          <KoPickChip key={p.team} pick={p} pointsEach={t.pointsEach} />
                        ))
                      )}
                    </div>
                    {cmp.hasRival && (
                      <>
                        <span className="ko-who rival">{rivalCard!.name}</span>
                        <div className="ko-picks">
                          {(t.rival ?? []).length === 0 ? (
                            <span className="ko-empty">No picks</span>
                          ) : (
                            t.rival!.map((p) => (
                              <KoPickChip key={p.team} pick={p} pointsEach={t.pointsEach} />
                            ))
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </details>
        )}

        {/* ③ MATCHES */}
        {cmp.hasRival && (
          <details className="cmp-sec" open>
            <summary className="cmp-summary">
              <span className="cmp-aff" aria-hidden="true" />
              <span className="cmp-sec-title">Matches</span>
              <span className="cmp-sec-pts">+{header.groupPts}</span>
              <span className="cmp-sec-meta">Group stage · scoreline vs actual</span>
            </summary>

            <div className="cmp-rows" role="table" aria-label="Match scoreline comparison">
              <div className="cmp-row head" role="row">
                <span className="cmp-rowlabel" role="columnheader">
                  Fixture
                </span>
                <span className="cmp-colhead mine" role="columnheader">
                  {card.name}
                </span>
                <span className="cmp-colhead actual" role="columnheader">
                  Actual
                </span>
                {cmp.hasRival && (
                  <span className="cmp-colhead rival" role="columnheader">
                    {rivalCard!.name}
                  </span>
                )}
              </div>

              {cmp.matches.map((m) => (
                <div className={`cmp-row ${RESULT_CLASS[m.status]}`} role="row" key={m.matchNo}>
                  <span className="cmp-rowlabel fixture" role="rowheader">
                    <span className="flag" aria-hidden="true">
                      {m.homeFlag ?? ""}
                    </span>
                    {m.home}
                    <span className="vs"> v </span>
                    {m.away}
                    <span className="flag" aria-hidden="true">
                      {m.awayFlag ?? ""}
                    </span>
                  </span>
                  <span className="cmp-colcell" role="cell">
                    <MatchPickCell cell={m.mine} tone="mine" />
                  </span>
                  <span className="cmp-colcell" role="cell">
                    <div className="cmp-cell actual">
                      <span className={`cmp-score ${m.status === "pending" ? "pend" : ""}`.trim()}>
                        {m.status === "pending" ? "—" : scoreText(m.actualHome, m.actualAway)}
                      </span>
                    </div>
                  </span>
                  {cmp.hasRival && (
                    <span className="cmp-colcell" role="cell">
                      <MatchPickCell cell={m.rival!} tone="rival" />
                    </span>
                  )}
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </>
  );
}

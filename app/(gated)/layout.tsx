import type { ReactNode } from "react";
import { getLeaderboard } from "@/lib/db/leaderboard";
import { getLiveMatchCount } from "@/lib/providers/live";
import { buildBlurbs, getMastheadFacts } from "@/lib/db/masthead";
import { getLatestBroadcast } from "@/lib/db/broadcast";
import { Marquee } from "./_components/Marquee";
import { Countdown } from "./_components/Countdown";
import { BroadcastModal } from "./_components/BroadcastModal";

export const dynamic = "force-dynamic";

export default async function GatedLayout({ children }: { children: ReactNode }) {
  // The "Live" pill reads the ESPN feed directly so a kickoff shows within ~15s,
  // not whenever the next cron sync persists Match.status. Scores still come from
  // getLeaderboard (persisted). Both run in parallel.
  const [{ rows, meta }, liveCount, facts, broadcast] = await Promise.all([
    getLeaderboard(),
    getLiveMatchCount(),
    getMastheadFacts(),
    getLatestBroadcast(),
  ]);
  const leader = rows[0] ?? null;
  const blurbs = buildBlurbs({
    leaderName: leader?.name ?? null,
    leaderTotal: leader?.total ?? null,
    liveCount,
    stage: facts.stage,
    next: facts.next,
    rows,
  });
  const live = liveCount > 0;

  return (
    <>
      <Marquee blurbs={blurbs} />
      <BroadcastModal message={broadcast} />
      <div className="wrap">
        <header className="masthead">
          <div className="badge-row">
            {live ? (
              <span className="pill live">
                <span className="dot" aria-hidden="true" />
                Live · {liveCount} match{liveCount === 1 ? "" : "es"}
              </span>
            ) : (
              <span className="pill idle">{facts.stage}</span>
            )}
            <span className="pill">Season 2026</span>
            <span className="pill">{meta.totalParticipants} Entrants</span>
          </div>
          <h1>
            World Cup <span className="green">&apos;26</span> Big Board
          </h1>
          <div className="sub-tag">
            Predict &middot; Score &middot; Profit <span className="sep">&#47;&#47;</span> Big Board FC
            Sweepstake <span className="sep">&#47;&#47;</span>{" "}
            {!live && facts.next ? <Countdown kickoffUtc={facts.next.kickoffUtc} /> : <>updated {meta.dataAgeLabel}</>}
          </div>
        </header>

        {children}

        <footer className="ticker-foot">
          &#9679; Not gambling advice &#9679; Bragging rights are non-refundable &#9679;{" "}
          <b>WC26 BIG BOARD</b> &#9679; &copy; Big Board FC &#9679;
        </footer>
      </div>
    </>
  );
}

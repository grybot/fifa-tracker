import type { ReactNode } from "react";
import { getLeaderboard } from "@/lib/db/leaderboard";
import { getLiveMatchCount } from "@/lib/providers/live";
import { Marquee } from "./_components/Marquee";

export const dynamic = "force-dynamic";

/** Build the ticker blurbs from live standings — leader, the tie at the cutoff,
 *  live/idle state, and the danger-zone reminder. Plain strings (escaped) except
 *  the layout's own <b> flashes, which Marquee injects. */
function buildBlurbs(leaderName: string | null, leaderTotal: number | null, liveCount: number): string[] {
  const blurbs: string[] = [];
  if (leaderName && leaderTotal != null) {
    blurbs.push(`★ LEADER ${leaderName.toUpperCase()} ON ${leaderTotal} PTS`);
  }
  blurbs.push(liveCount > 0 ? `${liveCount} MATCH${liveCount === 1 ? "" : "ES"} LIVE NOW` : "GROUP STAGE IN PROGRESS");
  blurbs.push("KNOCKOUT ROUND OPENS SOON");
  blurbs.push("DANGER ZONE = 10TH PLACE CUTOFF");
  blurbs.push("PREDICT · SCORE · PROFIT");
  return blurbs;
}

export default async function GatedLayout({ children }: { children: ReactNode }) {
  // The "Live" pill reads the ESPN feed directly so a kickoff shows within ~15s,
  // not whenever the next cron sync persists Match.status. Scores still come from
  // getLeaderboard (persisted). Both run in parallel.
  const [{ rows, meta }, liveCount] = await Promise.all([getLeaderboard(), getLiveMatchCount()]);
  const leader = rows[0] ?? null;
  const blurbs = buildBlurbs(leader?.name ?? null, leader?.total ?? null, liveCount);
  const live = liveCount > 0;

  return (
    <>
      <Marquee blurbs={blurbs} />
      <div className="wrap">
        <header className="masthead">
          <div className="badge-row">
            {live ? (
              <span className="pill live">
                <span className="dot" aria-hidden="true" />
                Live · {liveCount} match{liveCount === 1 ? "" : "es"}
              </span>
            ) : (
              <span className="pill idle">Group Stage</span>
            )}
            <span className="pill">Season 2026</span>
            <span className="pill">{meta.totalParticipants} Entrants</span>
          </div>
          <h1>
            World Cup <span className="green">&apos;26</span> Big Board
          </h1>
          <div className="sub-tag">
            Predict &middot; Score &middot; Profit <span className="sep">&#47;&#47;</span> Big Board FC
            Sweepstake <span className="sep">&#47;&#47;</span> updated {meta.dataAgeLabel}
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

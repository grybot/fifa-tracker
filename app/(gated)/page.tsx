import type { Metadata } from "next";
import Link from "next/link";
import { getLeaderboard } from "@/lib/db/leaderboard";
import { getCarouselStats } from "@/lib/db/stats";
import { LeaderboardTable, type BoardRow } from "./_components/LeaderboardTable";
import { StatsCarousel } from "./_components/StatsCarousel";
import { MyPositionLink } from "./_components/MyPositionLink";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "The Standings · WC26 Big Board",
  robots: { index: false, follow: false },
};

export default async function LeaderboardPage() {
  const [{ rows }, slides] = await Promise.all([getLeaderboard(), getCarouselStats()]);

  // Tie-size per rank so each tied block can show "TIE×N POOL".
  const tieSize = new Map<number, number>();
  for (const r of rows) tieSize.set(r.rank, (tieSize.get(r.rank) ?? 0) + 1);

  const boardRows: BoardRow[] = rows.map((r) => {
    let prizeLabel: string;
    let prizeNote: string | null = null;
    if (r.prize > 0) {
      prizeLabel = `€${r.prize}`;
      if (r.tied) prizeNote = `TIE×${tieSize.get(r.rank)} POOL`;
    } else if (r.refund) {
      prizeLabel = "€20";
      prizeNote = "ENTRY REFUND";
    } else {
      prizeLabel = "—";
    }
    return {
      rank: r.rank,
      movement: r.movement,
      delta: r.delta,
      slug: r.slug,
      name: r.name,
      company: r.company,
      total: r.total,
      prize: r.prize,
      prizeLabel,
      prizeNote,
      refund: r.refund,
      tied: r.tied,
      top3: r.rank <= 3,
    };
  });

  return (
    <>
      <MyPositionLink />
      <Link href="/war-room" className="wr-cta">
        <span className="dot" aria-hidden="true" />⚡ Enter the War Room — live match-day board ▶
      </Link>
      <div className="plate">
        <span className="plate-num">01</span>
        <h2>The Standings</h2>
        <span className="rule" />
      </div>
      <StatsCarousel slides={slides} />
      <LeaderboardTable rows={boardRows} />
    </>
  );
}

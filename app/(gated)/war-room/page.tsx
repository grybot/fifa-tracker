import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { getWarRoomBoard } from "@/lib/warroom/board";
import { WarRoomLive } from "./WarRoomLive";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "War Room · WC26 Big Board",
  robots: { index: false, follow: false },
};

export default function WarRoomPage() {
  return (
    <>
      <Link href="/" className="backlink">
        ◀ Back to the standings
      </Link>
      {/* Stream the shell + skeleton immediately; the board fills in when ready,
          rather than blocking the whole navigation on the ESPN + scoring pass. */}
      <Suspense fallback={<WarRoomSkeleton />}>
        <WarRoomBoardLoader />
      </Suspense>
    </>
  );
}

async function WarRoomBoardLoader() {
  const board = await getWarRoomBoard();
  return <WarRoomLive initial={board} />;
}

function WarRoomSkeleton() {
  return (
    <>
      <div className="plate wr-plate">
        <span className="plate-num wr-num">⚡</span>
        <h2>War Room</h2>
        <span className="rule" />
      </div>
      <p className="wr-lede">Spinning up the live board — fetching scores and recomputing the field…</p>
      <div className="board">
        <div className="wr-skeleton" aria-live="polite">
          <span className="wr-skel-dot" aria-hidden="true" /> Loading live standings…
        </div>
      </div>
    </>
  );
}

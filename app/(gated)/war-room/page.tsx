import type { Metadata } from "next";
import Link from "next/link";
import { getWarRoomBoard } from "@/lib/warroom/board";
import { WarRoomLive } from "./WarRoomLive";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "War Room · WC26 Big Board",
  robots: { index: false, follow: false },
};

export default async function WarRoomPage() {
  const board = await getWarRoomBoard();
  return (
    <>
      <Link href="/" className="backlink">
        ◀ Back to the standings
      </Link>
      <WarRoomLive initial={board} />
    </>
  );
}

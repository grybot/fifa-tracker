import { NextResponse } from "next/server";
import { getWarRoomBoard } from "@/lib/warroom/board";

export const dynamic = "force-dynamic";

/** Live provisional board as JSON. Gated by the passphrase proxy like the rest of
 *  the app; the War Room page polls this every ~25s. Cheap (TTL-cached in the lib). */
export async function GET(): Promise<Response> {
  try {
    const board = await getWarRoomBoard();
    return NextResponse.json(board);
  } catch {
    return NextResponse.json({ status: "error", error: "war room unavailable" }, { status: 503 });
  }
}

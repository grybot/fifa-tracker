import { prisma } from "@/lib/prisma";

export type Broadcast = { id: number; body: string };

/** Latest commentator broadcast, or null. Never throws — the gated layout renders on
 *  every page and must not crash on a broadcast hiccup. */
export async function getLatestBroadcast(): Promise<Broadcast | null> {
  try {
    const row = await prisma.broadcastMessage.findFirst({ orderBy: { id: "desc" } });
    return row ? { id: row.id, body: row.body } : null;
  } catch {
    return null;
  }
}

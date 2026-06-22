import { getProvider } from "@/lib/providers";

const TTL_MS = 15_000;

// Module-level cache so concurrent page renders share one ESPN call per ~15s on a
// long-running Railway container.
let cache: { at: number; count: number } | null = null;
let inflight: Promise<number> | null = null;

/** How many matches ESPN currently reports in progress — read live, independent of
 *  the persisted Match.status (which only flips when /api/sync runs and writes it).
 *  This is what makes the masthead "Live" pill aware of a kickoff within seconds
 *  instead of waiting for the next cron sync. Feed errors degrade to the last-good
 *  value (or 0) so the layout always renders. */
export async function getLiveMatchCount(): Promise<number> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.count;
  if (inflight) return inflight;
  inflight = getProvider()
    .getFixtures()
    .then((fx) => {
      const count = fx.filter((f) => f.status === "LIVE").length;
      cache = { at: Date.now(), count };
      inflight = null;
      return count;
    })
    .catch(() => {
      inflight = null;
      return cache?.count ?? 0;
    });
  return inflight;
}

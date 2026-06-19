import { prisma } from "@/lib/prisma";

/** LED colour family for a slide. "gold" has no `Led` tone — the carousel renders
 *  it with the local `.led-gold` class; every other value maps 1:1 to `Led`. */
export type StatTone = "amber" | "green" | "red" | "me" | "gold";

export type CarouselSlide = {
  id: string; // stable key, e.g. "top-syndicate"
  kicker: string; // small label, e.g. "TOP SYNDICATE"
  title: string; // the subject (winner name / company)
  value: string; // the LED numeral string, e.g. "60", "6", "+4"
  unit: string | null; // e.g. "AVG PTS", "EXACT", "→ #3"
  sub: string | null; // serif flavour line
  tone: StatTone;
};

// ───────────────────────── pure helpers (no Prisma — unit-tested) ─────────────────────────

export type ScoreLite = { slug: string; name: string; company: string | null; total: number };

/** Highest average total per company (any company with >=1 member). Ties → the
 *  alphabetically-first company name. Null when nobody has a company. */
export function topSyndicate(
  scores: ScoreLite[],
): { company: string; avg: number; members: number } | null {
  const byCo = new Map<string, { sum: number; n: number }>();
  for (const s of scores) {
    if (!s.company) continue; // freelancers (no company) excluded
    const e = byCo.get(s.company) ?? { sum: 0, n: 0 };
    e.sum += s.total;
    e.n += 1;
    byCo.set(s.company, e);
  }
  let best: { company: string; avg: number; members: number } | null = null;
  for (const [company, { sum, n }] of [...byCo.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const avg = Math.round(sum / n);
    if (!best || avg > best.avg) best = { company, avg, members: n };
  }
  return best;
}

export type PredLite = { slug: string; name: string; predHome: number; predAway: number };
export type MatchLite = { matchNo: number; homeGoals: number; awayGoals: number; preds: PredLite[] };

const outcome = (h: number, a: number): -1 | 0 | 1 => (h > a ? 1 : h < a ? -1 : 0);

/** Most exact-scoreline hits across finished matches. Null when nobody has any. */
export function sharpestShooter(
  matches: MatchLite[],
): { slug: string; name: string; exact: number } | null {
  const hits = new Map<string, { name: string; exact: number }>();
  for (const m of matches) {
    for (const p of m.preds) {
      const e = hits.get(p.slug) ?? { name: p.name, exact: 0 };
      if (p.predHome === m.homeGoals && p.predAway === m.awayGoals) e.exact += 1;
      hits.set(p.slug, e);
    }
  }
  return pickTop(hits, (v) => v.exact, (slug, v) => ({ slug, name: v.name, exact: v.exact }));
}

/** Longest CURRENT correct-outcome streak: walk matches ascending by matchNo; the
 *  "current" streak is the run unbroken through the latest finished match. A missing
 *  prediction for a finished match breaks that participant's run. */
export function hotHand(
  matches: MatchLite[],
): { slug: string; name: string; streak: number } | null {
  const ordered = [...matches].sort((a, b) => a.matchNo - b.matchNo);
  if (ordered.length === 0) return null;
  const cur = new Map<string, { name: string; streak: number }>();
  for (const m of ordered) {
    const act = outcome(m.homeGoals, m.awayGoals);
    const seen = new Set<string>();
    for (const p of m.preds) {
      seen.add(p.slug);
      const e = cur.get(p.slug) ?? { name: p.name, streak: 0 };
      e.streak = outcome(p.predHome, p.predAway) === act ? e.streak + 1 : 0;
      cur.set(p.slug, e);
    }
    for (const [slug, e] of cur) if (!seen.has(slug)) e.streak = 0;
  }
  return pickTop(cur, (v) => v.streak, (slug, v) => ({ slug, name: v.name, streak: v.streak }));
}

export type RankPair = { slug: string; name: string; rank: number; prevRank: number | null };

/** Biggest climb since the previous sync, from persisted prevRank. Null when nobody
 *  climbed (everyone flat/falling, or only one sync has ever run). */
export function biggestMover(
  rows: RankPair[],
): { slug: string; name: string; delta: number; rank: number } | null {
  let best: { slug: string; name: string; delta: number; rank: number } | null = null;
  for (const r of [...rows].sort((a, b) => a.slug.localeCompare(b.slug))) {
    if (r.prevRank == null) continue;
    const delta = r.prevRank - r.rank; // positive = climbed
    if (delta > 0 && (!best || delta > best.delta)) {
      best = { slug: r.slug, name: r.name, delta, rank: r.rank };
    }
  }
  return best;
}

/** King of the hill from rank-1 snapshot timestamps (ms epoch, ascending). Returns
 *  the display-ready degradation outcome so a sparse history never shows noise. */
export function kingOfTheHill(
  capturedAtMs: number[],
): { kind: "days"; days: number } | { kind: "sparse"; snapshots: number } | null {
  const n = capturedAtMs.length;
  if (n === 0) return null;
  if (n < 3) return { kind: "sparse", snapshots: n };
  const days = Math.floor((capturedAtMs[n - 1] - capturedAtMs[0]) / 86_400_000);
  if (days <= 0) return { kind: "sparse", snapshots: n };
  return { kind: "days", days };
}

/** "1ST" / "2ND" / "3RD" / "7TH" — uppercase to match the other unit labels. */
export function ordinal(n: number): string {
  const v = n % 100;
  const suffix = v >= 11 && v <= 13 ? "TH" : (["TH", "ST", "ND", "RD"][n % 10] ?? "TH");
  return `${n}${suffix}`;
}

/** Pick the highest-scoring entry (>0 only), tie-broken by slug ascending. */
function pickTop<V, R>(
  m: Map<string, V>,
  score: (v: V) => number,
  build: (slug: string, v: V) => R,
): R | null {
  let best: { slug: string; v: V } | null = null;
  for (const [slug, v] of [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (score(v) <= 0) continue; // 0 hits/streak is never a winner
    if (!best || score(v) > score(best.v)) best = { slug, v };
  }
  return best ? build(best.slug, best.v) : null;
}

// ───────────────────────── DB fetch + assembly ─────────────────────────

/** One read pass → the renderable carousel slides. Slides whose stat has no winner
 *  (or whose history is empty) are dropped, so the client only sees real content. */
export async function getCarouselStats(): Promise<CarouselSlide[]> {
  const [scores, finished, bonusBaronRow, rank1Snaps] = await Promise.all([
    prisma.participantScore.findMany({
      include: { participant: { include: { company: true } } },
    }),
    prisma.match.findMany({
      where: {
        status: "FINISHED",
        homeGoals: { not: null },
        awayGoals: { not: null },
        matchNo: { not: null },
      },
      include: { groupPreds: { include: { participant: true } } },
    }),
    prisma.participantScore.findFirst({
      where: { bonusPts: { gt: 0 } },
      orderBy: [{ bonusPts: "desc" }, { participant: { slug: "asc" } }],
      include: { participant: true },
    }),
    prisma.rankSnapshot.findMany({
      where: { rank: 1 },
      orderBy: { capturedAt: "asc" },
      select: { participantId: true, capturedAt: true },
    }),
  ]);

  const scoreLite: ScoreLite[] = scores.map((s) => ({
    slug: s.participant.slug,
    name: s.participant.displayName,
    company: s.participant.company?.name ?? null,
    total: s.total,
  }));
  const rankPairs: RankPair[] = scores.map((s) => ({
    slug: s.participant.slug,
    name: s.participant.displayName,
    rank: s.rank,
    prevRank: s.prevRank,
  }));
  const matchLite: MatchLite[] = finished.map((m) => ({
    matchNo: m.matchNo!,
    homeGoals: m.homeGoals!,
    awayGoals: m.awayGoals!,
    preds: m.groupPreds.map((p) => ({
      slug: p.participant.slug,
      name: p.participant.displayName,
      predHome: p.predHome,
      predAway: p.predAway,
    })),
  }));

  // King of the hill: the participant with the MOST rank-1 snapshots, then degrade.
  const byPid = new Map<number, number[]>();
  for (const r of rank1Snaps) {
    const arr = byPid.get(r.participantId) ?? [];
    arr.push(r.capturedAt.getTime());
    byPid.set(r.participantId, arr);
  }
  // Most rank-1 snapshots wins; ties broken by participantId ascending so the king
  // is deterministic (matching the slug-ascending convention of the pure helpers).
  const kingPid =
    [...byPid.entries()].sort((a, b) => b[1].length - a[1].length || a[0] - b[0])[0]?.[0] ?? null;
  const koth = kingPid == null ? null : kingOfTheHill(byPid.get(kingPid)!);
  const kingName =
    kingPid == null
      ? null
      : (scores.find((s) => s.participantId === kingPid)?.participant.displayName ?? null);

  const syn = topSyndicate(scoreLite);
  const sharp = sharpestShooter(matchLite);
  const hot = hotHand(matchLite);
  const mover = biggestMover(rankPairs);

  const slides: (CarouselSlide | null)[] = [
    syn
      ? {
          id: "top-syndicate",
          kicker: "TOP SYNDICATE",
          title: syn.company,
          value: String(syn.avg),
          unit: "AVG PTS",
          sub: `${syn.members} member${syn.members === 1 ? "" : "s"}`,
          tone: "amber",
        }
      : null,
    sharp
      ? {
          id: "sharpest-shooter",
          kicker: "SHARPEST SHOOTER",
          title: sharp.name,
          value: String(sharp.exact),
          unit: "EXACT",
          sub: "perfect scorelines called",
          tone: "green",
        }
      : null,
    hot
      ? {
          id: "hot-hand",
          kicker: "HOT HAND",
          title: hot.name,
          value: String(hot.streak),
          unit: "IN A ROW",
          sub: "current correct-outcome streak",
          tone: "amber",
        }
      : null,
    bonusBaronRow
      ? {
          id: "bonus-baron",
          kicker: "BONUS BARON",
          title: bonusBaronRow.participant.displayName,
          value: String(bonusBaronRow.bonusPts / 16),
          unit: "OF 4",
          sub: `${bonusBaronRow.bonusPts} bonus pts`,
          tone: "gold",
        }
      : null,
    koth && kingName
      ? {
          id: "king-of-the-hill",
          kicker: "KING OF THE HILL",
          title: kingName,
          value: koth.kind === "days" ? String(koth.days) : String(koth.snapshots),
          unit: koth.kind === "days" ? "DAYS ON TOP" : "TIMES ON TOP",
          sub: koth.kind === "days" ? "longest reign" : "history still building",
          tone: "gold",
        }
      : null,
    mover
      ? {
          id: "biggest-mover",
          kicker: "BIGGEST MOVER",
          title: mover.name,
          value: `+${mover.delta}`,
          unit: `→ ${ordinal(mover.rank)}`,
          sub: "since last sync",
          tone: "green",
        }
      : null,
  ];

  return slides.filter((s): s is CarouselSlide => s !== null);
}

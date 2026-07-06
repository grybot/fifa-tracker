import { prisma } from "@/lib/prisma";

export const STAGE_LABEL: Record<string, string> = {
  GROUP: "Group Stage",
  R32: "Round of 32",
  R16: "Round of 16",
  QF: "Quarter-Finals",
  SF: "Semi-Finals",
  THIRD: "3rd-Place Playoff",
  FINAL: "The Final",
};
const STAGE_ORDER = ["GROUP", "R32", "R16", "QF", "SF", "THIRD", "FINAL"];

export type NextFixture = { home: string; away: string; stageLabel: string; kickoffUtc: string };
export type BlurbRow = { name: string; rank: number; total: number; movement: "up" | "down" | "flat"; delta: number | null };
export type MastheadFacts = { stage: string; next: NextFixture | null };

/** Points behind 10th that still count as "one good result away". */
export const CUT_WATCH_WINDOW = 16;

/** Human stage label from the persisted matches: the earliest stage with an
 *  unfinished match; all finished → the latest stage + " — Complete"; empty → a
 *  neutral fallback. */
export function stageLabel(matches: { stage: string; status: string }[]): string {
  const idx = (s: string) => STAGE_ORDER.indexOf(s);
  const unfinished = matches.filter((m) => m.status !== "FINISHED" && m.status !== "VOID");
  if (unfinished.length > 0) {
    const earliest = unfinished.reduce((a, b) => (idx(a.stage) <= idx(b.stage) ? a : b));
    return STAGE_LABEL[earliest.stage] ?? "Season 2026";
  }
  if (matches.length > 0) {
    const latest = matches.reduce((a, b) => (idx(a.stage) >= idx(b.stage) ? a : b));
    return `${STAGE_LABEL[latest.stage] ?? "Season 2026"} — Complete`;
  }
  return "Season 2026";
}

export type BlurbInput = {
  leaderName: string | null;
  leaderTotal: number | null;
  liveCount: number;
  stage: string;
  next: NextFixture | null;
  rows: BlurbRow[];
};

/** The ticker's fuel — every blurb from live data, each omitted when its inputs are
 *  missing. LED-sober glyphs only (★ ● ▶ ▲); plain text (the Marquee escapes nothing,
 *  so nothing here may ever come from user input beyond participant/team names). */
export function buildBlurbs(input: BlurbInput): string[] {
  const blurbs: string[] = [];
  if (input.leaderName && input.leaderTotal != null) {
    blurbs.push(`★ LEADER ${input.leaderName.toUpperCase()} ON ${input.leaderTotal} PTS`);
  }
  if (input.liveCount > 0) {
    blurbs.push(`● ${input.liveCount} MATCH${input.liveCount === 1 ? "" : "ES"} LIVE NOW`);
  } else if (input.next) {
    blurbs.push(`▶ NEXT: ${input.next.home.toUpperCase()} v ${input.next.away.toUpperCase()} — ${input.next.stageLabel.toUpperCase()}`);
  } else {
    blurbs.push(input.stage.toUpperCase());
  }
  const cutRow = input.rows.find((r) => r.rank === 10);
  if (cutRow) {
    const chasing = input.rows.filter((r) => r.rank > 10 && cutRow.total - r.total <= CUT_WATCH_WINDOW).length;
    if (chasing > 0) blurbs.push(`CUT LINE: 10TH ON ${cutRow.total} — ${chasing} CHASING WITHIN ${CUT_WATCH_WINDOW} PTS`);
  }
  const risers = input.rows.filter((r) => r.movement === "up" && (r.delta ?? 0) > 0);
  if (risers.length > 0) {
    const top = risers.reduce((a, b) => ((b.delta ?? 0) > (a.delta ?? 0) ? b : a));
    const d = top.delta ?? 0;
    blurbs.push(`▲ BIG MOVER: ${top.name.toUpperCase()} UP ${d} PLACE${d === 1 ? "" : "S"}`);
  }
  blurbs.push("PREDICT · SCORE · PROFIT");
  return blurbs;
}

/** One cheap query batch for the masthead: the stage picture + the next scheduled
 *  fixture (with team names). Degrades to a neutral fallback — never crashes the layout. */
export async function getMastheadFacts(): Promise<MastheadFacts> {
  try {
    const [stageRows, nextMatch] = await Promise.all([
      prisma.match.findMany({ select: { stage: true, status: true } }),
      prisma.match.findFirst({ where: { status: "SCHEDULED" }, orderBy: { kickoffUtc: "asc" } }),
    ]);
    const stage = stageLabel(stageRows);
    let next: NextFixture | null = null;
    if (nextMatch) {
      const teams = await prisma.team.findMany({
        where: { id: { in: [nextMatch.homeTeamId, nextMatch.awayTeamId] } },
        select: { id: true, name: true },
      });
      const byId = new Map(teams.map((t) => [t.id, t.name]));
      const home = byId.get(nextMatch.homeTeamId);
      const away = byId.get(nextMatch.awayTeamId);
      if (home && away) {
        next = {
          home,
          away,
          stageLabel: STAGE_LABEL[nextMatch.stage] ?? "Season 2026",
          kickoffUtc: nextMatch.kickoffUtc.toISOString(),
        };
      }
    }
    return { stage, next };
  } catch {
    return { stage: "Season 2026", next: null };
  }
}

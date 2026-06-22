import type { ParticipantCard, GroupResult } from "./participant";

export type LedgerEvent =
  | {
      kind: "match";
      sortKey: number;
      fresh: boolean;
      matchNo: number;
      home: string; away: string;
      homeFlag: string | null; awayFlag: string | null;
      actualHome: number | null; actualAway: number | null;
      predHome: number; predAway: number;
      status: GroupResult; // exact | outcome | miss
      pts: number;
    }
  | { kind: "knockout"; sortKey: number; fresh: boolean; team: string; flag: string | null; tierLabel: string; pts: number }
  | { kind: "bonus"; sortKey: number; fresh: boolean; label: string; actual: string | null; pts: number };

/** Every settled scoring event that built the total, newest first. Matches sort by
 *  kickoff; banked knockout + hit bonus float just above the latest match (no precise
 *  clinch timestamp), with bonus using its real decidedAt when present. */
export function buildLedger(card: ParticipantCard): LedgerEvent[] {
  const decided = card.group.rows.filter((r) => r.result !== "pending");
  const latestKickoff = decided.reduce((mx, r) => Math.max(mx, Date.parse(r.kickoffUtc)), 0);
  const recent = latestKickoff + 1; // floats knockout/bonus above the latest match

  const events: LedgerEvent[] = [];

  for (const r of decided) {
    events.push({
      kind: "match", sortKey: Date.parse(r.kickoffUtc), fresh: false,
      matchNo: r.matchNo, home: r.home, away: r.away, homeFlag: r.homeFlag, awayFlag: r.awayFlag,
      actualHome: r.actualHome, actualAway: r.actualAway, predHome: r.predHome, predAway: r.predAway,
      status: r.result, pts: r.pts,
    });
  }
  for (const tier of card.knockout) {
    for (const p of tier.picks) {
      if (p.state !== "banked") continue;
      events.push({ kind: "knockout", sortKey: recent, fresh: false, team: p.team, flag: p.flag, tierLabel: tier.label, pts: tier.pointsEach });
    }
  }
  for (const b of card.bonus) {
    if (b.hit !== true) continue;
    events.push({ kind: "bonus", sortKey: b.decidedAt ? Date.parse(b.decidedAt) : recent, fresh: false, label: b.label, actual: b.actual, pts: b.pts });
  }

  // Newest first; tie-break knockout > bonus > match for a stable order.
  const rank = { knockout: 2, bonus: 1, match: 0 } as const;
  events.sort((a, b) => b.sortKey - a.sortKey || rank[b.kind] - rank[a.kind]);
  if (events.length) events[0].fresh = true;
  return events;
}

export type CeilingByStage = {
  group: number;
  knockout: number;
  bonus: number;
  attainable: number;
  ceiling: number; // current total + attainable
};

const BONUS_WORTH = 16;
const MAX_GROUP_PTS = 3; // best case for an undecided fixture (exact still reachable)

/** Most points the player can STILL earn, by stage. Group: undecided predictions at
 *  best case. Knockout: tier points for every still-alive (non-busted, not-yet-banked)
 *  pick. Bonus: every bonus you picked that isn't FINALLY locked — open ones AND ones
 *  you're only provisionally missing both count, since a provisional answer can still
 *  flip your way; a banked hit (already in the total) or a final answer adds nothing. */
export function buildCeiling(card: ParticipantCard): CeilingByStage {
  const group = card.group.rows.filter((r) => r.result === "pending").length * MAX_GROUP_PTS;

  let knockout = 0;
  for (const tier of card.knockout) {
    for (const p of tier.picks) {
      if (p.state === "pending") knockout += tier.pointsEach;
    }
  }

  const bonus =
    card.bonus.filter((b) => b.myPick != null && b.hit !== true && b.provisional !== false).length *
    BONUS_WORTH;

  const attainable = group + knockout + bonus;
  return { group, knockout, bonus, attainable, ceiling: card.header.total + attainable };
}

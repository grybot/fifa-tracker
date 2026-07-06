import { describe, it, expect } from "vitest";
import { stageLabel, buildBlurbs, type BlurbRow } from "./masthead";

const m = (stage: string, status: string) => ({ stage, status });
const row = (name: string, rank: number, total: number, movement: "up" | "down" | "flat" = "flat", delta: number | null = null): BlurbRow =>
  ({ name, rank, total, movement, delta });

describe("stageLabel", () => {
  it("labels the earliest unfinished stage", () => {
    expect(stageLabel([m("GROUP", "FINISHED"), m("R16", "FINISHED"), m("QF", "SCHEDULED")])).toBe("Quarter-Finals");
    expect(stageLabel([m("GROUP", "FINISHED"), m("R32", "LIVE")])).toBe("Round of 32");
  });
  it("marks the tournament complete after the final", () => {
    expect(stageLabel([m("GROUP", "FINISHED"), m("FINAL", "FINISHED")])).toBe("The Final — Complete");
  });
  it("falls back on an empty DB", () => {
    expect(stageLabel([])).toBe("Season 2026");
  });
});

describe("buildBlurbs", () => {
  const base = {
    leaderName: "Vasilis Kozias", leaderTotal: 352, liveCount: 0,
    stage: "Quarter-Finals",
    next: { home: "France", away: "Germany", stageLabel: "Quarter-Finals", kickoffUtc: "2026-07-09T19:00:00Z" },
    rows: [] as BlurbRow[],
  };
  it("leads with the leader and keeps the tagline last", () => {
    const b = buildBlurbs(base);
    expect(b[0]).toBe("★ LEADER VASILIS KOZIAS ON 352 PTS");
    expect(b[b.length - 1]).toBe("PREDICT · SCORE · PROFIT");
  });
  it("prefers LIVE over the next fixture, and the next fixture over the bare stage", () => {
    expect(buildBlurbs({ ...base, liveCount: 2 })).toContain("● 2 MATCHES LIVE NOW");
    expect(buildBlurbs(base)).toContain("▶ NEXT: FRANCE v GERMANY — QUARTER-FINALS");
    expect(buildBlurbs({ ...base, next: null })).toContain("QUARTER-FINALS");
  });
  it("adds cut-line pressure from the rows and omits it when nobody is chasing", () => {
    const rows = [row("Cut Holder", 10, 301), row("Chaser A", 11, 295), row("Chaser B", 12, 286), row("Far Away", 40, 200)];
    expect(buildBlurbs({ ...base, rows })).toContain("CUT LINE: 10TH ON 301 — 2 CHASING WITHIN 16 PTS");
    expect(buildBlurbs({ ...base, rows: [row("Cut Holder", 10, 301), row("Far", 11, 200)] }).some((b) => b.startsWith("CUT LINE"))).toBe(false);
    expect(buildBlurbs({ ...base, rows: [] }).some((b) => b.startsWith("CUT LINE"))).toBe(false);
  });
  it("names the biggest riser and omits the blurb when nobody rose", () => {
    const rows = [row("Small Up", 5, 300, "up", 2), row("Big Up", 20, 250, "up", 9), row("Down", 30, 240, "down", 4)];
    expect(buildBlurbs({ ...base, rows })).toContain("▲ BIG MOVER: BIG UP UP 9 PLACES");
    expect(buildBlurbs({ ...base, rows: [row("Down", 30, 240, "down", 4)] }).some((b) => b.startsWith("▲"))).toBe(false);
  });
  it("uses PLACE (singular) for a 1-place rise and omits the leader blurb without a leader", () => {
    expect(buildBlurbs({ ...base, rows: [row("One Up", 8, 310, "up", 1)] })).toContain("▲ BIG MOVER: ONE UP UP 1 PLACE");
    expect(buildBlurbs({ ...base, leaderName: null, leaderTotal: null }).some((b) => b.startsWith("★"))).toBe(false);
  });
});

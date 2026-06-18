import { describe, it, expect } from "vitest";
import { rankTitle, ifItEndedNow, streakNote } from "@/lib/quirk";

describe("rankTitle", () => {
  it("crowns #1", () => {
    expect(rankTitle(1, 200)).toMatch(/crown|leader|top of the table/i);
  });
  it("flags in-the-money (<=10) distinctly from out", () => {
    expect(rankTitle(5, 200)).not.toBe(rankTitle(40, 200));
  });
  it("calls the 10th-place edge a danger/cutoff", () => {
    expect(rankTitle(10, 200)).toMatch(/cutoff|edge|danger|last/i);
  });
  it("is deterministic and never empty", () => {
    for (const r of [1, 2, 7, 10, 11, 50, 116]) {
      expect(rankTitle(r, 116).length).toBeGreaterThan(0);
      // deterministic: same inputs -> same output
      expect(rankTitle(r, 116)).toBe(rankTitle(r, 116));
    }
  });
});

describe("ifItEndedNow", () => {
  it("announces a payout when there is one", () => {
    expect(ifItEndedNow(64)).toMatch(/64/);
  });
  it("is never empty even at zero", () => {
    expect(ifItEndedNow(0).length).toBeGreaterThan(0);
  });
});

describe("streakNote", () => {
  it("describes a positive streak", () => {
    expect(streakNote(2)).toMatch(/2/);
  });
  it("returns null for no streak", () => {
    expect(streakNote(0)).toBeNull();
  });
});

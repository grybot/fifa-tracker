import { describe, it, expect } from "vitest";
import { groupPoints } from "./group";

describe("groupPoints (group-stage rule: +1 correct outcome, +2 more if exact)", () => {
  it("exact correct score = 3", () => {
    expect(groupPoints({ home: 2, away: 0 }, { home: 2, away: 0 })).toBe(3);
  });
  it("right winner, wrong score = 1", () => {
    expect(groupPoints({ home: 3, away: 0 }, { home: 2, away: 0 })).toBe(1);
  });
  it("wrong outcome = 0", () => {
    expect(groupPoints({ home: 0, away: 1 }, { home: 2, away: 0 })).toBe(0);
  });
  it("exact draw = 3", () => {
    expect(groupPoints({ home: 1, away: 1 }, { home: 1, away: 1 })).toBe(3);
  });
  it("correct draw, wrong score = 1", () => {
    expect(groupPoints({ home: 2, away: 2 }, { home: 1, away: 1 })).toBe(1);
  });
  it("away win exact = 3", () => {
    expect(groupPoints({ home: 0, away: 2 }, { home: 0, away: 2 })).toBe(3);
  });
});

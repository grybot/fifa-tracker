import { describe, it, expect } from "vitest";
import { knockoutPoints } from "./knockout";
import { TIER_POINTS } from "./tiers";

describe("knockoutPoints", () => {
  it("has the spec's tier point values", () => {
    expect(TIER_POINTS).toEqual({ R32: 4, R16: 8, QF: 16, SF: 32, FINALIST: 32, CHAMPION: 32 });
  });
  it("awards tier points for each pick whose team is in that tier's actual set", () => {
    const picks = [
      { tier: "R32", team: "Germany" }, { tier: "R32", team: "Brazil" },
      { tier: "QF", team: "Germany" }, { tier: "CHAMPION", team: "Germany" },
    ] as const;
    const qualifiers = { R32: new Set(["Germany"]), QF: new Set(["Germany"]), CHAMPION: new Set(["France"]) };
    // R32 Germany(+4) + R32 Brazil(miss,0) + QF Germany(+16) + CHAMPION Germany(miss,0) = 20
    expect(knockoutPoints(picks as any, qualifiers as any)).toBe(20);
  });
  it("returns 0 when there are no qualifier sets (knockouts unplayed)", () => {
    expect(knockoutPoints([{ tier: "R32", team: "Germany" }] as any, {})).toBe(0);
  });
});

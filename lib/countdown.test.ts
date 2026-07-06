import { describe, it, expect } from "vitest";
import { countdownLabel } from "./countdown";

describe("countdownLabel", () => {
  it("uses H+M above an hour", () => {
    expect(countdownLabel((2 * 3600 + 14 * 60) * 1000)).toBe("2H 14M");
    expect(countdownLabel((1 * 3600 + 5 * 60) * 1000)).toBe("1H 05M");
  });
  it("uses M+S under an hour", () => {
    expect(countdownLabel((14 * 60 + 3) * 1000)).toBe("14M 03S");
    expect(countdownLabel(59 * 1000)).toBe("0M 59S");
  });
  it("announces kickoff at and past zero", () => {
    expect(countdownLabel(0)).toBe("KICKING OFF…");
    expect(countdownLabel(-5000)).toBe("KICKING OFF…");
  });
});

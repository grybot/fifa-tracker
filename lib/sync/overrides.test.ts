import { describe, it, expect } from "vitest";
import { splitOverrides } from "./overrides";

const row = (kind: string, key: string, value: string) => ({ id: 0, kind, key, value, createdAt: new Date(0) });

describe("splitOverrides", () => {
  it("splits BONUS rows into a per-key map and QUALIFIER rows into per-tier arrays", () => {
    const out = splitOverrides([
      row("BONUS", "TOP_SCORER", "Harry Kane"),
      row("BONUS", "WORST", "Iraq"),
      row("QUALIFIER", "R32", "Mexico"),
      row("QUALIFIER", "R32", "Norway"),
      row("QUALIFIER", "QF", "France"),
    ]);
    expect(out.bonus).toEqual({ TOP_SCORER: "Harry Kane", WORST: "Iraq" });
    expect(out.qualifiers).toEqual({ R32: ["Mexico", "Norway"], QF: ["France"] });
  });
  it("returns empty structures for no rows", () => {
    expect(splitOverrides([])).toEqual({ bonus: {}, qualifiers: {} });
  });
});

import { describe, it, expect } from "vitest";
import { splitOverrides } from "./overrides";
import { validateOverride } from "./overrides";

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

describe("validateOverride", () => {
  const teams = new Set(["Mexico", "Norway", "Iraq"]);
  it("accepts a real team for a QUALIFIER tier", () => {
    expect(validateOverride({ kind: "QUALIFIER", key: "R32", value: "Mexico" }, teams)).toBeNull();
  });
  it("rejects an unknown team", () => {
    expect(validateOverride({ kind: "QUALIFIER", key: "R32", value: "Atlantis" }, teams)).toMatch(/not a known team/i);
  });
  it("rejects an invalid tier / bonus key", () => {
    expect(validateOverride({ kind: "QUALIFIER", key: "R99", value: "Mexico" }, teams)).toMatch(/tier/i);
    expect(validateOverride({ kind: "BONUS", key: "NOPE", value: "x" }, teams)).toMatch(/bonus/i);
  });
  it("accepts a team bonus with a real team, and TOP_SCORER as free text", () => {
    expect(validateOverride({ kind: "BONUS", key: "WORST", value: "Iraq" }, teams)).toBeNull();
    expect(validateOverride({ kind: "BONUS", key: "TOP_SCORER", value: "Harry Kane" }, teams)).toBeNull();
  });
  it("rejects a team bonus (non TOP_SCORER) with an unknown team", () => {
    expect(validateOverride({ kind: "BONUS", key: "WORST", value: "Atlantis" }, teams)).toMatch(/not a known team/i);
  });
});

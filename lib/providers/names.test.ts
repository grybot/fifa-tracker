import { describe, it, expect } from "vitest";
import { normalizePlayer } from "./names";

describe("normalizePlayer (match PDF 'SURNAME Firstname' to provider 'Firstname Surname')", () => {
  it("is order- and accent-insensitive (token-sorted, uppercased, deaccented)", () => {
    expect(normalizePlayer("MESSI Lionel")).toBe(normalizePlayer("Lionel Messi"));
    expect(normalizePlayer("MBAPPE Kylian")).toBe(normalizePlayer("Kylian Mbappé"));
  });
  it("differs for different players", () => {
    expect(normalizePlayer("MESSI Lionel")).not.toBe(normalizePlayer("Kylian Mbappé"));
  });
});

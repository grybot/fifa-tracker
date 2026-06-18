import { describe, it, expect } from "vitest";
import { assignRanks } from "./ranking";

describe("assignRanks (standard competition ranking 1,2,5,5,5,5,5,10…)", () => {
  it("assigns 1 + count(strictly greater) and reproduces PDF tie blocks", () => {
    const entries = [
      { slug: "a", total: 67 }, { slug: "b", total: 54 }, { slug: "c", total: 53 }, { slug: "d", total: 51 },
      { slug: "e", total: 49 }, { slug: "f", total: 49 }, { slug: "g", total: 49 }, { slug: "h", total: 49 }, { slug: "i", total: 49 },
      { slug: "j", total: 48 },
    ];
    const ranked = assignRanks(entries);
    const rankOf = (s: string) => ranked.find((r) => r.slug === s)!.rank;
    expect(rankOf("a")).toBe(1); expect(rankOf("b")).toBe(2); expect(rankOf("c")).toBe(3); expect(rankOf("d")).toBe(4);
    expect(["e","f","g","h","i"].map(rankOf)).toEqual([5,5,5,5,5]);
    expect(rankOf("j")).toBe(10); // five tied at 5 → next is 10
  });
  it("returns entries sorted by rank then slug", () => {
    const ranked = assignRanks([{ slug: "z", total: 1 }, { slug: "a", total: 2 }]);
    expect(ranked.map((r) => r.slug)).toEqual(["a", "z"]);
  });
});

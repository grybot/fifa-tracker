import { describe, it, expect, afterAll } from "vitest";
import { loadSeed } from "@/lib/seed/load";

describe("seed dataset integrity", () => {
  const seed = loadSeed();

  it("has 48 teams across 12 groups of 4", () => {
    expect(seed.teams).toHaveLength(48);
    const counts = seed.teams.reduce<Record<string, number>>((a, t) => ((a[t.group ?? "?"] = (a[t.group ?? "?"] || 0) + 1), a), {});
    expect(Object.keys(counts).sort()).toEqual(["A","B","C","D","E","F","G","H","I","J","K","L"]);
    expect(Object.values(counts).every((n) => n === 4)).toBe(true);
  });

  it("has 72 group fixtures with matching team names", () => {
    expect(seed.matches).toHaveLength(72);
    const names = new Set(seed.teams.map((t) => t.name));
    for (const m of seed.matches) { expect(names.has(m.home)).toBe(true); expect(names.has(m.away)).toBe(true); }
  });

  it("has unique participant slugs and 72 group preds each", () => {
    const slugs = seed.participants.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    const byc = seed.groupPreds.reduce<Record<string, number>>((a, g) => ((a[g.slug] = (a[g.slug] || 0) + 1), a), {});
    for (const s of slugs) expect(byc[s]).toBe(72);
  });

  it("has the correct knockout pick counts per tier", () => {
    const need = { R32: 32, R16: 16, QF: 8, SF: 4, FINALIST: 2, CHAMPION: 1 } as const;
    const byc: Record<string, Record<string, number>> = {};
    for (const k of seed.knockoutPreds) { (byc[k.slug] ||= {})[k.tier] = ((byc[k.slug] ||= {})[k.tier] || 0) + 1; }
    for (const p of seed.participants) for (const [t, n] of Object.entries(need)) expect(byc[p.slug]?.[t] ?? 0).toBe(n);
  });
});

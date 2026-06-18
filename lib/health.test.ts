import { describe, it, expect } from "vitest";
import { getHealth } from "./health";

describe("getHealth", () => {
  it("reports ok when the db ping succeeds", async () => {
    const h = await getHealth(async () => true, () => new Date("2026-06-18T00:00:00Z"));
    expect(h).toEqual({ status: "ok", db: true, time: "2026-06-18T00:00:00.000Z" });
  });

  it("reports degraded when the db ping returns false", async () => {
    const h = await getHealth(async () => false);
    expect(h.status).toBe("degraded");
    expect(h.db).toBe(false);
  });

  it("reports degraded when the db ping throws", async () => {
    const h = await getHealth(async () => {
      throw new Error("connection refused");
    });
    expect(h.status).toBe("degraded");
    expect(h.db).toBe(false);
  });
});

import { describe, it, expect } from "vitest";
import { shouldShowBroadcast, validateBroadcastBody, BROADCAST_SEEN_KEY, BROADCAST_MAX_LEN } from "./broadcast";

describe("shouldShowBroadcast", () => {
  it("never shows without an active message", () => {
    expect(shouldShowBroadcast(null, null)).toBe(false);
    expect(shouldShowBroadcast(null, "3")).toBe(false);
  });
  it("shows an unseen message (nothing stored, or a different id stored)", () => {
    expect(shouldShowBroadcast(4, null)).toBe(true);
    expect(shouldShowBroadcast(4, "3")).toBe(true);
  });
  it("hides a message this device already dismissed", () => {
    expect(shouldShowBroadcast(4, "4")).toBe(false);
  });
  it("exports a stable storage key", () => {
    expect(BROADCAST_SEEN_KEY).toBe("wc26-broadcast-seen");
  });
});

describe("validateBroadcastBody", () => {
  it("rejects empty / whitespace-only bodies", () => {
    expect(validateBroadcastBody("")).toMatch(/required/i);
    expect(validateBroadcastBody("   \n ")).toMatch(/required/i);
  });
  it("rejects bodies over the cap", () => {
    expect(validateBroadcastBody("x".repeat(BROADCAST_MAX_LEN + 1))).toMatch(/too long/i);
  });
  it("accepts a normal message", () => {
    expect(validateBroadcastBody("Blessed are the point-scorers.")).toBeNull();
  });
});

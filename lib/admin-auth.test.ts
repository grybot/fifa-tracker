import { describe, it, expect } from "vitest";
import { adminToken, isAdminCookieValid, ADMIN_COOKIE } from "./admin-auth";

describe("admin-auth", () => {
  it("cookie name is 'admin'", () => expect(ADMIN_COOKIE).toBe("admin"));
  it("token is the sha256 hex of the secret (64 hex chars, deterministic)", () => {
    const t = adminToken("hunter2");
    expect(t).toMatch(/^[0-9a-f]{64}$/);
    expect(adminToken("hunter2")).toBe(t);
    expect(adminToken("other")).not.toBe(t);
  });
  it("validates a cookie iff it matches the secret's token", () => {
    expect(isAdminCookieValid(adminToken("s3cret"), "s3cret")).toBe(true);
    expect(isAdminCookieValid(adminToken("nope"), "s3cret")).toBe(false);
    expect(isAdminCookieValid(undefined, "s3cret")).toBe(false);
    expect(isAdminCookieValid("", "s3cret")).toBe(false);
  });
});

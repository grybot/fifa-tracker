import { createHash } from "node:crypto";
import { safeEqual } from "./gate";

/** httpOnly cookie holding the admin token — separate from the participant gate. */
export const ADMIN_COOKIE = "admin";

/** Non-reversible admin token: sha256(secret) as hex. */
export function adminToken(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/** True when `cookieValue` matches the token derived from ADMIN_SECRET. */
export function isAdminCookieValid(cookieValue: string | undefined, secret: string): boolean {
  if (!cookieValue) return false;
  return safeEqual(cookieValue, adminToken(secret));
}

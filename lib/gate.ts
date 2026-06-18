import { createHash, timingSafeEqual } from "node:crypto";

/** Name of the httpOnly cookie holding the gate token (sha256 of the passphrase). */
export const GATE_COOKIE = "gate";

/** Non-reversible token stored in the cookie: sha256(secret) as hex. The raw
 *  passphrase is never written to the browser. */
export function gateToken(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/** Constant-time comparison of two hex tokens (or passphrases). */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/** True when `cookieValue` matches the token derived from the configured secret. */
export function isGateCookieValid(cookieValue: string | undefined, secret: string): boolean {
  if (!cookieValue) return false;
  return safeEqual(cookieValue, gateToken(secret));
}

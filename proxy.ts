import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { GATE_COOKIE, isGateCookieValid } from "@/lib/gate";
import { ADMIN_COOKIE, isAdminCookieValid } from "@/lib/admin-auth";

// Next 16: the `middleware` convention is renamed to `proxy` and defaults to the
// Node.js runtime, so node:crypto (via lib/gate) works here.

/** Paths that bypass the passphrase gate. /api/sync has its own Bearer auth;
 *  /gate is the entry point; /api/health is a public liveness probe. */
const PUBLIC_PREFIXES = ["/gate", "/api/sync", "/api/health"];

function isPublic(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

/** noindex on everything — this is a private office sweepstake. */
function noindex(res: NextResponse): NextResponse {
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}

export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;

  if (isPublic(pathname)) return noindex(NextResponse.next());

  // Admin is its own auth domain (separate ADMIN_SECRET), independent of the participant gate.
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    if (pathname === "/admin/login" || pathname.startsWith("/admin/login/")) {
      return noindex(NextResponse.next()); // the login form + its submit are reachable without the cookie
    }
    const adminSecret = process.env.ADMIN_SECRET;
    const adminCookie = request.cookies.get(ADMIN_COOKIE)?.value;
    if (!adminSecret || !isAdminCookieValid(adminCookie, adminSecret)) {
      const url = request.nextUrl.clone();
      url.pathname = "/admin/login";
      url.search = "";
      return noindex(NextResponse.redirect(url));
    }
    return noindex(NextResponse.next());
  }

  const secret = process.env.SHARED_GATE_SECRET;
  const cookie = request.cookies.get(GATE_COOKIE)?.value;

  // Fail closed: with no secret configured, nobody gets in.
  if (!secret || !isGateCookieValid(cookie, secret)) {
    const url = request.nextUrl.clone();
    url.pathname = "/gate";
    url.search = "";
    url.searchParams.set("next", pathname + search);
    return noindex(NextResponse.redirect(url));
  }

  return noindex(NextResponse.next());
}

export const config = {
  // Run on everything except Next internals, the favicon, and metadata files.
  // Auth still re-checks inside the handler, so excluded asset paths stay safe.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)"],
};

import { NextResponse } from "next/server";
import { GATE_COOKIE, gateToken, safeEqual } from "@/lib/gate";

export const dynamic = "force-dynamic";

function safeNext(raw: FormDataEntryValue | null): string {
  const v = typeof raw === "string" ? raw : "";
  if (v.startsWith("/") && !v.startsWith("//")) return v;
  return "/";
}

/** Passphrase submission. Compares constant-time against SHARED_GATE_SECRET; on
 *  success sets the httpOnly gate cookie (sha256 token) and redirects to `next`,
 *  otherwise bounces back to the gate with an error flag. */
export async function POST(request: Request): Promise<Response> {
  const secret = process.env.SHARED_GATE_SECRET;
  const form = await request.formData();
  const passphrase = typeof form.get("passphrase") === "string" ? (form.get("passphrase") as string) : "";
  const next = safeNext(form.get("next"));

  // Redirect with a RELATIVE Location so the browser resolves it against the
  // public origin. Building an absolute URL from request.url breaks behind a
  // proxy/deploy (request.url is the internal origin -> bounces to localhost).
  if (!secret || !safeEqual(passphrase, secret)) {
    const dest = `/gate?error=1&next=${encodeURIComponent(next)}`;
    return new NextResponse(null, { status: 303, headers: { Location: dest } });
  }

  const res = new NextResponse(null, { status: 303, headers: { Location: next } });
  res.cookies.set(GATE_COOKIE, gateToken(secret), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 60, // 60 days
  });
  return res;
}

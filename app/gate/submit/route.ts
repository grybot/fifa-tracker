import { NextResponse } from "next/server";
import { cookies } from "next/headers";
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
  const origin = new URL(request.url).origin;

  if (!secret || !safeEqual(passphrase, secret)) {
    const url = new URL("/gate", origin);
    url.searchParams.set("error", "1");
    url.searchParams.set("next", next);
    return NextResponse.redirect(url, { status: 303 });
  }

  const jar = await cookies();
  jar.set(GATE_COOKIE, gateToken(secret), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 60, // 60 days
  });

  return NextResponse.redirect(new URL(next, origin), { status: 303 });
}

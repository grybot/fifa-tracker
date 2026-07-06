import { NextResponse } from "next/server";
import { ADMIN_COOKIE, adminToken } from "@/lib/admin-auth";
import { safeEqual } from "@/lib/gate";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.ADMIN_SECRET;
  const form = await request.formData();
  const password = typeof form.get("password") === "string" ? (form.get("password") as string) : "";
  if (!secret || !safeEqual(password, secret)) {
    return new NextResponse(null, { status: 303, headers: { Location: "/admin/login?error=1" } });
  }
  const res = new NextResponse(null, { status: 303, headers: { Location: "/admin" } });
  res.cookies.set(ADMIN_COOKIE, adminToken(secret), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getHealth } from "@/lib/health";

export const dynamic = "force-dynamic";

export async function GET() {
  const health = await getHealth(async () => {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  });
  return NextResponse.json(health, { status: health.db ? 200 : 503 });
}

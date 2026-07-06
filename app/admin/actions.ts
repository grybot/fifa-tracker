"use server";

import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { isAdminCookieValid, ADMIN_COOKIE } from "@/lib/admin-auth";
import { validateOverride } from "@/lib/sync/overrides";
import { validateBroadcastBody } from "@/lib/broadcast";
import { syncOnce } from "@/app/api/sync/route";

async function requireAdmin(): Promise<void> {
  const secret = process.env.ADMIN_SECRET;
  const cookie = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!secret || !isAdminCookieValid(cookie, secret)) throw new Error("unauthorized");
}

/** Recompute now by invoking the sync's force path in-process (admin already authed). */
async function recompute(): Promise<void> {
  const sync = process.env.SYNC_SECRET;
  if (!sync) return; // no secret → skip; the next scheduled sync applies the override
  await syncOnce(
    new Request("https://internal/api/sync?force=1", {
      method: "POST",
      headers: { authorization: `Bearer ${sync}` },
    }),
  );
}

/** Set (upsert) a manual override, then recompute. Returns an error message or null. */
export async function setOverride(kind: string, key: string, value: string): Promise<string | null> {
  await requireAdmin();
  const teamNames = new Set((await prisma.team.findMany({ select: { name: true } })).map((t) => t.name));
  const err = validateOverride({ kind, key, value }, teamNames);
  if (err) return err;
  if (kind === "BONUS") {
    await prisma.manualOverride.deleteMany({ where: { kind: "BONUS", key } }); // one value per bonus key
  }
  await prisma.manualOverride.upsert({
    where: { kind_key_value: { kind, key, value } },
    update: {},
    create: { kind, key, value },
  });
  await recompute();
  return null;
}

/** Delete a manual override (revert to auto), then recompute. */
export async function clearOverride(kind: string, key: string, value: string): Promise<void> {
  await requireAdmin();
  await prisma.manualOverride.deleteMany({ where: { kind, key, value } });
  await recompute();
}

/** Publish a commentator broadcast (modal shown once per device). Error string or null. */
export async function publishBroadcast(body: string): Promise<string | null> {
  await requireAdmin();
  const trimmed = body.trim();
  const err = validateBroadcastBody(trimmed);
  if (err) return err;
  await prisma.broadcastMessage.create({ data: { body: trimmed } });
  return null;
}

/** Retract the active broadcast — no modal anywhere until the next publish. */
export async function retractBroadcast(): Promise<void> {
  await requireAdmin();
  await prisma.broadcastMessage.deleteMany({});
}

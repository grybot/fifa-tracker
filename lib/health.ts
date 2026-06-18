export type HealthStatus = {
  status: "ok" | "degraded";
  db: boolean;
  time: string;
};

export async function getHealth(
  pingDb: () => Promise<boolean>,
  now: () => Date = () => new Date()
): Promise<HealthStatus> {
  let db = false;
  try {
    db = await pingDb();
  } catch {
    db = false;
  }
  return { status: db ? "ok" : "degraded", db, time: now().toISOString() };
}

#!/usr/bin/env node
// One-shot cron trigger: POST $WEB_URL/api/sync with the Bearer secret.
// Exits non-zero on a non-2xx response so external schedulers (Railway cron in
// Plan 6) surface failures. Treats 409 "locked" as a soft success (a sync is
// already running) so overlapping cron ticks don't flap.
//
// Env: WEB_URL (default http://localhost:3000), SYNC_SECRET (required).

const WEB_URL = process.env.WEB_URL ?? "http://localhost:3000";
const SECRET = process.env.SYNC_SECRET;

if (!SECRET) {
  console.error("trigger-sync: SYNC_SECRET is not set");
  process.exit(2);
}

const url = `${WEB_URL.replace(/\/$/, "")}/api/sync`;

try {
  const res = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${SECRET}` },
  });
  const body = await res.text();
  console.log(`trigger-sync: POST ${url} -> ${res.status} ${body}`);

  if (res.ok) process.exit(0);
  if (res.status === 409) {
    console.log("trigger-sync: another sync is in progress (lock); treating as success");
    process.exit(0);
  }
  process.exit(1);
} catch (e) {
  console.error(`trigger-sync: request failed: ${e?.message ?? e}`);
  process.exit(1);
}

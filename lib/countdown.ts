/** Compact tote-board countdown: "2H 14M" above an hour, "14M 03S" below, and
 *  "KICKING OFF…" at/after zero. Pure — the ticking lives in the client component. */
export function countdownLabel(msLeft: number): string {
  if (msLeft <= 0) return "KICKING OFF…";
  const totalS = Math.floor(msLeft / 1000);
  const h = Math.floor(totalS / 3600);
  const m = Math.floor((totalS % 3600) / 60);
  const s = totalS % 60;
  if (h > 0) return `${h}H ${String(m).padStart(2, "0")}M`;
  return `${m}M ${String(s).padStart(2, "0")}S`;
}

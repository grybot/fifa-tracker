"use client";

import { useEffect, useState } from "react";
import { countdownLabel } from "@/lib/countdown";

/** Ticking "next kickoff in …" for the masthead sub-tag. Server renders an initial
 *  value; the client re-times every second — suppressHydrationWarning absorbs the
 *  unavoidable clock drift between the two (same device as the War Room's
 *  refreshed-at time). */
export function Countdown({ kickoffUtc }: { kickoffUtc: string }) {
  const target = Date.parse(kickoffUtc);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span className="kickoff-count" suppressHydrationWarning>
      next kickoff in {countdownLabel(target - now)}
    </span>
  );
}

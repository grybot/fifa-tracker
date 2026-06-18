"use client";

import { useEffect } from "react";
import { rememberMe } from "../../../_components/useMeSlug";

/** Side-effect-only: stamp this slug as "me" so the leaderboard can highlight it
 *  and offer jump-to-me. Renders nothing. */
export function RememberMe({ slug }: { slug: string }) {
  useEffect(() => {
    rememberMe(slug);
  }, [slug]);
  return null;
}

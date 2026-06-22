"use client";

import Link from "next/link";
import { useMeSlug } from "./useMeSlug";

/** One-tap path to the viewer's own position view, shown only once they've been
 *  remembered (opened their card before). Renders nothing otherwise. */
export function MyPositionLink() {
  const meSlug = useMeSlug();
  if (!meSlug) return null;
  return (
    <Link href={`/p/${meSlug}`} className="mypos-link">
      ◎ View my position ▶
    </Link>
  );
}

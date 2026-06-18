import type { ReactNode } from "react";

type Tone = "amber" | "green" | "red" | "me";

const TONE_CLASS: Record<Tone, string> = {
  amber: "led",
  green: "led led-g",
  red: "led led-r",
  me: "led led-c",
};

/** A glowing dot-matrix LED numeral/label. Defaults to amber; pick green/red/me
 *  to recolour. Purely presentational — the glow comes from globals.css. */
export function Led({
  children,
  tone = "amber",
  className = "",
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return <span className={`${TONE_CLASS[tone]} ${className}`.trim()}>{children}</span>;
}

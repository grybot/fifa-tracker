import type { ResultsProvider } from "./types";
import { EspnProvider } from "./espn";

export function getProvider(): ResultsProvider {
  const p = process.env.SPORTS_API_PROVIDER ?? "espn";
  if (p === "espn") return new EspnProvider();
  throw new Error(`Unknown SPORTS_API_PROVIDER: ${p}`);
}

"use server";

import { getCardSummary, type CardSummary } from "@/lib/db/participant";

/** Server action backing the head-to-head picker: fetch a rival's totals. */
export async function fetchRivalSummary(slug: string): Promise<CardSummary | null> {
  return getCardSummary(slug);
}

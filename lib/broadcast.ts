/** localStorage key holding the id of the last-dismissed broadcast (per device —
 *  the only possible "seen" scope for anonymous visitors, who all share one gate
 *  cookie). A new publish gets a new id, so it re-shows once to everyone. */
export const BROADCAST_SEEN_KEY = "wc26-broadcast-seen";

export const BROADCAST_MAX_LEN = 2000;

/** Show the modal iff there is an active message this device hasn't dismissed. */
export function shouldShowBroadcast(activeId: number | null, seenValue: string | null): boolean {
  if (activeId == null) return false;
  return seenValue !== String(activeId);
}

/** Returns an error string for an unpublishable body, else null. */
export function validateBroadcastBody(body: string): string | null {
  if (!body.trim()) return "Message is required.";
  if (body.length > BROADCAST_MAX_LEN) return `Message is too long (max ${BROADCAST_MAX_LEN} characters).`;
  return null;
}

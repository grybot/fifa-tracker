/** Lowercase, strip accents/punctuation, sort whitespace tokens — so
 *  "MESSI Lionel" and "Lionel Messi" normalize identically. */
export function normalizePlayer(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(" ");
}

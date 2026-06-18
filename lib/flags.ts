/**
 * Deterministic country-flag emoji for a team, derived from its FIFA 3-letter code.
 * The DB stores `code` (e.g. "MEX") but no flag, while the scoreboard aesthetic
 * leans on flag glyphs. We map the FIFA/IOC trigram → ISO-3166 alpha-2 and build
 * the regional-indicator pair. Unknown codes return null so callers can fall back
 * to the trigram badge — no broken tofu glyphs.
 */

// FIFA/IOC trigram → ISO-3166-1 alpha-2 (only the codes that can appear in the field).
const FIFA_TO_ISO2: Record<string, string> = {
  MEX: "MX", RSA: "ZA", KOR: "KR", CZE: "CZ", CAN: "CA", BIH: "BA",
  USA: "US", PAR: "PY", HAI: "HT", SCO: "GB-SCT", AUS: "AU", TUR: "TR",
  BRA: "BR", MAR: "MA", QAT: "QA", SUI: "CH", GER: "DE", JPN: "JP",
  EGY: "EG", CUW: "CW", ARG: "AR", FRA: "FR", ESP: "ES", POR: "PT",
  ENG: "GB-ENG", NED: "NL", BEL: "BE", CRO: "HR", ITA: "IT", URU: "UY",
  COL: "CO", SEN: "SN", JOR: "JO", UZB: "UZ", IRN: "IR", KSA: "SA",
  GHA: "GH", CIV: "CI", NGA: "NG", CMR: "CM", TUN: "TN", ALG: "DZ",
  ECU: "EC", PER: "PE", CHI: "CL", VEN: "VE", BOL: "BO", PAN: "PA",
  CRC: "CR", HON: "HN", JAM: "JM", NZL: "NZ", DEN: "DK", SWE: "SE",
  NOR: "NO", POL: "PL", AUT: "AT", SRB: "RS", UKR: "UA", WAL: "GB-WLS",
  IRL: "IE", GRE: "GR", RUS: "RU", SVK: "SK", SVN: "SI", HUN: "HU",
  ROU: "RO", BUL: "BG", SLO: "SI", FIN: "FI", ISL: "IS", QtR: "QA",
};

// Special-case flags that aren't a plain alpha-2 pair (the home nations of the UK).
const SPECIAL_FLAG: Record<string, string> = {
  "GB-ENG": "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}", // England
  "GB-SCT": "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}", // Scotland
  "GB-WLS": "\u{1F3F4}\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}", // Wales
};

/** Flag emoji for a 3-letter team code, or null if we can't map it. */
export function flagForCode(code: string | null | undefined): string | null {
  if (!code) return null;
  const iso = FIFA_TO_ISO2[code.toUpperCase()];
  if (!iso) return null;
  if (SPECIAL_FLAG[iso]) return SPECIAL_FLAG[iso];
  // Regional-indicator symbols: 'A' (0x41) -> 0x1F1E6.
  const base = 0x1f1e6 - 0x41;
  return String.fromCodePoint(base + iso.charCodeAt(0), base + iso.charCodeAt(1));
}

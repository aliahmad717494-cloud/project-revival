// @ts-nocheck
/**
 * #100 Decision Maker — a REAL random choice. Uniform pick over the
 * options with crypto.getRandomValues (not Math.random: the choice
 * must not be predictable from a seeded PRNG). No memory, no
 * "smart" weighting: every option has the same chance, and the
 * reply says so. Needs at least 2 distinct options — with fewer
 * there is nothing to decide.
 */

/** Uniform random pick. Returns null when fewer than 2 distinct options are given. */
export function pickRandomOption(options: string[]): string | null {
  const clean = [...new Set(options.map((o) => (typeof o === 'string' ? o.trim() : '')).filter(Boolean))];
  if (clean.length < 2) return null;
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  // Rejection sampling: never modulo-bias the pick.
  const range = 0x100000000;
  const limit = range - (range % clean.length);
  let n = bytes[0];
  while (n >= limit) {
    crypto.getRandomValues(bytes);
    n = bytes[0];
  }
  return clean[n % clean.length];
}

/**
 * Split a spoken "choose between A and B" / "A, B or C" phrase into
 * options. Accepts "between X and Y", "X or Y", and comma lists.
 * Returns [] when nothing parseable is found.
 */
export function parseDecisionOptions(text: string): string[] {
  const t = (text ?? '').trim();
  if (!t) return [];
  const between = t.match(/between\s+(.+)/i);
  const body = between ? between[1] : t;
  // "and" separates "between A and B"; "or" / "ya" separate lists.
  // (An option that itself contains "and", e.g. "fish and chips",
  // is split too — the panel's one-option-per-line input is the
  // precise path; voice is best-effort.)
  const parts = body
    .split(/,|\s+or\s+|\s+and\s+|\s+ya\s+/i)
    .map((p) => p.replace(/^(choose|pick|select|decide)\s+/i, '').trim())
    .filter(Boolean);
  return [...new Set(parts)];
}

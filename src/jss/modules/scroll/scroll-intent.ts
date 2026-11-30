// @ts-nocheck
/**
 * Scroll + reel-count voice intents (backlog §Y, 19 Nov 2026).
 *
 * Pure phrase matcher — NO parser.ts edit. The coordinator wires it in
 * (see docs/SCROLL-REEL-COUNTER.md §5 for the exact snippet): the
 * parser gains kinds `scroll_feed` / `get_reel_count`, and
 * `src/modules/actions/scroll-feed.ts` handles them.
 *
 * Commands (EN + Roman Urdu + Urdu script):
 *   forward: "scroll next" / "scroll karo" / "agli reel" /
 *            "neeche scroll karo" / "next reel" / "agli video"
 *   back:    "scroll back" / "peeche scroll karo" / "pichli reel" /
 *            "scroll up" / "upar scroll karo"
 *   count:   "kitni reels dekh li hain?" / "how many reels have I watched?"
 *
 * Deliberately NOT matched (so existing behaviour is untouched):
 * - "scroll this page slowly" / "scroll this page" → the S3 in-app
 *   auto-scroll (`src/modules/voice/auto-scroll.ts`); it has no
 *   next/down/karo/agli-reel token, so this matcher returns null.
 * - "stop scrolling" → the stop intent; this matcher returns null.
 * - Anything with "scroll" but no direction/count token → null, never
 *   a guessed scroll.
 */

export type ScrollDirection = 'forward' | 'back';

export type ScrollIntent =
  | { kind: 'scroll_feed'; direction: ScrollDirection }
  | { kind: 'get_reel_count' };

const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Urdu-script tokens are matched on the raw (lower-cased) text. */
const COUNT_PATTERNS: RegExp[] = [
  /kitni\s+reels?\b/,
  /kitni\s+reel\s+dekh/,
  /aaj\s+kitni\s+reel/,
  /\bhow many reels?\b/,
  /\breels?\s+(count|watched|have i watched)\b/,
  /کتنی\s+ریلز?/,
  /کتنی\s+ریل\s+دیکھی/,
  /آج\s+کتنی\s+ریل/,
];

const BACK_PATTERNS: RegExp[] = [
  /\bscroll\s+back\b/,
  /\bscroll\s+up\b/,
  /\bprevious\s+reel\b/,
  /\bpeeche\s+scroll\b/,
  /\bpichli\s+reel\b/,
  /\bupar\s+scroll\b/,
  /پیچھے\s+سکرول/,
  /پچھلی\s+ریل/,
  /اوپر\s+سکرول/,
];

const FORWARD_PATTERNS: RegExp[] = [
  /\bscroll\s+(next|down|forward)\b/,
  /\bnext\s+reel\b/,
  /\bnext\s+video\b/,
  /\bscroll\s+karo\b/,
  /\bscroll\s+kar\b/,
  /\bneeche\s+scroll\b/,
  /\bagli\s+reel\b/,
  /\bagli\s+video\b/,
  /سکرول\s+کرو/,
  /اگلی\s+ریل/,
  /اگلی\s+ویڈیو/,
  /نیچے\s+سکرول/,
];

/**
 * Match a normalised transcript to a scroll intent, or null.
 * Order matters: count questions first (a "kitni reels" question must
 * never scroll), then back, then forward. "stop scrolling" and
 * "scroll this page ..." return null — they belong to other intents.
 */
export function parseScrollIntent(input: string): ScrollIntent | null {
  const text = norm(input);
  if (!text) return null;
  if (/\bstop\s+scrolling\b/.test(text) || /scrolling\s+(band|ruk|stop)\b/.test(text)) return null;
  if (COUNT_PATTERNS.some((p) => p.test(text))) return { kind: 'get_reel_count' };
  if (BACK_PATTERNS.some((p) => p.test(text))) return { kind: 'scroll_feed', direction: 'back' };
  if (FORWARD_PATTERNS.some((p) => p.test(text))) return { kind: 'scroll_feed', direction: 'forward' };
  return null;
}

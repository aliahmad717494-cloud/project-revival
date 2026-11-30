// @ts-nocheck
/**
 * TTS chunker (ULTIMATE MASTER, design §5.4 / C-51).
 *
 * The Chrome long-utterance stall: a single `SpeechSynthesisUtterance`
 * carrying a long reply can stall and never finish. The fix is to split
 * a reply into short chunks and speak them sequentially through a queue
 * (`browser-provider.ts`). This module is the pure splitter — no
 * `SpeechSynthesis` dependency, fully unit-testable.
 *
 * Chunking rule (as implemented):
 *  1. A reply is first cut into *segments* at boundary characters:
 *     sentence terminators `.` `!` `?` `۔` (Urdu full stop) and clause
 *     separators `—` `،` (Urdu comma) `,` `;` `:`.
 *  2. A boundary is NOT a split point when it sits inside a number or
 *     an abbreviation, so the splitter never breaks:
 *     - a decimal / thousands separator: digit on BOTH sides
 *       (`3.5`, `1,000`, `Rs 330.50`, `10:30`);
 *     - a known abbreviation (`Mr.` `Mrs.` `Dr.` `St.` `Prof.` `Sr.`
 *       `Jr.` `vs.` `etc.` `e.g.` `i.e.`);
 *     - a single-letter initial (`U.S.`, `A. Khan` — a capital letter
 *       followed by `.` where the next non-space character is also a
 *       capital letter or a digit).
 *     Consecutive terminators (`Hello!!`, `...`) count as ONE boundary.
 *  3. Segments are then greedily packed into chunks of at most
 *     `MAX_CHUNK_CHARS` (180) characters. A segment longer than the
 *     limit is hard-split at word boundaries (never mid-word unless a
 *     single word itself exceeds the limit, in which case it is cut).
 *  4. Each chunk carries its index, its text, and its char offsets
 *     (`start`/`end`) into the ORIGINAL reply, so diagnostics can
 *     attribute an interruption or an echo suspect to the exact reply
 *     text that was being spoken when it happened.
 *  5. Empty / whitespace-only input produces no chunks (the provider
 *     treats that as an already-finished reply, not an error).
 *
 * The rule is deliberately language-agnostic beyond the boundary set:
 * English, Roman Urdu and Urdu-script replies all flow through the
 * same splitter — Urdu script just adds `۔` and `،` to the boundary
 * set, and Roman Urdu needs no special case (it uses Latin punctuation).
 */
export interface TtsChunk {
  /** 0-based position in the chunked reply. */
  index: number;
  /** The chunk text (a slice of the original reply, trimmed). */
  text: string;
  /** Char offset of the first character of `text` in the original reply. */
  start: number;
  /** Char offset just past the last character of `text` in the original reply. */
  end: number;
}

/** Maximum characters per chunk (design §5.4: "max ~180 chars/chunk"). */
export const MAX_CHUNK_CHARS = 180;

/** Sentence terminators — a segment always ends after one of these. */
const SENTENCE_END = new Set(['.', '!', '?', '۔']);

/** Clause separators — a segment ends after one of these too. */
const CLAUSE_SEP = new Set(['—', '،', ',', ';', ':']);

/** A boundary character is either a sentence end or a clause separator. */
function isBoundaryChar(ch: string): boolean {
  return SENTENCE_END.has(ch) || CLAUSE_SEP.has(ch);
}

/** Abbreviations whose trailing period must NOT end a segment. */
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'st', 'prof', 'sr', 'jr', 'vs', 'etc', 'eg', 'ie',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
  'no', 'vol', 'pp', 'fig', 'approx', 'dept', 'est', 'inc', 'ltd', 'co',
]);

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= '0' && ch <= '9';
}

function isLetter(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z\u0600-\u06FF]/.test(ch);
}

/**
 * Decide whether the boundary character at position `i` in `text`
 * is a real split point, or sits inside a number / abbreviation /
 * initial and must be kept.
 */
function isRealBoundary(text: string, i: number): boolean {
  const ch = text[i];
  const prev = text[i - 1];
  const next = text[i + 1];

  // Decimal / thousands separator / time: digit on both sides.
  if (isDigit(prev) && isDigit(next)) return false;

  if (ch === '.') {
    // Word immediately before the period, e.g. "Dr" in "Dr. Smith".
    let j = i - 1;
    while (j >= 0 && isLetter(text[j])) j--;
    const word = text.slice(j + 1, i).toLowerCase();
    if (ABBREVIATIONS.has(word)) return false;
    // Abbreviation run like "e.g." / "i.e.": a lone letter + period
    // immediately followed by another lone letter + period.
    if (word.length === 1 && /^[A-Za-z]\./.test(text.slice(i + 1))) return false;
    // Single-letter initial: "U.S." / "A. Khan" — a lone capital
    // followed by a period, with another capital/digit coming.
    if (word.length === 1 && /[A-Z]/.test(text[i - 1] ?? '')) {
      const after = text.slice(i + 1).trimStart()[0];
      if (after !== undefined && (/[A-Z0-9]/.test(after) || after === '.')) return false;
    }
    // "e.g." / "i.e.": the period after a single letter that itself
    // follows a period (handled by the abbreviation set for "eg"/"ie"
    // only when the word is whole; this catches "e.g" mid-run).
    if (word.length === 1 && text[j] === '.') return false;
  }
  return true;
}

interface Segment {
  start: number;
  end: number; // exclusive, trailing whitespace excluded
}

/** Cut the reply into segments at real boundaries. */
function splitSegments(text: string): Segment[] {
  const segments: Segment[] = [];
  let segStart = 0;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (isBoundaryChar(ch) && isRealBoundary(text, i)) {
      // Swallow a run of terminators ("Hello!!", "...") as one boundary.
      let end = i + 1;
      while (end < text.length && SENTENCE_END.has(text[end])) end++;
      // The segment runs to the last boundary char; trailing spaces
      // belong to the gap before the next segment, not to this one.
      segments.push({ start: segStart, end });
      // Next segment starts at the first non-space after the boundary.
      let next = end;
      while (next < text.length && /\s/.test(text[next])) next++;
      segStart = next;
      i = next;
      continue;
    }
    i++;
  }
  // Trailing text after the last boundary (or the whole reply when
  // there are no boundaries at all).
  const tail = text.slice(segStart).trimEnd();
  if (tail.length > 0) {
    segments.push({ start: segStart, end: segStart + tail.length });
  }
  return segments.filter((s) => text.slice(s.start, s.end).trim().length > 0);
}

/**
 * Hard-split one over-long segment at word boundaries so no chunk
 * exceeds `maxChars`. A single word longer than the limit is cut
 * mid-word (there is no better split point); everything else breaks
 * between words.
 */
function splitLongSegment(text: string, seg: Segment, maxChars: number): Segment[] {
  const out: Segment[] = [];
  let start = seg.start;
  while (seg.end - start > maxChars) {
    // Last space at or before start + maxChars.
    let cut = -1;
    for (let k = start + maxChars; k > start; k--) {
      if (/\s/.test(text[k])) {
        cut = k;
        break;
      }
    }
    if (cut <= start) {
      // No space in range (one very long word): hard cut at the limit.
      out.push({ start, end: start + maxChars });
      start = start + maxChars;
    } else {
      out.push({ start, end: cut });
      let next = cut;
      while (next < seg.end && /\s/.test(text[next])) next++;
      start = next;
    }
  }
  if (start < seg.end) out.push({ start, end: seg.end });
  return out;
}

/**
 * Split a reply into speakable chunks.
 *
 * @param reply - the full reply text (any language / script).
 * @param maxChars - maximum characters per chunk (default 180).
 * @returns chunks in speaking order, each with its offsets into `reply`.
 *          Empty / whitespace-only input returns `[]`.
 */
export function chunkReply(reply: string, maxChars: number = MAX_CHUNK_CHARS): TtsChunk[] {
  if (typeof reply !== 'string' || reply.trim().length === 0) return [];
  const limit = Number.isFinite(maxChars) && maxChars > 0 ? Math.floor(maxChars) : MAX_CHUNK_CHARS;

  const segments = splitSegments(reply);
  // A segment longer than the limit is pre-split so packing never
  // has to break a segment mid-word on its own.
  const pieces: Segment[] = [];
  for (const seg of segments) {
    if (seg.end - seg.start > limit) pieces.push(...splitLongSegment(reply, seg, limit));
    else pieces.push(seg);
  }

  const chunks: TtsChunk[] = [];
  let current: Segment[] = [];
  const flush = () => {
    if (current.length === 0) return;
    const start = current[0].start;
    const end = current[current.length - 1].end;
    chunks.push({ index: chunks.length, text: reply.slice(start, end), start, end });
    current = [];
  };
  for (const piece of pieces) {
    // The would-be chunk text is the original slice from the first
    // piece's start to this piece's end (including the real whitespace
    // between pieces), so its length is exact, never estimated.
    if (current.length > 0 && piece.end - current[0].start > limit) flush();
    current.push(piece);
  }
  flush();
  return chunks;
}

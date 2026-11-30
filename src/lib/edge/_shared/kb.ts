// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — KB retrieval (ported verbatim from
// server/lib/knowledge.js).
//
// Lexical retrieval, NOT vector search (audit §5.4 — do not "improve"
// it without Ali's approval): normalize -> content-token Jaccard over
// question + patterns, subset bonus 0.85, exact-phrase bonus 0.95,
// threshold 0.5. Language-first matching with an English fallback.
// Zero-content-token identity questions ("Who are you?") are checked
// ONLY against the explicit identity list, at score 1.0.
import type { KbFact } from "./types.ts";

export const KNOWLEDGE_THRESHOLD = 0.5;

const ARABIC_TO_URDU: Record<string, string> = {
  "ي": "ی", "ك": "ک", "ة": "ہ", "ه": "ہ", "ھ": "ہ",
  "ؤ": "و", "ئ": "ی", "آ": "ا", "أ": "ا", "إ": "ا",
};

const ARABIC_INDIC_DIGITS: Record<string, string> = {
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4",
  "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4",
  "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
};

const ROMAN_URDU_ALIASES: Record<string, string> = {
  kia: "kya", he: "hai", kese: "kaise", kaisay: "kaise",
  mujhay: "mujhe", bataen: "batao", bataein: "batao", karen: "karo",
  mosam: "mausam",
  namaz: "namaz", petrol: "petrol", diesel: "diesel",
};

const STOPWORDS = new Set([
  "the", "a", "an", "is", "are", "was", "were", "what", "how", "when",
  "where", "why", "which", "who", "do", "does", "did", "can", "could",
  "will", "would", "should", "i", "me", "my", "you", "your", "it", "its",
  "to", "in", "on", "of", "for", "and", "or", "please", "tell", "show",
  "give", "about", "there", "here", "that", "this", "with", "from", "by",
  "kya", "hai", "ka", "ki", "ke", "ko", "se", "mein", "main", "mujhe",
  "batao", "ye", "yeh", "aur", "mera", "meri", "mere", "aap", "tum",
  "karo", "hoga", "hogi", "tha", "thi", "raha", "rahi",
  "کیا", "ہے", "کا", "کی", "کے", "کو", "سے", "میں", "مجھے", "بتاؤ",
  "یہ", "اور", "میرا", "میری", "آپ", "تم",
]);

export function normalizeText(text: string): string {
  if (typeof text !== "string") return "";
  let out = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  out = [...out].map((ch) => ARABIC_TO_URDU[ch] || ARABIC_INDIC_DIGITS[ch] || ch).join("");
  out = out.replace(/[^\p{L}\p{N}\s]/gu, " ");
  out = out.replace(/\s+/g, " ").trim();
  out = out.split(" ").map((t) => ROMAN_URDU_ALIASES[t] || t).join(" ");
  return out;
}

export function contentTokens(normalizedText: string): string[] {
  if (!normalizedText) return [];
  return normalizedText.split(" ").filter((t) => t && !STOPWORDS.has(t));
}

function jaccard(aTokens: string[], bTokens: string[]): number {
  const a = new Set(aTokens);
  const b = new Set(bTokens);
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  return inter / (a.size + b.size - inter);
}

export function scoreFact(fact: KbFact, queryNorm: string): { score: number; matchedPattern: string | null } {
  const queryTokens = contentTokens(queryNorm);
  if (queryTokens.length === 0) return { score: 0, matchedPattern: null };
  const candidates = [fact.question, ...(fact.patterns || [])]
    .filter(Boolean)
    .map((p) => ({ raw: p, norm: normalizeText(p) }));
  let best = { score: 0, matchedPattern: null as string | null };
  for (const c of candidates) {
    const factTokens = contentTokens(c.norm);
    if (factTokens.length === 0) continue;
    let score = jaccard(queryTokens, factTokens);
    if (queryTokens.every((t) => factTokens.includes(t))) score = Math.max(score, 0.85);
    let phrase = false;
    for (let i = 0; i + queryTokens.length <= factTokens.length && !phrase; i++) {
      phrase = queryTokens.every((t, j) => factTokens[i + j] === t);
    }
    if (phrase) score = Math.max(score, 0.95);
    if (score > best.score) best = { score, matchedPattern: c.raw };
  }
  return best;
}

const IDENTITY_ZERO_TOKEN_PATTERNS: Array<{ pattern: string; factId: string }> = [
  { pattern: "who are you", factId: "kb-en-039" },
  { pattern: "what is your name", factId: "kb-en-039" },
  { pattern: "who is ali", factId: "kb-en-039" },
  { pattern: "what are you called", factId: "kb-en-039" },
  { pattern: "tum kaun ho", factId: "kb-ur-031" },
  { pattern: "aap kaun hain", factId: "kb-ur-031" },
  { pattern: "aap ka naam kya hai", factId: "kb-ur-031" },
  { pattern: "tumhara naam kya hai", factId: "kb-ur-031" },
  { pattern: "آپ کون ہیں", factId: "kb-ur-027" },
  { pattern: "تم کون ہو", factId: "kb-ur-027" },
  { pattern: "آپ کا نام کیا ہے", factId: "kb-ur-027" },
  { pattern: "آپ کون ہو", factId: "kb-ur-027" },
  { pattern: "where are you from", factId: "kb-en-040" },
  { pattern: "where do you come from", factId: "kb-en-040" },
  { pattern: "which company are you from", factId: "kb-en-040" },
  { pattern: "who do you work for", factId: "kb-en-040" },
  { pattern: "آپ کہاں سے ہیں", factId: "kb-ur-028" },
  { pattern: "آپ کا تعلق کہاں سے ہے", factId: "kb-ur-028" },
  { pattern: "آپ کس کمپنی سے ہیں", factId: "kb-ur-028" },
  { pattern: "who made you", factId: "kb-en-041" },
  { pattern: "who created you", factId: "kb-en-041" },
  { pattern: "who built you", factId: "kb-en-041" },
  { pattern: "who developed you", factId: "kb-en-041" },
  { pattern: "tumhe kis ne banaya hai", factId: "kb-ur-032" },
  { pattern: "tumhe kis ne banaya", factId: "kb-ur-032" },
  { pattern: "aap ko kis ne banaya hai", factId: "kb-ur-032" },
  { pattern: "آپ کو کس نے بنایا ہے", factId: "kb-ur-029" },
  { pattern: "آپ کو کس نے بنایا", factId: "kb-ur-029" },
];

/** Search the KB. Returns { fact, score, matchedPattern } or null.
 * Language-first, English fallback, threshold 0.5. */
export function searchKnowledge(
  facts: KbFact[],
  { text, lang }: { text: string; lang?: string },
): { fact: KbFact; score: number; matchedPattern: string | null } | null {
  const queryNorm = normalizeText(text || "");
  if (!queryNorm) return null;
  const requestedLang = ["en", "ur", "pa", "hi", "ar", "it"].includes(lang ?? "") ? (lang as string) : "en";
  const queryTokens = contentTokens(queryNorm);
  if (queryTokens.length === 0) {
    for (const { pattern, factId } of IDENTITY_ZERO_TOKEN_PATTERNS) {
      if (normalizeText(pattern) === queryNorm) {
        const fact = facts.find((f) => f.id === factId);
        if (!fact) continue;
        return { fact, score: 1.0, matchedPattern: normalizeText(pattern) };
      }
    }
    return null;
  }
  const searchIn = (language: string) => {
    let best: { fact: KbFact; score: number; matchedPattern: string | null } | null = null;
    for (const fact of facts.filter((f) => f.language === language)) {
      const s = scoreFact(fact, queryNorm);
      if (s.score >= KNOWLEDGE_THRESHOLD && (!best || s.score > best.score)) {
        best = { fact, score: s.score, matchedPattern: s.matchedPattern };
      }
    }
    return best;
  };
  return searchIn(requestedLang) ?? (requestedLang === "en" ? null : searchIn("en"));
}

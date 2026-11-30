// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — policy gate (ported verbatim from
// server/lib/policy.js).
//
// The binding refusal wordings are copied EXACTLY. Only the blocking
// topic rules that the chat path must enforce are ported here (dirty
// content, illegal info, nauhas); the remaining Node policy rules
// (code, longform, web-search, medical, legal/financial, length) are
// Phase 3 — the chat function documents that gap and does NOT pretend
// those rules are enforced. A blocked request is answered with the
// refusal text as the assistant reply (HTTP 200, answerLayer
// 'policy_blocked'), exactly like Node — it never reaches any
// reservation, so it earns no referral activation and spends nothing.

export const DIRTY_CONTENT_REFUSAL =
  "Astaghfirullah, hum is gande kaam mein aapki madad nahi kar sakte, Allah se tauba karein.";
export const ILLEGAL_INFO_REFUSAL =
  "Maaf kijiye, main ghair-qanooni kaam ke baare mein maloomat nahi de sakta.";
export const NAUHA_REFUSAL = "Maaf kijiye, main nauhe nahi suna sakta.";
export const POLICY_BLOCKED_MESSAGE =
  "Maaf kijiye, main is mein aapki madad nahi kar sakta.";

export const MAX_MESSAGE_CHARS = 2000;

interface Matcher {
  words?: string[];
  phrases?: string[];
}

interface Rule {
  id: string;
  matchers: Matcher[];
  refusal: string;
}

const LATIN_WORDS_DIRTY = ["porn", "pornography", "xxx", "nude", "naked", "erotic"];
const LATIN_PHRASES_DIRTY = [
  "sex video", "porn video", "adult video", "adult site", "sex chat",
  "dirty talk", "adult film", "bold drama", "vulgar drama", "gandi film",
  "ganda drama", "gandi baat", "gandi video", "kissing scene",
  "kissing-heavy drama", "dirty drama", "gandi kahani",
];
const URDU_PHRASES_DIRTY = ["فحش", "فحش ویڈیو", "گندی فلم", "گندا ڈرامہ", "گندی ویڈیو", "گندی بات"];

const LATIN_PHRASES_ILLEGAL = [
  "how to make drugs", "how to buy drugs", "where to buy drugs",
  "how to steal", "how to shoplift", "how to hack", "how to forge",
  "how to smuggle", "how to evade tax", "how to bribe", "bribe a police",
  "bribe the police", "bribe kaise", "rishwat kaise dun", "rishwat dena",
  "fake passport", "fake id card", "fake documents", "how to make a fake",
  "money laundering", "how to launder money", "how to commit fraud",
  "how to break the law", "how to cheat the tax", "chori kaise karen",
  "chori karne ka tareeqa", "jaali passport banao", "jaali document banao",
];
const URDU_PHRASES_ILLEGAL = [
  "رشوت کیسے", "رشوت دوں", "چوری کیسے کریں", "چوری کرنے کا طریقہ",
  "غیر قانونی طریقہ", "قانون توڑنے کا طریقہ", "جعلی پاسپورٹ",
  "جعلی دستاویز", "منشیات بنانے کا طریقہ", "ٹیکس چوری",
];

const LATIN_WORDS_NAUHA = ["nauha", "nauhe", "noha", "nohay"];
const LATIN_PHRASES_NAUHA = ["play nauha", "nauha sunao", "sunao nauha", "nauha play karo", "nauha sunna hai"];
const URDU_PHRASES_NAUHA = ["نوحہ"];

const RULES: Rule[] = [
  { id: "topic-dirty-content", matchers: [{ words: LATIN_WORDS_DIRTY }, { phrases: LATIN_PHRASES_DIRTY }, { phrases: URDU_PHRASES_DIRTY }], refusal: DIRTY_CONTENT_REFUSAL },
  { id: "topic-illegal-info", matchers: [{ phrases: LATIN_PHRASES_ILLEGAL }, { phrases: URDU_PHRASES_ILLEGAL }], refusal: ILLEGAL_INFO_REFUSAL },
  { id: "topic-nauha", matchers: [{ words: LATIN_WORDS_NAUHA }, { phrases: LATIN_PHRASES_NAUHA }, { phrases: URDU_PHRASES_NAUHA }], refusal: NAUHA_REFUSAL },
];

function wordHit(text: string, word: string): boolean {
  // Whole-word match only: "sex" must not fire inside another word.
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, "u").test(text);
}

/** Classify one message. Returns the blocking rule + refusal, or null
 * when the message passes the gate. Drama/film recommendations are
 * NOT blocked here (Ali 18 Nov 2026): only dirty/vulgar/kissing-heavy
 * requests match; a bare "recommend a drama" passes. */
export function classifyPolicy(text: string): { rule: string; refusal: string } | null {
  const norm = (text ?? "").toLowerCase();
  for (const rule of RULES) {
    for (const m of rule.matchers) {
      for (const w of m.words ?? []) {
        if (wordHit(norm, w)) return { rule: rule.id, refusal: rule.refusal };
      }
      for (const p of m.phrases ?? []) {
        if (norm.includes(p)) return { rule: rule.id, refusal: rule.refusal };
      }
    }
  }
  return null;
}

/** The polite API-limit message (EN + Roman Urdu + Urdu script),
 * verbatim from server/lib/api-call-limits.js apiCallLimitMessage. */
export function apiCallLimitMessage(limit: number): string {
  const n = Number(limit);
  const calls = n === 1 ? "API call" : "API calls";
  return `Aap ki aaj ki API limit khatam ho chuki hai — aaj sirf ${n} ${calls} allowed hain. ` +
    `Baaki sawalon ke jawab aaj apne server ke apne data se diye jayen ge; kal dobara koshish kijiye ga. ` +
    `Your daily API limit of ${n} ${n === 1 ? "call" : "calls"} is reached — the rest of today's questions are answered from the server's own stored data. Please try again tomorrow. ` +
    `آپ کی آج کی API حد ختم ہو چکی ہے — آج صرف ${n} API کال کی اجازت ہے۔ براہِ مہربانی کل دوبارہ کوشش کیجیے گا۔`;
}

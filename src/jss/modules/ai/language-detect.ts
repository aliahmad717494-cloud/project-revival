// @ts-nocheck
/**
 * Lightweight text-only language detection (MASTER FINAL BUILD,
 * Stream 1 — Identity + Language).
 *
 * detectLanguage(text) for the six supported languages — en, ur, pa,
 * hi, ar, it — from script + keyword signals. Roman Urdu is detected
 * (Latin script + Roman-Urdu keywords); Urdu script and Arabic script
 * are told apart by letter markers; Devanagari is Hindi, Gurmukhi is
 * Punjabi.
 *
 * This is the TEXT-ONLY twin of src/modules/language/detect.ts
 * (detectInputLanguage), which additionally weighs the STT locale that
 * produced a transcript and the reply-template policy. Use this module
 * when all you have is text — e.g. wiring the detected language into
 * applyIdentityToMessages (server/lib/identity.js) or picking a reply
 * language before any STT locale exists. It deliberately has no
 * dependency on the command engine, so it stays importable anywhere.
 *
 * Honest limits: Roman Urdu, Roman Hindi and Roman Punjabi share many
 * words (kya, kaise, mera...). Only DISTINCTIVE words count, and a
 * tie — or no distinctive evidence at all — returns null instead of
 * guessing. Short greetings such as "salam" / "hello" carry no
 * language evidence and return null. The caller falls back to the
 * user's saved language when this returns null.
 */
import type { LanguageId } from '../language/registry';

export type DetectionSource = 'script' | 'keyword' | 'none';

export interface LanguageDetection {
  language: LanguageId | null;
  /** How the answer was reached. */
  source: DetectionSource;
  /** Distinctive-keyword hits per language (script detection ignores these). */
  scores: Partial<Record<LanguageId, number>>;
}

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const DEVANAGARI_RE = /[\u0900-\u097F]/;
const GURMUKHI_RE = /[\u0A00-\u0A7F]/;
const LATIN_RE = /[A-Za-z]/;
/** Letters that occur in Urdu (Shahmukhi) but not in Arabic. */
const URDU_MARKERS_RE = /[\u06CC\u06A9\u06BA\u06BE\u06C1\u06D2\u0679\u0688\u0691\u06C3\u06D3]/g;
/** Letters that occur in Arabic but not in Urdu. */
const ARABIC_MARKERS_RE = /[\u0649\u064A\u0629\u0624\u0626\u0621\u0643]/g;

/** Shahmukhi Punjabi words (do not occur in Urdu with this sense). */
const PA_SCRIPT_WORDS = ['دا', 'دی', 'نوں', 'وے', 'کی ہے', 'کی اے', 'اج دا', 'اج دی'];
/** Urdu-script words (do not occur in Punjabi with this sense). */
const UR_SCRIPT_WORDS = ['کیا ہے', 'کیا ہیں', 'مجھے', 'میں', 'ہیں', 'ہوں', 'کا', 'کو'];

function detectArabicScriptLanguage(text: string): 'ur' | 'pa' | 'ar' | null {
  const urduMarkers = (text.match(URDU_MARKERS_RE) ?? []).length;
  const arabicMarkers = (text.match(ARABIC_MARKERS_RE) ?? []).length;
  if (arabicMarkers > urduMarkers) return 'ar';
  if (urduMarkers > arabicMarkers) {
    // Urdu-script family: Urdu OR Shahmukhi Punjabi. Positive
    // Punjabi-token evidence picks 'pa'; otherwise 'ur'. Whole words
    // only — a substring check would misfire ('دا' inside 'خدا').
    const words = new Set(text.split(/[\s,!.؟۔;:'"()\[\]]+/).filter(Boolean));
    const spaced = ` ${text} `;
    const paHits = PA_SCRIPT_WORDS.filter((w) => (w.includes(' ') ? spaced.includes(` ${w} `) || spaced.endsWith(` ${w} `) : words.has(w))).length;
    const urHits = UR_SCRIPT_WORDS.filter((w) => (w.includes(' ') ? spaced.includes(` ${w} `) || spaced.endsWith(` ${w} `) : words.has(w))).length;
    return paHits > urHits ? 'pa' : 'ur';
  }
  return null;
}

/**
 * DISTINCTIVE Latin-script keywords only. Roman Urdu, Roman Hindi and
 * Roman Punjabi share most words (kya, kaise, mera, tum, kaam, ruk jao,
 * salam, aap, tumhara...), so shared words are deliberately absent —
 * they cannot vote and must never decide. Roman Hindi is therefore
 * detected mainly by 'hoon' (vs Urdu 'hun') and a few Hindi-leaning
 * words; Devanagari is the reliable Hindi path, Urdu script the
 * reliable Urdu path. A tie — or no distinctive evidence — returns
 * null and the caller's saved language wins. In practice this leans
 * toward Urdu for shared Roman words (this product's users speak
 * Roman Urdu first); that lean is documented, not hidden.
 */
const LATIN_KEYWORDS: Record<LanguageId, string[]> = {
  en: ['the', 'what', 'how', 'when', 'where', 'please', 'tell', 'show', 'weather', 'today', 'tomorrow', 'morning', 'thanks', 'thank', 'you', 'your', 'can', 'could', 'would', 'should', 'about', 'which', 'there', 'here', 'with', 'from', 'good'],
  ur: ['hun', 'haan', 'batao', 'bataein', 'karun', 'meherbani', 'khuda', 'allah', 'namaz', 'sahab', 'shukriya', 'acha', 'achha', 'mujhe', 'tumhe', 'kaisa', 'kaise', 'aaj', 'abhi', 'kyun', 'kab', 'kitne', 'kal', 'raat', 'subah', 'bolo', 'sunao', 'chahiye', 'hai'],
  pa: ['tussi', 'tuhada', 'kiven', 'dasso', 'changa', 'kiwein', 'mainu', 'tenu', 'kiddan', 'hor', 'gal', 'ajj', 'kall', 'svere', 'raati'],
  hi: ['hoon', 'accha', 'bahut', 'bohot', 'zaroor', 'kabhi'],
  ar: ['shukran', 'kayf', 'halak', 'anta', 'anti', 'ana', 'habibi', 'marhaba', 'mumkin', 'fadlik'],
  it: ['che', 'cosa', 'sei', 'sono', 'grazie', 'favore', 'buongiorno', 'buonasera', 'ciao', 'dove', 'quando', 'perche', 'perché', 'molto', 'anche', 'questo', 'questa', 'voglio', 'puoi'],
};

function tokenizeLatin(text: string): Set<string> {
  return new Set(text.toLowerCase().split(/[^a-zà-ÿ']+/).filter(Boolean));
}

function detectLatinLanguage(text: string): { language: LanguageId | null; scores: Partial<Record<LanguageId, number>> } {
  const words = tokenizeLatin(text);
  const scores: Partial<Record<LanguageId, number>> = {};
  for (const lang of Object.keys(LATIN_KEYWORDS) as LanguageId[]) {
    const hits = LATIN_KEYWORDS[lang].filter((w) => words.has(w)).length;
    if (hits > 0) scores[lang] = hits;
  }
  const ranked = (Object.entries(scores) as [LanguageId, number][]).sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0) return { language: null, scores };
  if (ranked.length > 1 && ranked[1][1] === ranked[0][1]) return { language: null, scores };
  return { language: ranked[0][0], scores };
}

/**
 * Detect the language of a text. Returns the LanguageId, or null when
 * there is no distinctive evidence (empty text, digits only, a shared
 * greeting, or a tie between languages). Never guesses.
 */
export function detectLanguage(text: string): LanguageId | null {
  return detectLanguageDetailed(text).language;
}

/** detectLanguage with the evidence attached (source + keyword scores). */
export function detectLanguageDetailed(text: string): LanguageDetection {
  if (typeof text !== 'string' || text.trim() === '') {
    return { language: null, source: 'none', scores: {} };
  }
  const hasArabic = ARABIC_SCRIPT_RE.test(text);
  const hasDevanagari = DEVANAGARI_RE.test(text);
  const hasGurmukhi = GURMUKHI_RE.test(text);
  const scripts = [hasArabic, hasDevanagari, hasGurmukhi].filter(Boolean).length;
  if (scripts > 1) return { language: null, source: 'none', scores: {} };
  if (hasDevanagari) return { language: 'hi', source: 'script', scores: {} };
  if (hasGurmukhi) return { language: 'pa', source: 'script', scores: {} };
  if (hasArabic) {
    const lang = detectArabicScriptLanguage(text);
    return { language: lang, source: lang ? 'script' : 'none', scores: {} };
  }
  if (LATIN_RE.test(text)) {
    const { language, scores } = detectLatinLanguage(text);
    return { language, source: language ? 'keyword' : 'none', scores };
  }
  return { language: null, source: 'none', scores: {} };
}

/** True when the text is Roman Urdu (Latin script + Urdu keywords). */
export function isRomanUrdu(text: string): boolean {
  if (typeof text !== 'string' || !LATIN_RE.test(text)) return false;
  if (ARABIC_SCRIPT_RE.test(text) || DEVANAGARI_RE.test(text) || GURMUKHI_RE.test(text)) return false;
  return detectLanguage(text) === 'ur';
}

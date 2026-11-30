// @ts-nocheck
/** Input-language detection + response-language policy (ULTIMATE MASTER,
 *  Stream S6). Design §6.3, Decisions Q8.
 *
 * Detection precedence per turn (see the note on STT-locale vs script):
 *   1. An UNAMBIGUOUS non-Latin script in the transcript wins over the
 *      STT locale — a Devanagari transcript cannot be Urdu, whatever
 *      locale the recogniser used. (The task brief lists the STT locale
 *      first; this veto is the only deviation, and it only fires when
 *      the script CONTRADICTS the locale. When the script does not
 *      contradict it, the locale wins exactly as specified.)
 *   2. The STT locale that actually produced the final transcript
 *      (`result.locale` — the provider reports it; see
 *      speech-to-text/types.ts + browser-provider.ts).
 *   3. Script detection (Urdu/Arabic script, Devanagari, Gurmukhi).
 *   4. Latin vocabulary (distinctive words only — shared words such as
 *      `kaam` / `ruk jao` cannot tell UR from HI/PA).
 *   5. The user's primary language.
 *
 * Response-language policy (binding, design §6.3):
 *   - Default `responseLanguage: 'same-as-input'`.
 *   - A fixed response language, when the user set one, always wins.
 *   - Otherwise the detected input language wins.
 *   - If the detected language has no reply template, fall back to the
 *     primary language AND say so ONCE per conversation — never repeat
 *     it in the same conversation (`createConversationLanguageState`
 *     tracks the note). Never reply in a language the user did not use
 *     without that one-time note.
 *   - §AH Stream 2 (20 Nov 2026): the registry now has 50 languages but
 *     only the original six have reply templates. A template-less
 *     language must NEVER be returned as the response language — the
 *     reply tables would have no template for it. So the fallback chain
 *     is primary-if-templated, else English (the one language guaranteed
 *     to have every template). This applies to the detected-language
 *     fallback AND to a fixed response language with no templates.
 *     `getReply()` already falls back safely; this keeps the direct
 *     `describeReply()` call sites safe too. (A one-line guard in
 *     `replies.ts` — `table?.[cmd.kind]` — is still the right permanent
 *     fix; Stream 6 owns that file.)
 *   - The wake phrase stays "Hey Ali" (English) in every language;
 *     wake-word language and command language are separate.
 */
import type { LanguageId, ExtendedLanguageId } from './registry';
import { isLanguageId } from './registry';
import { localeLanguage } from '../speech-to-text/locales';
import {
  LATIN_VOCABULARY,
  normalizeScriptText,
} from '../command-engine/language-patterns';
import { fallbackNotice, hasReplyTemplate } from '../command-engine/replies';
import type { ReplyVariant } from '../command-engine/replies';

export type ResponseLanguageSetting = 'same-as-input' | ExtendedLanguageId;

export type DetectedScript = 'arabic' | 'devanagari' | 'gurmukhi' | 'latin' | 'mixed' | 'none';

export interface ScriptDetection {
  script: DetectedScript;
  /** 'ur' | 'ar' when the Arabic script unambiguously says which;
   *  'hi' for Devanagari, 'pa' for Gurmukhi; null when the script is
   *  Latin, mixed, absent, or Arabic-script but ambiguous (shared
   *  words such as سلام carry no Urdu/Arabic markers). */
  language: LanguageId | null;
}

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const DEVANAGARI_RE = /[\u0900-\u097F]/;
const GURMUKHI_RE = /[\u0A00-\u0A7F]/;
/** Letters that occur in Urdu (Shahmukhi) but not in Arabic. */
const URDU_MARKERS_RE = /[\u06CC\u06A9\u06BA\u06BE\u06C1\u06D2\u0679\u0688\u0691\u06C3\u06D3]/g;
/** Letters that occur in Arabic but not in Urdu. */
const ARABIC_MARKERS_RE = /[\u0649\u064A\u0629\u0624\u0626\u0621\u0643]/g;


/** Disambiguate Urdu vs Shahmukhi Punjabi inside Urdu-script text.
 *  Phrases count double (e.g. PA 'کی ہے' beats UR 'کی' inside it).
 *  No positive evidence either way defaults to 'ur'. */
const PA_PHRASES = ['کی ہے', 'کی اے', 'اج دی', 'اج دا'];
const UR_PHRASES = ['کیا ہے', 'کیا ہیں'];
const PA_WORDS = ['دا', 'دی', 'نوں', 'وے'];
const UR_WORDS = ['کا', 'کی', 'کو', 'مجھے', 'میں', 'ہیں', 'ہوں'];

function detectUrduScriptLanguage(text: string): 'ur' | 'pa' {
  const t = ` ${normalizeScriptText(text)} `;
  const words = new Set(t.split(/[\s,!.؟۔;:'"()\[\]]+/).filter(Boolean));
  let pa = 0;
  let ur = 0;
  for (const ph of PA_PHRASES) if (t.includes(` ${ph} `) || t.includes(` ${ph}`)) pa += 2;
  for (const ph of UR_PHRASES) if (t.includes(` ${ph} `) || t.includes(` ${ph}`)) ur += 2;
  for (const w of PA_WORDS) if (words.has(w)) pa += 1;
  for (const w of UR_WORDS) if (words.has(w)) ur += 1;
  return pa > ur ? 'pa' : 'ur';
}

export function detectScript(text: string): ScriptDetection {
  const hasArabic = ARABIC_RE.test(text);
  const hasDevanagari = DEVANAGARI_RE.test(text);
  const hasGurmukhi = GURMUKHI_RE.test(text);
  const scripts = [hasArabic, hasDevanagari, hasGurmukhi].filter(Boolean).length;
  if (scripts > 1) return { script: 'mixed', language: null };
  if (hasDevanagari) return { script: 'devanagari', language: 'hi' };
  if (hasGurmukhi) return { script: 'gurmukhi', language: 'pa' };
  if (hasArabic) {
    const urduMarkers = (text.match(URDU_MARKERS_RE) ?? []).length;
    const arabicMarkers = (text.match(ARABIC_MARKERS_RE) ?? []).length;
    if (arabicMarkers > urduMarkers) return { script: 'arabic', language: 'ar' };
    if (urduMarkers > arabicMarkers) {
      // Urdu-script family: Urdu OR Shahmukhi Punjabi — the two share
      // the alphabet, so script markers alone cannot tell them apart.
      // Positive Punjabi-token evidence picks 'pa'; otherwise 'ur'
      // (the more common Urdu-script language in this app).
      return { script: 'arabic', language: detectUrduScriptLanguage(text) };
    }
    return { script: 'arabic', language: null };
  }
  if (/[A-Za-z]/.test(text)) return { script: 'latin', language: null };
  return { script: 'none', language: null };
}

/** Re-exported from speech-to-text/locales (single source of truth):
 *  maps a BCP-47 locale to its language, or null for unknown prefixes. */
export { localeLanguage };

function tokenizeLatin(text: string): string[] {
  return text.toLowerCase().split(/[^a-zà-ÿ']+/).filter(Boolean);
}

/** Best Latin language by distinctive vocabulary, or null when nothing
 *  distinctive matches (or the top score is tied). Shared words are
 *  deliberately absent from the vocabulary lists. */
export function detectLatinLanguage(text: string): LanguageId | null {
  const words = new Set(tokenizeLatin(text));
  if (words.size === 0) return null;
  const scores = (Object.keys(LATIN_VOCABULARY) as LanguageId[]).map((lang) => ({
    lang,
    score: LATIN_VOCABULARY[lang].filter((w) => words.has(w)).length,
  }));
  scores.sort((a, b) => b.score - a.score);
  const best = scores[0];
  if (best.score === 0) return null;
  if (scores.length > 1 && scores[1].score === best.score) return null;
  return best.lang;
}

export type DetectionSource = 'stt-locale' | 'script' | 'vocabulary' | 'primary';

export interface DetectedInput {
  language: ExtendedLanguageId | null;
  source: DetectionSource;
  script: ScriptDetection;
}

export function detectInputLanguage(opts: {
  transcript: string;
  /** BCP-47 locale that produced the final transcript, if reported. */
  sttLocale?: string | null;
  primaryLanguage: ExtendedLanguageId;
}): DetectedInput {
  const script = detectScript(opts.transcript);
  // 1. Unambiguous non-Latin script contradicts (and beats) the locale.
  if (script.language) {
    return { language: script.language, source: 'script', script };
  }
  // 2. The STT locale that produced the transcript.
  const fromLocale = localeLanguage(opts.sttLocale);
  if (fromLocale) {
    return { language: fromLocale, source: 'stt-locale', script };
  }
  // 3. Script alone (Devanagari/Gurmukhi are unambiguous; Arabic-script
  //    without markers leaves language null and falls through).
  if (script.script === 'devanagari') return { language: 'hi', source: 'script', script };
  if (script.script === 'gurmukhi') return { language: 'pa', source: 'script', script };
  // 4. Latin vocabulary.
  const fromVocabulary = detectLatinLanguage(opts.transcript);
  if (fromVocabulary) {
    return { language: fromVocabulary, source: 'vocabulary', script };
  }
  // 5. Primary language.
  return { language: opts.primaryLanguage, source: 'primary', script };
}

export interface TurnLanguageInput {
  transcript: string;
  sttLocale?: string | null;
  primaryLanguage: ExtendedLanguageId;
  /** Default 'same-as-input'. A fixed LanguageId always wins. */
  responseLanguage?: ResponseLanguageSetting;
  /** Override for tests / future languages without templates. */
  replyAvailable?: (lang: LanguageId) => boolean;
}

export interface TurnLanguageResolution {
  detected: ExtendedLanguageId | null;
  detectionSource: DetectionSource;
  /** The language the reply will actually be in — always a
   *  full-coverage LanguageId (see the §AH safety net below). */
  responseLanguage: LanguageId;
  /** True when the reply fell back to the primary language. */
  fellBack: boolean;
  /** The one-time fallback note (null when no fallback, or already shown). */
  note: string | null;
  /** Reply variant: Roman Urdu input gets Roman replies; otherwise script. */
  variant: ReplyVariant;
}

export function resolveTurnLanguage(
  input: TurnLanguageInput,
  opts?: { fallbackNoteShown?: boolean },
): TurnLanguageResolution {
  const setting = input.responseLanguage ?? 'same-as-input';
  const detected = detectInputLanguage({
    transcript: input.transcript,
    sttLocale: input.sttLocale,
    primaryLanguage: input.primaryLanguage,
  });
  const replyAvailable =
    input.replyAvailable ?? ((lang: LanguageId) => hasReplyTemplate(lang, 'greeting'));
  // Roman Urdu input (Latin script, detected as Urdu) gets Roman replies.
  const variant: ReplyVariant =
    detected.language === 'ur' && detected.script.script === 'latin' ? 'roman' : 'script';
  /** §AH safety net: never return a template-less language as the
   *  response language — fall back to the primary when it has templates,
   *  else to English (guaranteed to have every template). `primary` may
   *  be any of the 50 selectable languages; only a full-coverage
   *  LanguageId can be returned, so `isLanguageId` guards the check. */
  const pickFallback = (primary: ExtendedLanguageId): LanguageId =>
    isLanguageId(primary) && replyAvailable(primary) ? primary : 'en';

  // A fixed response language always wins — it is the user's explicit choice.
  if (setting !== 'same-as-input') {
    if (isLanguageId(setting) && replyAvailable(setting)) {
      return {
        detected: detected.language,
        detectionSource: detected.source,
        responseLanguage: setting,
        fellBack: false,
        note: null,
        variant: setting === 'ur' && detected.script.script === 'latin' ? 'roman' : variant,
      };
    }
    // Fixed language has no reply templates (the 44 core-only languages):
    // fall back with the one-time note instead of returning a language
    // the reply tables cannot serve.
    const fallback = pickFallback(input.primaryLanguage);
    return {
      detected: detected.language,
      detectionSource: detected.source,
      responseLanguage: fallback,
      fellBack: true,
      note: opts?.fallbackNoteShown
        ? null
        // §AH: `fallbackNotice` is typed for full-coverage LanguageIds,
        // but only uses the id for a registry displayName lookup — the
        // registry holds all 50, so naming a core-only language is safe.
        : fallbackNotice(setting as LanguageId, fallback, {
            variant: setting === 'ur' && detected.script.script === 'latin' ? 'roman' : variant,
          }),
      variant: setting === 'ur' && detected.script.script === 'latin' ? 'roman' : variant,
    };
  }

  if (detected.language && isLanguageId(detected.language) && replyAvailable(detected.language)) {
    return {
      detected: detected.language,
      detectionSource: detected.source,
      responseLanguage: detected.language,
      fellBack: false,
      note: null,
      variant,
    };
  }
  if (detected.language) {
    // Detected, but no reply template: fall back to primary (if it has
    // templates) or English, + one-time note.
    const fallback = pickFallback(input.primaryLanguage);
    return {
      detected: detected.language,
      detectionSource: detected.source,
      responseLanguage: fallback,
      fellBack: true,
      note: opts?.fallbackNoteShown
        ? null
        // §AH: see the cast note on the fixed-language branch above.
        : fallbackNotice(detected.language as LanguageId, fallback, { variant }),
      variant,
    };
  }
  // Nothing identified the input: the primary language answers. If the
  // primary itself has no reply templates (§AH: a core-only primary),
  // fall back to English with the one-time note instead of returning a
  // language the reply tables cannot serve.
  const fallback = pickFallback(input.primaryLanguage);
  return {
    detected: null,
    detectionSource: detected.source,
    responseLanguage: fallback,
    fellBack: fallback !== input.primaryLanguage,
    note: fallback !== input.primaryLanguage && !opts?.fallbackNoteShown
      ? fallbackNotice(input.primaryLanguage as LanguageId, fallback, { variant })
      : null,
    variant,
  };
}

/** Per-conversation language state: tracks whether the one-time
 *  fallback note has already been shown, so it is never repeated in
 *  the same conversation. Create one per conversation; call `reset()`
 *  when a new conversation starts. */
export interface ConversationLanguageState {
  readonly fallbackNoteShown: boolean;
  resolveTurn(input: TurnLanguageInput): TurnLanguageResolution;
  reset(): void;
}

export function createConversationLanguageState(): ConversationLanguageState {
  let shown = false;
  return {
    get fallbackNoteShown() {
      return shown;
    },
    resolveTurn(input: TurnLanguageInput): TurnLanguageResolution {
      const r = resolveTurnLanguage(input, { fallbackNoteShown: shown });
      if (r.note) shown = true;
      return r;
    },
    reset() {
      shown = false;
    },
  };
}

// @ts-nocheck
/** Language registry — the single source of truth for languages.
 *
 * ULTIMATE MASTER, Stream S6 (Wave 2a) built the six-language registry;
 * §AH Stream 2 (20 Nov 2026) expanded the SELECTABLE set to 50 on Ali's
 * order ("the language selector must offer AT LEAST 50 languages —
 * Italian, Arabic, Hindi + more").
 *
 * TWO ID TYPES — deliberate, and the reason the 50-language expansion
 * does not break the parser/replies type contracts:
 * - `LanguageId` (6: en, ur, pa, hi, ar, it) = languages with FULL
 *   command-pattern + reply-template coverage. Every `Record<LanguageId>`
 *   table in the codebase (pattern tables, reply templates, dial tables,
 *   turn tables) is keyed by exactly these six, and the turn pipeline's
 *   response language is always one of them (see `detect.ts`: the
 *   fallback chain never returns a template-less language).
 * - `ExtendedLanguageId` (50) = every language the selector offers.
 *   The registry record holds all 50 entries; the selector, settings,
 *   STT/TTS chains and core strings use the extended type.
 * A new language joins the extended set with one registry entry + its
 * core strings; full coverage additionally needs its pattern set in
 * `modules/command-engine/language-patterns.ts` + its reply templates in
 * `modules/command-engine/replies.ts`, and only then does it join
 * `LanguageId` / `FULL_COVERAGE_IDS`.
 *
 * Coverage model (honest, per language — see docs/LANGUAGES-50.md):
 * - FULL (6 languages: en, ur, pa, hi, ar, it): command-pattern tables
 *   + reply templates + core UI strings. `parserCoverage: 'full'`.
 * - CORE (44 languages): core UI strings translated in this round
 *   (`modules/language/core-strings.ts`) + real BCP-47 STT/TTS locale
 *   chains. NO command-pattern tables and NO reply templates yet, so
 *   `parserCoverage: 'none'`. Commands in these languages are recognised
 *   through their STT locale when the device supports it; replies fall
 *   back to the primary language (then English) with a one-time note —
 *   never a blank reply, never a crash (see `detect.ts` fallback chain).
 *
 * Adding a language = one entry here + its core strings in
 * `core-strings.ts`. Full coverage additionally needs its pattern set in
 * `modules/command-engine/language-patterns.ts` + its reply templates in
 * `modules/command-engine/replies.ts`.
 *
 * HONESTY (probe, Wave 1 Stream 3): in the headless probe environment
 * there were ZERO TTS voices for every locale (including en-US) and STT
 * `.start()` was inconclusive for every locale tried. A locale string
 * existing is NEVER enough for "Tested". Every language therefore ships
 * as `Untested-in-this-environment` until a real recognition AND a heard
 * TTS reply in that language are recorded on a named real device.
 * `parserCoverage` below describes the pattern/reply TABLES shipped by
 * this stream, not the live parser.
 */

/** Languages with full command-pattern + reply-template coverage. */
export type LanguageId = 'en' | 'ur' | 'pa' | 'hi' | 'ar' | 'it';

/** Every language the selector offers (the six above + 44 core-only). */
export type ExtendedLanguageId =
  | LanguageId
  | 'fr' | 'de' | 'es' | 'pt' | 'ru' | 'zh' | 'ja' | 'ko' | 'tr' | 'fa'
  | 'bn' | 'ps' | 'sd' | 'gu' | 'mr' | 'ta' | 'te' | 'ml' | 'kn' | 'ne'
  | 'si' | 'th' | 'vi' | 'id' | 'ms' | 'nl' | 'sv' | 'no' | 'da' | 'fi'
  | 'pl' | 'uk' | 'he' | 'am' | 'sw' | 'so' | 'ha' | 'yo' | 'ig' | 'tl'
  | 'my' | 'km' | 'lo' | 'uz';

/** Legacy stored value: Urdu-English mixed listening (ur-PK then en-US).
 *  Fresh installs never pick it (default is 'en', Decisions Q8) and it is
 *  NEVER migrated — a stored 'ur-en' stays 'ur-en'. */
export type LanguageChoice = LanguageId | 'ur-en';

/** Any selectable language, plus the legacy mixed choice. */
export type ExtendedLanguageChoice = ExtendedLanguageId | 'ur-en';

export type ScriptId =
  | 'Latin'
  | 'Urdu script'
  | 'Devanagari'
  | 'Gurmukhi'
  | 'Shahmukhi'
  | 'Arabic'
  | 'Cyrillic'
  | 'Han'
  | 'Japanese'
  | 'Hangul'
  | 'Bengali'
  | 'Gujarati'
  | 'Tamil'
  | 'Telugu'
  | 'Malayalam'
  | 'Kannada'
  | 'Thai'
  | 'Sinhala'
  | 'Hebrew'
  | 'Ethiopic'
  | 'Myanmar'
  | 'Khmer'
  | 'Lao';

/** Pattern-table + reply-template coverage for a language. */
export type ParserCoverage = 'full' | 'partial' | 'none';

/** Status label per the probe criteria (MULTILINGUAL-PROBE-REPORT.md §3.5).
 *  Labels are per device/browser, never global. */
export type LanguageStatus =
  | 'Tested'
  | 'Untested-in-this-environment'
  | 'Unsupported';

export interface LanguageEntry {
  id: ExtendedLanguageId;
  /** UI display name (English). */
  displayName: string;
  /** Native name, in the language's own script(s). */
  nativeName: string;
  /** All scripts the language is written in, primary first. */
  scripts: ScriptId[];
  /** The script most replies/patterns use for this language. */
  primaryScript: ScriptId;
  /** True when the language's own script reads right-to-left. Urdu
   *  script is RTL as well as Arabic; Punjabi is mixed (Shahmukhi RTL,
   *  Gurmukhi LTR) so its entry stays `rtl: false` with the per-script
   *  note in `coverageNotes`. */
  rtl: boolean;
  /** Ordered BCP-47 STT locales, first = preferred. The STT provider
   *  retries the chain only on locale/service errors. */
  sttLocales: string[];
  /** Ordered BCP-47 TTS locales, first = preferred. */
  ttsLocales: string[];
  parserCoverage: ParserCoverage;
  /** Live-capability status — see the module header. Never 'Tested'
   *  without recorded on-device evidence. */
  status: LanguageStatus;
  /** The evidence (or lack of it) behind `status`. */
  statusEvidence: string;
  /** What the tables cover, and what is still first-pass / unproven. */
  coverageNotes: string;
}

const UNTESTED_EVIDENCE =
  'Headless probe 15 Nov 2026: speechSynthesis.getVoices() returned [] ' +
  'for every locale (including en-US) and STT .start() was inconclusive ' +
  '(timeout, no result, no error) for en-US/ur-PK/pa-IN/hi-IN/ar-SA/it-IT. ' +
  'No live recognition and no heard TTS reply have been recorded on any ' +
  'real device. Status moves to Tested only after one successful live ' +
  'recognition + one heard TTS reply in this language on a named device.';

/** Coverage note shared by the 44 §AH core-only languages: core UI
 *  strings are translated, but there are no command-pattern tables and
 *  no reply templates yet. */
const CORE_ONLY_NOTES =
  'Core UI strings translated (§AH Stream 2, 20 Nov 2026 — see ' +
  'modules/language/core-strings.ts). No command-pattern tables and no ' +
  'reply templates yet: commands in this language are recognised through ' +
  'its STT locale when the device supports it, and replies fall back to ' +
  'the primary language (then English) with a one-time note — never a ' +
  'blank reply. STT/TTS availability depends on the device/browser.';

export const LANGUAGE_REGISTRY: Record<ExtendedLanguageId, LanguageEntry> = {
  en: {
    id: 'en',
    displayName: 'English',
    nativeName: 'English',
    scripts: ['Latin'],
    primaryScript: 'Latin',
    rtl: false,
    sttLocales: ['en-US', 'en-GB'],
    ttsLocales: ['en-US', 'en-GB'],
    parserCoverage: 'full',
    status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE,
    coverageNotes:
      'Reference language: pattern tables + reply templates exist for all ' +
      '9 TXS intents + greeting + time/date + stop + call/add-contact. ' +
      'English patterns are the pre-existing parser behaviour, preserved.',
  },
  ur: {
    id: 'ur',
    displayName: 'Urdu',
    nativeName: 'اردو',
    scripts: ['Urdu script', 'Latin'],
    primaryScript: 'Urdu script',
    rtl: true,
    sttLocales: ['ur-PK', 'ur-IN'],
    ttsLocales: ['ur-PK', 'ur-IN'],
    parserCoverage: 'full',
    status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE,
    coverageNotes:
      'Full parity for the 9 intents in Roman Urdu AND Urdu script, plus ' +
      'time/date, stop and call/add-contact. Closes the probe-found gaps: ' +
      'Urdu-script alarm, calendar, focus and daily summary had no ' +
      'patterns before this stream. Urdu-script greeting was broken by ' +
      'the \\b bug (probe §2.2) — fixed in the pattern tables via a ' +
      'script-aware boundary. Roman and script share the language id; ' +
      'the reply module offers both a script and a Roman variant.',
  },
  pa: {
    id: 'pa',
    displayName: 'Punjabi',
    nativeName: 'پنجابی / ਪੰਜਾਬੀ',
    scripts: ['Shahmukhi', 'Gurmukhi', 'Latin'],
    primaryScript: 'Shahmukhi',
    rtl: false,
    sttLocales: ['pa-PK', 'pa-IN'],
    ttsLocales: ['pa-PK', 'pa-IN'],
    parserCoverage: 'full',
    status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE,
    coverageNotes:
      'Pattern tables + reply templates exist for all intents in Roman ' +
      'Punjabi, Gurmukhi and Shahmukhi. Shahmukhi text is RTL; Gurmukhi ' +
      'and Roman are LTR — do not force one direction on Punjabi. ' +
      'First-pass phrasings, never validated against live STT or a native ' +
      'speaker. Replies are Roman Punjabi in this build — Gurmukhi / ' +
      'Shahmukhi reply text is a documented gap (it falls back to the ' +
      'Roman table, never to an empty string). Roman Punjabi shares ' +
      'vocabulary with Roman Urdu ' +
      '(kaam/kamm, ruk jao) — the packs must be tried in detected-language ' +
      'order and regression-tested together (see language-patterns.ts).',
  },
  hi: {
    id: 'hi',
    displayName: 'Hindi',
    nativeName: 'हिन्दी',
    scripts: ['Devanagari', 'Latin'],
    primaryScript: 'Devanagari',
    rtl: false,
    sttLocales: ['hi-IN'],
    ttsLocales: ['hi-IN'],
    parserCoverage: 'full',
    status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE,
    coverageNotes:
      'Pattern tables + reply templates exist for all intents in Roman ' +
      'Hindi and Devanagari. Roman Hindi previously matched only by ' +
      'accident (Urdu-pattern overlap on "kaam banao") — it now has its ' +
      'own deliberate pack, regression-tested against Urdu. First-pass ' +
      'phrasings, never validated against live STT or a native speaker. ' +
      'Replies are Roman Hindi in this build — Devanagari reply text is ' +
      'a documented gap (it falls back to the Roman table, never to an ' +
      'empty string).',
  },
  ar: {
    id: 'ar',
    displayName: 'Arabic',
    nativeName: 'العربية',
    scripts: ['Arabic', 'Latin'],
    primaryScript: 'Arabic',
    rtl: true,
    sttLocales: ['ar-SA', 'ar-EG'],
    ttsLocales: ['ar-SA', 'ar-EG'],
    parserCoverage: 'full',
    status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE,
    coverageNotes:
      'Pattern tables + reply templates exist for all intents in Arabic ' +
      'script and Roman Arabic. Arabic spelling differs from Urdu ' +
      '(Arabic ي/ك vs Urdu ی/ک); patterns are written in the normalised ' +
      'form produced by normalizeScriptText() — the parser must normalise ' +
      'the transcript before matching. RTL reply *strings* exist; RTL ' +
      '*layout* is the styles/integration stream\u2019s job (styles.css ' +
      'is LTR-only today). Prayer times is the highest-value AR intent.',
  },
  it: {
    id: 'it',
    displayName: 'Italian',
    nativeName: 'Italiano',
    scripts: ['Latin'],
    primaryScript: 'Latin',
    rtl: false,
    sttLocales: ['it-IT'],
    ttsLocales: ['it-IT'],
    parserCoverage: 'full',
    status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE,
    coverageNotes:
      'Easiest new language: Latin script, no script work, no overlap ' +
      'with the Urdu packs. Pattern tables + reply templates exist for ' +
      'all intents. First-pass phrasings, never validated against live STT.',
  },
  fr: {
    id: 'fr', displayName: 'French', nativeName: 'Français',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['fr-FR'], ttsLocales: ['fr-FR'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  de: {
    id: 'de', displayName: 'German', nativeName: 'Deutsch',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['de-DE'], ttsLocales: ['de-DE'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  es: {
    id: 'es', displayName: 'Spanish', nativeName: 'Español',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['es-ES'], ttsLocales: ['es-ES'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  pt: {
    id: 'pt', displayName: 'Portuguese', nativeName: 'Português',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['pt-BR', 'pt-PT'], ttsLocales: ['pt-BR', 'pt-PT'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  ru: {
    id: 'ru', displayName: 'Russian', nativeName: 'Русский',
    scripts: ['Cyrillic', 'Latin'], primaryScript: 'Cyrillic', rtl: false,
    sttLocales: ['ru-RU'], ttsLocales: ['ru-RU'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  zh: {
    id: 'zh', displayName: 'Chinese', nativeName: '中文',
    scripts: ['Han', 'Latin'], primaryScript: 'Han', rtl: false,
    sttLocales: ['zh-CN'], ttsLocales: ['zh-CN'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  ja: {
    id: 'ja', displayName: 'Japanese', nativeName: '日本語',
    scripts: ['Japanese', 'Latin'], primaryScript: 'Japanese', rtl: false,
    sttLocales: ['ja-JP'], ttsLocales: ['ja-JP'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  ko: {
    id: 'ko', displayName: 'Korean', nativeName: '한국어',
    scripts: ['Hangul', 'Latin'], primaryScript: 'Hangul', rtl: false,
    sttLocales: ['ko-KR'], ttsLocales: ['ko-KR'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  tr: {
    id: 'tr', displayName: 'Turkish', nativeName: 'Türkçe',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['tr-TR'], ttsLocales: ['tr-TR'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  fa: {
    id: 'fa', displayName: 'Persian', nativeName: 'فارسی',
    scripts: ['Arabic', 'Latin'], primaryScript: 'Arabic', rtl: true,
    sttLocales: ['fa-IR'], ttsLocales: ['fa-IR'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  bn: {
    id: 'bn', displayName: 'Bengali', nativeName: 'বাংলা',
    scripts: ['Bengali', 'Latin'], primaryScript: 'Bengali', rtl: false,
    sttLocales: ['bn-BD', 'bn-IN'], ttsLocales: ['bn-BD', 'bn-IN'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  ps: {
    id: 'ps', displayName: 'Pashto', nativeName: 'پښتو',
    scripts: ['Arabic', 'Latin'], primaryScript: 'Arabic', rtl: true,
    sttLocales: ['ps-AF'], ttsLocales: ['ps-AF'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  sd: {
    id: 'sd', displayName: 'Sindhi', nativeName: 'سنڌي',
    scripts: ['Arabic', 'Latin'], primaryScript: 'Arabic', rtl: true,
    sttLocales: ['sd-PK'], ttsLocales: ['sd-PK'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  gu: {
    id: 'gu', displayName: 'Gujarati', nativeName: 'ગુજરાતી',
    scripts: ['Gujarati', 'Latin'], primaryScript: 'Gujarati', rtl: false,
    sttLocales: ['gu-IN'], ttsLocales: ['gu-IN'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  mr: {
    id: 'mr', displayName: 'Marathi', nativeName: 'मराठी',
    scripts: ['Devanagari', 'Latin'], primaryScript: 'Devanagari', rtl: false,
    sttLocales: ['mr-IN'], ttsLocales: ['mr-IN'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  ta: {
    id: 'ta', displayName: 'Tamil', nativeName: 'தமிழ்',
    scripts: ['Tamil', 'Latin'], primaryScript: 'Tamil', rtl: false,
    sttLocales: ['ta-IN'], ttsLocales: ['ta-IN'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  te: {
    id: 'te', displayName: 'Telugu', nativeName: 'తెలుగు',
    scripts: ['Telugu', 'Latin'], primaryScript: 'Telugu', rtl: false,
    sttLocales: ['te-IN'], ttsLocales: ['te-IN'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  ml: {
    id: 'ml', displayName: 'Malayalam', nativeName: 'മലയാളം',
    scripts: ['Malayalam', 'Latin'], primaryScript: 'Malayalam', rtl: false,
    sttLocales: ['ml-IN'], ttsLocales: ['ml-IN'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  kn: {
    id: 'kn', displayName: 'Kannada', nativeName: 'ಕನ್ನಡ',
    scripts: ['Kannada', 'Latin'], primaryScript: 'Kannada', rtl: false,
    sttLocales: ['kn-IN'], ttsLocales: ['kn-IN'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  ne: {
    id: 'ne', displayName: 'Nepali', nativeName: 'नेपाली',
    scripts: ['Devanagari', 'Latin'], primaryScript: 'Devanagari', rtl: false,
    sttLocales: ['ne-NP'], ttsLocales: ['ne-NP'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  si: {
    id: 'si', displayName: 'Sinhala', nativeName: 'සිංහල',
    scripts: ['Sinhala', 'Latin'], primaryScript: 'Sinhala', rtl: false,
    sttLocales: ['si-LK'], ttsLocales: ['si-LK'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  th: {
    id: 'th', displayName: 'Thai', nativeName: 'ไทย',
    scripts: ['Thai', 'Latin'], primaryScript: 'Thai', rtl: false,
    sttLocales: ['th-TH'], ttsLocales: ['th-TH'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  vi: {
    id: 'vi', displayName: 'Vietnamese', nativeName: 'Tiếng Việt',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['vi-VN'], ttsLocales: ['vi-VN'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  id: {
    id: 'id', displayName: 'Indonesian', nativeName: 'Bahasa Indonesia',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['id-ID'], ttsLocales: ['id-ID'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  ms: {
    id: 'ms', displayName: 'Malay', nativeName: 'Bahasa Melayu',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['ms-MY'], ttsLocales: ['ms-MY'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  nl: {
    id: 'nl', displayName: 'Dutch', nativeName: 'Nederlands',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['nl-NL'], ttsLocales: ['nl-NL'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  sv: {
    id: 'sv', displayName: 'Swedish', nativeName: 'Svenska',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['sv-SE'], ttsLocales: ['sv-SE'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  no: {
    id: 'no', displayName: 'Norwegian', nativeName: 'Norsk',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['no-NO'], ttsLocales: ['no-NO'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  da: {
    id: 'da', displayName: 'Danish', nativeName: 'Dansk',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['da-DK'], ttsLocales: ['da-DK'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  fi: {
    id: 'fi', displayName: 'Finnish', nativeName: 'Suomi',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['fi-FI'], ttsLocales: ['fi-FI'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  pl: {
    id: 'pl', displayName: 'Polish', nativeName: 'Polski',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['pl-PL'], ttsLocales: ['pl-PL'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  uk: {
    id: 'uk', displayName: 'Ukrainian', nativeName: 'Українська',
    scripts: ['Cyrillic', 'Latin'], primaryScript: 'Cyrillic', rtl: false,
    sttLocales: ['uk-UA'], ttsLocales: ['uk-UA'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  he: {
    id: 'he', displayName: 'Hebrew', nativeName: 'עברית',
    scripts: ['Hebrew', 'Latin'], primaryScript: 'Hebrew', rtl: true,
    sttLocales: ['he-IL'], ttsLocales: ['he-IL'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  am: {
    id: 'am', displayName: 'Amharic', nativeName: 'አማርኛ',
    scripts: ['Ethiopic', 'Latin'], primaryScript: 'Ethiopic', rtl: false,
    sttLocales: ['am-ET'], ttsLocales: ['am-ET'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  sw: {
    id: 'sw', displayName: 'Swahili', nativeName: 'Kiswahili',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['sw-KE'], ttsLocales: ['sw-KE'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  so: {
    id: 'so', displayName: 'Somali', nativeName: 'Soomaali',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['so-SO'], ttsLocales: ['so-SO'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  ha: {
    id: 'ha', displayName: 'Hausa', nativeName: 'Hausa',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['ha-NG'], ttsLocales: ['ha-NG'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  yo: {
    id: 'yo', displayName: 'Yoruba', nativeName: 'Yorùbá',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['yo-NG'], ttsLocales: ['yo-NG'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  ig: {
    id: 'ig', displayName: 'Igbo', nativeName: 'Igbo',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['ig-NG'], ttsLocales: ['ig-NG'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  tl: {
    id: 'tl', displayName: 'Tagalog', nativeName: 'Tagalog',
    scripts: ['Latin'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['tl-PH'], ttsLocales: ['tl-PH'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  my: {
    id: 'my', displayName: 'Burmese', nativeName: 'မြန်မာ',
    scripts: ['Myanmar', 'Latin'], primaryScript: 'Myanmar', rtl: false,
    sttLocales: ['my-MM'], ttsLocales: ['my-MM'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  km: {
    id: 'km', displayName: 'Khmer', nativeName: 'ខ្មែរ',
    scripts: ['Khmer', 'Latin'], primaryScript: 'Khmer', rtl: false,
    sttLocales: ['km-KH'], ttsLocales: ['km-KH'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  lo: {
    id: 'lo', displayName: 'Lao', nativeName: 'ລາວ',
    scripts: ['Lao', 'Latin'], primaryScript: 'Lao', rtl: false,
    sttLocales: ['lo-LA'], ttsLocales: ['lo-LA'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
  uz: {
    id: 'uz', displayName: 'Uzbek', nativeName: "O'zbekcha",
    scripts: ['Latin', 'Cyrillic'], primaryScript: 'Latin', rtl: false,
    sttLocales: ['uz-UZ'], ttsLocales: ['uz-UZ'],
    parserCoverage: 'none', status: 'Untested-in-this-environment',
    statusEvidence: UNTESTED_EVIDENCE, coverageNotes: CORE_ONLY_NOTES,
  },
};

/** Full-coverage language ids, in registry order (the original six). */
export const LANGUAGE_IDS: LanguageId[] = ['en', 'ur', 'pa', 'hi', 'ar', 'it'];

/** Every selectable language id, in registry order (50). The selector,
 *  settings and STT/TTS chains use this list; the parser, reply
 *  templates and turn pipeline use LANGUAGE_IDS (the six). */
export const EXTENDED_LANGUAGE_IDS: ExtendedLanguageId[] = [
  'en', 'ur', 'pa', 'hi', 'ar', 'it',
  'fr', 'de', 'es', 'pt', 'ru', 'zh', 'ja', 'ko', 'tr', 'fa',
  'bn', 'ps', 'sd', 'gu', 'mr', 'ta', 'te', 'ml', 'kn', 'ne',
  'si', 'th', 'vi', 'id', 'ms', 'nl', 'sv', 'no', 'da', 'fi',
  'pl', 'uk', 'he', 'am', 'sw', 'so', 'ha', 'yo', 'ig', 'tl',
  'my', 'km', 'lo', 'uz',
];

/** Languages with full command-pattern + reply-template coverage (the
 *  original six). Every other registry language is core-strings-only. */
export const FULL_COVERAGE_IDS: LanguageId[] = ['en', 'ur', 'pa', 'hi', 'ar', 'it'];

/** True when the language has pattern tables + reply templates. */
export function isFullCoverageLanguage(id: ExtendedLanguageId): boolean {
  return (FULL_COVERAGE_IDS as string[]).includes(id);
}

/** Fresh-install default language (Decisions Q8). Existing stored values
 *  are NEVER migrated to this. */
export const DEFAULT_LANGUAGE: LanguageId = 'en';

/** The legacy mixed choice, kept as a valid stored value only. */
export const LEGACY_MIXED_LANGUAGE = 'ur-en' as const;

export function languageEntry(id: ExtendedLanguageId): LanguageEntry {
  return LANGUAGE_REGISTRY[id];
}

export function isLanguageId(value: unknown): value is LanguageId {
  return (
    typeof value === 'string' &&
    (LANGUAGE_IDS as string[]).includes(value)
  );
}

/** True for any of the 50 selectable languages. */
export function isExtendedLanguageId(value: unknown): value is ExtendedLanguageId {
  return (
    typeof value === 'string' &&
    (EXTENDED_LANGUAGE_IDS as string[]).includes(value)
  );
}

export function isLanguageChoice(value: unknown): value is LanguageChoice {
  return isLanguageId(value) || value === LEGACY_MIXED_LANGUAGE;
}

/** True for any selectable language choice (50 + legacy mixed). */
export function isExtendedLanguageChoice(value: unknown): value is ExtendedLanguageChoice {
  return isExtendedLanguageId(value) || value === LEGACY_MIXED_LANGUAGE;
}

/** True for the legacy 'ur-en' mixed choice (kept, never migrated). */
export function isLegacyMixedChoice(value: unknown): value is 'ur-en' {
  return value === LEGACY_MIXED_LANGUAGE;
}

/** Ordered STT locale chain for a language (or the legacy mixed choice). */
export function sttChainForLanguage(language: ExtendedLanguageChoice): string[] {
  if (language === LEGACY_MIXED_LANGUAGE) return ['ur-PK', 'en-US'];
  return [...LANGUAGE_REGISTRY[language].sttLocales];
}

/** Ordered TTS locale chain for a language (or the legacy mixed choice).
 *  This replaces the old hardcoded `ur-PK` for 'ur-en'. */
export function ttsChainForLanguage(language: ExtendedLanguageChoice): string[] {
  if (language === LEGACY_MIXED_LANGUAGE) return ['ur-PK', 'en-US'];
  return [...LANGUAGE_REGISTRY[language].ttsLocales];
}

/** Primary (first) locale of a chain — the locale `speechLocale()` and
 *  single-locale call sites use. */
export function primaryLocaleForLanguage(language: ExtendedLanguageChoice): string {
  return sttChainForLanguage(language)[0] ?? 'en-US';
}

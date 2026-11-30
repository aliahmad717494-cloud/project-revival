// @ts-nocheck
/** Per-language parser pattern tables (ULTIMATE MASTER, Stream S6).
 *
 * This module is DATA, not the parser: `parser.ts` stays untouched by
 * this stream. The conversation / integration stream imports these tables
 * (see INTEGRATION NOTE in the stream report) and tries them in
 * detected-language order. Every pattern is a regex SOURCE string
 * (no slashes, no flags); compile with `compilePatterns()` (`i` flag).
 *
 * Capture-group contract: slot values use NAMED groups, one name per
 * slot, at most once per pattern:
 *   title | text | whenText | timeText | place | fuel | minutes | name | phone
 * `matchPatterns()` returns the first matching pattern's `groups`.
 * A pattern with no named groups matches with empty `groups`.
 *
 * THE PROBE BUG, FIXED HERE (never in parser.ts):
 * Probe (Wave 1 Stream 3, section 2.2): Urdu-script greetings سلام /
 * السلام علیکم alone returned `unknown`. Cause: the greeting regex ended
 * each script token with `\b`, and `\b` only matches between `\w`
 * (ASCII letters/digits/_) and non-`\w` — it can NEVER match after an
 * Arabic/Devanagari/Gurmukhi letter. Every script token in these tables
 * therefore ends with the script-aware terminator `SCRIPT_END`
 * (a lookahead: end-of-string or a separator), never `\b`.
 * Use `endBoundary(token)` / `alternation(tokens)` when building new
 * patterns; never append `\b` to a non-Latin token.
 *
 * SPELLING NORMALISATION:
 * Arabic and Urdu share the greeting root but spell it differently
 * (Arabic y/k vs Urdu ی/ک). `normalizeScriptText()` folds the Arabic
 * forms to the canonical Urdu forms used in these tables (plus alef /
 * hamza / teh-marbuta / diacritic folding). It is MATCHING-ONLY: the
 * parser must normalise the transcript before matching, and must NEVER
 * apply it to displayed text. Arabic patterns below are written in the
 * normalised form; the raw Arabic forms match after normalisation.
 *
 * SHARED VOCABULARY (Roman PA / HI vs UR):
 * Roman Punjabi and Roman Hindi share words with Roman Urdu (`kaam`,
 * `ruk jao`, `time kya/ki hai`). The packs are NOT copies: PA uses
 * `kamm` (double m), `nava kamm`, `yaad kara`, `time ki hai`,
 * `ajj di tareekh`; HI uses `kaam banao` deliberately plus
 * `samay kya hai`, `aaj ki tarikh`. Shared-word utterances resolve to
 * whichever pack is tried first — the parser must try the
 * detected/primary language's pack first (see INTEGRATION NOTE), and
 * the joint regression tests in tests/language-patterns.test.ts assert
 * that shared words do not change the other language's outcome.
 */
import type { LanguageId } from '../language/registry';

/** Intent kinds these tables cover: the 9 TXS intents + greeting, plus
 *  the new kinds the design adds (time/date, stop, call/add-contact).
 *  `unknown` has no patterns (empty list). */
export type PatternIntentKind =
  | 'create_task'
  | 'create_reminder'
  | 'set_alarm'
  | 'create_calendar_event'
  | 'get_weather'
  | 'get_fuel_price'
  | 'start_focus'
  | 'get_daily_summary'
  | 'get_txs_overview'
  | 'get_prayer_times'
  | 'greeting'
  | 'get_time'
  | 'get_date'
  | 'call_contact'
  | 'add_contact'
  | 'whatsapp_message_digest'
  | 'whatsapp_message_lookup'
  | 'stop'
  | 'wait'
  | 'unknown';

export const PATTERN_INTENT_KINDS: PatternIntentKind[] = [
  'create_task', 'create_reminder', 'set_alarm', 'create_calendar_event',
  'get_weather', 'get_fuel_price', 'start_focus', 'get_daily_summary', 'get_txs_overview',
  'get_prayer_times', 'greeting', 'get_time', 'get_date',
  'call_contact', 'add_contact', 'whatsapp_message_digest', 'whatsapp_message_lookup', 'stop', 'wait', 'unknown',
];

/** Slot names a pattern may capture (named groups). */
export type PatternSlot =
  | 'title' | 'text' | 'whenText' | 'timeText' | 'place'
  | 'fuel' | 'minutes' | 'name' | 'phone';

// Script-aware boundaries (the probe-bug fix)

/** Zero-width lookahead ending a NON-LATIN token: end of string, or a
 *  separator (space, punctuation — including Urdu/Arabic question mark
 *  and full stop). Use this after every Arabic/Devanagari/Gurmukhi
 *  token. NEVER backslash-b. */
export const SCRIPT_END = String.raw`(?=$|[\s,!.؟۔;:'"\)\]\-])`;

/** Word boundary for a Latin token. Backslash-b is correct here and only here. */
export const LATIN_END = String.raw`\b`;

/** True when the token contains a non-Latin letter (Arabic-script,
 *  Devanagari or Gurmukhi ranges). */
export function isScriptToken(token: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\u0900-\u097F\u0A00-\u0A7F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(token);
}

/** The correct end-boundary source for a literal token. */
export function endBoundary(token: string): string {
  return isScriptToken(token) ? SCRIPT_END : LATIN_END;
}

/** Build a non-capturing alternation of LITERAL phrases, each with the
 *  end boundary correct for its script. Phrases are regex-escaped. */
export function alternation(phrases: string[]): string {
  const escaped = phrases.map((p) =>
    p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  );
  return `(?:${escaped.map((p, i) => `${p}${endBoundary(phrases[i])}`).join('|')})`;
}

// Spelling normalisation (matching only — never for display)

/** Fold Arabic-script spelling variants to the canonical forms used in
 *  these tables: Arabic Yeh forms become Urdu Yeh, Arabic Kaf becomes
 *  Urdu Kaf, Teh Marbuta becomes Heh, Arabic Heh becomes Urdu Heh,
 *  alef variants become plain alef, waw/yeh with hamza become plain
 *  waw/yeh; strip tatweel and diacritics. Latin text passes through
 *  unchanged. */
export function normalizeScriptText(text: string): string {
  return text
    .replace(/[ىي]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ہ')
    .replace(/ه/g, 'ہ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ی')
    .replace(/ـ/g, '')
    .replace(/[ً-ٕٓ-ٟۖ-ۭ]/g, '');
}

// Pattern tables
// Convention: patterns are tried in order; the first match wins.
// Anchors are used where the whole utterance is the command
// (the parser strips the wake phrase first). Named groups carry slots.

export type LanguagePatternSet = Record<PatternIntentKind, string[]>;

const EN: LanguagePatternSet = {
  create_task: [
    String.raw`^(?:create|add|new)\s+(?:a\s+)?task\s+(?<title>.+)$`,
    String.raw`^(?:task|job)\s+(?:add|create)\s+(?<title>.+)$`,
  ],
  create_reminder: [
    String.raw`^remind me to\s+(?<text>.+?)(?:\s+at\s+(?<whenText>.+))?$`,
    String.raw`^remind me\s+(?<text>.+?)(?:\s+at\s+(?<whenText>.+))?$`,
    String.raw`^(?:set|add|create)\s+(?:a\s+)?reminder\s+(?:to\s+)?(?<text>.+?)(?:\s+at\s+(?<whenText>.+))?$`,
  ],
  set_alarm: [
    String.raw`^(?:set\s+(?:an?\s+)?alarm|alarm)\s+(?:for\s+)?(?<timeText>.+)$`,
    String.raw`^(?<timeText>.+?)\s+alarm$`,
  ],
  create_calendar_event: [
    String.raw`^(?:schedule|add|create)\s+(?:an?\s+)?(?:event|meeting|appointment)\s+(?<title>.+)$`,
    String.raw`^(?:meeting|event|appointment)\s+(?:schedule|create|add)\s+(?<title>.+)$`,
  ],
  get_weather: [
    String.raw`^(?:what(?:'s| is) the\s+|how(?:'s| is) the\s+)?weather(?:\s+in\s+(?<place>.+))?$`,
    String.raw`^weather\s+(?:in|for)\s+(?<place>.+)$`,
    String.raw`^(?<place>.+?)\s+weather$`,
  ],
  get_fuel_price: [
    String.raw`^(?:what(?:'s| is) the\s+)?(?<fuel>petrol|diesel|fuel)\s+(?:price|rate)(?:\s+today)?$`,
    String.raw`^(?<fuel>petrol|diesel|fuel)\s+price$`,
  ],
  start_focus: [
    String.raw`^(?:start|begin)\s+focus(?:\s+for\s+(?<minutes>\d+)\s*(?:min|minutes?))?$`,
    String.raw`^focus(?:\s+for\s+(?<minutes>\d+)\s*(?:min|minutes?))?$`,
    String.raw`^(?<minutes>\d+)\s*(?:min|minute|minutes?)\s+focus$`,
  ],
  get_daily_summary: [
    String.raw`^(?:daily|day)\s+summary$`,
    String.raw`^(?:give me|show me)(?:\s+my)?\s+(?:daily\s+)?summary$`,
    String.raw`^summary(?:\s+for today)?$`,
  ],
  get_txs_overview: [
    String.raw`^(?:what is|what's|show me|give me)(?:\s+my)?\s+txs day$`,
    String.raw`^my txs day$`,
    String.raw`^txs day$`,
    String.raw`^tempo day$`,
  ],
  get_prayer_times: [
    String.raw`^prayer times?(?:\s+(?:in|for)\s+(?<place>.+))?$`,
    String.raw`^(?:what are the\s+)?prayer times?(?:\s+in\s+(?<place>.+))?$`,
    String.raw`^namaz times?(?:\s+(?:in|for)\s+(?<place>.+))?$`,
  ],
  greeting: [
    String.raw`^(?:hello|hi|hey|good morning|good afternoon|good evening)\b`,
  ],
  get_time: [
    String.raw`^what time is it$`,
    String.raw`^(?:what(?:'s| is) the time|tell me the time)(?:\s+now)?$`,
    String.raw`^time\??$`,
  ],
  get_date: [
    String.raw`^what(?:'s| is) the date(?:\s+today)?$`,
    String.raw`^what day is (?:it|today)$`,
    String.raw`^(?:today'?s date|what is today'?s date)$`,
  ],
  call_contact: [
    String.raw`^call\s+(?<name>.+)$`,
    String.raw`^(?:please\s+)?call\s+(?<name>.+?)(?:\s+on (?:their|his|her) (?:mobile|phone))?$`,
    String.raw`^phone\s+(?<name>.+)$`,
  ],
  add_contact: [
    String.raw`^add contact\s+(?<name>.+?)\s+(?<phone>\+?[\d][\d\s\-]{5,})$`,
    String.raw`^add\s+(?<name>.+?)\s+(?:to contacts|as a contact)\s+(?<phone>\+?[\d][\d\s\-]{5,})$`,
    String.raw`^save contact\s+(?<name>.+?)\s+(?<phone>\+?[\d][\d\s\-]{5,})$`,
  ],
  whatsapp_message_digest: [
    String.raw`^who messaged (?:me )?on whatsapp(?: today)?$`,
    String.raw`^whose whatsapp messages? came(?: today)?$`,
    String.raw`^did anyone message (?:me )?on whatsapp(?: today)?$`,
  ],
  whatsapp_message_lookup: [
    String.raw`^what did (?<name>.+?) say on whatsapp$`,
    String.raw`^did (?<name>.+?) message (?:me )?on whatsapp$`,
  ],
  stop: [
    String.raw`^(?:stop|cancel|not that|that'?s enough|enough)$`,
  ],
  // WAIT is a distinct intent from STOP (Stream 6 completion round):
  // it pauses the current turn and keeps the session alive instead of
  // ending the conversation. 'wait' / 'hold on' used to live in `stop`
  // — they must never resolve there again.
  wait: [
    String.raw`^(?:wait|hold on|wait a minute|wait a second|just a minute|one moment|hold on a second|pause|hang on)$`,
  ],
  unknown: [],
};

const UR: LanguagePatternSet = {
  create_task: [
    // Roman Urdu (pre-existing parser behaviour, preserved)
    String.raw`^(?:task|kaam)\s+(?:banao|add karo|create karo|likho)\s+(?<title>.+)$`,
    String.raw`^naya\s+(?:task|kaam)\s+(?<title>.+)$`,
    String.raw`^(?:create|add)\s+task\s+(?<title>.+)$`,
    // Urdu script
    String.raw`^(?:ٹاسک|کام)\s+(?:بناؤ|بناو|لکہو)\s+(?<title>.+)$`,
  ],
  create_reminder: [
    String.raw`^(?:mujhe\s+)?yaad\s+(?:dilao|dila do|dilana|dila)\s+(?<text>.+)$`,
    String.raw`^reminder\s+(?:lagao|set karo|banao)\s+(?<text>.+)$`,
    String.raw`^(?:مجہے\s+)?یاد\s+دلاؤ\s+(?<text>.+)$`,
    String.raw`^یاددہانی\s+(?:لگاؤ|بناؤ)\s+(?<text>.+)$`,
  ],
  set_alarm: [
    String.raw`^alarm\s+(?:lagao|set karo)\s+(?<timeText>.+)$`,
    String.raw`^(?<timeText>.+?)\s+(?:baje|bajay)\s+(?:alarm|alarm lagao)$`,
    // Urdu script — NEW (probe gap: no script alarm patterns existed)
    String.raw`^الارم\s+(?:لگاؤ|سیٹ کرو)\s+(?<timeText>.+)$`,
    String.raw`^(?<timeText>.+?)\s+بجے\s+الارم$`,
  ],
  create_calendar_event: [
    String.raw`^(?:meeting|event|appointment)\s+(?:schedule karo|banao|set karo)\s+(?<title>.+)$`,
    // Urdu script — NEW (probe gap)
    String.raw`^(?:میٹنگ|ایونٹ|اپائنٹمنٹ)\s+(?:شیڈول کرو|بناؤ|سیٹ کرو)\s+(?<title>.+)$`,
  ],
  get_weather: [
    String.raw`^(?<place>.+?)\s+(?:ka|ki)\s+(?:mosam|mausam)$`,
    String.raw`^(?:mosam|mausam)\s+(?:kaisa hai|kaisa|kesha hai)$`,
    String.raw`^(?:mosam|mausam)(?:\s+(?:in|mein|main)\s+(?<place>.+))?$`,
    String.raw`^(?<place>.+?)\s+کا\s+موسم$`,
    String.raw`^موسم\s+کیسا\s+ہے$`,
  ],
  get_fuel_price: [
    String.raw`^(?<fuel>petrol|diesel)\s+(?:ka rate|ki qeemat)(?:\s+kya hai)?$`,
    // Script fuel token is the raw word; the parser maps it to petrol/diesel.
    String.raw`^(?<fuel>پیٹرول|ڈیزل)(?:\s+کی\s+قیمت)?(?:\s+کیا\s+ہے)?$`,
  ],
  start_focus: [
    String.raw`^focus\s+(?:shuru karo|start karo|karo)(?:\s+(?<minutes>\d+)\s*minute)?$`,
    String.raw`^(?<minutes>\d+)\s*minute\s+focus$`,
    // Urdu script — NEW (probe gap)
    String.raw`^فوکس\s+(?:شروع کرو|کرو)(?:\s+(?<minutes>\d+)\s+منٹ)?$`,
  ],
  get_daily_summary: [
    String.raw`^aaj ka (?:summary|khulasa)(?:\s+batao)?$`,
    // Urdu script — NEW (probe gap)
    String.raw`^آج\s+کا\s+(?:خلاصہ|سمری)$`,
    String.raw`^آج\s+کی\s+سمری\s+بتاؤ$`,
  ],
  get_txs_overview: [
    String.raw`^mera txs day(?:\s+batao)?$`,
    String.raw`^txs ka din(?:\s+batao)?$`,
    String.raw`^aaj ka txs day$`,
    String.raw`^میرا TXS دن$`,
  ],
  get_prayer_times: [
    String.raw`^namaz\s+(?:ka time|timings?)(?:\s+(?<place>.+))?$`,
    String.raw`^azan\s+ka\s+time$`,
    String.raw`^نماز\s+کا\s+وقت(?:\s+(?<place>.+))?$`,
    String.raw`^اذان\s+کا\s+وقت$`,
  ],
  greeting: [
    String.raw`^(?:salam|assalam o alaikum|assalamualaikum|aoa)$`,
    // Urdu script — the probe bug lived here: these tokens MUST NOT end
    // with a word boundary. Anchored start/end is correct.
    String.raw`^(?:سلام|السلام علیکم|آداب)$`,
  ],
  get_time: [
    String.raw`^time\s+kya\s+hai$`,
    String.raw`^time\s+batao$`,
    String.raw`^وقت\s+کیا\s+ہے$`,
    String.raw`^کتنے\s+بجے\s+ہیں$`,
  ],
  get_date: [
    String.raw`^aaj\s+ki\s+tareekh\s+kya\s+hai$`,
    String.raw`^آج\s+کی\s+تاریخ\s+کیا\s+ہے$`,
  ],
  call_contact: [
    String.raw`^(?<name>.+?)\s+ko\s+call\s+karo$`,
    String.raw`^call\s+karo\s+(?<name>.+)$`,
    String.raw`^(?<name>.+?)\s+کو\s+کال\s+کرو$`,
  ],
  add_contact: [
    String.raw`^(?:naya\s+)?contact\s+(?:add karo|banao)\s+(?<name>.+?)\s+(?<phone>\+?[\d][\d\s\-]{5,})$`,
    String.raw`^رابطہ\s+شامل\s+کرو\s+(?<name>.+?)\s+(?<phone>\+?[\d][\d\s\-]{5,})$`,
  ],
  whatsapp_message_digest: [
    String.raw`^(?:aaj )?whatsapp (?:par|pe) kis kis ka message aaya$`,
    String.raw`^(?:aaj )?whatsapp (?:par|pe) kin ka message aaya$`,
    String.raw`^آج واٹس ایپ پر کس کس کا میسج آیا$`,
    String.raw`^واٹس ایپ پر کس کا میسج آیا$`,
  ],
  whatsapp_message_lookup: [
    String.raw`^(?<name>.+?) ne whatsapp (?:par|pe) kya kaha$`,
    String.raw`^(?<name>.+?) کا واٹس ایپ پر میسج آیا$`,
    String.raw`^(?<name>.+?) نے واٹس ایپ پر کیا کہا$`,
  ],
  stop: [
    String.raw`^(?:ruk jao|bas karo|ruko|band karo)$`,
    String.raw`^(?:رکو|بس|رک جاؤ|بند کرو)$`,
  ],
  // 'ek minute' moved here from `stop`: pausing is not stopping.
  wait: [
    String.raw`^(?:ek minute|ek minut|thora ruko|thoda ruko|zara ruko|wait karo)$`,
    String.raw`^(?:ایک منٹ|ذرا رکو|تھوڑا رکو|ٹھہرو)$`,
  ],
  unknown: [],
};

const PA: LanguagePatternSet = {
  create_task: [
    // Roman Punjabi — note `kamm` (double m), NOT Urdu `kaam`.
    String.raw`^(?:kamm|kam)\s+(?:banao|bana|likho)\s+(?<title>.+)$`,
    String.raw`^nava\s+(?:kamm|kam)\s+(?<title>.+)$`,
    String.raw`^ਕੰਮ\s+(?:ਬਣਾਓ|ਲਿਖੋ)\s+(?<title>.+)$`,
    String.raw`^کم\s+(?:بناؤ|لکہو)\s+(?<title>.+)$`,
  ],
  create_reminder: [
    String.raw`^(?:mainu\s+)?yaad\s+(?:dila|dila de|kara)\s+(?<text>.+)$`,
    String.raw`^reminder\s+(?:lagao|la de)\s+(?<text>.+)$`,
    String.raw`^ਯਾਦ\s+(?:ਦਿਵਾਓ|ਕਰਾਓ)\s+(?<text>.+)$`,
    String.raw`^یاد\s+(?:دلاؤ|کراؤ)\s+(?<text>.+)$`,
  ],
  set_alarm: [
    String.raw`^alarm\s+(?:lagao|la de)\s+(?<timeText>.+)$`,
    String.raw`^ਅਲਾਰਮ\s+ਲਗਾਓ\s+(?<timeText>.+)$`,
    String.raw`^الارم\s+لگاؤ\s+(?<timeText>.+)$`,
  ],
  create_calendar_event: [
    String.raw`^(?:meeting|event)\s+(?:schedule karo|banao)\s+(?<title>.+)$`,
    String.raw`^ਮੀਟਿੰਗ\s+(?:ਸੈੱਟ ਕਰੋ|ਬਣਾਓ)\s+(?<title>.+)$`,
    String.raw`^میٹنگ\s+(?:شیڈول کرو|بناؤ)\s+(?<title>.+)$`,
  ],
  get_weather: [
    String.raw`^(?<place>.+?)\s+da\s+mausam$`,
    String.raw`^mausam\s+(?:kivein da|kiddan da)\s+hai$`,
    String.raw`^ਮੌਸਮ\s+ਕਿਵੇਂ\s+ਦਾ\s+ਹੈ$`,
    String.raw`^موسم\s+کیویں\s+دا\s+اے$`,
  ],
  get_fuel_price: [
    String.raw`^(?<fuel>petrol|diesel)\s+da\s+rate(?:\s+ki\s+hai)?$`,
    String.raw`^(?<fuel>ਪੈਟਰੋਲ|ਡੀਜ਼ਲ)\s+ਦਾ\s+ਰੇਟ$`,
    String.raw`^(?<fuel>پیٹرول|ڈیزل)\s+دا\s+ریٹ$`,
  ],
  start_focus: [
    String.raw`^focus\s+(?:shuru karo|karo)(?:\s+(?<minutes>\d+)\s*minute)?$`,
    String.raw`^ਫੋਕਸ\s+ਸ਼ੁਰੂ\s+ਕਰੋ(?:\s+(?<minutes>\d+)\s+ਮਿੰਟ)?$`,
    String.raw`^فوکس\s+شروع\s+کرو(?:\s+(?<minutes>\d+)\s+منٹ)?$`,
  ],
  get_daily_summary: [
    String.raw`^ajj\s+da\s+(?:summary|khulasa)$`,
    String.raw`^ਅੱਜ\s+ਦਾ\s+ਸਾਰ$`,
    String.raw`^اج\s+دا\s+خلاصہ$`,
  ],
  get_txs_overview: [
    String.raw`^mera txs day$`,
    String.raw`^txs da din$`,
    String.raw`^ਅੱਜ\s+ਦਾ\s+TXS\s+ਦਿਨ$`,
    String.raw`^اج\s+دا\s+TXS\s+دن$`,
  ],
  get_prayer_times: [
    String.raw`^namaz\s+da\s+time(?:\s+(?<place>.+))?$`,
    String.raw`^nimaz\s+da\s+time$`,
    String.raw`^ਨਮਾਜ਼\s+ਦਾ\s+ਸਮਾਂ$`,
    String.raw`^نماز\s+دا\s+وقت$`,
  ],
  greeting: [
    String.raw`^(?:sat sri akal|satsriakal|sat sri akaal|waheguru ji ka khalsa)$`,
    String.raw`^ਸਤ ਸ੍ਰੀ ਅਕਾਲ$`,
    String.raw`^ست سری اکال$`,
  ],
  get_time: [
    String.raw`^time\s+ki\s+hai$`,
    String.raw`^kine\s+vaje\s+ne$`,
    String.raw`^ਟਾਈਮ\s+ਕੀ\s+ਹੈ$`,
    String.raw`^ਕਿੰਨੇ\s+ਵੱਜੇ\s+ਨੇ$`,
    String.raw`^ٹائم\s+کی\s+اے$`,
  ],
  get_date: [
    String.raw`^ajj\s+di\s+tareekh\s+ki\s+hai$`,
    String.raw`^ਅੱਜ\s+ਦੀ\s+ਤਾਰੀਖ(?:\u0A3C)?\s+ਕੀ\s+ਹੈ$`,
    String.raw`^اج\s+دی\s+تاریخ\s+کی\s+اے$`,
  ],
  call_contact: [
    String.raw`^(?<name>.+?)\s+nu\s+call\s+karo$`,
    String.raw`^(?<name>.+?)\s+ਨੂੰ\s+ਕਾਲ\s+ਕਰੋ$`,
    String.raw`^(?<name>.+?)\s+نوں\s+کال\s+کرو$`,
  ],
  add_contact: [
    String.raw`^contact\s+add\s+karo\s+(?<name>.+?)\s+(?<phone>\+?[\d][\d\s\-]{5,})$`,
    String.raw`^ਸੰਪਰਕ\s+ਜੋੜੋ\s+(?<name>.+?)\s+(?<phone>\+?[\d][\d\s\-]{5,})$`,
    String.raw`^رابطہ\s+شامل\s+کرو\s+(?<name>.+?)\s+(?<phone>\+?[\d][\d\s\-]{5,})$`,
  ],
  whatsapp_message_digest: [
    String.raw`^(?:ajj )?whatsapp (?:te|par) kis kis da message aaya$`,
    String.raw`^ਅੱਜ ਵਟਸਐਪ ਤੇ ਕਿਸ ਕਿਸ ਦਾ ਮੈਸੇਜ ਆਇਆ$`,
  ],
  whatsapp_message_lookup: [
    String.raw`^(?<name>.+?) ne whatsapp (?:te|par) ki keha$`,
    String.raw`^(?<name>.+?) ਨੇ ਵਟਸਐਪ ਤੇ ਕੀ ਕਿਹਾ$`,
  ],
  stop: [
    String.raw`^(?:ruk jao|rukko|bas karo|band karo)$`,
    String.raw`^(?:ਰੁਕ ਜਾਓ|ਬੱਸ ਕਰੋ|ਰੁਕੋ)$`,
    String.raw`^(?:رک جاؤ|بس کرو|رکو)$`,
  ],
  wait: [
    String.raw`^(?:ek minute|ik minute|thoda ruk|zara ruk|wait karo)$`,
    String.raw`^(?:ਇੱਕ ਮਿੰਟ|ਥੋੜਾ ਰੁਕੋ|ਜ਼ਰਾ ਰੁਕੋ)$`,
    String.raw`^(?:ایک منٹ|تھوڑا رکو|ذرا رکو)$`,
  ],
  unknown: [],
};

const HI: LanguagePatternSet = {
  create_task: [
    // Roman Hindi — deliberate pack, not the old accidental Urdu overlap.
    String.raw`^(?:kaam|karya)\s+(?:banao|karo|likho)\s+(?<title>.+)$`,
    String.raw`^naya\s+kaam\s+(?<title>.+)$`,
    String.raw`^काम\s+(?:बनाओ|करो|लिखो)\s+(?<title>.+)$`,
  ],
  create_reminder: [
    String.raw`^(?:mujhe\s+)?yaad\s+(?:dilao|dila do)\s+(?<text>.+)$`,
    String.raw`^reminder\s+(?:lagao|set karo)\s+(?<text>.+)$`,
    String.raw`^(?:मुझे\s+)?याद\s+दिलाओ\s+(?<text>.+)$`,
  ],
  set_alarm: [
    String.raw`^alarm\s+(?:lagao|set karo)\s+(?<timeText>.+)$`,
    String.raw`^अलार्म\s+लगाओ\s+(?<timeText>.+)$`,
    String.raw`^(?<timeText>.+?)\s+बजे\s+अलार्म$`,
  ],
  create_calendar_event: [
    String.raw`^(?:meeting|event)\s+(?:schedule karo|banao)\s+(?<title>.+)$`,
    String.raw`^मीटिंग\s+(?:शेड्यूल करो|बनाओ)\s+(?<title>.+)$`,
  ],
  get_weather: [
    String.raw`^(?<place>.+?)\s+ka\s+mausam$`,
    String.raw`^mausam\s+kaisa\s+hai$`,
    String.raw`^मौसम\s+कैसा\s+है$`,
  ],
  get_fuel_price: [
    String.raw`^(?<fuel>petrol|diesel)\s+ka\s+rate(?:\s+kya hai)?$`,
    String.raw`^(?<fuel>पेट्रोल|डीज़ल)\s+का\s+रेट$`,
  ],
  start_focus: [
    String.raw`^focus\s+(?:shuru karo|karo)(?:\s+(?<minutes>\d+)\s*minute)?$`,
    String.raw`^फोकस\s+शुरू\s+करो(?:\s+(?<minutes>\d+)\s+मिनट)?$`,
  ],
  get_daily_summary: [
    String.raw`^aaj\s+ka\s+(?:summary|khulasa)$`,
    String.raw`^आज\s+का\s+(?:सारांश|खुलासा)$`,
  ],
  get_txs_overview: [
    String.raw`^mera txs day$`,
    String.raw`^txs ka din$`,
    String.raw`^मेरा TXS दिन$`,
    String.raw`^आज\s+का\s+TXS\s+दिन$`,
  ],
  get_prayer_times: [
    String.raw`^namaz\s+ka\s+time(?:\s+(?<place>.+))?$`,
    String.raw`^नमाज़\s+का\s+समय$`,
  ],
  greeting: [
    String.raw`^(?:namaste|namaskar|pranam)$`,
    String.raw`^(?:नमस्ते|नमस्कार|प्रणाम)$`,
  ],
  get_time: [
    String.raw`^samay\s+kya\s+hai$`,
    String.raw`^time\s+kya\s+hai$`,
    String.raw`^समय\s+क्या\s+है$`,
    String.raw`^कितने\s+बजे\s+हैं$`,
  ],
  get_date: [
    String.raw`^aaj\s+ki\s+tarikh\s+kya\s+hai$`,
    String.raw`^आज\s+की\s+तारीख\s+क्या\s+है$`,
  ],
  call_contact: [
    String.raw`^(?<name>.+?)\s+ko\s+call\s+karo$`,
    String.raw`^(?<name>.+?)\s+को\s+कॉल\s+करो$`,
  ],
  add_contact: [
    String.raw`^contact\s+add\s+karo\s+(?<name>.+?)\s+(?<phone>\+?[\d][\d\s\-]{5,})$`,
    String.raw`^संपर्क\s+जोड़ो\s+(?<name>.+?)\s+(?<phone>\+?[\d][\d\s\-]{5,})$`,
  ],
  whatsapp_message_digest: [
    String.raw`^(?:aaj )?whatsapp (?:par|pe) kis kis ka message aaya$`,
    String.raw`^आज व्हाट्सएप पर किस किस का मैसेज आया$`,
  ],
  whatsapp_message_lookup: [
    String.raw`^(?<name>.+?) ne whatsapp (?:par|pe) kya kaha$`,
    String.raw`^(?<name>.+?) ने व्हाट्सएप पर क्या कहा$`,
  ],
  stop: [
    String.raw`^(?:ruk jao|bas karo|band karo)$`,
    String.raw`^(?:रुक जाओ|बस करो|बंद करो)$`,
  ],
  wait: [
    String.raw`^(?:ek minute|thoda ruko|zara ruko|wait karo)$`,
    String.raw`^(?:एक मिनट|थोड़ा रुको|ज़रा रुको|रुको एक मिनट)$`,
  ],
  unknown: [],
};

// Arabic patterns are written in the NORMALISED form produced by
// normalizeScriptText() (Arabic y/k become Urdu ی/ک, teh marbuta becomes
// Heh, alef variants become plain alef). The parser must normalise the
// transcript before matching; the raw Arabic forms (السلام عليكم,
// أنشئ مهمة) then match these patterns.
const AR: LanguagePatternSet = {
  create_task: [
    String.raw`^(?:sawwi|a'mil)\s+muhimma\s+(?<title>.+)$`,
    String.raw`^انشئ\s+مہمہ\s+(?<title>.+)$`,
    String.raw`^اضف\s+مہمہ\s+(?<title>.+)$`,
  ],
  create_reminder: [
    String.raw`^dhakkirni\s+(?<text>.+)$`,
    String.raw`^ذکرنی\s+(?<text>.+)$`,
    String.raw`^اضف\s+تذکیر\s+(?<text>.+)$`,
  ],
  set_alarm: [
    String.raw`^munabbih\s+(?<timeText>.+)$`,
    String.raw`^اضبط\s+المنبہ\s+(?<timeText>.+)$`,
  ],
  create_calendar_event: [
    String.raw`^(?:a'mil|anshi)\s+ijtima\s+(?<title>.+)$`,
    String.raw`^انشئ\s+اجتماع\s+(?<title>.+)$`,
    String.raw`^اضف\s+حدث\s+(?<title>.+)$`,
  ],
  get_weather: [
    String.raw`^kayfa al-taqs$`,
    String.raw`^ma al-taqs fi\s+(?<place>.+)$`,
    String.raw`^کیف\s+الطقس(?:\s+فی\s+(?<place>.+))?$`,
    String.raw`^ما\s+ہو\s+الطقس\s+فی\s+(?<place>.+)$`,
  ],
  get_fuel_price: [
    String.raw`^kam si'r\s+(?<fuel>al-banzin|al-dizil)$`,
    String.raw`^کم\s+سعر\s+(?<fuel>البنزین|الدی\u0632ل)$`,
  ],
  start_focus: [
    String.raw`^ibda' al-tarkiz(?:\s+li\s+(?<minutes>\d+)\s+daqayiq)?$`,
    String.raw`^ابدء\s+الترکیز(?:\s+لمدہ\s+(?<minutes>\d+)\s+دقیقہ)?$`,
  ],
  get_daily_summary: [
    String.raw`^(?:mulakhkhas|talkhis) al-yawm$`,
    String.raw`^ملخص\s+الیوم$`,
  ],
  get_txs_overview: [
    String.raw`^my txs day$`,
    String.raw`^txs day$`,
    String.raw`^يوم TXS$`,
  ],
  get_prayer_times: [
    String.raw`^awqat al-salat(?:\s+fi\s+(?<place>.+))?$`,
    String.raw`^اوقات\s+الصلاہ(?:\s+فی\s+(?<place>.+))?$`,
  ],
  greeting: [
    String.raw`^(?:assalamu alaikum|assalamu alaykum|marhaba|ahlan|salam)$`,
    // Normalised Arabic script (see header): السلام عليكم becomes السلام علیکم.
    String.raw`^(?:السلام علیکم|مرحبا|اہلا|سلام)$`,
  ],
  get_time: [
    String.raw`^kam al-sa'a$`,
    String.raw`^کم\s+الساعہ$`,
    String.raw`^ما\s+ہو\s+الوقت$`,
  ],
  get_date: [
    String.raw`^ma huwa tarikh al-yawm$`,
    String.raw`^ما\s+ہو\s+تاریخ\s+الیوم$`,
  ],
  call_contact: [
    String.raw`^ittasil bi\s+(?<name>.+)$`,
    String.raw`^اتصل\s+ب(?<name>.+)$`,
  ],
  add_contact: [
    String.raw`^a'mil contact\s+(?<name>.+?)\s+(?<phone>\+?[\d][\d\s\-]{5,})$`,
    String.raw`^اضف\s+جہہ\s+اتصال\s+(?<name>.+?)\s+(?<phone>\+?[\d][\d\s\-]{5,})$`,
  ],
  whatsapp_message_digest: [
    String.raw`^من راسلني على واتساب اليوم$`,
    String.raw`^من راسلني على واتساب$`,
  ],
  whatsapp_message_lookup: [
    String.raw`^ماذا قال (?<name>.+?) على واتساب$`,
    String.raw`^ماذا قالت (?<name>.+?) على واتساب$`,
  ],
  stop: [
    String.raw`^(?:tawaqqaf|awqif|kafa)$`,
    String.raw`^(?:توقف|اوقف|کفی)$`,
  ],
  wait: [
    String.raw`^(?:intadhir|intazir|lahza|lahdha|wait)$`,
    // Normalised form (see header): لحظة becomes لحظہ.
    String.raw`^(?:انتظر|لحظہ)$`,
  ],
  unknown: [],
};

const IT: LanguagePatternSet = {
  create_task: [
    String.raw`^crea\s+(?:un\s+)?(?:compito|attivit[àa])\s+(?<title>.+)$`,
    String.raw`^aggiungi\s+(?:un\s+)?(?:compito|attivit[àa])\s+(?<title>.+)$`,
    String.raw`^nuovo\s+compito\s+(?<title>.+)$`,
  ],
  create_reminder: [
    String.raw`^ricordami di\s+(?<text>.+?)(?:\s+alle\s+(?<whenText>.+))?$`,
    String.raw`^ricordamelo\s+(?<text>.+?)(?:\s+alle\s+(?<whenText>.+))?$`,
    String.raw`^crea un promemoria(?:\s+per\s+(?<text>.+))?$`,
    String.raw`^imposta un promemoria(?:\s+per\s+(?<text>.+))?$`,
  ],
  set_alarm: [
    String.raw`^imposta\s+(?:la\s+)?sveglia\s+(?:per\s+le\s+|alle\s+)?(?<timeText>.+)$`,
    String.raw`^sveglia\s+(?:alle\s+)?(?<timeText>.+)$`,
  ],
  create_calendar_event: [
    String.raw`^(?:crea|aggiungi)\s+un\s+(?:evento|appuntamento)\s+(?<title>.+)$`,
    String.raw`^(?:programma|pianifica)\s+(?:una\s+)?riunione\s+(?<title>.+)$`,
  ],
  get_weather: [
    String.raw`^che tempo fa(?:\s+a\s+(?<place>.+))?$`,
    String.raw`^meteo(?:\s+(?:a|di|in)\s+(?<place>.+))?$`,
    String.raw`^com(?:'|e) il tempo(?:\s+a\s+(?<place>.+))?$`,
  ],
  get_fuel_price: [
    String.raw`^(?:quanto costa|prezzo del(?:la)?)\s+(?<fuel>benzina|diesel|gasolio)(?:\s+oggi)?$`,
    String.raw`^prezzo\s+(?:della\s+)?(?<fuel>benzina|diesel|gasolio)$`,
  ],
  start_focus: [
    String.raw`^(?:inizia|avvia)\s+la concentrazione(?:\s+per\s+(?<minutes>\d+)\s+minuti?)?$`,
    String.raw`^concentrazione(?:\s+per\s+(?<minutes>\d+)\s+minuti?)?$`,
    String.raw`^(?<minutes>\d+)\s+minuti\s+di concentrazione$`,
  ],
  get_daily_summary: [
    String.raw`^(?:riepilogo|riassunto)(?:\s+(?:giornaliero|di oggi|della giornata))?$`,
    String.raw`^(?:dammi|mostrami)\s+il riepilogo(?:\s+di oggi)?$`,
  ],
  get_txs_overview: [
    String.raw`^my txs day$`,
    String.raw`^txs day$`,
    String.raw`^(?:il mio )?giorno txs$`,
  ],
  get_prayer_times: [
    String.raw`^orari di preghiera(?:\s+(?:a|di|in)\s+(?<place>.+))?$`,
    String.raw`^orari della preghiera(?:\s+(?:a|di|in)\s+(?<place>.+))?$`,
    String.raw`^quando (?:è|e) la preghiera(?:\s+(?:a|in)\s+(?<place>.+))?$`,
  ],
  greeting: [
    String.raw`^(?:ciao|buongiorno|buonasera|salve)\b`,
  ],
  get_time: [
    String.raw`^che ore sono$`,
    String.raw`^che ora (?:è|e)$`,
    String.raw`^dimmi l'ora$`,
  ],
  get_date: [
    String.raw`^che giorno (?:è|e) oggi$`,
    String.raw`^che data (?:è|e) oggi$`,
  ],
  call_contact: [
    String.raw`^chiama\s+(?<name>.+)$`,
    String.raw`^telefona a\s+(?<name>.+)$`,
  ],
  add_contact: [
    String.raw`^aggiungi (?:il )?contatto\s+(?<name>.+?)\s+(?<phone>\+?[\d][\d\s\-]{5,})$`,
    String.raw`^salva (?:il )?contatto\s+(?<name>.+?)\s+(?<phone>\+?[\d][\d\s\-]{5,})$`,
  ],
  whatsapp_message_digest: [
    String.raw`^chi mi ha scritto su whatsapp oggi$`,
    String.raw`^chi ha scritto su whatsapp oggi$`,
  ],
  whatsapp_message_lookup: [
    String.raw`^cosa ha detto (?<name>.+?) su whatsapp$`,
  ],
  stop: [
    String.raw`^(?:fermati|ferma|basta|annulla)$`,
  ],
  // 'aspetta' moved here from `stop`: pausing is not stopping.
  wait: [
    String.raw`^(?:aspetta|un attimo|un momento|aspetta un attimo|pausa|attendi)$`,
  ],
  unknown: [],
};

export const LANGUAGE_PATTERNS: Record<LanguageId, LanguagePatternSet> = {
  en: EN,
  ur: UR,
  pa: PA,
  hi: HI,
  ar: AR,
  it: IT,
};

/** Which intents have at least one pattern in each language. All six
 *  languages cover all 19 kinds in these tables; `unknown` never has
 *  patterns. Kept as data so a future gap is visible, not assumed. */
export const PATTERN_COVERAGE: Record<LanguageId, PatternIntentKind[]> =
  Object.fromEntries(
    (Object.keys(LANGUAGE_PATTERNS) as LanguageId[]).map((lang) => [
      lang,
      PATTERN_INTENT_KINDS.filter(
        (kind) => kind !== 'unknown' && LANGUAGE_PATTERNS[lang][kind].length > 0,
      ),
    ]),
  ) as Record<LanguageId, PatternIntentKind[]>;

// Stop phrases (Decisions Q7)
// Defaults are user-editable in Settings. Matched by the parser as the
// `stop` intent, not by a separate keyword spotter. Script forms use the
// same script-aware matching as the tables above (no trailing word boundary).
export const STOP_PHRASES: Record<LanguageId, string[]> = {
  en: ['stop', 'no', 'not that'],
  // Stream 3 (§A5): bare "bas" is a stop word in its own right — Ali's
  // list names "Bas" alongside "Stop" / "Ruk jao". (Previously only
  // "bas karo" was listed, so a bare "bas" did nothing.)
  ur: ['bas', 'bas karo', 'ruk jao', 'رکو', 'بس'],
  pa: ['bas', 'ruk jao', 'rukko', 'bas karo', 'ਰੁਕ ਜਾਓ', 'ਬੱਸ ਕਰੋ', 'رک جاؤ', 'بس کرو'],
  hi: ['bas', 'ruk jao', 'bas karo', 'रुक जाओ', 'बस करो'],
  ar: ['توقف', 'اوقف', 'کفی'],
  it: ['fermati', 'basta', 'annulla'],
};

// WAIT phrases (Stream 6 completion round) — the PAUSE intent, NOT stop.
// 'wait' / 'hold on' (EN), 'ek minute' (UR) and 'aspetta' (IT) used to
// sit in STOP_PHRASES; they were moved here so pausing never ends the
// conversation. The parser checks these BEFORE the stop phrases.
export const WAIT_PHRASES: Record<LanguageId, string[]> = {
  en: ['wait', 'hold on', 'wait a minute', 'wait a second', 'just a minute', 'one moment', 'pause', 'hang on'],
  ur: ['ek minute', 'thora ruko', 'thoda ruko', 'zara ruko', 'wait karo', 'ایک منٹ', 'ذرا رکو', 'تھوڑا رکو', 'ٹھہرو'],
  pa: ['ek minute', 'ik minute', 'thoda ruk', 'zara ruk', 'wait karo', 'ਇੱਕ ਮਿੰਟ', 'ਥੋੜਾ ਰੁਕੋ', 'ਜ਼ਰਾ ਰੁਕੋ', 'ایک منٹ', 'تھوڑا رکو', 'ذرا رکو'],
  hi: ['ek minute', 'thoda ruko', 'zara ruko', 'wait karo', 'एक मिनट', 'थोड़ा रुको', 'ज़रा रुको'],
  ar: ['intadhir', 'intazir', 'lahza', 'انتظر', 'لحظہ'],
  it: ['aspetta', 'un attimo', 'un momento', 'aspetta un attimo', 'pausa', 'attendi'],
};

// Latin vocabulary for input-language detection
// DISTINCTIVE words only: shared words (kaam, ruk jao, time) are NOT
// listed here — they cannot tell UR from HI/PA, so detection falls back
// to the STT locale / primary language for them (see detect.ts).
export const LATIN_VOCABULARY: Record<LanguageId, string[]> = {
  en: ['create', 'remind', 'weather', 'what', 'hello', 'schedule', 'prayer', 'focus', 'summary', 'alarm', 'call', 'cancel', 'stop'],
  ur: ['mujhe', 'yaad', 'dilao', 'baje', 'mosam', 'mausam', 'tareekh', 'namaz', 'azan', 'lagao', 'khulasa'],
  pa: ['kamm', 'nava', 'mainu', 'ajj', 'kine', 'vaje', 'sat', 'akal', 'kiddan', 'kivein'],
  hi: ['namaste', 'namaskar', 'samay', 'tarikh', 'karya', 'pranam'],
  ar: ['assalamu', 'marhaba', 'ahlan', 'dhakkirni', 'munabbih', 'tawaqqaf', 'kayfa'],
  it: ['ciao', 'buongiorno', 'buonasera', 'salve', 'crea', 'chiama', 'ricordami', 'che', 'sono', 'sveglia', 'meteo', 'benzina'],
};

// Matching helpers (for the parser stream)

export interface PatternMatch {
  kind: PatternIntentKind;
  /** Named-group slots (may be empty for keyword-only patterns). */
  groups: Record<string, string | undefined>;
  /** Index of the pattern within the kind's list that matched. */
  patternIndex: number;
}

/** Compile one kind's patterns for a language (`i` flag; Latin
 *  case-insensitive, scripts unaffected). */
export function compilePatterns(
  language: LanguageId,
  kind: PatternIntentKind,
): RegExp[] {
  // Patterns are normalised with normalizeScriptText() at compile time,
  // so authors write natural spelling (بناؤ, آج, أنشئ…) and the pattern
  // still matches a normalised transcript. Without this, a pattern
  // containing ؤ or آ could never match (the transcript's ؤ becomes و,
  // its آ becomes ا) — the same class of bug as the probe's \b bug.
  return LANGUAGE_PATTERNS[language][kind].map(
    (source) => new RegExp(normalizeScriptText(source), 'i'),
  );
}

/** Test `text` against one kind's patterns (in order). Returns the first
 *  match with its named groups, or null. The caller normalises the text
 *  first (lowercase + `normalizeScriptText`) — see INTEGRATION NOTE. */
export function matchPatterns(
  text: string,
  language: LanguageId,
  kind: PatternIntentKind,
): PatternMatch | null {
  const patterns = compilePatterns(language, kind);
  for (let i = 0; i < patterns.length; i += 1) {
    const m = patterns[i].exec(text);
    if (m) {
      return { kind, groups: { ...(m.groups ?? {}) }, patternIndex: i };
    }
  }
  return null;
}

/** Test `text` against EVERY intent of one language, in intent order.
 *  Greeting is tried last: a greeting must not swallow a command that
 *  starts with "hi". Returns the first match, or null. */
export function matchIntent(
  text: string,
  language: LanguageId,
): PatternMatch | null {
  const order: PatternIntentKind[] = [
    'create_task', 'create_reminder', 'set_alarm', 'create_calendar_event',
    'get_weather', 'get_fuel_price', 'start_focus', 'get_daily_summary', 'get_txs_overview',
    'get_prayer_times', 'get_time', 'get_date', 'call_contact',
    'add_contact', 'whatsapp_message_digest', 'whatsapp_message_lookup', 'wait', 'stop', 'greeting',
  ];
  for (const kind of order) {
    const hit = matchPatterns(text, language, kind);
    if (hit) return hit;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Hey Ali live navigation phrases (Master Upgrade, Phase 5 — Worker  */
/* D). EN + Roman Urdu (+ Urdu script), kept OUTSIDE the 19-kind      */
/* PatternIntentKind tables above on purpose: those tables assert     */
/* full six-language coverage per kind, and navigation is an EN/UR    */
/* feature in this round (other languages fall back to the EN ack in  */
/* replies.ts, never to an empty reply). The parser calls             */
/* `matchNavigationCommand()` BEFORE the §AG tool matchers, so        */
/* "how far is my destination" wins over the generic "how far is"    */
/* tool_route_distance pattern, while "how far is Lahore" still      */
/* routes there. Every match is anchored: a bare "where am i" is a   */
/* navigation question, but "where am i exactly" stays with the      */
/* existing tool_coordinates action.                                  */
/* ------------------------------------------------------------------ */

export type NavigationIntentKind =
  | 'nav_where_am_i'
  | 'nav_track_start'
  | 'nav_track_stop'
  | 'nav_set_destination'
  | 'nav_how_far'
  | 'nav_eta'
  | 'nav_speed';

export interface NavigationPhraseSet {
  /** Regex sources (no slashes/flags); `destination` is the named group. */
  trackStart: string[];
  trackStop: string[];
  whereAmI: string[];
  setDestination: string[];
  howFar: string[];
  eta: string[];
  speed: string[];
}

/** Navigation phrases, EN + Roman Urdu (+ Urdu script forms). */
export const NAVIGATION_PHRASES: Record<'en' | 'ur', NavigationPhraseSet> = {
  en: {
    trackStart: [
      String.raw`^track my location$`,
      String.raw`^start tracking my location$`,
      String.raw`^start location tracking$`,
      String.raw`^track my location please$`,
    ],
    trackStop: [
      String.raw`^stop tracking my location$`,
      String.raw`^stop location tracking$`,
      String.raw`^stop tracking$`,
    ],
    whereAmI: [
      String.raw`^where am i(?: right now)?$`,
      String.raw`^where am i now$`,
      String.raw`^what is my location$`,
    ],
    setDestination: [
      String.raw`^(?:take me to|navigate to|go to|drive to|navigate me to)\s+(?<destination>.+)$`,
      String.raw`^my destination is\s+(?<destination>.+)$`,
      String.raw`^set my destination to\s+(?<destination>.+)$`,
      String.raw`^destination\s+(?<destination>.+)$`,
    ],
    howFar: [
      String.raw`^how far is my destination$`,
      String.raw`^how far is the destination$`,
      String.raw`^how far is my destination now$`,
      String.raw`^how far to my destination$`,
    ],
    eta: [
      String.raw`^how long until i arrive$`,
      String.raw`^how long till i arrive$`,
      String.raw`^how long until i reach my destination$`,
      String.raw`^when will i arrive$`,
      String.raw`^when do i arrive$`,
      String.raw`^what is my eta$`,
    ],
    speed: [
      String.raw`^what is my current speed$`,
      String.raw`^what is my speed right now$`,
      String.raw`^how fast am i going right now$`,
    ],
  },
  ur: {
    trackStart: [
      String.raw`^meri location track karo$`,
      String.raw`^location track karo$`,
      String.raw`^meri location tracking shuru karo$`,
      String.raw`^location tracking shuru karo$`,
      String.raw`^meri location track karna shuru karo$`,
      // FIXUP D4 (26 Nov 2026): Urdu-script forms for track start.
      String.raw`^میری لوکیشن ٹریک کرو$`,
      String.raw`^لوکیشن ٹریک کرو$`,
      String.raw`^میری لوکیشن ٹریکنگ شروع کرو$`,
    ],
    trackStop: [
      String.raw`^location tracking band karo$`,
      String.raw`^meri location tracking band karo$`,
      String.raw`^tracking band karo$`,
      String.raw`^location track karna band karo$`,
      // FIXUP D4 (26 Nov 2026): Urdu-script forms for track stop.
      String.raw`^لوکیشن ٹریکنگ بند کرو$`,
      String.raw`^میری لوکیشن ٹریکنگ بند کرو$`,
      String.raw`^ٹریکنگ بند کرو$`,
    ],
    whereAmI: [
      String.raw`^main kahan (?:hoon|hun|hu)$`,
      String.raw`^mein kahan hoon$`,
      String.raw`^main kahan hoon abhi$`,
      String.raw`^میں کہاں ہوں$`,
      String.raw`^میں کہاں ہوں ابھی$`,
    ],
    setDestination: [
      String.raw`^meri manzil\s+(?<destination>.+?)\s+hai$`,
      String.raw`^meri manzil hai\s+(?<destination>.+)$`,
      String.raw`^manzil\s+(?<destination>.+?)\s+hai$`,
      String.raw`^mujhe\s+(?<destination>.+?)\s+(?:le chalo|le jao)$`,
      String.raw`^میری منزل\s+(?<destination>.+?)\s+ہے$`,
    ],
    howFar: [
      String.raw`^meri manzil kitni door hai$`,
      String.raw`^meri manzil kitni door$`,
      String.raw`^manzil kitni door hai$`,
      String.raw`^destination kitni door hai$`,
      String.raw`^میری منزل کتنی دور ہے$`,
    ],
    eta: [
      String.raw`^main kab pahonchunga$`,
      String.raw`^main kab pahonchun ga$`,
      String.raw`^main kab pahunchoonga$`,
      String.raw`^kab pahonchunga$`,
      String.raw`^main kab pahonchungi$`,
      String.raw`^میں کب پہنچوں گا$`,
    ],
    speed: [
      String.raw`^meri speed kya hai$`,
      String.raw`^meri current speed kya hai$`,
      String.raw`^current speed kya hai$`,
      String.raw`^meri speed kitni hai abhi$`,
      // FIXUP D4 (26 Nov 2026): Urdu-script forms for current speed.
      String.raw`^میری سپیڈ کیا ہے$`,
      String.raw`^میری کرنٹ سپیڈ کیا ہے$`,
      String.raw`^میری سپیڈ کتنی ہے$`,
    ],
  },
};

export interface NavigationMatch {
  kind: NavigationIntentKind;
  destination?: string;
}

const NAVIGATION_ORDER: Array<{ kind: NavigationIntentKind; key: keyof NavigationPhraseSet }> = [
  // Question kinds first: "meri manzil kitni door hai" (how far) and
  // "destination kitni door hai" must win over the set-destination
  // patterns ("meri manzil X hai" / "destination X"), which would
  // otherwise swallow "kitni door" as a place name.
  { kind: 'nav_how_far', key: 'howFar' },
  { kind: 'nav_eta', key: 'eta' },
  { kind: 'nav_set_destination', key: 'setDestination' },
  { kind: 'nav_track_start', key: 'trackStart' },
  { kind: 'nav_track_stop', key: 'trackStop' },
  { kind: 'nav_where_am_i', key: 'whereAmI' },
  { kind: 'nav_speed', key: 'speed' },
];

/**
 * Match a normalised (lowercased, script-normalised) transcript
 * against the navigation phrases. Destination is captured from the
 * named group and trimmed; a match with an empty destination is not
 * a match (never a guessed place). Returns null when nothing matches.
 */
export function matchNavigationCommand(text: string): NavigationMatch | null {
  for (const { kind, key } of NAVIGATION_ORDER) {
    for (const lang of ['en', 'ur'] as const) {
      for (const source of NAVIGATION_PHRASES[lang][key]) {
        let re: RegExp;
        try { re = new RegExp(normalizeScriptText(source), 'i'); } catch { continue; }
        const m = re.exec(text);
        if (!m) continue;
        const destination = (m.groups?.destination ?? '').trim();
        if (kind === 'nav_set_destination' && !destination) continue;
        return destination ? { kind, destination } : { kind };
      }
    }
  }
  return null;
}

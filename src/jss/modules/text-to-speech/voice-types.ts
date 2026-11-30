// @ts-nocheck
/**
 * Varied TTS voice layer (round §AM, 22 Nov 2026 — CORRECTION).
 *
 * Ali's correction (22 Nov 2026 ~05:12 PKT) SUPERSEDES the earlier
 * "10 male voices, zero female" rule: the picker holds 10 VARIED
 * voices — adult men, a boy/child, a small child, an old man, AND
 * female voices (a woman, a girl child, an old woman) — and the
 * DEFAULT voice is an adult man, age 20–30. ADD-ONLY: nothing is
 * removed — the male-only helpers below are kept (other streams,
 * VoicePicker, and the §AM male-voices tests still import them), and
 * this module adds the general type classifier + 10-slot model next
 * to them. `male-voices.ts` is now a thin re-export of this file.
 *
 * HONEST LIMITS — the Web Speech API exposes NO gender or age field
 * on `SpeechSynthesisVoice`, so classification here is name-based
 * only, and a voice's exact age can NEVER be known from its name:
 *
 *   - gender comes from explicit "Male"/"Female" markers or a first
 *     name from the known-male / known-female lists (Microsoft
 *     natural voices, macOS voices, Chrome/Google voices);
 *   - age comes ONLY from explicit name words ("child", "kid",
 *     "junior", "boy", "girl", "old", "senior", "elder", "grandma",
 *     "grandpa", …). A name with no age/gender signal is `unknown`
 *     — never guessed.
 *   - DEFAULT = slot 1 (adult man 20–30) is a PROXY, not a verified
 *     age: the best available proxy is a male voice with NO child or
 *     old hints — a plain adult male voice. Documented here and in
 *     `selectVariedVoice`; the UI note says so too.
 *
 *   - A slot whose type has no real voice on the device stays EMPTY
 *     — never faked, never listed. Child and elderly voices
 *     essentially do not exist in device TTS (vendors ship adult
 *     voices; no free bundled child/elderly models exist and none
 *     may be invented), so on a typical Android phone only slots 1–3
 *     (adult men) and 7/10 (women) usually fill. `unknown`-type
 *     voices are still real voices: they appear under "Other", never
 *     hidden, but they never fill a typed slot.
 *
 * Free/device-only, as before: no paid TTS API, no subscription, no
 * key, no bundled voice model. Every voice listed is one the device
 * actually reports via `speechSynthesis.getVoices()` (web and the
 * Android APK alike — the APK has no native Android TTS; its WebView
 * speaks through the same `speechSynthesis` path, see
 * browser-provider.ts). Language rule, as before: a voice is only
 * ever chosen for its own language (exact locale, then language
 * prefix) — never a wrong-language voice, which would mispronounce
 * every word. Urdu voices are usually 0 on a typical Android phone,
 * so Urdu replies fall back to the browser default with an honest
 * note.
 */
import type { VoiceLike } from './voices';

export type { VoiceLike };

export type VoiceGender = 'male' | 'female' | 'unknown';

/** Target number of male voices in the picker (Ali's order, §AM). */
export const MALE_VOICE_TARGET_COUNT = 10;

/** Sample line spoken by the Preview button for each voice. */
export const PREVIEW_SAMPLE_TEXT =
  'Hello, I am Ali, your voice assistant. How can I help you today?';

/**
 * Given names shipped by the platform vendors for male voices.
 * Sources: Microsoft natural/desktop voices (David, Guy, Ryan,
 * Christopher, Brian, Davis, Tony, Brandon, …), macOS voices (Alex,
 * Fred, Daniel, Jorge, Thomas, Ralph), and common male given names
 * (including Urdu/Punjabi names, since this assistant speaks Urdu).
 */
export const MALE_FIRST_NAMES: ReadonlySet<string> = new Set([
  'aaron', 'abdullah', 'abdul', 'adam', 'adeel', 'adrian', 'ahmed', 'aiden',
  'alan', 'albert', 'alex', 'alexander', 'alfred', 'ali', 'aman', 'amir',
  'andrew', 'anthony', 'arslan', 'arthur', 'asif', 'austin', 'ben',
  'benjamin', 'bilal', 'brandon', 'brian', 'bruce', 'carl', 'carlos',
  'charles', 'chris', 'christian', 'christopher', 'connor', 'cooper',
  'daniel', 'danish', 'dave', 'david', 'davis', 'dennis', 'derek', 'donald',
  'douglas', 'duncan', 'edward', 'eli', 'elias', 'eric', 'ethan', 'eugene',
  'fahad', 'faisal', 'farhan', 'felix', 'fred', 'gabriel', 'george', 'guy',
  'hammad', 'hamza', 'harry', 'hassan', 'henry', 'hugo', 'ian', 'ibrahim',
  'imran', 'isaac', 'jack', 'jacob', 'james', 'jason', 'javed', 'jerry',
  'jim', 'jimmy', 'joe', 'john', 'jonathan', 'jorge', 'joseph', 'joshua',
  'juan', 'julian', 'justin', 'kamran', 'karl', 'keith', 'ken', 'kevin',
  'khalid', 'kyle', 'liam', 'louis', 'luca', 'lucas', 'luke', 'marc',
  'marco', 'marcus', 'mark', 'martin', 'matthew', 'max', 'michael', 'miguel',
  'mike', 'mohammed', 'muhammad', 'mustafa', 'nasir', 'nathan', 'naveed',
  'nicholas', 'nick', 'noah', 'noman', 'oliver', 'omar', 'oscar', 'owen',
  'patrick', 'paul', 'peter', 'philip', 'ralph', 'rashid', 'ray', 'rehman',
  'richard', 'robert', 'roger', 'ryan', 'salman', 'sam', 'samuel', 'scott',
  'sean', 'sergio', 'shahid', 'shaun', 'shoaib', 'simon', 'sohail', 'stefan',
  'stephen', 'steve', 'talha', 'tariq', 'thomas', 'tim', 'timothy', 'tom',
  'tony', 'travis', 'umair', 'usman', 'victor', 'vincent', 'waqas',
  'william', 'yusuf', 'zeeshan',
]);

/**
 * Given names shipped by the platform vendors for female voices.
 * Sources: Microsoft natural/desktop voices (Zira, Aria, Jenny, Sonia,
 * Sara, Natasha, Libby, Michelle, Ana, …), macOS voices (Samantha,
 * Victoria, Karen, Moira, Tessa, Veena, Fiona, …), Chrome/Google
 * female voices, and common female given names.
 */
export const FEMALE_FIRST_NAMES: ReadonlySet<string> = new Set([
  'alice', 'alicia', 'alison', 'alma', 'amanda', 'amber', 'amelia', 'amina',
  'amy', 'ana', 'andrea', 'angela', 'anita', 'anna', 'aria', 'ariana',
  'ashley', 'asma', 'ava', 'ayesha', 'barbara', 'betty', 'brenda', 'bushra',
  'camille', 'carmen', 'carol', 'catherine', 'charlotte', 'chloe', 'clara',
  'cora', 'crystal', 'daisy', 'deborah', 'denise', 'diana', 'donna',
  'dorothy', 'elena', 'elisa', 'elizabeth', 'ella', 'eloise', 'emily',
  'emma', 'erin', 'eva', 'farah', 'fatima', 'fiona', 'flora', 'gabriela',
  'grace', 'hannah', 'harriet', 'hazel', 'heather', 'helen', 'hina',
  'irene', 'isabel', 'jacqueline', 'jane', 'janet', 'jasmine', 'jeanette',
  'jenny', 'jessica', 'joan', 'joanna', 'josephine', 'judy', 'julia',
  'karen', 'kate', 'katherine', 'kathleen', 'kim', 'kimberly', 'kulsoom',
  'laila', 'laura', 'lauren', 'leah', 'libby', 'linda', 'lisa', 'lucy',
  'lydia', 'mahnoor', 'maisie', 'margaret', 'maria', 'marie', 'marilyn',
  'martha', 'mary', 'maryam', 'megan', 'melissa', 'michelle', 'moira',
  'monica', 'nadia', 'nancy', 'natalie', 'natasha', 'nicole', 'nina',
  'nora', 'olivia', 'pamela', 'parveen', 'patricia', 'paula', 'rachel',
  'rebecca', 'rosa', 'ruth', 'samantha', 'sandra', 'sara', 'sarah', 'serena',
  'sharon', 'shirley', 'sofia', 'sonia', 'sophia', 'susan', 'sylvia',
  'teresa', 'tessa', 'tina', 'valentina', 'vanessa', 'veena', 'vera',
  'veronica', 'victoria', 'vivian', 'wendy', 'yasmin', 'yolanda', 'zainab',
  'zira', 'zoe',
]);

/** Voice names whose gender is known even though no first name is in them. */
const KNOWN_VOICE_NAMES: Readonly<Record<string, VoiceGender>> = {
  // Chrome's default US English voice is male.
  'google us english': 'male',
};

/** Name tokens that carry no gender information and are skipped. */
const NAME_STOPWORDS: ReadonlySet<string> = new Set([
  'microsoft', 'google', 'apple', 'samsung', 'amazon', 'ivona',
  'desktop', 'mobile', 'online', 'natural', 'neural', 'standard', 'premium',
  'voice', 'language', 'english', 'urdu', 'hindi', 'arabic', 'punjabi',
  'french', 'german', 'italian', 'spanish', 'portuguese', 'turkish',
  'united', 'states', 'kingdom', 'india', 'pakistan', 'australia', 'canada',
]);

/**
 * Classify one reported voice as male, female, or unknown — from its
 * name only, because the Web Speech API reports no gender. Explicit
 * "female"/"male" markers win (note: "female" contains "male", so the
 * female check must come first). A known full name wins next. Then
 * the first remaining given-name token is looked up in the male /
 * female lists. Anything without a decisive token is 'unknown'.
 */
export function classifyVoiceGender(voice: VoiceLike): VoiceGender {
  const raw = typeof voice?.name === 'string' ? voice.name.trim().toLowerCase() : '';
  if (raw.length === 0) return 'unknown';
  if (/\bfemale\b/.test(raw)) return 'female';
  if (/\bmale\b/.test(raw)) return 'male';
  // Plain "woman"/"man" words also carry gender (word-boundary regexes:
  // "woman" does NOT match \bman\b, and "human"/"german" do not match
  // either — they are single tokens, not the word "man"). Added with
  // the §AM variety correction; previously such names were 'unknown'.
  if (/\bwoman\b/.test(raw)) return 'female';
  if (/\bman\b/.test(raw)) return 'male';
  const known = KNOWN_VOICE_NAMES[raw];
  if (known) return known;
  const tokens = raw.split(/[^a-z]+/).filter((t) => t.length > 0 && !NAME_STOPWORDS.has(t));
  for (const token of tokens) {
    if (MALE_FIRST_NAMES.has(token)) return 'male';
    if (FEMALE_FIRST_NAMES.has(token)) return 'female';
  }
  return 'unknown';
}

/**
 * Only the male voices from a reported list, de-duplicated by
 * name+lang and sorted by language then name. Female and unknown
 * voices are dropped — never listed, never relabelled.
 */
export function filterMaleVoices(voices: VoiceLike[]): VoiceLike[] {
  const list = Array.isArray(voices) ? voices : [];
  const seen = new Set<string>();
  const males: VoiceLike[] = [];
  for (const voice of list) {
    if (!voice || typeof voice.name !== 'string' || typeof voice.lang !== 'string') continue;
    if (classifyVoiceGender(voice) !== 'male') continue;
    const key = `${voice.name}|||${voice.lang}`;
    if (seen.has(key)) continue;
    seen.add(key);
    males.push(voice);
  }
  return males.sort(
    (a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name),
  );
}

/**
 * Pick the male voice to actually speak a reply (§AM end-to-end rule).
 * The user's saved voice wins when it still exists AND is male. Otherwise
 * the best male voice for the reply language (exact locale, then language
 * prefix). Returns null when no male voice matches the language — the
 * caller then uses the browser default and must say so honestly.
 * Deliberately NEVER falls back to a male voice of a different language
 * (it would mispronounce every word) or to a female/unknown voice.
 */
export function selectMaleVoice(
  voices: VoiceLike[],
  lang: string,
  preferredName: string | null,
): VoiceLike | null {
  const males = filterMaleVoices(voices);
  if (preferredName) {
    const named = males.find((v) => v.name === preferredName);
    if (named) return named;
    // Saved voice is gone, or is not a male voice on this device —
    // fall through to the language match, never to the saved name.
  }
  const wanted = (lang ?? '').toLowerCase();
  const exact = males.find((v) => v.lang.toLowerCase() === wanted);
  if (exact) return exact;
  const prefix = wanted.split('-')[0];
  if (prefix) {
    const byPrefix = males.find((v) => v.lang.toLowerCase().startsWith(prefix));
    if (byPrefix) return byPrefix;
  }
  return null;
}

/** Honest sentence describing which male voice will speak (or none). */
export function describeMaleVoiceChoice(
  voices: VoiceLike[],
  lang: string,
  preferredName: string | null,
): string {
  const males = filterMaleVoices(voices);
  const chosen = selectMaleVoice(voices, lang, preferredName);
  if (chosen) {
    if (preferredName && chosen.name === preferredName) {
      return `Using your chosen male voice “${chosen.name}” (${chosen.lang}).`;
    }
    if (chosen.lang.toLowerCase() === (lang ?? '').toLowerCase()) {
      return `Using male voice “${chosen.name}” (${chosen.lang}) — an exact match for ${lang}.`;
    }
    return `No exact ${lang} male voice is installed; using male voice “${chosen.name}” (${chosen.lang}) as the closest match.`;
  }
  if (males.length === 0) {
    return 'No male voice is installed on this device — the browser default voice will speak. Only voices your device actually reports are listed; none is invented.';
  }
  return `No male voice matches ${lang} on this device — the browser default voice will speak. ${males.length} male voice(s) for other languages are installed.`;
}

/**
 * Honest availability note for the picker: the real male count against
 * the target of 10, and why it can be lower. Never claims 10 voices
 * when fewer exist.
 */
export function describeMaleVoiceAvailability(voices: VoiceLike[]): string {
  const total = Array.isArray(voices) ? voices.length : 0;
  const males = filterMaleVoices(voices);
  if (total === 0) {
    return 'No voices reported on this device yet — voices appear once the device loads them. No voice is listed until the device reports it.';
  }
  if (males.length === 0) {
    return `Your device reports ${total} voice(s), but none of them can be identified as male from its name, so none is listed here. The browser default voice will speak until a male system voice is installed (for example a male Google Text-to-Speech voice in Android settings). Nothing here is invented.`;
  }
  if (males.length < MALE_VOICE_TARGET_COUNT) {
    return `${males.length} of ${MALE_VOICE_TARGET_COUNT} male voices available on this device. Voices come only from your device's installed text-to-speech voices — install more male system voices to see more here. No voice is invented to reach ${MALE_VOICE_TARGET_COUNT}.`;
  }
  return `${males.length} male voices available on this device.`;
}

/* ------------------------------------------------------------------ */
/* §AM VARIETY CORRECTION (22 Nov 2026 ~05:12 PKT) — 10 varied       */
/* voices, default adult man 20–30. Name-based only; nothing is      */
/* ever guessed, faked, or invented.                                  */
/* ------------------------------------------------------------------ */

/**
 * Best-effort voice type from name + lang only. `unknown` means the
 * name carries no usable gender/age signal — never a guess.
 */
export type VoiceType =
  | 'adult-man'
  | 'boy'
  | 'small-child'
  | 'old-man'
  | 'woman'
  | 'girl-child'
  | 'old-woman'
  | 'unknown';

/** Name tokens that mark a child voice (no gender implied). */
const CHILD_TOKENS: ReadonlySet<string> = new Set([
  'child', 'kid', 'kids', 'junior', 'toddler', 'baby', 'little',
]);

/** Name tokens that mark an elderly voice (gender resolved separately). */
const OLD_TOKENS: ReadonlySet<string> = new Set([
  'old', 'senior', 'elder', 'elderly',
]);

/** Name tokens that mark a grandmother / grandfather outright. */
const GRANDMOTHER_TOKENS: ReadonlySet<string> = new Set([
  'grandma', 'grandmother', 'granny',
]);
const GRANDFATHER_TOKENS: ReadonlySet<string> = new Set([
  'grandpa', 'grandfather', 'grandad',
]);

/**
 * Classify one reported voice into a type — from its name only.
 * Order matters: grandparent words decide gender + age at once;
 * "girl"/"boy" decide the child type; other child words (child, kid,
 * junior, …) give `small-child` with no gender claim; old words give
 * old-man / old-woman only when the name also carries a gender
 * signal (otherwise `unknown` — an "Old Voice" with no gender word
 * is never guessed male or female); anything else falls back to the
 * gender classifier (male → `adult-man`, female → `woman`).
 * "junior" is treated as a child hint (best effort — a "Robert
 * Junior" would also land here; the name alone cannot tell).
 */
export function classifyVoiceType(voice: VoiceLike): VoiceType {
  const raw = typeof voice?.name === 'string' ? voice.name.trim().toLowerCase() : '';
  if (raw.length === 0) return 'unknown';
  const tokens = new Set(raw.split(/[^a-z]+/).filter((t) => t.length > 0));
  for (const t of tokens) {
    if (GRANDMOTHER_TOKENS.has(t)) return 'old-woman';
    if (GRANDFATHER_TOKENS.has(t)) return 'old-man';
  }
  if (tokens.has('girl')) return 'girl-child';
  if (tokens.has('boy')) return 'boy';
  for (const t of tokens) {
    if (CHILD_TOKENS.has(t)) return 'small-child';
  }
  let isOld = false;
  for (const t of tokens) {
    if (OLD_TOKENS.has(t)) { isOld = true; break; }
  }
  if (isOld) {
    const gender = classifyVoiceGender(voice);
    if (gender === 'male') return 'old-man';
    if (gender === 'female') return 'old-woman';
    return 'unknown';
  }
  const gender = classifyVoiceGender(voice);
  if (gender === 'male') return 'adult-man';
  if (gender === 'female') return 'woman';
  return 'unknown';
}

/** One-line picker label per voice type (clean, no filler). */
export const VOICE_TYPE_LABELS: Readonly<Record<VoiceType, string>> = {
  'adult-man': 'Adult man',
  boy: 'Boy',
  'small-child': 'Small child',
  'old-man': 'Old man',
  woman: 'Woman',
  'girl-child': 'Girl child',
  'old-woman': 'Old woman',
  unknown: 'Other',
};

/** Target number of varied voices in the picker (Ali's order, §AM correction). */
export const VOICE_SLOT_TARGET_COUNT = 10;

export interface VoiceSlotDef {
  /** Slot number, 1–10, in picker order. */
  slot: number;
  type: VoiceType;
  /** One-line label shown in the picker row (S5 wiring). */
  label: string;
}

/**
 * The 10 slots, in picker order. Slot 1 is THE DEFAULT (adult man
 * 20–30 — see the proxy note on `selectVariedVoice`).
 */
export const VOICE_SLOT_DEFS: readonly VoiceSlotDef[] = [
  { slot: 1, type: 'adult-man', label: 'Adult man (20–30) — default' },
  { slot: 2, type: 'adult-man', label: 'Adult man 2' },
  { slot: 3, type: 'adult-man', label: 'Adult man 3' },
  { slot: 4, type: 'boy', label: 'Boy / child' },
  { slot: 5, type: 'small-child', label: 'Small child' },
  { slot: 6, type: 'old-man', label: 'Old man' },
  { slot: 7, type: 'woman', label: 'Woman' },
  { slot: 8, type: 'girl-child', label: 'Girl child' },
  { slot: 9, type: 'old-woman', label: 'Old woman' },
  { slot: 10, type: 'woman', label: 'Woman 2' },
];

export interface VoiceSlot extends VoiceSlotDef {
  /** The real device voice filling this slot, or null (empty — absent from the picker, never faked). */
  voice: VoiceLike | null;
}

export interface VoicePickerModel {
  /** The 10 slots in picker order; `voice` is null for empty slots. */
  slots: VoiceSlot[];
  /** Real voices whose type is `unknown`, in lang/name order. Shown under "Other" — never hidden, never filling a typed slot. */
  other: VoiceLike[];
  /** How many of the 10 slots are filled. */
  filledCount: number;
}

/** De-duplicated (name+lang), sorted (lang, then name) copy of a voice list. */
function dedupeAndSort(voices: VoiceLike[]): VoiceLike[] {
  const list = Array.isArray(voices) ? voices : [];
  const seen = new Set<string>();
  const out: VoiceLike[] = [];
  for (const voice of list) {
    if (!voice || typeof voice.name !== 'string' || typeof voice.lang !== 'string') continue;
    const key = `${voice.name}|||${voice.lang}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(voice);
  }
  return out.sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
}

/**
 * Voices matching a reply language: exact-locale matches first; if
 * there are none, language-prefix matches; if there are none of
 * those either, []. Never a wrong-language voice.
 */
function voicesForLanguage(voices: VoiceLike[], lang: string): VoiceLike[] {
  const wanted = (lang ?? '').toLowerCase();
  if (!wanted) return [...voices];
  const exact = voices.filter((v) => v.lang.toLowerCase() === wanted);
  if (exact.length > 0) return exact;
  const prefix = wanted.split('-')[0];
  if (!prefix) return [];
  return voices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
}

/** Only the voices of one type, de-duplicated and sorted. */
export function filterVoicesByType(voices: VoiceLike[], type: VoiceType): VoiceLike[] {
  return dedupeAndSort(voices).filter((v) => classifyVoiceType(v) === type);
}

/**
 * Build the 10-slot picker model from the voices the device reports.
 * When `lang` is given, slots are filled from voices for that
 * language only (exact locale, then prefix); without it, from all
 * reported voices. Each slot takes the first still-unused voice of
 * its type, so slots 1–3 consume three distinct adult-man voices
 * and slots 7/10 two distinct woman voices. A slot with no matching
 * voice stays EMPTY (`voice: null`) — absent from the picker, never
 * faked. `unknown` voices land in `other`, never in a typed slot.
 */
export function buildVoicePickerModel(voices: VoiceLike[], lang?: string): VoicePickerModel {
  const pool = lang ? voicesForLanguage(dedupeAndSort(voices), lang) : dedupeAndSort(voices);
  const used = new Set<string>();
  const keyOf = (v: VoiceLike) => `${v.name}|||${v.lang}`;
  const slots: VoiceSlot[] = VOICE_SLOT_DEFS.map((def) => {
    const voice = pool.find((v) => !used.has(keyOf(v)) && classifyVoiceType(v) === def.type) ?? null;
    if (voice) used.add(keyOf(voice));
    return { ...def, voice };
  });
  const other = pool.filter(
    (v) => !used.has(keyOf(v)) && classifyVoiceType(v) === 'unknown',
  );
  return { slots, other, filledCount: slots.filter((s) => s.voice !== null).length };
}

/** The 10 slots only (same as `buildVoicePickerModel(...).slots`). */
export function buildVoiceSlots(voices: VoiceLike[], lang?: string): VoiceSlot[] {
  return buildVoicePickerModel(voices, lang).slots;
}

/**
 * Pick the voice to actually speak a reply (§AM variety rule).
 *
 *   1. The user's SAVED voice wins when it still exists on the
 *      device — any type now (the user may have picked a woman or a
 *      child voice). This is the widened S2 rule.
 *   2. Otherwise the DEFAULT: slot 1 — an adult man for the reply
 *      language (exact locale, then language prefix).
 *   3. Otherwise null — the browser default speaks, and the caller
 *      must say so honestly (see `describeVariedVoiceChoice`).
 *
 * HONEST LIMIT — DEFAULT AGE PROXY: a voice's exact age (20–30)
 * cannot be known from its name, and no device TTS voice ships an
 * age. The proxy implemented here is a male voice with NO child or
 * old hints — i.e. type `adult-man` — which is a plain adult male
 * voice. It is the best available approximation, not a verified
 * 20–30-year-old voice, and it is documented as such wherever the
 * default is described. The default NEVER falls back to a woman,
 * child, elderly, or unknown voice, and never to a wrong-language
 * male voice.
 */
export function selectVariedVoice(
  voices: VoiceLike[],
  lang: string,
  preferredName: string | null,
): VoiceLike | null {
  const list = Array.isArray(voices) ? voices : [];
  if (preferredName) {
    const named = list.find((v) => v && v.name === preferredName);
    if (named) return named;
    // Saved voice is gone from this device — fall through to the default.
  }
  const adultMen = filterVoicesByType(voicesForLanguage(list, lang), 'adult-man');
  return adultMen[0] ?? null;
}

/** Alias: the default-voice selector (slot 1) under its plain name. */
export const selectDefaultVoice = selectVariedVoice;

/** Honest sentence describing which voice will speak (or none). */
export function describeVariedVoiceChoice(
  voices: VoiceLike[],
  lang: string,
  preferredName: string | null,
): string {
  const chosen = selectVariedVoice(voices, lang, preferredName);
  if (chosen) {
    if (preferredName && chosen.name === preferredName) {
      return `Using your chosen voice “${chosen.name}” (${chosen.lang}).`;
    }
    return `Using adult man voice “${chosen.name}” (${chosen.lang}) — the default voice. A voice's exact age can't be known from its name; this is a plain adult male voice with no child or elderly hints.`;
  }
  const adultMen = filterVoicesByType(Array.isArray(voices) ? voices : [], 'adult-man');
  if (adultMen.length === 0) {
    return 'No adult man voice is installed on this device — the browser default voice will speak. Only voices your device actually reports are listed; none is invented.';
  }
  return `No adult man voice matches ${lang} on this device — the browser default voice will speak. ${adultMen.length} adult man voice(s) for other languages are installed.`;
}

/**
 * Honest availability note for the picker: the real filled-slot
 * count against the target of 10, which slots are filled, and why
 * the rest are empty. Never claims 10 voices when fewer exist.
 */
export function describeVoiceVarietyAvailability(voices: VoiceLike[], lang?: string): string {
  const total = Array.isArray(voices) ? voices.length : 0;
  if (total === 0) {
    return 'No voices reported on this device yet — voices appear once the device loads them. No voice is listed until the device reports it.';
  }
  const model = buildVoicePickerModel(voices, lang);
  const filled = model.slots.filter((s) => s.voice !== null);
  if (model.filledCount === 0) {
    return `Your device reports ${total} voice(s), but none of them can be matched to a voice type from its name, so no slot is filled. The browser default voice will speak until a system voice with an identifiable name is installed. Nothing here is invented.`;
  }
  const filledLabels = filled.map((s) => s.label.replace(' — default', '')).join(', ');
  if (model.filledCount < VOICE_SLOT_TARGET_COUNT) {
    return `${model.filledCount} of ${VOICE_SLOT_TARGET_COUNT} voice slots filled on this device (${filledLabels}). Child and elderly voices are not shipped by device text-to-speech, so those slots usually stay empty — empty slots stay empty, no voice is invented to fill them.`;
  }
  return `${model.filledCount} of ${VOICE_SLOT_TARGET_COUNT} voice slots filled on this device (${filledLabels}).`;
}

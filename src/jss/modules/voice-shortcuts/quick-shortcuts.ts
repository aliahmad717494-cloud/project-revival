// @ts-nocheck
/**
 * §AM Stream S4 (22 Nov 2026) — quick voice shortcuts.
 *
 * A small set of LOCAL voice commands that do something real, checked
 * by App BEFORE the generic turn processor (so they never reach the
 * AI fallback and never cost a provider call). Every shortcut reads
 * or writes only real local state — the personal-preferences store
 * and the local reminders store. Nothing is faked: a shortcut that
 * cannot do its job says so honestly instead of pretending.
 *
 * Triggers were chosen to NOT collide with commands the parser
 * already owns, so no existing behaviour is shadowed:
 * - "good morning" alone is already the parser's greeting (and a
 *   user's server shortcut may claim it) — the briefing instead
 *   answers "start my day" / "morning briefing" / "good morning
 *   routine" / "what's on today".
 * - "what are my reminders" is already the parser's list_reminders
 *   — the count shortcut answers "how many reminders do I have".
 * - "remind me to …" is already the parser's create_reminder.
 * App additionally lets a user's own server shortcut win: it checks
 * the server shortcuts first and only runs a quick shortcut when
 * none of them matched.
 *
 * This module owns its own shortcut reply wording (EN + Roman Urdu +
 * Urdu script). It does NOT edit the conversation reply tables, and
 * it does not duplicate jokes or mood-tone text (Stream S1's text).
 */

import { buildTimeAwareGreeting } from '../greeting/time-aware-greeting';
import {
  cleanDisplayName,
  cleanHomeCity,
  type PersonalPreferences,
} from '../settings/personal-preferences';

export type QuickShortcutId =
  | 'day-briefing'
  | 'set-name'
  | 'ask-name'
  | 'forget-name'
  | 'set-city'
  | 'ask-city'
  | 'reminder-count';

export interface QuickShortcutResult {
  id: QuickShortcutId;
  reply: string;
}

export interface QuickShortcutReminder {
  text: string;
  whenText: string | null;
}

export interface QuickShortcutDeps {
  now?: Date;
  preferences: PersonalPreferences;
  /** Persist an updated preferences object (App wires the real store). */
  savePreferences: (next: PersonalPreferences) => void;
  /** Pending (not done) reminders, newest first. */
  pendingReminders: () => QuickShortcutReminder[];
}

export type ShortcutLanguage = 'en' | 'ur-roman' | 'ur-script';

const ROMAN_URDU_WORDS = new Set([
  'mera', 'meri', 'mere', 'mujhe', 'naam', 'kya', 'hai', 'din', 'subah',
  'shaam', 'yaad', 'dahaniyan', 'bhool', 'jante', 'jantay', 'ho', 'karo',
  'kitne', 'kitni', 'aaj', 'karna', 'kaho', 'bulao', 'bakhair',
]);

/** Language of a shortcut utterance: Urdu script, Roman Urdu, or English. */
export function detectShortcutLanguage(text: string): ShortcutLanguage {
  if (/[\u0600-\u06FF]/.test(text)) return 'ur-script';
  const words = text.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  return words.some((w) => ROMAN_URDU_WORDS.has(w)) ? 'ur-roman' : 'en';
}

/** Normalise for matching: lowercase, collapsed spaces, trailing
 *  punctuation / "please" stripped, leading wake phrase stripped. */
export function normaliseShortcutText(text: string): string {
  let t = text.trim().toLowerCase().replace(/\s+/g, ' ');
  t = t.replace(/^(hey ali|hey, ali|ali)[,\s]+/, '');
  // Punctuation first ("please!"), then "please", then punctuation again.
  t = t.replace(/[?!.,،؛]+\s*$/, '').trim();
  t = t.replace(/\s+(please|plz)\s*$/, '');
  t = t.replace(/[?!.,،؛]+\s*$/, '').trim();
  return t;
}

/**
 * Same normalisation WITHOUT lowercasing, so a captured name or city
 * keeps the case the user spoke ("my name is Ali" saves "Ali", not
 * "ali"). Matching against it uses case-insensitive patterns.
 */
export function normaliseShortcutTextPreserveCase(text: string): string {
  let t = text.trim().replace(/\s+/g, ' ');
  t = t.replace(/^(hey ali|hey, ali|ali)[,\s]+/i, '');
  t = t.replace(/[?!.,،؛]+\s*$/, '').trim();
  t = t.replace(/\s+(please|plz)\s*$/i, '');
  t = t.replace(/[?!.,،؛]+\s*$/, '').trim();
  return t;
}

const DAY_BRIEFING_PHRASES = new Set([
  'start my day',
  'start the day',
  'morning briefing',
  'good morning routine',
  'what is on today',
  "what's on today",
  'whats on today',
  'din shuru karo',
  'subah ki briefing',
  'aaj kya karna hai',
]);

const ASK_NAME_PHRASES = new Set([
  'what is my name',
  "what's my name",
  'whats my name',
  'do you know my name',
  'mera naam kya hai',
  'tum mera naam jante ho',
]);

const FORGET_NAME_PHRASES = new Set(['forget my name', 'mera naam bhool jao']);

const ASK_CITY_PHRASES = new Set([
  'what is my home city',
  "what's my home city",
  'whats my home city',
  'mera home city kya hai',
]);

const REMINDER_COUNT_PHRASES = new Set([
  'how many reminders do i have',
  'how many reminders',
  'how many reminders are there',
  'kitne reminders hain',
  'mere kitne reminders hain',
  'meri kitni yaad dahaniyan hain',
  'meri kitni yaad-dahaniyan hain',
]);

function formatReminderItem(r: QuickShortcutReminder, lang: ShortcutLanguage): string {
  if (!r.whenText) return r.text;
  if (lang === 'ur-script') return `${r.text} — ${r.whenText}`;
  if (lang === 'ur-roman') return `${r.text} — ${r.whenText}`;
  return `${r.text} at ${r.whenText}`;
}

function reminderListPart(pending: QuickShortcutReminder[], lang: ShortcutLanguage): string {
  const shown = pending.slice(0, 3).map((r) => formatReminderItem(r, lang)).join('; ');
  const extra = pending.length - 3;
  const label =
    lang === 'ur-script' ? 'یاد دہانیاں' : lang === 'ur-roman' ? 'Yaad-dahaniyan' : 'Pending reminders';
  const more =
    extra > 0
      ? lang === 'ur-script'
        ? ` — اور ${extra} مزید۔`
        : lang === 'ur-roman'
          ? ` — aur ${extra} mazeed.`
          : ` — and ${extra} more.`
      : lang === 'ur-script'
        ? '۔'
        : '.';
  return `${label}: ${shown}${more}`;
}

function noRemindersPart(lang: ShortcutLanguage): string {
  if (lang === 'ur-script') return 'کوئی یاد دہانی باقی نہیں ہے۔';
  if (lang === 'ur-roman') return 'Koi yaad-dahani baaqi nahi hai.';
  return 'No reminders pending.';
}

function buildDayBriefing(deps: QuickShortcutDeps, lang: ShortcutLanguage): string {
  const prefs = deps.preferences;
  const now = deps.now ?? new Date();
  const pending = deps.pendingReminders();
  const greeting = buildTimeAwareGreeting({
    now,
    displayName: prefs.displayName,
    pendingReminders: pending.length,
    language: lang === 'en' ? 'en' : 'ur',
    variant: lang === 'ur-script' ? 'script' : 'roman',
    style: prefs.greetingStyle,
  });
  const parts = [greeting];
  if (pending.length > 0) {
    parts.push(reminderListPart(pending, lang));
  } else if (prefs.greetingStyle === 'brief') {
    // A warm greeting already states the (zero) count; a brief one
    // does not, so the briefing still says it plainly.
    parts.push(noRemindersPart(lang));
  }
  if (prefs.homeCity) {
    parts.push(
      lang === 'ur-script'
        ? `آپ کا ہوم سٹی ${prefs.homeCity} محفوظ ہے۔`
        : lang === 'ur-roman'
          ? `Aap ka home city ${prefs.homeCity} save hai.`
          : `I have your home city saved as ${prefs.homeCity}.`,
    );
  }
  return parts.join(' ');
}

function matchSetName(t: string): string | null {
  const m =
    t.match(/^my name is (.+)$/i) ||
    t.match(/^call me (.+)$/i) ||
    t.match(/^mera naam (.+) hai$/i) ||
    t.match(/^mujhe (.+) kaho$/i) ||
    t.match(/^mujhe (.+) bulao$/i) ||
    t.match(/^mera naam (.+)$/i);
  return m ? m[1].trim() : null;
}

function matchSetCity(t: string): string | null {
  const m =
    t.match(/^my home city is (.+)$/i) ||
    t.match(/^mera home city (.+) hai$/i) ||
    t.match(/^mera home city (.+)$/i);
  return m ? m[1].trim() : null;
}

/**
 * Match + run one quick shortcut. Returns null when the text is not
 * a quick shortcut — the caller then runs the normal turn processor.
 * Side effects (saving a name / city) happen only on a real match,
 * and only with a validated value; an unusable name is refused with
 * words, never saved.
 */
export function handleQuickShortcut(
  text: string,
  deps: QuickShortcutDeps,
): QuickShortcutResult | null {
  const t = normaliseShortcutText(text);
  if (!t) return null;
  const lang = detectShortcutLanguage(text);
  const prefs = deps.preferences;
  // Name / city captures come from the case-preserving normalisation
  // so "Ali" stays "Ali" (the lowercase form is for matching only).
  const tPreserve = normaliseShortcutTextPreserveCase(text);

  if (DAY_BRIEFING_PHRASES.has(t)) {
    return { id: 'day-briefing', reply: buildDayBriefing(deps, lang) };
  }

  if (REMINDER_COUNT_PHRASES.has(t)) {
    const pending = deps.pendingReminders();
    if (pending.length === 0) return { id: 'reminder-count', reply: noRemindersPart(lang) };
    const count =
      lang === 'ur-script'
        ? `${pending.length} یاد دہانیاں باقی ہیں — `
        : lang === 'ur-roman'
          ? `Aap ke ${pending.length} reminders pending hain — `
          : `You have ${pending.length} reminder${pending.length === 1 ? '' : 's'} pending — `;
    const shown = pending
      .slice(0, 3)
      .map((r) => formatReminderItem(r, lang))
      .join('; ');
    const extra = pending.length - 3;
    const more =
      extra > 0
        ? lang === 'en'
          ? ` — and ${extra} more.`
          : ` — aur ${extra} mazeed.`
        : lang === 'en'
          ? '.'
          : '.';
    return { id: 'reminder-count', reply: `${count}${shown}${more}` };
  }

  if (ASK_NAME_PHRASES.has(t)) {
    if (prefs.displayName) {
      return {
        id: 'ask-name',
        reply:
          lang === 'ur-script'
            ? `آپ کا نام ${prefs.displayName} ہے — یہی نام آپ نے مجھے بتایا تھا۔`
            : lang === 'ur-roman'
              ? `Aap ka naam ${prefs.displayName} hai — yahi naam aap ne mujhe bataya tha.`
              : `Your name is ${prefs.displayName} — that's the name you told me.`,
      };
    }
    return {
      id: 'ask-name',
      reply:
        lang === 'ur-script'
          ? 'آپ نے مجھے اپنا نام ابھی نہیں بتایا۔ "میرا نام … ہے" کہیں، میں یاد رکھ لوں گا۔'
          : lang === 'ur-roman'
            ? 'Aap ne mujhe apna naam abhi nahi bataya. "Mera naam … hai" kahen, main yaad rakh loon ga.'
            : 'You haven’t told me your name yet. Say "my name is …" and I’ll remember it.',
    };
  }

  if (FORGET_NAME_PHRASES.has(t)) {
    deps.savePreferences({ ...prefs, displayName: null });
    return {
      id: 'forget-name',
      reply:
        lang === 'ur-script'
          ? 'ہو گیا — میں آپ کا نام بھول گیا۔ کبھی بھی "میرا نام … ہے" کہہ کر دوبارہ بتا دیں۔'
          : lang === 'ur-roman'
            ? 'Ho gaya — main aap ka naam bhool gaya. Kabhi bhi "mera naam … hai" keh kar dobara bata dein.'
            : 'Done — I’ve forgotten your name. You can tell me again any time with "my name is …".',
    };
  }

  const newName = matchSetName(tPreserve);
  if (newName !== null) {
    const clean = cleanDisplayName(newName);
    if (clean === null) {
      return {
        id: 'set-name',
        reply:
          lang === 'ur-script'
            ? 'میں وہ نام محفوظ نہیں کر سکا — براہ کرم 40 حروف تک کا نام استعمال کریں۔'
            : lang === 'ur-roman'
              ? 'Main woh naam save nahi kar saka — please 40 haroof tak ka naam istemal karen.'
              : 'I couldn’t save that as a name — please use a name of up to 40 letters.',
      };
    }
    deps.savePreferences({ ...prefs, displayName: clean });
    return {
      id: 'set-name',
      reply:
        lang === 'ur-script'
          ? `ٹھیک ہے — اب سے میں آپ کو ${clean} کہوں گا۔`
          : lang === 'ur-roman'
            ? `Theek hai — ab se main aap ko ${clean} kahoon ga.`
            : `Got it — I’ll call you ${clean} from now on.`,
    };
  }

  if (ASK_CITY_PHRASES.has(t)) {
    if (prefs.homeCity) {
      return {
        id: 'ask-city',
        reply:
          lang === 'ur-script'
            ? `آپ کا ہوم سٹی ${prefs.homeCity} ہے — یہی شہر آپ نے مجھے بتایا تھا۔`
            : lang === 'ur-roman'
              ? `Aap ka home city ${prefs.homeCity} hai — yahi shehar aap ne mujhe bataya tha.`
              : `Your home city is ${prefs.homeCity} — that's the city you told me.`,
      };
    }
    return {
      id: 'ask-city',
      reply:
        lang === 'ur-script'
          ? 'آپ نے مجھے اپنا ہوم سٹی ابھی نہیں بتایا۔ "میرا ہوم سٹی … ہے" کہیں، میں یاد رکھ لوں گا۔'
          : lang === 'ur-roman'
            ? 'Aap ne mujhe apna home city abhi nahi bataya. "Mera home city … hai" kahen, main yaad rakh loon ga.'
            : 'You haven’t told me your home city yet. Say "my home city is …" and I’ll remember it.',
    };
  }

  const newCity = matchSetCity(tPreserve);
  if (newCity !== null) {
    const clean = cleanHomeCity(newCity);
    if (clean === null) {
      return {
        id: 'set-city',
        reply:
          lang === 'ur-script'
            ? 'میں وہ شہر محفوظ نہیں کر سکا — براہ کرم 60 حروف تک کا شہر استعمال کریں۔'
            : lang === 'ur-roman'
              ? 'Main woh shehar save nahi kar saka — please 60 haroof tak ka shehar istemal karen.'
              : 'I couldn’t save that as a city — please use a city name of up to 60 letters.',
      };
    }
    deps.savePreferences({ ...prefs, homeCity: clean });
    return {
      id: 'set-city',
      reply:
        lang === 'ur-script'
          ? `ٹھیک ہے — آپ کا ہوم سٹی اب ${clean} ہے۔`
          : lang === 'ur-roman'
            ? `Theek hai — aap ka home city ab ${clean} hai.`
            : `Got it — your home city is ${clean} now.`,
    };
  }

  return null;
}

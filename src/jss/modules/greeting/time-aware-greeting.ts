// @ts-nocheck
/**
 * §AM Stream S4 (22 Nov 2026) — proactive time-aware greeting.
 *
 * The app greets the user with the right greeting for the time of day
 * when it is opened — on the FIRST open of the day only, never on
 * every open. "First open of the day" is the local calendar date:
 * the last greeted date is stored locally and compared against
 * today's date, so reopening the app later the same day stays quiet.
 *
 * Deliberately VISIBLE-only: the greeting is added to the conversation
 * as a message. It is NOT spoken aloud on open — at open time the
 * conversation machine is in wake-standby (no user gesture yet), so
 * speaking would fire a reply transition the machine rejects and
 * leave TTS and state out of sync. The user hears the greeting when
 * they tap the mic or say "Hey Ali", like every other reply.
 *
 * Text rules (this module owns its own greeting wording — it does not
 * touch the conversation reply tables or the jokes / mood-tone text,
 * which belong to Stream S1):
 * - Day parts from the DEVICE clock only (local hour): morning
 *   05:00–12:00, afternoon 12:00–17:00, evening 17:00–22:00, night
 *   22:00–05:00. "Good night" is a farewell, never a hello, so the
 *   night greeting is a neutral hello.
 * - English + Roman Urdu (Ali's chat default) + Urdu script. Any
 *   other language falls back to English — never an empty greeting.
 * - 'warm' style adds the date, the time and the pending-reminder
 *   count (real local data only); 'brief' is the greeting + name.
 * - The stored name is used when known; the greeting never invents
 *   one. The date/time come from the device clock via
 *   `formatDeviceDate` / `formatDeviceTime` (English formatting in
 *   every language, the documented device-clock limitation).
 *
 * Storage key: `ali-ai-voice-agent.daily-greeting.v1` — the local
 * date key (`YYYY-MM-DD`) of the last day greeted.
 */

import { formatDeviceDate, formatDeviceTime } from '../actions/device-clock';
import type { GreetingStyle } from '../settings/personal-preferences';

export const DAILY_GREETING_KEY = 'ali-ai-voice-agent.daily-greeting.v1';

export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night';
export type GreetingLanguage = 'en' | 'ur';
export type GreetingVariant = 'roman' | 'script';

/** Day part for a local hour (0–23). Boundaries are inclusive at the start. */
export function dayPartForHour(hour: number): DayPart {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 22) return 'evening';
  return 'night';
}

const GREETING_WORDS: Record<GreetingLanguage, Record<GreetingVariant, Record<DayPart, string>>> = {
  en: {
    roman: {
      morning: 'Good morning',
      afternoon: 'Good afternoon',
      evening: 'Good evening',
      night: 'Hello',
    },
    script: {
      morning: 'Good morning',
      afternoon: 'Good afternoon',
      evening: 'Good evening',
      night: 'Hello',
    },
  },
  ur: {
    roman: {
      morning: 'Subah bakhair',
      afternoon: 'Dopahar bakhair',
      evening: 'Shaam bakhair',
      night: 'Assalam o alaikum',
    },
    script: {
      morning: 'صبح بخیر',
      afternoon: 'دوپہر بخیر',
      evening: 'شام بخیر',
      night: 'السلام علیکم',
    },
  },
};

/** The greeting word for a moment in time ("Good morning", "Shaam bakhair"). */
export function greetingWord(
  now: Date,
  language: GreetingLanguage = 'en',
  variant: GreetingVariant = 'roman',
): string {
  return GREETING_WORDS[language][variant][dayPartForHour(now.getHours())];
}

/** Local calendar-day key (`YYYY-MM-DD`) for a date. */
export function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function readLastGreetedDay(): string | null {
  try {
    return localStorage.getItem(DAILY_GREETING_KEY);
  } catch {
    return null;
  }
}

/** True when the app has not greeted yet today (local date). */
export function shouldGreetToday(now: Date = new Date()): boolean {
  return readLastGreetedDay() !== dayKey(now);
}

/**
 * Record that today was greeted. Call BEFORE showing the greeting so
 * a double mount (React StrictMode) can only ever greet once.
 */
export function markGreetedToday(now: Date = new Date()): void {
  try {
    localStorage.setItem(DAILY_GREETING_KEY, dayKey(now));
  } catch {
    /* greeting state is best-effort — a blocked store just greets again next open */
  }
}

/** Clear the greeted-day marker (tests / privacy deletion). */
export function resetDailyGreeting(): void {
  try {
    localStorage.removeItem(DAILY_GREETING_KEY);
  } catch {
    /* ignore */
  }
}

export interface TimeAwareGreetingOptions {
  now?: Date;
  /** Stored display name (or the signed-in name). Omitted = no name. */
  displayName?: string | null;
  /** Pending (not done) reminders today — shown only in 'warm' style. */
  pendingReminders?: number;
  language?: GreetingLanguage;
  variant?: GreetingVariant;
  style?: GreetingStyle;
  /** Pre-formatted date/time (tests). Defaults to the device clock. */
  dateText?: string;
  timeText?: string;
}

/**
 * Build the greeting text. Never empty, never invents a name: with
 * no name the greeting stands alone ("Good morning. …").
 */
export function buildTimeAwareGreeting(opts: TimeAwareGreetingOptions = {}): string {
  const now = opts.now ?? new Date();
  const language = opts.language ?? 'en';
  const variant = opts.variant ?? 'roman';
  const style = opts.style ?? 'warm';
  const word = greetingWord(now, language, variant);
  const name = typeof opts.displayName === 'string' ? opts.displayName.trim() : '';
  const addressed = name ? `${word}, ${name}` : word;
  if (style === 'brief') return `${addressed}.`;
  const dateText = opts.dateText ?? formatDeviceDate(now);
  const timeText = opts.timeText ?? formatDeviceTime(now);
  const pending = opts.pendingReminders ?? 0;
  const reminderPart =
    language === 'ur'
      ? variant === 'script'
        ? pending === 0
          ? 'کوئی یاد دہانی باقی نہیں ہے۔'
          : pending === 1
            ? 'ایک یاد دہانی باقی ہے۔'
            : `${pending} یاد دہانیاں باقی ہیں۔`
        : pending === 0
          ? 'Koi yaad-dahani baaqi nahi hai.'
          : pending === 1
            ? 'Aik yaad-dahani baaqi hai.'
            : `${pending} yaad-dahaniyan baaqi hain.`
      : pending === 0
        ? 'No reminders pending.'
        : pending === 1
          ? '1 reminder pending.'
          : `${pending} reminders pending.`;
  const separator = language === 'ur' && variant === 'script' ? '، ' : '. ';
  const whenPart =
    language === 'ur' && variant === 'script'
      ? `آج ${dateText} ہے، ${timeText}`
      : language === 'ur'
        ? `Aaj ${dateText} hai, ${timeText}`
        : `It's ${dateText}, ${timeText}`;
  return `${addressed}${separator}${whenPart}. ${reminderPart}`;
}

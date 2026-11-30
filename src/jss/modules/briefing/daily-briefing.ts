// @ts-nocheck
/**
 * Daily routine briefing — client-side scheduler + news-topic choice
 * (§AM Stream 9, 22 Nov 2026).
 *
 * STEP 1 VERDICT (checked first, before writing this): the briefing
 * ALREADY EXISTS and mostly works — BriefingSection (time 05:00–09:59
 * + feature toggles), server compose (weather / dollar / petrol /
 * prayer, all real), and App.tsx's once-a-minute check while signed
 * in that speaks + shows the briefing once a day. What was MISSING:
 *
 *  1. News in the briefing never arrives: server/lib/briefing.js
 *     hard-codes the news section "unavailable", even though a real
 *     free source IS wired elsewhere — BBC News RSS via
 *     server/lib/live-feeds.js `getNewsDigest` (GET /api/v1/news).
 *     Wiring it into compose is SERVER work, out of this stream's
 *     ownership — reported as a follow-up, not edited here.
 *     [CORRECTED 25 Nov 2026 — make-it-real sweep: the server
 *     follow-up HAS landed; server/lib/briefing.js compose now calls
 *     getNewsDigest with the client's saved topic (or ?topic=) and
 *     serves real BBC headlines, failing honestly when the feed does
 *     not answer. The client readiness described here is live.] This
 *     module makes the CLIENT ready for it: the user picks one of
 *     the six BBC topics below (exactly the `NEWS_TOPICS` keys
 *     live-feeds.js already serves), the choice is stored on-device
 *     and sent with the settings PUT (as `features.news =
 *     { enabled, topic }` — the server keeps `enabled` today and
 *     the follow-up preserves `topic` the same way it already
 *     preserves weather `thresholds`) and as `?topic=` on the
 *     compose call. No country feed exists in the codebase: BBC RSS
 *     here is topic-based (top/world/business/technology/health/
 *     sport), so no country is offered and none is invented.
 *  2. City was ignored: App.tsx called /briefing/compose with no
 *     `?city=`, so weather/prayer always used Karachi even when the
 *     user had saved a home city (Personal Preferences). Fixed here
 *     via `briefingComposeUrl` — the server already accepts `?city=`.
 *  3. Closed-app delivery had no notification: the old copy said
 *     "no background push". Fixed here by scheduling the briefing
 *     through the PROVEN native alarm path — JssLocationPlugin
 *     `scheduleAlarm` (AlarmManager.setExactAndAllowWhileIdle) →
 *     JssAlarmReceiver, which posts a high-priority notification
 *     and re-opens the app (Tools §AG Stream 2; manifest entries
 *     already present). Tapping the notification opens the app and
 *     the existing once-a-minute check then composes, speaks and
 *     shows the briefing. The notification itself carries no
 *     briefing text — the content is composed live when the app
 *     opens, never pre-baked or invented. On the web (no native
 *     plugin) the scheduler honestly reports `via: 'none'` and the
 *     briefing is delivered when the app is next opened, as before.
 *
 * Nothing here touches conversation/reply, TTS/voice, wake-word or
 * server code. No feature, setting or file is removed (add-only).
 */

import { toolsS2NativePort, type NativeLocationPort } from '../actions/tools-s2-service';

/** Stable native-alarm id, so re-scheduling replaces the old alarm. */
export const BRIEFING_ALARM_ID = 'briefing-daily';

/** On-device store for the chosen news topic (this device only). */
export const BRIEFING_NEWS_TOPIC_KEY = 'ali-ai-voice-agent.briefing-news-topic.v1';

/**
 * The six BBC News RSS topics the server already serves
 * (server/lib/live-feeds.js `NEWS_TOPICS`). Keep these ids in sync
 * with that table — an unknown id falls back to 'top' server-side.
 */
export const BRIEFING_NEWS_TOPICS = [
  { id: 'top', label: 'Top stories' },
  { id: 'world', label: 'World' },
  { id: 'business', label: 'Business' },
  { id: 'technology', label: 'Technology' },
  { id: 'health', label: 'Health' },
  { id: 'sport', label: 'Sport' },
] as const;

export type BriefingNewsTopic = (typeof BRIEFING_NEWS_TOPICS)[number]['id'];

export const DEFAULT_BRIEFING_NEWS_TOPIC: BriefingNewsTopic = 'top';

export function isBriefingNewsTopic(value: unknown): value is BriefingNewsTopic {
  return (
    typeof value === 'string' &&
    (BRIEFING_NEWS_TOPICS as readonly { id: string }[]).some((t) => t.id === value)
  );
}

/** The user's chosen briefing news topic. Corrupt values fall back to 'top'. */
export function getBriefingNewsTopic(): BriefingNewsTopic {
  try {
    const raw = globalThis.localStorage?.getItem(BRIEFING_NEWS_TOPIC_KEY);
    if (raw !== null && raw !== undefined && isBriefingNewsTopic(raw)) return raw;
  } catch {
    /* storage unavailable — default applies */
  }
  return DEFAULT_BRIEFING_NEWS_TOPIC;
}

/** Persist the chosen topic. Returns false when the topic is unknown or storage failed. */
export function setBriefingNewsTopic(topic: unknown): boolean {
  if (!isBriefingNewsTopic(topic)) return false;
  try {
    globalThis.localStorage?.setItem(BRIEFING_NEWS_TOPIC_KEY, topic);
    return true;
  } catch {
    return false;
  }
}

/** Parse an "HH:MM" briefing time. Returns null for anything unusable — never guessed. */
export function parseBriefingTime(value: unknown): { hour: number; minute: number } | null {
  if (typeof value !== 'string') return null;
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!m) return null;
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

/**
 * Next occurrence of a briefing time, strictly in the future: today
 * at HH:MM when that is still ahead, otherwise tomorrow at HH:MM.
 * Returns null for an invalid time.
 */
export function nextBriefingAt(time: string, now: Date = new Date()): Date | null {
  const parsed = parseBriefingTime(time);
  if (!parsed) return null;
  const next = new Date(now);
  next.setHours(parsed.hour, parsed.minute, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next;
}

/**
 * Compose URL for the briefing, carrying the user's home city and
 * news topic when set. The server already honours `?city=`; `?topic=`
 * is ignored until the server follow-up wires BBC news into compose.
 */
export function briefingComposeUrl(
  baseUrl: string,
  opts: { city?: string | null; topic?: string | null } = {},
): string {
  const params = new URLSearchParams();
  const city = typeof opts.city === 'string' ? opts.city.trim() : '';
  if (city) params.set('city', city);
  if (typeof opts.topic === 'string' && isBriefingNewsTopic(opts.topic)) {
    params.set('topic', opts.topic);
  }
  const query = params.toString();
  return query ? `${baseUrl}/briefing/compose?${query}` : `${baseUrl}/briefing/compose`;
}

export type BriefingScheduleResult = {
  scheduled: boolean;
  /** 'native-alarm' = Android AlarmManager notification armed; 'none' = web / unavailable. */
  via: 'native-alarm' | 'none';
  /** Plain-language reason, safe to show in the UI. */
  reason: string;
  /** Epoch ms the notification will fire, or null when not scheduled. */
  atMs: number | null;
};

export interface ScheduleBriefingOptions {
  now?: Date;
  /** Test seam / override: when undefined, the real native port is looked up. Pass null to force "no native plugin". */
  port?: NativeLocationPort | null;
  label?: string;
}

/**
 * Arm the Android notification for the next briefing. Uses the same
 * native alarm the alarm clock already proves
 * (JssLocationPlugin.scheduleAlarm → JssAlarmReceiver). The alarm
 * carries only the label — the briefing text is composed live when
 * the user opens the app from the notification, never in advance.
 * Safe to call repeatedly: the stable alarm id replaces the previous
 * schedule. Never throws.
 */
export async function scheduleBriefingNotification(
  time: string,
  opts: ScheduleBriefingOptions = {},
): Promise<BriefingScheduleResult> {
  const next = nextBriefingAt(time, opts.now ?? new Date());
  if (!next) {
    return { scheduled: false, via: 'none', reason: 'Briefing time is not set correctly, so no notification was scheduled.', atMs: null };
  }
  const atMs = next.getTime();
  const port = opts.port === undefined ? toolsS2NativePort() : opts.port;
  if (!port?.scheduleAlarm) {
    return {
      scheduled: false,
      via: 'none',
      reason: 'No Android notification available here — on the web the briefing is delivered when you next open the app after your briefing time.',
      atMs: null,
    };
  }
  try {
    const res = await port.scheduleAlarm({
      id: BRIEFING_ALARM_ID,
      atMs,
      label: opts.label ?? 'Morning briefing — tap to open JSS and hear it.',
    });
    if (res?.scheduled === true) {
      return { scheduled: true, via: 'native-alarm', reason: 'Android notification scheduled for your briefing time.', atMs };
    }
    return { scheduled: false, via: 'none', reason: 'The Android alarm was declined — the briefing is delivered when you next open the app.', atMs: null };
  } catch {
    return { scheduled: false, via: 'none', reason: 'The Android alarm could not be scheduled — the briefing is delivered when you next open the app.', atMs: null };
  }
}

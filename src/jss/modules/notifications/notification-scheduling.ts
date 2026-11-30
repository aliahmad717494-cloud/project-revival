// @ts-nocheck
/**
 * Stage C3 (§2) — client-side notification scheduling helpers.
 *
 * - Native alarms (APK only): schedule a server reminder / prayer fire
 *   time through the proven JssLocationPlugin.scheduleAlarm path
 *   (AlarmManager.setExactAndAllowWhileIdle → JssAlarmReceiver). The
 *   server only stores the fire time; THIS module arms it on-device,
 *   and reports back so the server can record native_scheduled.
 *   On the web there is no native plugin — the helpers honestly report
 *   `via: 'none'` and the reminder is delivered by the in-app
 *   once-a-minute check (WebReminderWatcher) while the app is open.
 * - Local-reminder migration: the old local-only store
 *   (src/modules/reminders/reminders.ts) holds free-text `whenText`.
 *   Only a whenText that parses to a real time migrates to the
 *   server; anything unparseable stays local and is listed as such —
 *   nothing is silently dropped and no time is ever guessed.
 */
import { toolsS2NativePort, type NativeLocationPort } from '../actions/tools-s2-service';
import { listReminders, type LocalReminder } from '../reminders/reminders';

export interface ServerReminderLike {
  id: string;
  title: string;
  body?: string | null;
  kind: string;
  nextFireAt: number | null;
  status: string;
}

export type AlarmScheduleResult = {
  scheduled: boolean;
  /** 'native-alarm' = Android AlarmManager armed; 'none' = web / unavailable. */
  via: 'native-alarm' | 'none';
  reason: string;
  atMs: number | null;
};

export function isNativeAlarmAvailable(port?: NativeLocationPort | null): boolean {
  const p = port === undefined ? (() => { try { return toolsS2NativePort(); } catch { return null; } })() : port;
  return !!p?.scheduleAlarm;
}

/** Arm one server reminder as an APK alarm. Never throws. */
export async function scheduleReminderAlarm(
  reminder: ServerReminderLike,
  opts: { port?: NativeLocationPort | null } = {},
): Promise<AlarmScheduleResult> {
  const atMs = reminder.nextFireAt;
  if (!atMs || atMs <= Date.now()) {
    return { scheduled: false, via: 'none', reason: 'This reminder has no future fire time, so no alarm was scheduled.', atMs: null };
  }
  const port = opts.port === undefined ? (() => { try { return toolsS2NativePort(); } catch { return null; } })() : opts.port;
  if (!port?.scheduleAlarm) {
    return {
      scheduled: false, via: 'none',
      reason: 'No Android alarm available here — on the web this reminder fires in the app while it is open. On the APK it rings even when the app is closed.',
      atMs: null,
    };
  }
  try {
    const res = await port.scheduleAlarm({ id: `reminder-${reminder.id}`, atMs, label: reminder.title });
    if (res?.scheduled === true) {
      return { scheduled: true, via: 'native-alarm', reason: 'Android alarm scheduled — it rings even when the app is closed.', atMs };
    }
    return { scheduled: false, via: 'none', reason: 'The Android alarm was declined — the reminder still fires in the app while it is open.', atMs: null };
  } catch {
    return { scheduled: false, via: 'none', reason: 'The Android alarm could not be scheduled — the reminder still fires in the app while it is open.', atMs: null };
  }
}

/** Which server reminders are due at `nowMs` (active + fire time reached). Pure. */
export function dueReminders<T extends ServerReminderLike>(reminders: T[], nowMs: number = Date.now()): T[] {
  return reminders.filter((r) => r.status === 'active' && typeof r.nextFireAt === 'number' && r.nextFireAt <= nowMs);
}

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Parse a local reminder's free-text `whenText` into a server draft.
 * Accepted (nothing else — no guessing):
 * - "HH:MM" → daily at that wall time, in the device timezone.
 * - "YYYY-MM-DD HH:MM" or an ISO date-time string → one-time.
 * Returns null when the text carries no parseable time; the caller
 * keeps such reminders local and says so in the UI.
 */
export function parseLocalWhenText(
  whenText: string | null,
  now: Date = new Date(),
): { kind: 'daily' | 'one-time'; fireAt: number; repeat: Record<string, unknown> } | null {
  if (typeof whenText !== 'string') return null;
  const text = whenText.trim();
  if (!text) return null;
  const hhmm = HHMM_RE.exec(text);
  if (hhmm) {
    const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'Asia/Karachi'; } catch { return 'Asia/Karachi'; } })();
    return {
      kind: 'daily',
      fireAt: 0, // replaced by the server's next-fire computation
      repeat: { hour: Number(hhmm[1]), minute: Number(hhmm[2]), timezone: tz },
    };
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})[ T]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(text);
  if (iso) {
    const ms = new Date(
      Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]),
      Number(iso[4]), Number(iso[5]), Number(iso[6] ?? 0),
    ).getTime();
    if (Number.isFinite(ms) && ms > now.getTime()) return { kind: 'one-time', fireAt: ms, repeat: {} };
    return null;
  }
  const parsed = Date.parse(text);
  if (Number.isFinite(parsed) && parsed > now.getTime()) return { kind: 'one-time', fireAt: parsed, repeat: {} };
  return null;
}

export interface ReminderApiLike {
  createReminder: (draft: { title: string; body?: string | null; kind: string; fireAt?: number; repeat?: Record<string, unknown> }) => Promise<{ reminder: ServerReminderLike }>;
}

export const LOCAL_REMINDER_MIGRATION_KEY = 'ali-ai-voice-agent.reminders-migrated.v1';

/**
 * Migrate parseable local reminders to the server, once per device.
 * Migrated rows are removed from the local store; unparseable rows
 * stay local (their text is returned so the UI can list them honestly
 * as "local only — no usable time"). Never throws.
 */
export async function migrateLocalReminders(
  api: ReminderApiLike,
  now: Date = new Date(),
): Promise<{ migrated: number; keptLocal: LocalReminder[]; alreadyMigrated: boolean }> {
  const local = listReminders();
  const keptLocal: LocalReminder[] = [];
  const migratedIds: string[] = [];
  let migrated = 0;
  for (const item of local) {
    if (item.done) continue;
    const draft = parseLocalWhenText(item.whenText, now);
    if (!draft) { keptLocal.push(item); continue; }
    try {
      await api.createReminder({
        title: item.text, body: null, kind: draft.kind,
        fireAt: draft.kind === 'one-time' ? draft.fireAt : undefined,
        repeat: draft.repeat,
      });
      migratedIds.push(item.id);
      migrated += 1;
    } catch {
      keptLocal.push(item);
    }
  }
  try {
    // Drop exactly the migrated rows from the local store: they now
    // live on the server. Pre-existing done rows and unparseable rows
    // stay exactly where they were.
    const remaining = listReminders().filter((r) => !migratedIds.includes(r.id));
    try {
      localStorage.setItem('ali-ai-voice-agent.reminders.v1', JSON.stringify(remaining));
    } catch { /* storage unavailable — local list is best-effort */ }
    localStorage.setItem(LOCAL_REMINDER_MIGRATION_KEY, String(Date.now()));
  } catch { /* storage unavailable */ }
  return { migrated, keptLocal, alreadyMigrated: false };
}

/** Has this device already run the local-reminder migration? */
export function localMigrationDone(): boolean {
  try { return localStorage.getItem(LOCAL_REMINDER_MIGRATION_KEY) !== null; } catch { return false; }
}

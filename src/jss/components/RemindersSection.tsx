// @ts-nocheck
/**
 * Stage C3 (§2) — Server reminders (custom reminders).
 *
 * Replaces the local-only Reminder Manager as the primary reminder
 * surface: reminders are stored on the server (per user), with kinds
 * one-time / daily / weekly / custom date-time, done/cancelled states,
 * and repeat computation server-side. Firing: on the APK each reminder
 * can be armed as an Android alarm; on the web the once-a-minute
 * in-app check (WebReminderWatcher) fires it while the app is open.
 *
 * Local migration: reminders created by voice before this phase live
 * only on this device (localStorage). "Move local reminders to server"
 * migrates the ones whose time can be read (HH:MM → daily, a full
 * date-time → one-time). A reminder whose time cannot be read stays
 * local and is listed as "local only — no usable time" — nothing is
 * silently dropped and no time is ever guessed.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { UserApi, type ServerReminder } from '../modules/ai/settings-api';
import {
  listReminders as listLocalReminders,
  type LocalReminder,
} from '../modules/reminders/reminders';
import {
  migrateLocalReminders, localMigrationDone, scheduleReminderAlarm,
} from '../modules/notifications/notification-scheduling';

interface Props {
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function deviceTimezone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'Asia/Karachi'; } catch { return 'Asia/Karachi'; }
}

export default function RemindersSection({ fetchFn, baseUrl = getApiBaseUrl() }: Props) {
  const [reminders, setReminders] = useState<ServerReminder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [kind, setKind] = useState('one-time');
  const [dateTime, setDateTime] = useState('');
  const [time, setTime] = useState('07:00');
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [localItems, setLocalItems] = useState<LocalReminder[]>(() => listLocalReminders().filter((r) => !r.done));
  const [keptLocal, setKeptLocal] = useState<LocalReminder[]>([]);
  const [migrating, setMigrating] = useState(false);
  const [migrationDone, setMigrationDone] = useState(() => localMigrationDone());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const api = new UserApi({ baseUrl, fetchFn });
      const res = await api.listReminders({ limit: 100 });
      setReminders(res.reminders ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load reminders.');
    } finally {
      setLoading(false);
    }
  }, [fetchFn, baseUrl]);

  useEffect(() => { void load(); }, [load]);

  // Prayer sync replaces prayer reminders — reload the list when it fires.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onChanged = () => { void load(); };
    window.addEventListener('jss:reminders-changed', onChanged);
    return () => { window.removeEventListener('jss:reminders-changed', onChanged); };
  }, [load]);

  const onCreate = async () => {
    setNotice('');
    const cleanTitle = title.trim();
    if (!cleanTitle) { setNotice('A title is required.'); return; }
    try {
      const api = new UserApi({ baseUrl, fetchFn });
      let draft: { title: string; body: string | null; kind: string; fireAt?: number; repeat?: Record<string, unknown> };
      if (kind === 'one-time' || kind === 'custom') {
        if (!dateTime) { setNotice('Pick a date and time in the future.'); return; }
        const fireAt = new Date(dateTime).getTime();
        if (!Number.isFinite(fireAt) || fireAt <= Date.now()) { setNotice('Pick a date and time in the future — past reminders cannot be created.'); return; }
        draft = { title: cleanTitle, body: body.trim() || null, kind, fireAt, repeat: {} };
      } else if (kind === 'daily') {
        const [hour, minute] = time.split(':').map(Number);
        draft = { title: cleanTitle, body: body.trim() || null, kind, repeat: { hour, minute, timezone: deviceTimezone() } };
      } else {
        const [hour, minute] = time.split(':').map(Number);
        draft = { title: cleanTitle, body: body.trim() || null, kind, repeat: { hour, minute, weekdays, timezone: deviceTimezone() } };
      }
      const res = await api.createReminder(draft);
      setReminders((prev) => [res.reminder, ...prev]);
      setTitle(''); setBody(''); setDateTime('');
      setNotice('Reminder saved.');
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not save the reminder.');
    }
  };

  const onStatus = async (id: string, status: 'done' | 'cancelled' | 'active') => {
    try {
      const api = new UserApi({ baseUrl, fetchFn });
      const res = await api.updateReminder(id, { status });
      setReminders((prev) => prev.map((r) => (r.id === id ? res.reminder : r)));
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not update the reminder.');
    }
  };

  const onDelete = async (id: string) => {
    try {
      const api = new UserApi({ baseUrl, fetchFn });
      await api.deleteReminder(id);
      setReminders((prev) => prev.filter((r) => r.id !== id));
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not delete the reminder.');
    }
  };

  const onArmAlarm = async (reminder: ServerReminder) => {
    const result = await scheduleReminderAlarm(reminder);
    if (result.scheduled) {
      try {
        const api = new UserApi({ baseUrl, fetchFn });
        const res = await api.updateReminder(reminder.id, { nativeScheduled: true });
        setReminders((prev) => prev.map((r) => (r.id === reminder.id ? res.reminder : r)));
      } catch { /* best-effort */ }
      setNotice(`Alarm scheduled for “${reminder.title}” — it rings even when the app is closed.`);
    } else {
      setNotice(result.reason);
    }
  };

  const onMigrate = async () => {
    setMigrating(true);
    try {
      const api = new UserApi({ baseUrl, fetchFn });
      const res = await migrateLocalReminders(api);
      setKeptLocal(res.keptLocal);
      setLocalItems(listLocalReminders().filter((r) => !r.done));
      setMigrationDone(true);
      setNotice(
        res.migrated > 0
          ? `${res.migrated} local reminder${res.migrated === 1 ? '' : 's'} moved to the server.`
          : 'No local reminders had a readable time, so nothing moved.',
      );
      await load();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Migration failed.');
    } finally {
      setMigrating(false);
    }
  };

  const toggleWeekday = (day: number) => {
    setWeekdays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));
  };

  const active = reminders.filter((r) => r.status === 'active');
  const finished = reminders.filter((r) => r.status !== 'active');

  return (
    <section aria-label="Reminders" data-testid="reminders-section">
      <h2>Reminders</h2>
      <p>
        Your reminders live on the server, so they follow your account. On the Android app, arm one as an
        alarm and it rings even when the app is closed. On the web, reminders fire inside the app while it
        is open — a closed tab cannot ring.
      </p>
      {notice ? <p role="status">{notice}</p> : null}
      {error ? <p role="alert">{error}</p> : null}

      {localItems.length > 0 && !migrationDone ? (
        <div>
          <p>
            You have {localItems.length} reminder{localItems.length === 1 ? '' : 's'} stored only on this device
            (added by voice before server reminders existed). Move the ones with a readable time to the server —
            the rest stay here and are listed below.
          </p>
          <button type="button" onClick={() => void onMigrate()} disabled={migrating}>
            {migrating ? 'Moving…' : 'Move local reminders to server'}
          </button>
        </div>
      ) : null}
      {keptLocal.length > 0 ? (
        <div>
          <p>Local only — no usable time, so these stayed on this device:</p>
          <ul>
            {keptLocal.map((r) => (
              <li key={r.id}>{r.text}{r.whenText ? ` (${r.whenText})` : ''} — local only, no usable time</li>
            ))}
          </ul>
        </div>
      ) : null}

      <fieldset>
        <legend>New reminder</legend>
        <label>
          Title
          <input type="text" aria-label="Reminder title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Call the bank" />
        </label>
        <label>
          Note (optional)
          <input type="text" aria-label="Reminder note" value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
        <label>
          Kind
          <select aria-label="Reminder kind" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="one-time">One-time</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="custom">Custom date/time</option>
          </select>
        </label>
        {kind === 'one-time' || kind === 'custom' ? (
          <label>
            Date and time
            <input type="datetime-local" aria-label="Reminder date and time" value={dateTime} onChange={(e) => setDateTime(e.target.value)} />
          </label>
        ) : (
          <label>
            Time
            <input type="time" aria-label="Reminder time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        )}
        {kind === 'weekly' ? (
          <fieldset>
            <legend>Days</legend>
            {WEEKDAYS.map((label, day) => (
              <label key={day}>
                <input
                  type="checkbox"
                  aria-label={`Repeat on ${label}`}
                  checked={weekdays.includes(day)}
                  onChange={() => toggleWeekday(day)}
                />{' '}
                {label}
              </label>
            ))}
          </fieldset>
        ) : null}
        <button type="button" onClick={() => void onCreate()}>Save reminder</button>
      </fieldset>

      {loading ? <p>Loading reminders…</p> : null}
      {!loading && active.length === 0 && finished.length === 0 ? <p>No reminders yet.</p> : null}
      {active.length > 0 ? (
        <ul>
          {active.map((r) => (
            <li key={r.id}>
              <strong>{r.title}</strong>
              {r.body ? ` — ${r.body}` : ''}
              <p>
                {r.kind}
                {r.nextFireAt ? ` · next: ${new Date(r.nextFireAt).toLocaleString()}` : ''}
                {r.nativeScheduled ? ' · Android alarm armed' : ''}
              </p>
              <button type="button" onClick={() => void onArmAlarm(r)}>Arm Android alarm</button>{' '}
              <button type="button" onClick={() => void onStatus(r.id, 'done')}>Done</button>{' '}
              <button type="button" onClick={() => void onStatus(r.id, 'cancelled')}>Cancel</button>{' '}
              <button type="button" onClick={() => void onDelete(r.id)}>Delete</button>
            </li>
          ))}
        </ul>
      ) : null}
      {finished.length > 0 ? (
        <p>Finished ({finished.length}): {finished.map((r) => `${r.title} (${r.status})`).join(', ')}</p>
      ) : null}
    </section>
  );
}

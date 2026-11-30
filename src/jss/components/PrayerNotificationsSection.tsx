// @ts-nocheck
/**
 * Stage C3 (§2) — Prayer notifications (APK-first).
 *
 * Per-prayer toggles + method/location/lead/jamaat settings, stored in
 * notification_preferences (defaults D2/D3: all five prayers OFF,
 * lead 10 minutes, method null = country default PK=1 else 3, jamaat
 * notifications OFF). The server fetches today's Aladhan timings and
 * computes the next fire time per enabled prayer (azan minus lead);
 * "Sync prayer alarms" replaces the user's active prayer reminders
 * with that schedule and arms each fire time as an APK alarm
 * (JssLocationPlugin.scheduleAlarm). Prayer times come from Aladhan
 * only — never invented. On the web there is no background delivery:
 * the day's times are shown (and spoken/shown on open by the
 * briefing), but nothing rings while the tab is closed.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import {
  UserApi, type NotificationPreferences, type PrayerTimesResponse, type ServerReminder,
} from '../modules/ai/settings-api';
import { scheduleReminderAlarm } from '../modules/notifications/notification-scheduling';
import {
  JAMAAT_NO_ROWS_COPY, jamaatInfoOf, jamaatLabel, jamaatRowForPrayer, parseJamaatRows,
  type JamaatRow,
} from '../modules/notifications/jamaat';
import { readBody } from './_shared/SectionKit';

interface Props {
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

const PRAYERS = [
  { key: 'fajr', label: 'Fajr' },
  { key: 'dhuhr', label: 'Dhuhr' },
  { key: 'asr', label: 'Asr' },
  { key: 'maghrib', label: 'Maghrib' },
  { key: 'isha', label: 'Isha' },
] as const;

type PrayerKey = (typeof PRAYERS)[number]['key'];

export default function PrayerNotificationsSection({ fetchFn, baseUrl = getApiBaseUrl() }: Props) {
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [times, setTimes] = useState<PrayerTimesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [methodText, setMethodText] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  // D2 (item 2): the user's own p21 jamaat rows (one per prayer).
  // Loaded alongside the prefs so the section can label jamaat
  // reminders with the mosque name — and say honestly when
  // jamaat_notify is ON but no rows exist yet.
  const [jamaatRows, setJamaatRows] = useState<JamaatRow[]>([]);
  const [jamaatLoaded, setJamaatLoaded] = useState(false);

  const loadJamaatRows = useCallback(async () => {
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/phase21/records?feature=p21_jamaat_times`, { credentials: 'same-origin' });
      const body = await readBody(res);
      if (res.ok && body && typeof body === 'object' && Array.isArray((body as { records?: unknown }).records)) {
        setJamaatRows(parseJamaatRows((body as { records: unknown[] }).records).rows);
      } else {
        setJamaatRows([]);
      }
    } catch {
      setJamaatRows([]);
    } finally {
      setJamaatLoaded(true);
    }
  }, [fetchFn, baseUrl]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const api = new UserApi({ baseUrl, fetchFn });
      const [p, t] = await Promise.all([api.getNotificationPreferences(), api.getMyPrayerTimes()]);
      setPrefs(p.preferences);
      setMethodText(p.preferences.method === null || p.preferences.method === undefined ? '' : String(p.preferences.method));
      setCity(p.preferences.city ?? '');
      setCountry(p.preferences.country ?? '');
      setLatitude(p.preferences.latitude === null || p.preferences.latitude === undefined ? '' : String(p.preferences.latitude));
      setLongitude(p.preferences.longitude === null || p.preferences.longitude === undefined ? '' : String(p.preferences.longitude));
      setTimes(t);
      if (!t.ok) setNotice(t.message ?? 'Prayer times are unavailable right now.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load prayer settings.');
    } finally {
      setLoading(false);
    }
  }, [fetchFn, baseUrl]);

  useEffect(() => { void load(); void loadJamaatRows(); }, [load, loadJamaatRows]);

  const togglePrayer = (key: PrayerKey, value: boolean) => {
    setPrefs((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  // FINAL REMAINING WORK (27 Nov 2026, Worker 2 — V-PREF-1): the
  // community toggles. They ride the same Save button (onSave spreads
  // ...prefs into PUT /api/v1/me/notification-preferences, which now
  // really persists the social_* columns). Turning one off stops that
  // kind of inbox notification from being generated at all.
  type SocialKey = 'socialLikes' | 'socialComments' | 'socialModeration' | 'socialBadges' | 'socialFollows';
  const SOCIAL_TOGGLES: { key: SocialKey; label: string; hint: string }[] = [
    { key: 'socialLikes', label: 'Likes on your posts', hint: 'Someone likes your post' },
    { key: 'socialComments', label: 'Comments and replies', hint: 'Comments on your posts and replies to your comments' },
    { key: 'socialFollows', label: 'New followers', hint: 'Someone starts following you' },
    { key: 'socialModeration', label: 'Moderation decisions', hint: 'An admin approves, removes, restricts or restores your post' },
    { key: 'socialBadges', label: 'Verification badge changes', hint: 'Your Verified by JSS badge is granted or removed' },
  ];
  const toggleSocial = (key: SocialKey, value: boolean) => {
    setPrefs((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const onSave = async () => {
    if (!prefs) return;
    setSaving(true);
    setNotice('');
    try {
      const api = new UserApi({ baseUrl, fetchFn });
      const method = methodText.trim() === '' ? null : Number(methodText);
      const saved = await api.saveNotificationPreferences({
        ...prefs,
        method,
        city: city.trim() === '' ? null : city.trim(),
        country: country.trim() === '' ? null : country.trim(),
        latitude: latitude.trim() === '' ? null : Number(latitude),
        longitude: longitude.trim() === '' ? null : Number(longitude),
      });
      setPrefs(saved.preferences);
      setNotice('Prayer notification settings saved. Sync prayer alarms to arm the new schedule.');
      const t = await api.getMyPrayerTimes();
      setTimes(t);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  };

  const onSync = async () => {
    setSyncing(true);
    setNotice('');
    try {
      const api = new UserApi({ baseUrl, fetchFn });
      const res = await api.syncPrayerReminders();
      if (!res.ok) { setNotice(res.message ?? 'Prayer times are unavailable — nothing was scheduled.'); return; }
      // D2: the sync response is the truth about what got scheduled —
      // count the jamaat reminders the server actually created (each
      // labelled with its mosque) instead of assuming the toggle worked.
      const jamaatReminders = (res.reminders as ServerReminder[]).filter((r) => jamaatInfoOf(r).isJamaat);
      const jamaatLabels = jamaatReminders.map((r) => {
        const info = jamaatInfoOf(r);
        const row = jamaatRowForPrayer(jamaatRows, String((r.repeat as Record<string, unknown>)?.prayer ?? ''));
        return info.mosque ?? (row ? `${row.mosque} at ${row.time}` : 'jamaat time');
      });
      // Refresh the shown schedule from the sync so the per-prayer
      // jamaat lines below update immediately.
      if (Array.isArray(res.schedule)) {
        setTimes((prev) => (prev ? { ...prev, schedule: res.schedule } : prev));
      }
      let armed = 0;
      let declined = 0;
      for (const r of res.reminders as ServerReminder[]) {
        const result = await scheduleReminderAlarm(r);
        if (result.scheduled) {
          armed += 1;
          try { await api.updateReminder(r.id, { nativeScheduled: true }); } catch { /* best-effort */ }
        } else {
          declined += 1;
        }
      }
      // Jamaat inbox rows generated by this sync (Worker 2): a jamaat
      // time that had already arrived today is recorded in the
      // Notification Center (queued, not pushed). Reported in both
      // branches — jamaat generation is gated on jamaatNotify alone,
      // not on the per-prayer azan toggles.
      const jamaatNote = res.jamaatNotifications && res.jamaatNotifications.generated > 0
        ? `${res.jamaatNotifications.generated} jamaat notification${res.jamaatNotifications.generated === 1 ? '' : 's'} recorded in your inbox. `
        : '';
      setNotice(
        res.reminders.length === 0
          ? `No prayers are enabled — turn a prayer on and save, then sync again.${jamaatNote ? ` ${jamaatNote}` : ''}`
          : `Prayer schedule synced (${res.reminders.length} reminder${res.reminders.length === 1 ? '' : 's'}). `
            + (jamaatReminders.length > 0 ? `${jamaatReminders.length} jamaat reminder${jamaatReminders.length === 1 ? '' : 's'} at mosque time${jamaatReminders.length === 1 ? '' : 's'} (${jamaatLabels.join(', ')}). ` : '')
            + jamaatNote
            + (armed > 0 ? `${armed} armed as Android alarms. ` : '')
            + (declined > 0 ? `${declined} not armed as alarms here (on the web they fire in the app while it is open).` : ''),
      );
      // The Reminders section lists prayer reminders too — tell it to
      // reload now that the sync replaced them.
      try { window.dispatchEvent(new CustomEvent('jss:reminders-changed')); } catch { /* non-browser render */ }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not sync prayer alarms.');
    } finally {
      setSyncing(false);
    }
  };

  if (loading) {
    return (
      <section aria-label="Prayer notifications" data-testid="prayer-notifications">
        <h2>Prayer notifications</h2>
        <p>Loading prayer settings…</p>
      </section>
    );
  }

  return (
    <section aria-label="Prayer notifications" data-testid="prayer-notifications">
      <h2>Prayer notifications</h2>
      <p>
        Prayer times come from Aladhan (api.aladhan.com) — they are calculated, never invented.
        On the Android app each enabled prayer is armed as an alarm and rings even when the app is closed.
        On the web there is no background delivery: times are shown here and in the morning briefing when you open the app.
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {prefs ? (
        <div>
          <fieldset>
            <legend>Notify me before</legend>
            {PRAYERS.map(({ key, label }) => (
              <label key={key}>
                <input
                  type="checkbox"
                  aria-label={`Notify for ${label}`}
                  checked={prefs[key]}
                  onChange={(e) => togglePrayer(key, e.target.checked)}
                />{' '}
                {label}
              </label>
            ))}
          </fieldset>
          <label>
            Lead time (minutes before azan)
            <input
              type="number"
              aria-label="Lead time in minutes"
              min={0}
              max={60}
              value={prefs.leadMinutes}
              onChange={(e) => setPrefs({ ...prefs, leadMinutes: Number(e.target.value) })}
            />
          </label>
          <label>
            Calculation method (blank = country default: Pakistan 1, otherwise 3)
            <input
              type="number"
              aria-label="Prayer calculation method"
              min={0}
              max={23}
              value={methodText}
              onChange={(e) => setMethodText(e.target.value)}
              placeholder="Country default"
            />
          </label>
          <label>
            Location mode
            <select
              aria-label="Location mode"
              value={prefs.locationMode}
              onChange={(e) => setPrefs({ ...prefs, locationMode: e.target.value as NotificationPreferences['locationMode'] })}
            >
              <option value="country">Country</option>
              <option value="city">City</option>
              <option value="coords">Coordinates</option>
            </select>
          </label>
          <label>
            City
            <input type="text" aria-label="City" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Karachi" />
          </label>
          <label>
            Country
            <input type="text" aria-label="Country" value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Pakistan" />
          </label>
          {prefs.locationMode === 'coords' ? (
            <>
              <label>
                Latitude
                <input type="number" aria-label="Latitude" value={latitude} onChange={(e) => setLatitude(e.target.value)} />
              </label>
              <label>
                Longitude
                <input type="number" aria-label="Longitude" value={longitude} onChange={(e) => setLongitude(e.target.value)} />
              </label>
            </>
          ) : null}
          <label>
            <input
              type="checkbox"
              aria-label="Notify for jamaat times"
              checked={prefs.jamaatNotify}
              onChange={(e) => setPrefs({ ...prefs, jamaatNotify: e.target.checked })}
            />{' '}
            Also notify for jamaat times (your mosque times from the Jamaat Times tool)
          </label>
          {prefs.jamaatNotify && jamaatLoaded && jamaatRows.length === 0 ? (
            <p role="note">{JAMAAT_NO_ROWS_COPY}</p>
          ) : null}
          {prefs.jamaatNotify && jamaatRows.length > 0 ? (
            <p>
              Your mosque times:{' '}
              {jamaatRows.map((row) => jamaatLabel(row.prayer.charAt(0).toUpperCase() + row.prayer.slice(1), row)).join(' · ')}.
              When you sync, each prayer with a mosque time is reminded at its jamaat time instead of the azan time.
            </p>
          ) : null}
          <fieldset>
            <legend>Community notifications</legend>
            <p>
              Choose which community activity lands in your Notification Center. Turning one off stops that
              notification from being created at all — nothing is queued for it. Notification messages show
              the other person&apos;s username, never their email address.
            </p>
            {SOCIAL_TOGGLES.map(({ key, label, hint }) => (
              <label key={key}>
                <input
                  type="checkbox"
                  aria-label={label}
                  checked={prefs[key] ?? true}
                  onChange={(e) => toggleSocial(key, e.target.checked)}
                />{' '}
                {label} — {hint}
              </label>
            ))}
          </fieldset>
          <div>
            <button type="button" onClick={() => void onSave()} disabled={saving}>
              {saving ? 'Saving…' : 'Save prayer settings'}
            </button>{' '}
            <button type="button" onClick={() => void onSync()} disabled={syncing}>
              {syncing ? 'Syncing…' : 'Sync prayer alarms'}
            </button>
          </div>
        </div>
      ) : null}
      {times?.ok && times.timings ? (
        <div>
          <h3>Today&apos;s prayer times{times.city ? ` — ${times.city}${times.country ? `, ${times.country}` : ''}` : ''}</h3>
          <p>
            Source: {times.attribution ?? 'Prayer times by Aladhan'}
            {times.hijriDate ? ` · ${times.hijriDate}` : ''}
            {times.methodName ? ` · Method: ${times.methodName}` : ''}
          </p>
          <ul>
            {PRAYERS.map(({ key, label }) => {
              const fire = times.schedule?.find((s) => s.prayer === key);
              // D2: per-prayer jamaat line, derived from the synced
              // schedule (what the server actually scheduled) + the
              // user's own jamaat rows. A jamaat row that the sync did
              // not turn into a jamaat reminder is shown as set-but-
              // not-scheduled — never as a reminder that does not exist.
              const row = prefs?.jamaatNotify ? jamaatRowForPrayer(jamaatRows, key) : null;
              const info = fire ? jamaatInfoOf(fire) : null;
              let jamaatLine = '';
              if (row && info?.isJamaat) {
                jamaatLine = ` · Jamaat at ${row.time} — ${info.mosque ?? row.mosque}`;
              } else if (row && fire) {
                jamaatLine = ` · Jamaat ${row.time} — ${row.mosque} is set, but this sync scheduled the azan time, not the jamaat time`;
              } else if (row && !fire) {
                jamaatLine = prefs?.[key]
                  ? ` · Jamaat ${row.time} — ${row.mosque} · not scheduled yet — sync prayer alarms`
                  : ` · Jamaat ${row.time} — ${row.mosque} (this prayer is off, so no reminder is scheduled)`;
              }
              return (
                <li key={key}>
                  {label}: {times.timings?.[key as keyof typeof times.timings] ?? '—'}
                  {fire ? ` · notify at ${new Date(fire.fireAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : prefs?.[key] ? ' · not scheduled yet — sync prayer alarms' : ''}
                  {jamaatLine}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {times && !times.ok ? <p role="alert">Prayer times unavailable: {times.message ?? 'the prayer-times service did not answer.'}</p> : null}
    </section>
  );
}

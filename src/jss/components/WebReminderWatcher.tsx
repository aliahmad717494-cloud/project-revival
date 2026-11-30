// @ts-nocheck
/**
 * Stage C3 (§2) — Web reminder watcher.
 *
 * Mirrors the morning-briefing once-a-minute check in App.tsx: while
 * the app is open and the user is signed in, poll the server's active
 * reminders once a minute; when one is due, show it in-app (via
 * onDue — App adds it to the conversation and speaks it) plus a Web
 * Notification when the browser permission is granted, then report
 * it fired so daily/weekly reminders advance and one-time reminders
 * become done. Renders nothing.
 *
 * Honest limit: this only fires while the app is open. A closed tab
 * cannot ring on the web — only the APK's Android alarms can.
 */
import { useEffect, useRef } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { UserApi, type ServerReminder } from '../modules/ai/settings-api';
import { dueReminders } from '../modules/notifications/notification-scheduling';
import { notificationPermissionState } from '../modules/notifications/notifications';

interface Props {
  fetchFn?: typeof fetch;
  baseUrl?: string;
  /** Called once per due reminder with its title + body. */
  onDue?: (reminder: ServerReminder) => void;
  /** Poll interval in ms (default 60_000, like the briefing check). */
  intervalMs?: number;
}

export default function WebReminderWatcher({ fetchFn, baseUrl = getApiBaseUrl(), onDue, intervalMs = 60_000 }: Props) {
  const firedRef = useRef(new Set<string>());
  const onDueRef = useRef(onDue);
  onDueRef.current = onDue;

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      if (cancelled) return;
      try {
        const api = new UserApi({ baseUrl, fetchFn });
        const res = await api.listReminders({ status: 'active', limit: 100 });
        const due = dueReminders(res.reminders ?? [], Date.now());
        for (const reminder of due) {
          if (cancelled || firedRef.current.has(reminder.id)) continue;
          firedRef.current.add(reminder.id);
          // Web Notification while the app is open, only when allowed.
          try {
            if (notificationPermissionState() === 'granted' && typeof Notification !== 'undefined') {
              // eslint-disable-next-line no-new
              new Notification(reminder.title, { body: reminder.body ?? undefined });
            }
          } catch { /* in-app delivery still happens below */ }
          onDueRef.current?.(reminder);
          try { await api.markReminderFired(reminder.id); } catch { /* best-effort */ }
        }
      } catch { /* reminder check is best-effort */ }
    };
    void check();
    const timer = window.setInterval(() => void check(), intervalMs);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [fetchFn, baseUrl, intervalMs]);

  return null;
}

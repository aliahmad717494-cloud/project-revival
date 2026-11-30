// @ts-nocheck
/**
 * #96 Reminder Manager panel — reads the SAME local store as the
 * existing create_reminder action (src/modules/reminders/reminders.ts).
 *
 * Stage C3 (§2): server reminders are now the primary surface (the
 * Reminders section, next to Profile): stored per user, with kinds,
 * repeats and APK alarms. This panel KEEPS the local list — reminders
 * added by voice before the server existed live only on this device —
 * and offers to move the ones with a readable time to the server.
 * Anything whose time cannot be read stays local and is listed as
 * such; nothing is silently dropped. No background push on the web —
 * a reminder appears when the app is open.
 */
import { useState } from 'react';
import { listReminders, completeReminder, type LocalReminder } from '../../modules/reminders/reminders';
import { gateBlockedMessage, reserveToolUse } from '../../modules/tools-s6/gate';
import { UserApi } from '../../modules/ai/settings-api';
import { migrateLocalReminders } from '../../modules/notifications/notification-scheduling';

export function ReminderPanel() {
  const [reminders, setReminders] = useState<LocalReminder[]>(() => listReminders());
  const [notice, setNotice] = useState('');
  const [migrating, setMigrating] = useState(false);

  const onComplete = (id: string) => {
    const gate = reserveToolUse('tool_reminder');
    if (!gate.allowed) { setNotice(gateBlockedMessage(gate, 'Reminder Manager')); return; }
    completeReminder(id);
    setReminders(listReminders());
  };

  const onMigrate = async () => {
    setMigrating(true);
    setNotice('');
    try {
      const api = new UserApi();
      const res = await migrateLocalReminders(api);
      setReminders(listReminders());
      setNotice(
        res.migrated > 0
          ? `${res.migrated} local reminder${res.migrated === 1 ? '' : 's'} moved to the server (see the Reminders section).`
          : 'No local reminders had a readable time, so nothing moved — they stay on this device.',
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Migration failed.');
    } finally {
      setMigrating(false);
    }
  };

  const open = reminders.filter((r) => !r.done);
  const done = reminders.filter((r) => r.done);
  return (
    <section aria-label="Reminder Manager" data-testid="reminder-panel">
      <h2>Reminder Manager</h2>
      <p>Your reminders on this device — added by voice (“remind me …”), managed here.</p>
      <p>Server reminders (with repeats and Android alarms) live in the Reminders section. Reminders below with a readable time can be moved there.</p>
      {open.length > 0 ? (
        <button type="button" onClick={() => void onMigrate()} disabled={migrating}>
          {migrating ? 'Moving…' : 'Move local reminders to server'}
        </button>
      ) : null}
      {notice ? <p role="alert">{notice}</p> : null}
      {open.length === 0 ? <p>No open reminders.</p> : (
        <ul>
          {open.map((r) => (
            <li key={r.id}>{r.text}{r.whenText ? ` (${r.whenText})` : ''} <button type="button" onClick={() => onComplete(r.id)}>Done</button></li>
          ))}
        </ul>
      )}
      {done.length > 0 ? <p>Completed ({done.length}): {done.map((r) => r.text).join(', ')}</p> : null}
    </section>
  );
}

export default ReminderPanel;

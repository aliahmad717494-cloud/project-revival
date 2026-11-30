// @ts-nocheck
/**
 * Action: set_alarm — REAL ringing alarm (§AG Stream 2, 20 Nov 2026).
 *
 * REPLACES the old parsed-only version (backed up to
 * ~/workspace/ali-ai-voice-agent-backup-ag-2026-11-20/stream-2/):
 * that version returned `unavailable` and scheduled nothing. This one
 * schedules a real alarm in tools-s2-service.ts: a Web Audio beep +
 * Notification while the tab is open, and — in the APK — an
 * AlarmManager alarm via JssLocationPlugin so it also rings
 * off-screen / on the lock screen. The outcome reports honestly
 * whether the native (APK) alarm was scheduled.
 *
 * WEB LIMIT (honest): with the tab closed the web alarm cannot ring.
 * The panel says so, and the voice reply says so too.
 *
 * New kinds handled here (coordinator adds them to parser.ts):
 * `list_alarms`, `cancel_alarm`.
 */
import type { ActionDefinition, ActionOutcome } from './types';
import { toolsS2 } from './tools-s2-service';
import { reserveToolUseClient } from './tools-s2-gate';

export const setAlarmAction: ActionDefinition = {
  name: 'set_alarm',
  intents: [
    'set_alarm',
    'list_alarms' as never,
    'cancel_alarm' as never,
  ],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd): ActionOutcome | Promise<ActionOutcome> => {
    if (cmd.kind === 'list_alarms') {
      const alarms = toolsS2().listAlarms();
      if (alarms.length === 0) return { status: 'done_locally', message: 'Koi alarm set nahi hai.' };
      const lines = alarms.map((a) => `${a.label} — ${a.nextFireAt ? new Date(a.nextFireAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : ''}${a.repeatDaily ? ' (daily)' : ''}`).join('; ');
      return { status: 'done_locally', message: `Alarms: ${lines}.` };
    }
    if (cmd.kind === 'cancel_alarm') {
      const id = (cmd as unknown as { alarmId?: string }).alarmId;
      if (!id) return { status: 'invalid', message: 'Kaunsa alarm cancel karna hai? Alarm list se id batayen ya panel se cancel karain.' };
      const ok = toolsS2().cancelAlarm(id);
      return ok
        ? { status: 'done_locally', message: 'Alarm cancel ho gaya.' }
        : { status: 'invalid', message: 'Woh alarm nahi mila — shayad pehle hi baj chuka ya cancel ho chuka hai.' };
    }
    if (cmd.kind !== 'set_alarm') return { status: 'invalid', message: 'Not a set_alarm command.' };
    const check = reserveToolUseClient('tool_alarm');
    if (!check.allowed) {
      return { status: 'unavailable', message: check.reason ?? 'Free plan daily limit reached for alarms.' };
    }
    const timeText = cmd.timeText;
    return toolsS2().scheduleAlarm(timeText, `Alarm ${timeText}`).then((entry) => {
      if (!entry) {
        return {
          status: 'invalid',
          message: `"${timeText}" samajh nahi aaya — waqt batayen, jaise "7:30 am" ya "19:30". Koi alarm set nahi hua.`,
        };
      }
      const when = new Date(entry.nextFireAt).toLocaleString('en-US', {
        weekday: 'short', hour: 'numeric', minute: '2-digit',
      });
      const native = entry.nativeScheduled
        ? 'APK alarm bhi schedule ho gaya hai — screen off / lock par bhi bajega.'
        : 'Web par alarm sirf tab khula ho to bajta hai; APK mein background mein bhi bajta hai.';
      return {
        status: 'done_locally',
        message: `Alarm set — ${entry.label}, ${when}${entry.repeatDaily ? ' (rozana)' : ''}. ${native}`,
      };
    });
  },
};

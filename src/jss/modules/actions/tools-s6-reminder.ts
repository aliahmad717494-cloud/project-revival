// @ts-nocheck
/**
 * Tools §AG Stream 6 — #96 Reminder Manager voice actions (list /
 * complete). Adding stays the existing create_reminder action
 * (src/modules/actions/create-reminder.ts); this module only reads
 * back and completes the same local store (src/modules/reminders/
 * reminders.ts) — nothing is rebuilt. Completions are counted
 * against the client-side Free gate (tool_reminder, 10/day); listing
 * is not counted.
 *
 * NOTE (coordinator): the ParsedCommand union in parser.ts gains
 * list_reminders / complete_reminder; until then the intents below
 * are cast.
 */
import type { ActionDefinition, ActionContext, ActionOutcome } from './types';
import type { ParsedCommand } from '../command-engine/parser';
import { listReminders, completeReminder } from '../reminders/reminders';
import { reserveToolUse } from '../tools-s6/gate';
import { s6, fill } from './tools-s6-strings';

type S6Cmd = { kind: string; text?: string };
const asKinds = (kinds: string[]) => kinds as unknown as ParsedCommand['kind'][];

function langOf(ctx?: ActionContext): { lang: 'en' | 'ur'; variant: 'script' | 'roman' } {
  return { lang: ctx?.language === 'ur' ? 'ur' : 'en', variant: ctx?.variant === 'roman' ? 'roman' : 'script' };
}

export const listRemindersAction: ActionDefinition = {
  name: 'tools_s6_list_reminders',
  intents: asKinds(['list_reminders']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    if ((cmd as unknown as S6Cmd).kind !== 'list_reminders') return { status: 'invalid', message: 'Not a list_reminders command.' };
    const { lang, variant } = langOf(ctx);
    const open = listReminders().filter((r) => !r.done);
    if (open.length === 0) return { status: 'done_locally', message: s6('reminders_empty', lang, variant) };
    const shown = open.slice(0, 10);
    const list = shown.map((r, i) => `${i + 1}. ${r.text}${r.whenText ? ` (${r.whenText})` : ''}`).join('; ');
    const extra = open.length > 10 ? ` (+${open.length - 10} more)` : '';
    return { status: 'done_locally', message: fill(s6('reminders_list', lang, variant), { list: list + extra }) };
  },
};

export const completeReminderAction: ActionDefinition = {
  name: 'tools_s6_complete_reminder',
  intents: asKinds(['complete_reminder']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    const c = cmd as unknown as S6Cmd;
    if (c.kind !== 'complete_reminder') return { status: 'invalid', message: 'Not a complete_reminder command.' };
    const { lang, variant } = langOf(ctx);
    const needle = (c.text ?? '').trim().toLowerCase();
    const match = listReminders().find((r) => !r.done && r.text.toLowerCase().includes(needle));
    if (!needle || !match) return { status: 'done_locally', message: fill(s6('reminder_not_found', lang, variant), { text: c.text ?? '' }) };
    const gate = reserveToolUse('tool_reminder', ctx?.now);
    if (!gate.allowed) {
      return { status: 'unavailable', message: fill(s6('gate_limit', lang, variant), { feature: 'Reminder Manager', limit: gate.limit }) };
    }
    completeReminder(match.id);
    return { status: 'done_locally', message: fill(s6('reminder_done', lang, variant), { text: match.text }) };
  },
};

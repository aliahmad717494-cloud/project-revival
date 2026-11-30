// @ts-nocheck
/** Action: get_date — device-clock intent, local only. The date comes
 *  from the device calendar at run time (no backend, nothing invented).
 *
 *  Stream 6 follow-up to Stream 3's parser fix: honour the parser's
 *  `dateText` slot when present. A bare-date follow-up ("aur parso?")
 *  resolves in the parser to an offset date (parso → Tuesday,
 *  November 17, 2026) — the action must speak THAT date, not
 *  recompute today. When the slot is absent (or blank) it falls back
 *  to today from the device clock, exactly as before. */
import { formatDeviceDate } from './device-clock';
import type { ActionDefinition, ActionOutcome } from './types';

export const getDateAction: ActionDefinition = {
  name: 'get_date',
  intents: ['get_date'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    if (cmd.kind !== 'get_date') return { status: 'invalid', message: 'Not a get_date command.' };
    const slot = cmd.dateText?.trim();
    const value = slot ? slot : formatDeviceDate(ctx.now ?? new Date());
    return {
      status: 'done_locally',
      message: slot ? `That date is ${value}.` : `Today is ${value}.`,
      value,
    };
  },
};

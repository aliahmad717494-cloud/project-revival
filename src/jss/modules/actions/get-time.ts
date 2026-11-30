// @ts-nocheck
/** Action: get_time — device-clock intent, local only. The time comes
 *  from the device clock at run time (no backend, nothing invented).
 *  The value is returned in the outcome so the turn processor speaks
 *  the same value the action computed. */
import { formatDeviceTime } from './device-clock';
import type { ActionDefinition, ActionOutcome } from './types';

export const getTimeAction: ActionDefinition = {
  name: 'get_time',
  intents: ['get_time'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    if (cmd.kind !== 'get_time') return { status: 'invalid', message: 'Not a get_time command.' };
    const value = formatDeviceTime(ctx.now ?? new Date());
    return { status: 'done_locally', message: `The time is ${value}.`, value };
  },
};

// @ts-nocheck
/** Action: create_reminder — the ONE real local write (localStorage,
 *  this device only). No TXS sync. The contract payload is still built
 *  + validated so the Phase 4 transport can reuse it as-is.
 *
 *  INTEGRATION NOTE: App.tsx today ALSO calls `addReminder()` itself
 *  after `executeCommand()` — when the integration stream wires App to
 *  `processTurn`, that direct call MUST be removed, or every reminder
 *  will be saved twice. */
import { buildAction, validateContract } from '../integration/contracts';
import { addReminder } from '../reminders/reminders';
import type { ActionDefinition, ActionOutcome } from './types';

export const createReminderAction: ActionDefinition = {
  name: 'create_reminder',
  intents: ['create_reminder'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd): ActionOutcome => {
    if (cmd.kind !== 'create_reminder') return { status: 'invalid', message: 'Not a create_reminder command.' };
    const action = buildAction('create_reminder', { text: cmd.text, remindAt: null });
    const validation = validateContract('create_reminder', action.payload);
    if (!validation.ok) {
      return { status: 'invalid', message: `Invalid create_reminder: ${validation.errors.join('; ')}` };
    }
    addReminder(cmd.text, cmd.whenText);
    return {
      status: 'saved_locally',
      message: `Reminder “${cmd.text}”${cmd.whenText ? ` at ${cmd.whenText}` : ''} saved locally on this device. TXS sync is not connected yet.`,
    };
  },
};

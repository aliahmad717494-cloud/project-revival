// @ts-nocheck
/** Action: greeting — no action needed. Kept as a registry entry so
 *  the turn processor routes every parsed kind through the registry. */
import type { ActionDefinition, ActionOutcome } from './types';

export const greetingAction: ActionDefinition = {
  name: 'greeting',
  intents: ['greeting'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (): ActionOutcome => ({ status: 'saved_locally', message: 'Greeting — no action needed.' }),
};

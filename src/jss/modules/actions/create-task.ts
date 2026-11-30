// @ts-nocheck
/** Action: create_task — TXS-backed via the Stream 8 transport
 *  (integration/transport.ts + mapping.ts → TXS `createTask`).
 *  Sync honest `not_connected` while unconnected (no token, or the Null
 *  transport); a live call returns a Promise — run it via
 *  `executeCommandAsync` / `processTurn`. A success is `done_remote`
 *  with the TXS result; nothing is ever reported saved that was not. */
import { buildAction, validateContract } from '../integration/contracts';
import { getTxsAccessToken } from '../integration/auth';
import { executeTxsContract } from '../integration/mapping';
import { getTxsTransport } from '../integration/transport';
import type { ActionDefinition, ActionOutcome } from './types';

export const createTaskAction: ActionDefinition = {
  name: 'create_task',
  intents: ['create_task'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: (cmd, ctx): ActionOutcome | Promise<ActionOutcome> => {
    if (cmd.kind !== 'create_task') return { status: 'invalid', message: 'Not a create_task command.' };
    const action = buildAction('create_task', { title: cmd.title });
    const validation = validateContract('create_task', action.payload);
    if (!validation.ok) {
      return { status: 'invalid', message: `Invalid create_task: ${validation.errors.join('; ')}` };
    }
    const accessToken = getTxsAccessToken();
    if (getTxsTransport().kind === 'null' || !accessToken) {
      return {
        status: 'not_connected',
        message: !accessToken
          ? 'TXS sign-in is needed: sign in to TXS / Tempo with your own account and paste your access token in Settings → Commands & Integrations → TXS / Tempo connection. Nothing was saved to TXS.'
          : 'TXS / Tempo is not connected: no TXS endpoint is configured on the voice-agent server. This intent was parsed locally only and nothing was saved to TXS.',
      };
    }
    return executeTxsContract('create_task', action.payload, {
      accessToken, now: ctx?.now, title: cmd.title,
    });
  },
};

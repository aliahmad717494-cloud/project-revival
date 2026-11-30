// @ts-nocheck
/** Action: get_daily_summary — TXS-backed via the Stream 8 transport
 *  (integration/transport.ts + mapping.ts → TXS `getDailySummary`,
 *  rule-based, computed live from the signed-in user's own records).
 *  Works without migrations 0010/0011 (assignments + manual events
 *  simply read empty until those exist). No summary is ever invented:
 *  without a token or endpoint the outcome is `not_connected`. */
import { buildAction, validateContract } from '../integration/contracts';
import { getTxsAccessToken } from '../integration/auth';
import { executeTxsContract } from '../integration/mapping';
import { getTxsTransport } from '../integration/transport';
import type { ActionDefinition, ActionOutcome } from './types';

export const getDailySummaryAction: ActionDefinition = {
  name: 'get_daily_summary',
  intents: ['get_daily_summary'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: (cmd, ctx): ActionOutcome | Promise<ActionOutcome> => {
    if (cmd.kind !== 'get_daily_summary') return { status: 'invalid', message: 'Not a get_daily_summary command.' };
    const action = buildAction('get_daily_summary', {});
    const validation = validateContract('get_daily_summary', action.payload);
    if (!validation.ok) {
      return { status: 'invalid', message: `Invalid get_daily_summary: ${validation.errors.join('; ')}` };
    }
    const accessToken = getTxsAccessToken();
    if (getTxsTransport().kind === 'null' || !accessToken) {
      return {
        status: 'not_connected',
        message: !accessToken
          ? 'TXS sign-in is needed: sign in to TXS / Tempo with your own account and paste your access token in Settings → Commands & Integrations → TXS / Tempo connection. No summary was read.'
          : 'TXS / Tempo is not connected: no TXS endpoint is configured on the voice-agent server. This intent was parsed locally only and no summary was read.',
      };
    }
    return executeTxsContract('get_daily_summary', action.payload, {
      accessToken, now: ctx?.now,
    });
  },
};

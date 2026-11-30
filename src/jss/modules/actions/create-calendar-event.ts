// @ts-nocheck
/** Action: create_calendar_event — TXS-backed via the Stream 8 transport
 *  (integration/transport.ts + mapping.ts → TXS `createCalendarEvent`).
 *  `startAt` is the current time: times stay as raw text (`whenText`)
 *  and are passed through unparsed (design §6.4) — the payload never
 *  invents a start time from text.
 *  LIVE LIMIT (honest, not hidden): TXS answers MIGRATION_NOT_APPLIED
 *  until migration 0011 creates the `calendar_events` table. 0011 is
 *  reviewed but NOT applied — see docs/TXS-CONNECTION.md. The mapping
 *  is ready; the call itself reports that failure, never a fake save. */
import { buildAction, validateContract } from '../integration/contracts';
import { getTxsAccessToken } from '../integration/auth';
import { executeTxsContract } from '../integration/mapping';
import { getTxsTransport } from '../integration/transport';
import type { ActionDefinition, ActionOutcome } from './types';

export const createCalendarEventAction: ActionDefinition = {
  name: 'create_calendar_event',
  intents: ['create_calendar_event'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: (cmd, ctx): ActionOutcome | Promise<ActionOutcome> => {
    if (cmd.kind !== 'create_calendar_event') return { status: 'invalid', message: 'Not a create_calendar_event command.' };
    const action = buildAction('create_calendar_event', { title: cmd.title, startAt: new Date().toISOString() });
    const validation = validateContract('create_calendar_event', action.payload);
    if (!validation.ok) {
      return { status: 'invalid', message: `Invalid create_calendar_event: ${validation.errors.join('; ')}` };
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
    return executeTxsContract('create_calendar_event', action.payload, {
      accessToken, now: ctx?.now, title: cmd.title,
    });
  },
};

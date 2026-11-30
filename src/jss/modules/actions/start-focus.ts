// @ts-nocheck
/**
 * Action: start_focus — TXS-backed when connected, LOCAL timer fallback
 * (§AG Stream 2, 20 Nov 2026).
 *
 * TXS path UNCHANGED: when a TXS access token is configured, the
 * session is started in TXS / Tempo exactly as before.
 *
 * NEW (§AG): when TXS is NOT connected, instead of only reporting
 * `not_connected`, a LOCAL focus timer starts on this device
 * (tools-s2-service.ts — Pomodoro, rings on completion while the tab
 * is open). The reply says plainly which one happened, so the user is
 * never misled into thinking a TXS session started.
 */
import { buildAction, validateContract } from '../integration/contracts';
import { getTxsAccessToken } from '../integration/auth';
import { executeTxsContract } from '../integration/mapping';
import { getTxsTransport } from '../integration/transport';
import { toolsS2 } from './tools-s2-service';
import { reserveToolUseClient } from './tools-s2-gate';
import type { ActionDefinition, ActionOutcome } from './types';

export const startFocusAction: ActionDefinition = {
  name: 'start_focus',
  intents: ['start_focus'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: (cmd, ctx): ActionOutcome | Promise<ActionOutcome> => {
    if (cmd.kind !== 'start_focus') return { status: 'invalid', message: 'Not a start_focus command.' };
    const action = buildAction('start_focus', { minutes: cmd.minutes });
    const validation = validateContract('start_focus', action.payload);
    if (!validation.ok) {
      return { status: 'invalid', message: `Invalid start_focus: ${validation.errors.join('; ')}` };
    }
    const accessToken = getTxsAccessToken();
    if (getTxsTransport().kind === 'null' || !accessToken) {
      // §AG Stream 2 — LOCAL focus timer fallback: TXS is not
      // connected, so start the timer on this device instead of
      // doing nothing. The message names it as LOCAL, never TXS.
      const check = reserveToolUseClient('tool_focus');
      if (!check.allowed) {
        return {
          status: 'unavailable',
          message: check.reason ?? 'Free plan daily limit reached for the focus timer.',
        };
      }
      const minutes = cmd.minutes ?? 25;
      toolsS2().startFocus(minutes, 5);
      return {
        status: 'done_locally',
        message: `TXS / Tempo connected nahi hai, is liye LOCAL focus timer shuru kar diya — ${minutes} minutes, is device par. TXS mein koi session start nahi hua. Tab khula rakhen taake khatam hone par alarm baje.`,
      };
    }
    return executeTxsContract('start_focus', action.payload, {
      accessToken, now: ctx?.now, minutes: cmd.minutes ?? undefined,
    });
  },
};

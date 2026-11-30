// @ts-nocheck
/** Action: stop — the stop intent IS the confirmation (design §8.3).
 *  Local, no confirmation needed. The action itself only reports
 *  `done_locally`; cancelling TTS / ending the command session is the
 *  integration stream's job (App calls `tts.cancel()` + the machine's
 *  `stopAll()` when it sees this outcome).
 *
 * Stream 3 (§A5) — the action now also aborts a pending send when
 * the context carries `abortPendingSend` (App wires it to the
 * AbortController of the in-flight AI chat fetch), so "stop" kills
 * TTS + the pending send together. The full stop (STT abort, speak
 * token invalidation, pending-confirmation clear) stays in App's
 * `stopAll()` + `stopEverything()` (modules/voice/stop.ts); this
 * action only ever calls the handles it is given, never the machine. */
import type { ActionDefinition, ActionOutcome } from './types';

export const stopAction: ActionDefinition = {
  name: 'stop',
  intents: ['stop'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    if (cmd.kind !== 'stop') return { status: 'invalid', message: 'Not a stop command.' };
    ctx.tts?.cancel();
    try {
      ctx.abortPendingSend?.();
    } catch {
      /* a failing abort handle must never turn a stop into an error */
    }
    return { status: 'done_locally', message: 'Stopping.' };
  },
};

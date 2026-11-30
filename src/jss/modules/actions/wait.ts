// @ts-nocheck
/** Action: wait — the WAIT/PAUSE intent (Stream 6 completion round).
 *  Local, no confirmation needed. Distinct from `stop` by design:
 *  - `stop` ends the command session (the integration stream calls
 *    `stopAll()` / the machine's `stop` event when it sees it).
 *  - `wait` PAUSES the current turn and KEEPS the session alive: it
 *    cancels any speech in progress (same TTS primitive as `stop`)
 *    and returns `done_locally`. It NEVER triggers a machine `stop`
 *    event — App routes the wait reply's `reply-end` into Continuous
 *    Conversation, so the next utterance needs no wake phrase and the
 *    silence timer, not a session end, decides when to stand by.
 *  The action itself only reports `done_locally`; ending or keeping
 *  the session is the integration stream's job. */
import type { ActionDefinition, ActionOutcome } from './types';

export const waitAction: ActionDefinition = {
  name: 'wait',
  intents: ['wait'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    if (cmd.kind !== 'wait') return { status: 'invalid', message: 'Not a wait command.' };
    ctx.tts?.cancel();
    return { status: 'done_locally', message: 'Pausing — session kept alive.' };
  },
};

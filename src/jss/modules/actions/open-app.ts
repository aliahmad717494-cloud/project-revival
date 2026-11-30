// @ts-nocheck
/** Action: open_app — "Hey Ali, open TikTok" (§AL Stream 2, 21 Nov 2026).
 *
 * The parser resolves the spoken name to a known app (catalogue in
 * ondevice-answers/open-app.ts); this action opens it — native
 * bridge in the APK, web fallback in the browser — and reports
 * honestly HOW it opened. An unknown app never reaches here (the
 * parser returns `unknown` for it, never a guessed package).
 * Async (the native bridge is async) — run via `executeCommandAsync`
 * / `processTurn`. */
import { openAppOnDevice } from '../ondevice-answers/open-app';
import type { ActionDefinition, ActionOutcome } from './types';

export const openAppAction: ActionDefinition = {
  name: 'open_app',
  intents: ['open_app'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: async (cmd, _ctx): Promise<ActionOutcome> => {
    if (cmd.kind !== 'open_app') return { status: 'invalid', message: 'Not an open_app command.' };
    const outcome = await openAppOnDevice(
      { entry: cmd.entry, query: cmd.query ?? undefined },
      {
        openUrl: (url: string) => {
          // The turn runs in the browser: a voice turn is not a user
          // gesture, so window.open may be blocked — report that
          // honestly instead of claiming the app opened.
          try {
            if (typeof window !== 'undefined' && typeof window.open === 'function') {
              const win = window.open(url, '_blank', 'noopener');
              return win !== null;
            }
          } catch {
            return false;
          }
          return false;
        },
      },
    );
    if (outcome.opened) return { status: 'done_locally', message: outcome.note };
    return { status: 'unavailable', message: outcome.note };
  },
};

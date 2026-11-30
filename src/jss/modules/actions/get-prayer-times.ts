// @ts-nocheck
/** Action: get_prayer_times — LIVE via the local chat server
 *  (GET /api/v1/info/prayer-times → Aladhan, free, no key, server-side
 *  fetch). No timetable is ever invented: when the server or the
 *  upstream is unreachable the outcome is `unavailable` with an honest
 *  message. Async — run via `executeCommandAsync` / `processTurn`. */
import { buildAction, validateContract } from '../integration/contracts';
import { getPrayerTimesInfo } from '../info/info-client';
import type { ActionDefinition, ActionOutcome } from './types';

export const getPrayerTimesAction: ActionDefinition = {
  name: 'get_prayer_times',
  intents: ['get_prayer_times'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    if (cmd.kind !== 'get_prayer_times') return { status: 'invalid', message: 'Not a get_prayer_times command.' };
    const action = buildAction('get_prayer_times', { place: cmd.place });
    const validation = validateContract('get_prayer_times', action.payload);
    if (!validation.ok) {
      return { status: 'invalid', message: `Invalid get_prayer_times: ${validation.errors.join('; ')}` };
    }
    const res = await getPrayerTimesInfo(cmd.place, {
      baseUrl: ctx?.infoBaseUrl,
      fetchFn: ctx?.infoFetch,
    });
    if (res.ok) return { status: 'done_locally', message: res.summary };
    return { status: 'unavailable', message: res.message };
  },
};

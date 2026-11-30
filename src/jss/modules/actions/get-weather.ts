// @ts-nocheck
/** Action: get_weather — LIVE via the local chat server
 *  (GET /api/v1/info/weather → Open-Meteo, free, no key, server-side
 *  fetch), with an ON-DEVICE fallback (§AL Stream 2, 21 Nov 2026):
 *  when the server is unreachable the action fetches Open-Meteo /
 *  wttr.in directly from the device instead of dying on
 *  "Chat backend unavailable". No forecast is ever invented: when
 *  both the server and the on-device sources fail the outcome is
 *  `unavailable` with an honest message. Async — run via
 *  `executeCommandAsync` / `processTurn`. */
import { buildAction, validateContract } from '../integration/contracts';
import { getWeatherInfo } from '../info/info-client';
import { fetchWeatherOnDevice } from '../ondevice-answers/weather';
import type { ActionDefinition, ActionOutcome } from './types';

export const getWeatherAction: ActionDefinition = {
  name: 'get_weather',
  intents: ['get_weather'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    if (cmd.kind !== 'get_weather') return { status: 'invalid', message: 'Not a get_weather command.' };
    const action = buildAction('get_weather', { place: cmd.place });
    const validation = validateContract('get_weather', action.payload);
    if (!validation.ok) {
      return { status: 'invalid', message: `Invalid get_weather: ${validation.errors.join('; ')}` };
    }
    const res = await getWeatherInfo(cmd.place, {
      baseUrl: ctx?.infoBaseUrl,
      fetchFn: ctx?.infoFetch,
    });
    if (res.ok) return { status: 'done_locally', message: res.summary };
    // §AL: no backend reachable — answer on-device instead of
    // leaving the user with "backend unavailable".
    const onDevice = await fetchWeatherOnDevice(cmd.place, {
      fetchFn: ctx?.onDeviceFetch ?? globalThis.fetch,
    });
    if (onDevice.ok) return { status: 'done_locally', message: onDevice.summary };
    return {
      status: 'unavailable',
      message: `${res.message} I also tried on this device, but ${onDevice.message}`,
    };
  },
};

// @ts-nocheck
/** Action: get_qibla_direction — LIVE via the local chat server
 *  (POST /api/v1/phase21/run, feature p21_qibla_direction → Aladhan
 *  Qibla API, free, no key; local great-circle fallback when Aladhan
 *  is unreachable). The place comes from the voice command
 *  ("qibla direction in Lahore"); with no place the server uses its
 *  default city and NAMES it in the answer, so the direction is never
 *  presented for the wrong city. Async — run via `executeCommandAsync`
 *  / `processTurn`. */
import { getApiBaseUrl } from '../config';
import type { ActionDefinition, ActionOutcome } from './types';

function formatSummary(body: any): string | null {
  if (body?.ok !== true || !Array.isArray(body?.lines)) return null;
  const get = (label: string) => body.lines.find((l: any) => l?.label === label)?.value;
  const direction = get('Direction');
  const place = get('Place');
  if (typeof direction !== 'string') return null;
  return `Qibla is ${direction}${place ? ` from ${place}` : ''}.`;
}

export const getQiblaDirectionAction: ActionDefinition = {
  name: 'get_qibla_direction',
  intents: ['get_qibla_direction'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    if (cmd.kind !== 'get_qibla_direction') return { status: 'invalid', message: 'Not a get_qibla_direction command.' };
    const baseUrl = ctx?.infoBaseUrl ?? getApiBaseUrl();
    const fetchFn = ctx?.infoFetch ?? globalThis.fetch;
    let res: Response;
    try {
      res = await fetchFn(`${baseUrl}/phase21/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feature: 'p21_qibla_direction', input: cmd.place ? { city: cmd.place } : {} }),
      });
    } catch {
      return { status: 'unavailable', message: 'Qibla direction ke liye chat backend available nahi hai — kuch der baad dobara koshish karain.' };
    }
    let body: any = null;
    try { body = await res.json(); } catch { body = null; }
    if (!res.ok || !body?.ok) {
      const message = typeof body?.error?.message === 'string' && body.error.message
        ? body.error.message
        : 'Qibla direction abhi maloom nahi ho saki — dobara koshish karain.';
      return { status: 'unavailable', message };
    }
    const summary = formatSummary(body);
    if (!summary) return { status: 'unavailable', message: 'Qibla direction abhi maloom nahi ho saki — dobara koshish karain.' };
    return { status: 'done_locally', message: summary };
  },
};

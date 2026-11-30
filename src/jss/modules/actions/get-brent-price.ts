// @ts-nocheck
/** Action: get_brent_price — LIVE Brent crude from the server's own
 *  daily-values cache (POST /api/v1/phase21/run, feature
 *  p21_brent_price). The answer ALWAYS carries the full L7
 *  financial-advice disclaimer (Phase 17 gap: the board had it, the
 *  voice path did not). When no price is cached the outcome is
 *  `unavailable` — never a guessed price. Async — run via
 *  `executeCommandAsync` / `processTurn`. */
import { getApiBaseUrl } from '../config';
import type { ActionDefinition, ActionOutcome } from './types';

function formatSummary(body: any): string | null {
  if (body?.ok !== true || !Array.isArray(body?.lines)) return null;
  const get = (label: string) => body.lines.find((l: any) => l?.label === label)?.value;
  const price = get('Price');
  if (typeof price !== 'string') return null;
  const note = typeof body.note === 'string' ? ` ${body.note}` : '';
  return `Brent crude oil is ${price} today.${note}`;
}

export const getBrentPriceAction: ActionDefinition = {
  name: 'get_brent_price',
  intents: ['get_brent_price'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    if (cmd.kind !== 'get_brent_price') return { status: 'invalid', message: 'Not a get_brent_price command.' };
    const baseUrl = ctx?.infoBaseUrl ?? getApiBaseUrl();
    const fetchFn = ctx?.infoFetch ?? globalThis.fetch;
    let res: Response;
    try {
      res = await fetchFn(`${baseUrl}/phase21/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feature: 'p21_brent_price', input: {} }),
      });
    } catch {
      return { status: 'unavailable', message: 'Brent oil price ke liye chat backend available nahi hai — kuch der baad dobara koshish karain.' };
    }
    let body: any = null;
    try { body = await res.json(); } catch { body = null; }
    if (!res.ok || !body?.ok) {
      const message = typeof body?.error?.message === 'string' && body.error.message
        ? body.error.message
        : 'Brent oil price abhi maloom nahi ho saka — dobara koshish karain.';
      return { status: 'unavailable', message };
    }
    const summary = formatSummary(body);
    if (!summary) return { status: 'unavailable', message: 'Brent oil price abhi maloom nahi ho saka — dobara koshish karain.' };
    return { status: 'done_locally', message: summary };
  },
};

// @ts-nocheck
/** Action: get_dollar_price — LIVE USD → the user's currency
 *  (P6 gaps, 25 Nov 2026; was USD → PKR only, §AL Stream 2).
 *
 *  Backend-first: GET /api/v1/info/dollar on the chat server (which
 *  itself calls ExchangeRate-API, free, no key) with
 *  `?currency=<the user's ISO code>` — the server answers from the
 *  SAME cached daily snapshot (USD→PKR is the default when no
 *  currency is asked for). When no backend is reachable the action
 *  fetches ExchangeRate-API directly from the device
 *  (ondevice-answers/dollar.ts: v6, then v4) for the same currency
 *  instead of dying on "Chat backend unavailable". The rate is a
 *  DAILY snapshot, not intraday — every answer carries source +
 *  snapshot date + the financial-advice disclaimer. A failure never
 *  invents a rate. USD users need no conversion (rate 1, answered
 *  without a fetch by the on-device path; the backend answers the
 *  same). Pakistan keeps the exact historical wording ("as per the
 *  Pakistani market"); other currencies get the same disclaimer
 *  without that claim.
 *  Async — run via `executeCommandAsync` / `processTurn`. */
import { getApiBaseUrl } from '../config';
import { fetchDollarOnDevice, dollarDisclaimer } from '../ondevice-answers/dollar';
import { currencyCodeForCountry, formatMoney } from '../currency/country-currency';
import type { ActionDefinition, ActionOutcome } from './types';

const DOLLAR_TIMEOUT_MS = 8000;

interface BackendDollarBody {
  ok?: unknown;
  available?: unknown;
  rate?: unknown;
  currency?: unknown;
  date?: unknown;
  source?: unknown;
  updatedAt?: unknown;
  message?: unknown;
}

/** The currency to answer in for this turn: the user's signup
 *  country mapped to its ISO code, defaulting to PKR when the
 *  country is unknown or unmapped (the pre-P6 answer). */
export function dollarCurrencyFor(locationCountry: string | null | undefined): string {
  return currencyCodeForCountry(locationCountry) ?? 'PKR';
}

function formatBackendSummary(body: BackendDollarBody, currency: string): string | null {
  if (body.ok !== true || body.available !== true) return null;
  if (typeof body.rate !== 'number' || !Number.isFinite(body.rate) || body.rate <= 0) return null;
  const date = typeof body.date === 'string' && body.date ? body.date : null;
  const dateLabel = date
    ? new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    : null;
  if (currency === 'USD') {
    return (
      '1 US dollar is 1 US dollar — your currency is the US dollar, so no conversion applies. ' +
      dollarDisclaimer(currency)
    );
  }
  const rateText = `1 US dollar is ${formatMoney(body.rate, currency)}`;
  return (
    `${rateText} today (ExchangeRate-API daily snapshot${dateLabel ? `, ${dateLabel}` : ''}). ` +
    dollarDisclaimer(currency)
  );
}

export const getDollarPriceAction: ActionDefinition = {
  name: 'get_dollar_price',
  intents: ['get_dollar_price'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    if (cmd.kind !== 'get_dollar_price') return { status: 'invalid', message: 'Not a get_dollar_price command.' };
    const currency = dollarCurrencyFor(ctx?.locationCountry);
    // 1. Backend first (same route the Prices Board uses).
    const baseUrl = ctx?.infoBaseUrl ?? getApiBaseUrl();
    const fetchFn = ctx?.infoFetch ?? globalThis.fetch;
    if (typeof fetchFn === 'function') {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), DOLLAR_TIMEOUT_MS);
        try {
          const res = await fetchFn(`${baseUrl}/info/dollar?currency=${encodeURIComponent(currency)}`, { signal: controller.signal });
          if (res && res.ok) {
            const body = (await res.json()) as BackendDollarBody;
            const summary = formatBackendSummary(body, currency);
            if (summary) return { status: 'done_locally', message: summary };
          }
        } finally {
          clearTimeout(timer);
        }
      } catch {
        // Backend unreachable — fall through to the on-device path.
      }
    }
    // 2. No backend reachable — answer on-device, same currency.
    const onDevice = await fetchDollarOnDevice({
      fetchFn: ctx?.onDeviceFetch ?? globalThis.fetch,
      currency,
    });
    if (onDevice.ok) return { status: 'done_locally', message: onDevice.summary };
    return { status: 'unavailable', message: onDevice.message };
  },
};

// @ts-nocheck
/** Action: get_fuel_price — LIVE via the local chat server
 *  (GET /api/v1/info/fuel-prices → OGRA-notified prices via the free
 *  oilprices.pk mirror, no key, server-side fetch; Pakistan only). No
 *  price is ever invented: when the server or the upstream is
 *  unreachable the outcome is `unavailable` with an honest message.
 *
 *  P6 gaps (25 Nov 2026): the action is now country-aware through
 *  `ActionContext.locationCountry` (the signed-in user's signup
 *  country, wired by App → processTurn). Fuel prices I can check are
 *  Pakistan-only — OGRA is Pakistan's regulator and no free verified
 *  fuel-price source exists for any other country (the US EIA needs a
 *  registered key; GasBuddy has no free API) — so a non-Pakistan user
 *  is told that honestly instead of being quoted Pakistan's price.
 *  When the country is unknown (signed out / legacy session) the
 *  Pakistan price is still quoted, labelled "in Pakistan", exactly
 *  as before — never silently re-labelled as the user's price.
 *  Async — run via `executeCommandAsync` / `processTurn`. */
import { buildAction, validateContract } from '../integration/contracts';
import { getFuelPriceInfo } from '../info/info-client';
import { countryNameForCode } from '../ai/countries';
import type { ActionDefinition, ActionOutcome } from './types';

export const FUEL_PAKISTAN_ONLY_MESSAGE =
  'Fuel prices I can check are Pakistan-only — the price comes from Pakistan\u2019s OGRA notification, and I don\u2019t have a verified free fuel-price source for your country, so I won\u2019t guess one.';

export function fuelCountryMessage(locationCountry: string | null | undefined): string | null {
  const code = locationCountry?.trim().toUpperCase() ?? '';
  if (!code || code === 'PK') return null;
  const name = countryNameForCode(code) ?? code;
  return (
    `Fuel prices I can check are Pakistan-only — the price comes from Pakistan\u2019s OGRA notification, ` +
    `and I don\u2019t have a verified free fuel-price source for ${name}, so I won\u2019t quote Pakistan\u2019s price as yours.`
  );
}

export const getFuelPriceAction: ActionDefinition = {
  name: 'get_fuel_price',
  intents: ['get_fuel_price'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    if (cmd.kind !== 'get_fuel_price') return { status: 'invalid', message: 'Not a get_fuel_price command.' };
    const notAvailable = fuelCountryMessage(ctx?.locationCountry);
    if (notAvailable) return { status: 'unavailable', message: notAvailable };
    const action = buildAction('get_fuel_price', { fuel: cmd.fuel, country: 'PK' });
    const validation = validateContract('get_fuel_price', action.payload);
    if (!validation.ok) {
      return { status: 'invalid', message: `Invalid get_fuel_price: ${validation.errors.join('; ')}` };
    }
    const res = await getFuelPriceInfo(cmd.fuel, {
      baseUrl: ctx?.infoBaseUrl,
      fetchFn: ctx?.infoFetch,
    });
    if (res.ok) return { status: 'done_locally', message: res.summary };
    return { status: 'unavailable', message: res.message };
  },
};

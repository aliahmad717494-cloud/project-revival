// @ts-nocheck
/**
 * Tools §AG Stream 3 — voice actions, unit converters (#37–#43).
 *
 * COORDINATOR WIRING: see tools-s3-fitness.ts header.
 *
 * Honest limits (binding):
 * - #37–#42 are pure table conversions (tools-s3/converters.ts).
 * - #43 Currency is LIVE ONLY: it calls the new server route
 *   GET /api/v1/tools/currency/convert (server/lib/tools-s3-routes.js),
 *   which fetches the same free ExchangeRate-API source the dollar
 *   rate already uses (open.er-api.com, daily snapshot). No rate is
 *   ever invented — a failed fetch answers `unavailable`. The route
 *   enforces the Free-plan gate server-side (tool_currency, 10/day).
 */

import type { ActionDefinition, ActionOutcome } from './types';
import {
  CONVERTERS,
  convertUnits,
  convertTemperature,
  type ConverterDef,
  type TemperatureUnit,
} from '../tools-s3/converters';
import {
  numSlot,
  strSlot,
  slotsOf,
  langOf,
  invalidNeed,
  doneMessage,
  gateVoiceUse,
  infoBase,
  fetchJson,
  fmtNum,
} from './tools-s3-common';
import { TOOLS_S3_STRINGS } from './tools-s3-strings';
import type { ToolS3Kind } from './tools-s3-intents';

function kindOf(cmd: unknown): ToolS3Kind {
  return String(slotsOf(cmd).kind ?? '') as ToolS3Kind;
}

function badKind(kind: ToolS3Kind): ActionOutcome {
  return { status: 'invalid', message: `Not a ${kind} command.` };
}

type AliasMap = Record<string, string>;

const LENGTH_ALIASES: AliasMap = {
  mm: 'mm', millimetre: 'mm', millimetres: 'mm', millimeter: 'mm', millimeters: 'mm',
  cm: 'cm', centimetre: 'cm', centimetres: 'cm', centimeter: 'cm', centimeters: 'cm',
  m: 'm', metre: 'm', metres: 'm', meter: 'm', meters: 'm',
  km: 'km', kilometre: 'km', kilometres: 'km', kilometer: 'km', kilometers: 'km',
  in: 'in', inch: 'in', inches: 'in',
  ft: 'ft', foot: 'ft', feet: 'ft',
  yd: 'yd', yard: 'yd', yards: 'yd',
  mi: 'mi', mile: 'mi', miles: 'mi',
};

const WEIGHT_ALIASES: AliasMap = {
  mg: 'mg', milligram: 'mg', milligrams: 'mg',
  g: 'g', gram: 'g', grams: 'g', gramme: 'g',
  kg: 'kg', kilogram: 'kg', kilograms: 'kg', kilo: 'kg', kilos: 'kg',
  t: 't', tonne: 't', tonnes: 't', ton: 't', tons: 't',
  oz: 'oz', ounce: 'oz', ounces: 'oz',
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  st: 'st', stone: 'st', stones: 'st',
};

const TEMP_ALIASES: AliasMap = {
  c: 'c', celsius: 'c', centigrade: 'c', celcius: 'c',
  f: 'f', fahrenheit: 'f', farenheit: 'f',
  k: 'k', kelvin: 'k',
};

const SPEED_ALIASES: AliasMap = {
  ms: 'ms', 'm/s': 'ms', 'metres/second': 'ms', 'meters/second': 'ms',
  kmh: 'kmh', 'km/h': 'kmh', kmph: 'kmh', 'km/hr': 'kmh',
  mph: 'mph', 'miles/hour': 'mph', 'miles per hour': 'mph',
  kn: 'kn', knot: 'kn', knots: 'kn',
};

const AREA_ALIASES: AliasMap = {
  sqm: 'sqm', 'm2': 'sqm', 'square metre': 'sqm', 'square metres': 'sqm', 'square meter': 'sqm', 'square meters': 'sqm',
  sqkm: 'sqkm', 'km2': 'sqkm', 'square kilometre': 'sqkm', 'square kilometres': 'sqkm',
  sqft: 'sqft', 'ft2': 'sqft', 'square foot': 'sqft', 'square feet': 'sqft',
  sqyd: 'sqyd', 'yd2': 'sqyd', 'square yard': 'sqyd', 'square yards': 'sqyd',
  ha: 'ha', hectare: 'ha', hectares: 'ha',
  acre: 'acre', acres: 'acre',
  kanal: 'kanal', kanals: 'kanal',
  marla: 'marla', marlas: 'marla',
};

const VOLUME_ALIASES: AliasMap = {
  ml: 'ml', millilitre: 'ml', millilitres: 'ml', milliliter: 'ml', milliliters: 'ml',
  l: 'l', litre: 'l', litres: 'l', liter: 'l', liters: 'l',
  m3: 'm3', 'cubic metre': 'm3', 'cubic metres': 'm3', 'cubic meter': 'm3',
  ft3: 'ft3', 'cubic foot': 'ft3', 'cubic feet': 'ft3',
  gal_us: 'gal_us', gallon: 'gal_us', gallons: 'gal_us', 'us gallon': 'gal_us', 'us gallons': 'gal_us',
  gal_uk: 'gal_uk', 'imperial gallon': 'gal_uk', 'imperial gallons': 'gal_uk', 'uk gallon': 'gal_uk',
};

const CURRENCY_ALIASES: AliasMap = {
  usd: 'USD', dollar: 'USD', dollars: 'USD', 'us dollar': 'USD', 'us dollars': 'USD',
  pkr: 'PKR', rupee: 'PKR', rupees: 'PKR', 'pakistani rupee': 'PKR', 'pakistani rupees': 'PKR', rs: 'PKR',
  eur: 'EUR', euro: 'EUR', euros: 'EUR',
  gbp: 'GBP', pound: 'GBP', pounds: 'GBP', 'british pound': 'GBP',
  aed: 'AED', dirham: 'AED', dirhams: 'AED',
  sar: 'SAR', riyal: 'SAR', riyals: 'SAR', 'saudi riyal': 'SAR',
  inr: 'INR', 'indian rupee': 'INR', 'indian rupees': 'INR',
  cny: 'CNY', yuan: 'CNY',
  jpy: 'JPY', yen: 'JPY',
  aud: 'AUD', 'australian dollar': 'AUD',
  cad: 'CAD', 'canadian dollar': 'CAD',
};

/** Resolve a spoken unit word to a unit id (or null when unknown). */
export function resolveUnitAlias(aliases: AliasMap, word: string | undefined): string | null {
  if (!word) return null;
  const key = word.trim().toLowerCase().replace(/\s+/g, ' ');
  return aliases[key] ?? null;
}

/** Resolve a spoken currency word/code to a 3-letter code (or null). */
export function resolveCurrencyAlias(word: string | undefined): string | null {
  if (!word) return null;
  const key = word.trim().toLowerCase().replace(/\s+/g, ' ');
  if (/^[a-z]{3}$/.test(key)) return key.toUpperCase();
  return CURRENCY_ALIASES[key] ?? null;
}

function makeTableAction(
  name: string,
  kind: ToolS3Kind,
  converter: ConverterDef,
  aliases: AliasMap,
  featureLabel: string,
): ActionDefinition {
  return {
    name,
    intents: [kind as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== kind) return badKind(kind);
      const value = numSlot(cmd, 'value');
      const from = resolveUnitAlias(aliases, strSlot(cmd, 'from'));
      const to = resolveUnitAlias(aliases, strSlot(cmd, 'to'));
      if (value === undefined || !from || !to) return invalidNeed(kind, ctx);
      const gated = gateVoiceUse(`tool_${converter.id}` === 'tool_length' ? 'tool_convert_length' : `tool_convert_${converter.id}`, featureLabel, ctx);
      if (gated) return gated;
      try {
        const out = convertUnits(converter, value, from, to);
        const fromLabel = converter.units.find((u) => u.id === from)?.label ?? from;
        const toLabel = converter.units.find((u) => u.id === to)?.label ?? to;
        return doneMessage(kind, ctx, [fmtNum(value), fromLabel, fmtNum(out), toLabel]);
      } catch (e) {
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid conversion input.' };
      }
    },
  };
}

export const toolsS3ConverterActions: ActionDefinition[] = [
  makeTableAction('tool_convert_length', 'tool_convert_length', CONVERTERS.length, LENGTH_ALIASES, 'Length Converter'),
  makeTableAction('tool_convert_weight', 'tool_convert_weight', CONVERTERS.weight, WEIGHT_ALIASES, 'Weight Converter'),
  {
    name: 'tool_convert_temperature',
    intents: ['tool_convert_temperature' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_convert_temperature') return badKind('tool_convert_temperature');
      const value = numSlot(cmd, 'value');
      const from = resolveUnitAlias(TEMP_ALIASES, strSlot(cmd, 'from')) as TemperatureUnit | null;
      const to = resolveUnitAlias(TEMP_ALIASES, strSlot(cmd, 'to')) as TemperatureUnit | null;
      if (value === undefined || !from || !to) return invalidNeed('tool_convert_temperature', ctx);
      const gated = gateVoiceUse('tool_convert_temperature', 'Temperature Converter', ctx);
      if (gated) return gated;
      try {
        const out = convertTemperature(value, from, to);
        return doneMessage('tool_convert_temperature', ctx, [
          fmtNum(value),
          from === 'c' ? 'Celsius' : from === 'f' ? 'Fahrenheit' : 'Kelvin',
          fmtNum(out),
          to === 'c' ? 'Celsius' : to === 'f' ? 'Fahrenheit' : 'Kelvin',
        ]);
      } catch (e) {
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid temperature input.' };
      }
    },
  },
  makeTableAction('tool_convert_speed', 'tool_convert_speed', CONVERTERS.speed, SPEED_ALIASES, 'Speed Converter'),
  makeTableAction('tool_convert_area', 'tool_convert_area', CONVERTERS.area, AREA_ALIASES, 'Area Converter'),
  makeTableAction('tool_convert_volume', 'tool_convert_volume', CONVERTERS.volume, VOLUME_ALIASES, 'Volume Converter'),
  {
    name: 'tool_currency',
    intents: ['tool_currency' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: false,
    run: async (cmd, ctx): Promise<ActionOutcome> => {
      if (kindOf(cmd) !== 'tool_currency') return badKind('tool_currency');
      const lang = langOf(ctx);
      const amount = numSlot(cmd, 'amount');
      const from = resolveCurrencyAlias(strSlot(cmd, 'from'));
      const to = resolveCurrencyAlias(strSlot(cmd, 'to'));
      if (amount === undefined || !from || !to) return invalidNeed('tool_currency', ctx);
      const gated = gateVoiceUse('tool_currency', 'Currency Converter', ctx);
      if (gated) return gated;
      try {
        const res = await fetchJson(
          ctx,
          `${infoBase(ctx)}/tools-s3/currency/convert?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&amount=${encodeURIComponent(String(amount))}`,
        );
        const body = (res.body ?? {}) as Record<string, unknown>;
        const error = body.error as Record<string, unknown> | undefined;
        if (!res.ok) {
          if (res.status === 429 && error?.code === 'free_plan_feature_limit') {
            return { status: 'unavailable', message: String(error.message ?? 'Free plan daily limit reached.') };
          }
          return { status: 'unavailable', message: TOOLS_S3_STRINGS.tool_currency.unavailable![lang] };
        }
        const converted = body.converted as Record<string, unknown> | undefined;
        if (!converted || typeof converted.amount !== 'number') {
          return { status: 'unavailable', message: TOOLS_S3_STRINGS.tool_currency.unavailable![lang] };
        }
        const rate = typeof converted.rate === 'number' ? converted.rate : null;
        const date = typeof body.date === 'string' ? body.date : (typeof converted.date === 'string' ? converted.date : 'unknown date');
        const source = typeof body.source === 'string' ? body.source : 'ExchangeRate-API';
        return doneMessage('tool_currency', ctx, [
          fmtNum(amount),
          from,
          fmtNum(converted.amount as number),
          to,
          rate !== null ? fmtNum(rate) : '—',
          date,
          source,
        ]);
      } catch {
        return { status: 'unavailable', message: TOOLS_S3_STRINGS.tool_currency.unavailable![lang] };
      }
    },
  },
];

// @ts-nocheck
/**
 * On-device dollar rate (§AL Stream 2, 21 Nov 2026; P6 gaps 25 Nov 2026).
 *
 * The chat server's /api/v1/info/dollar route is the first choice
 * (the action tries it). THIS module is the on-device fallback when
 * no backend is reachable: it calls the same free, no-key
 * ExchangeRate-API endpoint the server uses, directly from the
 * device — v6 first, v4 as a second free endpoint if v6 fails.
 *
 * Sources (free, no key, no account):
 *  - https://open.er-api.com/v6/latest/USD (daily snapshot)
 *  - https://api.exchangerate-api.com/v4/latest/USD (fallback)
 *
 * Verified live 21 Nov 2026 ~18:10 PKT: v6 returned
 * USD→PKR 276.460596, time_last_update_utc
 * "Fri, 20 Nov 2026 00:02:32 +0000" (snapshot date 2026-11-20);
 * v4 returned the same date, 2026-11-20.
 *
 * Honesty (binding, same as server/lib/currency.js): the rate is a
 * DAILY snapshot, not intraday — every answer carries source +
 * snapshot date. A failure never returns an invented rate. A cached
 * rate is labelled with its snapshot date, never presented as live.
 * The price answer carries the financial-advice disclaimer (Ali's
 * rule). For Pakistan the disclaimer keeps its exact historical
 * wording ("as per the Pakistani market"); for any other currency
 * it says the same thing without claiming a Pakistani market.
 *
 * P6 gaps: `fetchDollarOnDevice` now takes the user's currency
 * (`currency`, default 'PKR') and reads that code from the SAME
 * payload — the ExchangeRate-API snapshot carries every currency,
 * so USD→GBP / USD→EUR / … need no new source and no new call.
 * Currency 'USD' needs no conversion at all (rate 1, answered
 * without a fetch).
 */
import { fetchJsonWithTimeout, formatSnapshotDate, readCache, writeCache, type CachedValue } from './common';

export const DOLLAR_V6_URL = 'https://open.er-api.com/v6/latest/USD';
export const DOLLAR_V4_URL = 'https://api.exchangerate-api.com/v4/latest/USD';
export const ONDEVICE_DOLLAR_TIMEOUT_MS = 8000;
/** Mirror the server's 6 h dollar cache (the snapshot lives a day). */
export const ONDEVICE_DOLLAR_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
export const ONDEVICE_DOLLAR_CACHE_KEY = 'ali-ai-voice-agent.ondevice-dollar.v1';

export const DOLLAR_DISCLAIMER =
  'This is not financial advice — I only told you the price as per the Pakistani market. If you gain or lose anything from it, we are not responsible.';

export function dollarDisclaimer(currency: string): string {
  if (currency.toUpperCase() === 'PKR') return DOLLAR_DISCLAIMER;
  return 'This is not financial advice — I only told you the price. If you gain or lose anything from it, we are not responsible.';
}

export interface OnDeviceDollarData {
  /** Units of `currency` per 1 USD (PKR per 1 USD for the default). */
  rate: number;
  currency: string;
  base: 'USD';
  source: 'ExchangeRate-API';
  /** Snapshot date, YYYY-MM-DD. */
  date: string;
  updatedAt: string | null;
  fetchedAt: number;
}

export type OnDeviceDollarResult =
  | { ok: true; summary: string; data: OnDeviceDollarData; cached: false }
  | { ok: true; summary: string; data: OnDeviceDollarData; cached: true }
  | { ok: false; message: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function snapshotDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10);
}

function formatRateText(data: OnDeviceDollarData): string {
  if (data.currency === 'USD') return '1 US dollar is 1 US dollar';
  if (data.currency === 'PKR') return `1 US dollar is Rs ${data.rate.toFixed(2)}`;
  try {
    const formatted = new Intl.NumberFormat('en-GB', {
      style: 'currency', currency: data.currency, currencyDisplay: 'narrowSymbol',
    }).format(data.rate);
    return `1 US dollar is ${formatted}`;
  } catch {
    return `1 US dollar is ${data.rate.toFixed(2)} ${data.currency}`;
  }
}

function formatSummary(data: OnDeviceDollarData, cached: boolean): string {
  const dateLabel = formatSnapshotDate(data.date) ?? data.date;
  const rateText = formatRateText(data);
  if (data.currency === 'USD') {
    return `${rateText} — your currency is the US dollar, so no conversion applies. ${dollarDisclaimer(data.currency)}`;
  }
  if (cached) {
    return `${rateText} (last checked rate, ExchangeRate-API snapshot of ${dateLabel} — not live right now). ${dollarDisclaimer(data.currency)}`;
  }
  return `${rateText} today (ExchangeRate-API daily snapshot, ${dateLabel}). ${dollarDisclaimer(data.currency)}`;
}

function cacheKeyFor(currency: string): string {
  return `${ONDEVICE_DOLLAR_CACHE_KEY}.${currency.toUpperCase()}`;
}

function parseRate(json: unknown, now: number, currency: string): OnDeviceDollarData | null {
  if (!isRecord(json)) return null;
  // v6 carries `conversion_rates`, v4 carries `rates` — accept both.
  const rates = isRecord(json.conversion_rates) ? json.conversion_rates : json.rates;
  if (!isRecord(rates)) return null;
  const rate = rates[currency];
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return null;
  // v6 carries time_last_update_utc; v4 carries `date`.
  const date =
    snapshotDate(json.time_last_update_utc) ??
    (typeof json.date === 'string' ? json.date : null) ??
    new Date(now).toISOString().slice(0, 10);
  return {
    rate,
    currency,
    base: 'USD',
    source: 'ExchangeRate-API',
    date,
    updatedAt: typeof json.time_last_update_utc === 'string' ? json.time_last_update_utc : null,
    fetchedAt: now,
  };
}

/**
 * Fetch the USD → `currency` rate on-device (no backend). v6 first,
 * v4 as fallback, then a fresh-enough cached rate labelled as such.
 * Never invents a rate. `currency` defaults to 'PKR' (the pre-P6
 * behaviour, byte-identical for Pakistan).
 */
export async function fetchDollarOnDevice(
  options: { fetchFn?: typeof fetch; now?: number; currency?: string } = {},
): Promise<OnDeviceDollarResult> {
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const now = options.now ?? Date.now();
  const currency = (options.currency ?? 'PKR').trim().toUpperCase() || 'PKR';
  if (currency === 'USD') {
    const data: OnDeviceDollarData = {
      rate: 1, currency: 'USD', base: 'USD', source: 'ExchangeRate-API',
      date: new Date(now).toISOString().slice(0, 10), updatedAt: null, fetchedAt: now,
    };
    return { ok: true, summary: formatSummary(data, false), data, cached: false };
  }
  const cacheKey = cacheKeyFor(currency);
  for (const url of [DOLLAR_V6_URL, DOLLAR_V4_URL]) {
    const res = await fetchJsonWithTimeout(url, ONDEVICE_DOLLAR_TIMEOUT_MS, fetchFn);
    if (!res.ok) continue;
    const parsed = parseRate(res.json, now, currency);
    if (!parsed) continue;
    writeCache(cacheKey, parsed, now);
    return { ok: true, summary: formatSummary(parsed, false), data: parsed, cached: false };
  }
  const cached: CachedValue<OnDeviceDollarData> | null = readCache(cacheKey)
    // Pre-P6 cache rows were stored under the bare key (PKR only);
    // a PKR lookup still honours one that is fresh enough.
    ?? (currency === 'PKR' ? readCache(ONDEVICE_DOLLAR_CACHE_KEY) : null);
  if (cached && now - cached.at <= ONDEVICE_DOLLAR_CACHE_TTL_MS) {
    return { ok: true, summary: formatSummary(cached.value, true), data: cached.value, cached: true };
  }
  return {
    ok: false,
    message:
      "I couldn't reach the live dollar-rate service on this device right now — ExchangeRate-API didn't answer. Try again in a moment; I won't guess the rate.",
  };
}

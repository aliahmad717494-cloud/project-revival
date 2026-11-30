// @ts-nocheck
import { getApiBaseUrl } from '../config';
/**
 * Info client — the browser side of the information integrations
 * (Stream 7, completion item 12).
 *
 * The browser NEVER calls Open-Meteo, Aladhan, or oilprices.pk
 * directly. It calls the local chat server (`/api/v1/info/*`, same
 * origin — Vite proxies /api to 127.0.0.1:8787 in dev, and the packaged
 * build is served by the chat server itself), and the server fetches
 * the public APIs. No key exists anywhere in this module.
 *
 * Replies are SHORT (chat policy): one sentence for weather/fuel, one
 * compact line for prayer times. When the server is down or the
 * upstream fails, the action gets an honest `unavailable` message —
 * never an invented value.
 */

export const INFO_CLIENT_TIMEOUT_MS = 8000;
/** Default place when the user names none ("what's the weather?"). */
export const DEFAULT_INFO_PLACE = 'Karachi';

export interface InfoClientOptions {
  /** API base URL (same-origin default). */
  baseUrl?: string;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
}

export interface WeatherData {
  city: string;
  country: string | null;
  temperatureC: number;
  condition: string;
  humidityPct: number | null;
  windKmh: number | null;
  time: string | null;
}

export interface PrayerData {
  city: string;
  country: string;
  date: string;
  hijriDate: string | null;
  methodName: string | null;
  timings: { fajr: string; sunrise: string; dhuhr: string; asr: string; maghrib: string; isha: string };
}

export interface FuelPrice {
  fuel: string;
  label: string;
  price: number;
  currency: string;
  unit: string;
}

export interface FuelData {
  country: string;
  effectiveDate: string;
  stale: boolean;
  prices: FuelPrice[];
}

export type InfoResult<T> =
  | { ok: true; summary: string; data: T }
  | { ok: false; message: string };

function fetchWithTimeout(fetchFn: typeof fetch, url: string, ms: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fetchFn(url, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

/** GET one info endpoint. Never throws — failure is `{ ok: false, message }`. */
async function fetchInfo(
  baseUrl: string,
  path: string,
  fetchFn: typeof fetch,
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; message: string }> {
  const fn = fetchFn ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!fn) {
    return { ok: false, message: 'The information service is not available in this browser — try again in a moment.' };
  }
  let res: Response;
  try {
    res = await fetchWithTimeout(fn, `${baseUrl}${path}`, INFO_CLIENT_TIMEOUT_MS);
  } catch {
    return { ok: false, message: 'I couldn\'t reach the information service — please try again later.' };
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, message: 'The information service answered in a way I couldn\'t read — try again in a moment.' };
  }
  if (!body || typeof body !== 'object') {
    return { ok: false, message: 'The information service answered in a way I couldn\'t read — try again in a moment.' };
  }
  const b = body as Record<string, unknown>;
  if (b.ok === true) return { ok: true, body: b };
  const message = typeof b.message === 'string' && b.message
    ? b.message
    : 'That information is unavailable right now — try again in a moment.';
  return { ok: false, message };
}

function formatTemp(c: number): string {
  return `${Math.round(c)}°C`;
}

/** "Hey Ali, what's the weather [in <place>]?" — real Open-Meteo data via the server. */
export async function getWeatherInfo(
  place: string | null | undefined,
  options: InfoClientOptions = {},
): Promise<InfoResult<WeatherData>> {
  const baseUrl = options.baseUrl ?? getApiBaseUrl();
  const city = place && place.trim() ? place.trim() : DEFAULT_INFO_PLACE;
  const res = await fetchInfo(baseUrl, `/info/weather?city=${encodeURIComponent(city)}`, options.fetchFn ?? fetch);
  if (!res.ok) return res;
  const b = res.body;
  if (typeof b.temperatureC !== 'number' || typeof b.condition !== 'string' || typeof b.city !== 'string') {
    return { ok: false, message: 'The weather service answered without current conditions — try again in a moment.' };
  }
  const data: WeatherData = {
    city: b.city,
    country: typeof b.country === 'string' ? b.country : null,
    temperatureC: b.temperatureC,
    condition: b.condition,
    humidityPct: typeof b.humidityPct === 'number' ? b.humidityPct : null,
    windKmh: typeof b.windKmh === 'number' ? b.windKmh : null,
    time: typeof b.time === 'string' ? b.time : null,
  };
  const wind = data.windKmh === null ? '' : `, wind ${Math.round(data.windKmh)} km/h`;
  return {
    ok: true,
    data,
    summary: `In ${data.city} it's ${formatTemp(data.temperatureC)}, ${data.condition.toLowerCase()}${wind}.`,
  };
}

/** "Hey Ali, what are the prayer times [in <place>]?" — real Aladhan data via the server. */
export async function getPrayerTimesInfo(
  place: string | null | undefined,
  options: InfoClientOptions = {},
): Promise<InfoResult<PrayerData>> {
  const baseUrl = options.baseUrl ?? getApiBaseUrl();
  const city = place && place.trim() ? place.trim() : DEFAULT_INFO_PLACE;
  const res = await fetchInfo(baseUrl, `/info/prayer-times?city=${encodeURIComponent(city)}`, options.fetchFn ?? fetch);
  if (!res.ok) return res;
  const b = res.body;
  const t = b.timings as Record<string, unknown> | undefined;
  const keys = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
  if (!t || !keys.every((k) => typeof t[k] === 'string') || typeof b.city !== 'string' || typeof b.date !== 'string') {
    return { ok: false, message: 'The prayer-times service answered without today\'s timetable — try again in a moment.' };
  }
  const data: PrayerData = {
    city: b.city,
    country: typeof b.country === 'string' ? b.country : '',
    date: b.date,
    hijriDate: typeof b.hijriDate === 'string' ? b.hijriDate : null,
    methodName: typeof b.methodName === 'string' ? b.methodName : null,
    timings: {
      fajr: t.fajr as string,
      sunrise: t.sunrise as string,
      dhuhr: t.dhuhr as string,
      asr: t.asr as string,
      maghrib: t.maghrib as string,
      isha: t.isha as string,
    },
  };
  const tm = data.timings;
  return {
    ok: true,
    data,
    summary: `Prayer times in ${data.city} today (${data.date}): Fajr ${tm.fajr}, Dhuhr ${tm.dhuhr}, Asr ${tm.asr}, Maghrib ${tm.maghrib}, Isha ${tm.isha}.`,
  };
}

/** "Hey Ali, what's the petrol/diesel price?" — real OGRA-notified prices via the server. */
export async function getFuelPriceInfo(
  fuel: 'petrol' | 'diesel' | null | undefined,
  options: InfoClientOptions = {},
): Promise<InfoResult<FuelData>> {
  const baseUrl = options.baseUrl ?? getApiBaseUrl();
  const path = fuel ? `/info/fuel-prices?fuel=${encodeURIComponent(fuel)}` : '/info/fuel-prices';
  const res = await fetchInfo(baseUrl, path, options.fetchFn ?? fetch);
  if (!res.ok) return res;
  const b = res.body;
  if (!Array.isArray(b.prices) || typeof b.effectiveDate !== 'string') {
    return { ok: false, message: 'The fuel-price service answered without prices — try again in a moment.' };
  }
  const raw = b.prices as Record<string, unknown>[];
  const prices: FuelPrice[] = [];
  for (const p of raw) {
    if (
      typeof p?.fuel === 'string' && typeof p?.label === 'string'
      && typeof p?.price === 'number' && typeof p?.currency === 'string' && typeof p?.unit === 'string'
    ) {
      prices.push({ fuel: p.fuel, label: p.label, price: p.price, currency: p.currency, unit: p.unit });
    }
  }
  if (prices.length === 0) {
    return { ok: false, message: 'The fuel-price service answered without prices — try again in a moment.' };
  }
  const data: FuelData = {
    country: typeof b.country === 'string' ? b.country : 'Pakistan',
    effectiveDate: b.effectiveDate,
    stale: b.stale === true,
    prices,
  };
  const fmt = (p: FuelPrice) => `${p.label} Rs ${p.price} per ${p.unit}`;
  const summary = prices.length === 1
    ? `${fmt(prices[0]!)} in Pakistan, effective ${data.effectiveDate}.`
    : `${prices.map(fmt).join(', ')} in Pakistan, effective ${data.effectiveDate}.`;
  return {
    ok: true,
    data,
    summary: data.stale ? `${summary} (Note: that sheet is over 4 days old.)` : summary,
  };
}

// @ts-nocheck
/**
 * On-device weather (§AL Stream 2, 21 Nov 2026).
 *
 * Backend-first is the action's job (getWeatherInfo via the chat
 * server). THIS module is the on-device fallback when no backend is
 * reachable: it calls the same free, no-key Open-Meteo APIs the
 * server uses, directly from the device.
 *
 * Sources (free, no key, no account):
 *  1. Geocoding: https://geocoding-api.open-meteo.com/v1/search
 *  2. Forecast:  https://api.open-meteo.com/v1/forecast?current=...
 * Fallback when the Open-Meteo forecast endpoint refuses (observed
 * 21 Nov 2026 from this network: `{"error":true,"reason":"Daily API
 * request limit exceeded"}` on the forecast host while geocoding
 * still answered): wttr.in `https://wttr.in/<city>?format=j1`
 * (free, no key). The summary ALWAYS names which source answered.
 *
 * Verified live 21 Nov 2026 ~18:10 PKT: wttr.in Lahore 21°C, smoky
 * haze, feels-like 20°C, humidity 41%; Open-Meteo geocoding for
 * Lahore returned lat 31.558, lon 74.35071, timezone Asia/Karachi.
 *
 * Honesty: a failure never invents a forecast. A cached answer is
 * labelled with when it was checked. Default place is Karachi — the
 * same default the server info client uses (DEFAULT_INFO_PLACE).
 */
import { fetchJsonWithTimeout, formatCheckedAtLabel, readCache, writeCache, type CachedValue } from './common';

export const ONDEVICE_WEATHER_TIMEOUT_MS = 8000;
/** A cached forecast is offered as "last checked …" for up to 6 h. */
export const ONDEVICE_WEATHER_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
export const ONDEVICE_WEATHER_CACHE_KEY = 'ali-ai-voice-agent.ondevice-weather.v1';
export const DEFAULT_ONDEVICE_PLACE = 'Karachi';

export interface OnDeviceWeatherData {
  city: string;
  country: string | null;
  temperatureC: number;
  condition: string;
  humidityPct: number | null;
  windKmh: number | null;
  /** Which public source answered: 'open-meteo' | 'wttr.in'. */
  source: 'open-meteo' | 'wttr.in';
  fetchedAt: number;
}

export type OnDeviceWeatherResult =
  | { ok: true; summary: string; data: OnDeviceWeatherData; cached: false }
  | { ok: true; summary: string; data: OnDeviceWeatherData; cached: true }
  | { ok: false; message: string; cachedSummary?: string };

/** WMO weather codes (Open-Meteo `weather_code`) → plain words. */
export function wmoCodeToCondition(code: unknown): string {
  const c = typeof code === 'number' ? code : -1;
  if (c === 0) return 'clear sky';
  if (c === 1) return 'mainly clear';
  if (c === 2) return 'partly cloudy';
  if (c === 3) return 'overcast';
  if (c === 45 || c === 48) return 'foggy';
  if (c >= 51 && c <= 55) return 'drizzle';
  if (c >= 56 && c <= 57) return 'freezing drizzle';
  if (c >= 61 && c <= 65) return 'rain';
  if (c >= 66 && c <= 67) return 'freezing rain';
  if (c >= 71 && c <= 75) return 'snow';
  if (c === 77) return 'snow grains';
  if (c >= 80 && c <= 82) return 'rain showers';
  if (c >= 85 && c <= 86) return 'snow showers';
  if (c === 95) return 'thunderstorm';
  if (c === 96 || c === 99) return 'thunderstorm with hail';
  return 'unknown conditions';
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function formatSummary(data: OnDeviceWeatherData, cached: boolean): string {
  const wind = data.windKmh === null ? '' : `, wind ${Math.round(data.windKmh)} km/h`;
  const humidity = data.humidityPct === null ? '' : `, humidity ${data.humidityPct}%`;
  const sourceLabel = data.source === 'open-meteo' ? 'Open-Meteo' : 'wttr.in';
  const place = data.country ? `${data.city}, ${data.country}` : data.city;
  if (cached) {
    return `Last checked in ${place} it was ${Math.round(data.temperatureC)}°C, ${data.condition.toLowerCase()}${wind}${humidity} — checked at ${formatCheckedAtLabel(data.fetchedAt)} PKT from ${sourceLabel}, not live right now.`;
  }
  return `In ${place} it's ${Math.round(data.temperatureC)}°C, ${data.condition.toLowerCase()}${wind}${humidity}. (On-device, ${sourceLabel}.)`;
}

async function geocodePlace(
  place: string,
  fetchFn: typeof fetch,
): Promise<{ name: string; country: string | null; latitude: number; longitude: number } | null> {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1&language=en&format=json`;
  const res = await fetchJsonWithTimeout(url, ONDEVICE_WEATHER_TIMEOUT_MS, fetchFn);
  if (!res.ok || !isRecord(res.json)) return null;
  const results = res.json.results;
  if (!Array.isArray(results) || results.length === 0 || !isRecord(results[0])) return null;
  const first = results[0];
  if (typeof first.latitude !== 'number' || typeof first.longitude !== 'number') return null;
  return {
    name: typeof first.name === 'string' ? first.name : place,
    country: typeof first.country === 'string' ? first.country : null,
    latitude: first.latitude,
    longitude: first.longitude,
  };
}

async function fetchOpenMeteo(
  geo: { name: string; country: string | null; latitude: number; longitude: number },
  fetchFn: typeof fetch,
): Promise<OnDeviceWeatherData | null> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${geo.latitude}&longitude=${geo.longitude}` +
    `&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=auto`;
  const res = await fetchJsonWithTimeout(url, ONDEVICE_WEATHER_TIMEOUT_MS, fetchFn);
  if (!res.ok || !isRecord(res.json)) return null;
  const current = res.json.current;
  if (!isRecord(current) || typeof current.temperature_2m !== 'number') return null;
  return {
    city: geo.name,
    country: geo.country,
    temperatureC: current.temperature_2m,
    condition: wmoCodeToCondition(current.weather_code),
    humidityPct: typeof current.relative_humidity_2m === 'number' ? current.relative_humidity_2m : null,
    windKmh: typeof current.wind_speed_10m === 'number' ? current.wind_speed_10m : null,
    source: 'open-meteo',
    fetchedAt: Date.now(),
  };
}

async function fetchWttrIn(place: string, fetchFn: typeof fetch): Promise<OnDeviceWeatherData | null> {
  const url = `https://wttr.in/${encodeURIComponent(place)}?format=j1`;
  const res = await fetchJsonWithTimeout(url, ONDEVICE_WEATHER_TIMEOUT_MS, fetchFn);
  if (!res.ok || !isRecord(res.json)) return null;
  const conditions = res.json.current_condition;
  if (!Array.isArray(conditions) || conditions.length === 0 || !isRecord(conditions[0])) return null;
  const c = conditions[0];
  const temp = typeof c.temp_C === 'string' ? Number(c.temp_C) : c.temp_C;
  if (typeof temp !== 'number' || !Number.isFinite(temp)) return null;
  const desc = Array.isArray(c.weatherDesc) && isRecord(c.weatherDesc[0]) && typeof c.weatherDesc[0].value === 'string'
    ? (c.weatherDesc[0].value as string)
    : 'unknown conditions';
  const area = Array.isArray(res.json.nearest_area) && isRecord(res.json.nearest_area[0])
    ? (res.json.nearest_area[0] as Record<string, unknown>)
    : null;
  const areaName = Array.isArray(area?.areaName) && isRecord(area.areaName[0]) && typeof area.areaName[0].value === 'string'
    ? (area.areaName[0].value as string)
    : place;
  const countryName = Array.isArray(area?.country) && isRecord(area.country[0]) && typeof area.country[0].value === 'string'
    ? (area.country[0].value as string)
    : null;
  const humidity = typeof c.humidity === 'string' ? Number(c.humidity) : c.humidity;
  const wind = typeof c.windspeedKmph === 'string' ? Number(c.windspeedKmph) : c.windspeedKmph;
  return {
    city: areaName,
    country: countryName,
    temperatureC: temp,
    condition: desc,
    humidityPct: typeof humidity === 'number' && Number.isFinite(humidity) ? humidity : null,
    windKmh: typeof wind === 'number' && Number.isFinite(wind) ? wind : null,
    source: 'wttr.in',
    fetchedAt: Date.now(),
  };
}

function cachedResult(now: number): OnDeviceWeatherResult | null {
  const cached: CachedValue<OnDeviceWeatherData> | null = readCache(ONDEVICE_WEATHER_CACHE_KEY);
  if (!cached || now - cached.at > ONDEVICE_WEATHER_CACHE_TTL_MS) return null;
  return { ok: true, summary: formatSummary(cached.value, true), data: cached.value, cached: true };
}

/**
 * Fetch the current weather on-device (no backend). Tries Open-Meteo
 * (geocode + forecast), then wttr.in, then a fresh-enough cached
 * value labelled as such. Never invents a forecast.
 */
export async function fetchWeatherOnDevice(
  place: string | null | undefined,
  options: { fetchFn?: typeof fetch; now?: number } = {},
): Promise<OnDeviceWeatherResult> {
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const now = options.now ?? Date.now();
  const city = place && place.trim() ? place.trim() : DEFAULT_ONDEVICE_PLACE;
  const geo = await geocodePlace(city, fetchFn);
  if (geo) {
    const live = await fetchOpenMeteo(geo, fetchFn);
    if (live) {
      writeCache(ONDEVICE_WEATHER_CACHE_KEY, live, now);
      return { ok: true, summary: formatSummary(live, false), data: live, cached: false };
    }
  }
  // Open-Meteo forecast refused or the place did not geocode: try
  // wttr.in, which geocodes the place name itself.
  const fallback = await fetchWttrIn(city, fetchFn);
  if (fallback) {
    writeCache(ONDEVICE_WEATHER_CACHE_KEY, fallback, now);
    return { ok: true, summary: formatSummary(fallback, false), data: fallback, cached: false };
  }
  const cached = cachedResult(now);
  if (cached) return cached;
  return {
    ok: false,
    message:
      `I couldn't reach the weather service on this device right now — Open-Meteo and the fallback both failed for “${city}”. Try again in a moment; I won't guess the forecast.`,
  };
}

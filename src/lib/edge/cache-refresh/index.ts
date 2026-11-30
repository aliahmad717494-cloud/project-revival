// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// Phase 8 (22 Nov 2026) — cache-refresh Edge Function.
//
// The Supabase half of the central server-side cache. Supabase has no
// long-running Node process, so there is no in-process scheduler here:
// an EXTERNAL scheduler calls this endpoint on a timer (see
// docs/CENTRAL-CACHE.md § "Supabase path"), and this function does
// one forced refresh of every cached live-data source into the
// `daily_values` table — the same rows the `prices` function serves
// cache-first. Clients never call providers directly per request.
//
//   POST /cache-refresh   { sources?: ["fuel","dollar","gold","silver","oil","crypto","weather","prayer","news"] }
//   Header: x-cache-refresh-secret: <CACHE_REFRESH_SECRET>
//
// Auth: the shared secret (Edge Function secret CACHE_REFRESH_SECRET)
// must match. When the secret is not configured the function refuses
// with 503 not_configured — it never runs unauthenticated. No user
// JWT is accepted here: this is a server-to-server trigger, not a
// user route. GET is 405 (use POST).
//
// Sources and TTLs mirror Node (server/lib/central-cache.js):
// fuel/dollar/gold/silver/oil 24h, crypto 30min, weather 1h, prayer
// 24h, news 1h. Petrol + diesel share the ONE 'fuel' row. Crypto goes
// through the shared getCryptoPrices — the same CMC 3-key rotation
// and 15,000/month budget stops as the Node path (keys from Edge
// Function secrets CMC_API_KEY_1/2/3, masked labels only).
//
// Failovers mirror Node: weather Open-Meteo → wttr.in, dollar
// ExchangeRate-API v6 → fawazahmed0 currency-api (CDN), prayer
// Aladhan timingsByCity → timings-by-coordinates, news BBC topic
// feed → BBC top feed. Fuel and gold have no verified free second
// source — a failed refresh leaves the last row in place and reports
// the failure honestly (stale, never fake-fresh).
//
// Scheduling (Supabase Free tier has no pg_cron — that needs Pro):
// a free external cron (e.g. cron-job.org) POSTs here every 30
// minutes with the secret header. When the trigger does not fire,
// nothing refreshes and the `prices` function keeps serving the last
// cached rows, labelled stale. No 24/7 is claimed.
import { errorResponse, json, methodNotAllowed } from "../_shared/http.ts";
import { serve, type Clients } from "../_shared/entry.ts";
import {
  cmcKeysFromEnv,
  getCachedValue,
  getCryptoPrices,
  getDollarRate,
  getFuelPrices,
  getGoldPrice,
  getOilPrice,
  getSilverPrice,
  VALUE_TTL_MS,
  type FetchFn,
} from "../_shared/prices.ts";
import type { Db } from "../_shared/types.ts";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const CACHE_REFRESH_SOURCES = [
  "fuel",
  "dollar",
  "gold",
  "silver",
  "oil",
  "crypto",
  "weather",
  "prayer",
  "news",
] as const;
export type CacheRefreshSource = (typeof CACHE_REFRESH_SOURCES)[number];

const SOURCE_TTL_MS: Record<CacheRefreshSource, number> = {
  fuel: VALUE_TTL_MS.petrol,
  dollar: VALUE_TTL_MS.dollar,
  gold: VALUE_TTL_MS.gold,
  silver: VALUE_TTL_MS.silver,
  oil: VALUE_TTL_MS.oil,
  crypto: VALUE_TTL_MS.crypto,
  weather: VALUE_TTL_MS.weather,
  prayer: DAY_MS,
  news: HOUR_MS,
};

const SOURCE_CACHE_KEY: Record<CacheRefreshSource, string> = {
  fuel: "fuel",
  dollar: "dollar",
  gold: "gold",
  silver: "silver",
  oil: "oil",
  crypto: "crypto",
  weather: "weather:karachi",
  prayer: "prayer:karachi",
  news: "news:top:en",
};

const DEFAULT_CITIES = ["Karachi", "Lahore", "Islamabad"];

// --- Local fetchers: weather / prayer / news (no shared equivalents) ---

type TextFetchFn = (
  url: string,
  init?: Record<string, unknown>,
) => Promise<{ status: number; text: () => Promise<string>; json: () => Promise<unknown> }>;

async function fetchJsonText(
  fetchFn: TextFetchFn,
  url: string,
  timeoutMs = 8000,
): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetchFn(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    } finally {
      clearTimeout(timer);
    }
    if (!res || typeof res.status !== "number" || res.status < 200 || res.status >= 300) {
      return { ok: false, reason: res?.status === 429 ? "rate_limited" : "unavailable" };
    }
    return { ok: true, text: await res.text() };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

function wttrNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

/** Current weather: Open-Meteo, falling back to wttr.in (j1). */
export async function fetchWeatherEdge(
  fetchFn: FetchFn,
  city = "Karachi",
): Promise<
  | { ok: true; value: Record<string, unknown>; source: string; effectiveDate: string | null }
  | { ok: false; message: string }
> {
  const textFetch = fetchFn as unknown as TextFetchFn;
  const coords: Record<string, { latitude: number; longitude: number }> = {
    Karachi: { latitude: 24.8608, longitude: 67.0104 },
    Lahore: { latitude: 31.5497, longitude: 74.3436 },
    Islamabad: { latitude: 33.6844, longitude: 73.0479 },
  };
  const c = coords[city] ?? coords.Karachi;
  const primary = await fetchJsonText(
    textFetch,
    `https://api.open-meteo.com/v1/forecast?latitude=${c.latitude}&longitude=${c.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m&timezone=auto`,
  );
  if (primary.ok) {
    try {
      const j = JSON.parse(primary.text) as Record<string, unknown>;
      const cur = j?.current as Record<string, unknown> | undefined;
      if (cur && typeof cur.temperature_2m === "number" && typeof cur.weather_code === "number") {
        return {
          ok: true,
          value: {
            ok: true, available: true, source: "open-meteo", city,
            temperatureC: cur.temperature_2m, feelsLikeC: cur.apparent_temperature ?? null,
            weatherCode: cur.weather_code, humidityPct: cur.relative_humidity_2m ?? null,
            windKmh: cur.wind_speed_10m ?? null, windDirectionDeg: cur.wind_direction_10m ?? null,
            time: typeof cur.time === "string" ? cur.time : null,
            attribution: "Weather data by Open-Meteo — CC BY 4.0",
          },
          source: "open-meteo",
          effectiveDate: typeof cur.time === "string" ? cur.time.slice(0, 10) : null,
        };
      }
    } catch {
      // Fall through to wttr.in.
    }
  }
  const fallback = await fetchJsonText(textFetch, `https://wttr.in/${encodeURIComponent(city)}?format=j1`);
  if (!fallback.ok) return { ok: false, message: "The weather service could not be reached right now." };
  try {
    const j = JSON.parse(fallback.text) as Record<string, unknown>;
    const cc = Array.isArray(j?.current_condition) ? (j.current_condition as Array<Record<string, unknown>>)[0] : null;
    const tempC = wttrNumber(cc?.temp_C);
    const code = wttrNumber(cc?.weatherCode);
    if (!cc || tempC === null || code === null) return { ok: false, message: "The weather service answered but without current conditions." };
    const desc = Array.isArray(cc.weatherDesc)
      ? ((cc.weatherDesc as Array<Record<string, unknown>>)[0]?.value as string | undefined) ?? null
      : null;
    return {
      ok: true,
      value: {
        ok: true, available: true, source: "wttr.in", fallback: true, city,
        temperatureC: tempC, feelsLikeC: wttrNumber(cc.FeelsLikeC),
        weatherCode: code, condition: typeof desc === "string" && desc.trim() ? desc.trim() : "Unknown conditions",
        humidityPct: wttrNumber(cc.humidity), windKmh: wttrNumber(cc.windspeedKmph),
        windDirectionDeg: wttrNumber(cc.winddirDegree), attribution: "Weather data by wttr.in",
      },
      source: "wttr.in",
      effectiveDate: new Date().toISOString().slice(0, 10),
    };
  } catch {
    return { ok: false, message: "The weather service answered with unreadable data." };
  }
}

const PRAYER_KEYS = ["Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha"] as const;

/** Prayer times: Aladhan timingsByCity, falling back to timings-by-coordinates. */
export async function fetchPrayerEdge(
  fetchFn: FetchFn,
  city = "Karachi",
): Promise<
  | { ok: true; value: Record<string, unknown>; source: string; effectiveDate: string | null }
  | { ok: false; message: string }
> {
  const textFetch = fetchFn as unknown as TextFetchFn;
  const today = new Date();
  const dd = String(today.getUTCDate()).padStart(2, "0");
  const mm = String(today.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = String(today.getUTCFullYear());
  const datePath = `${dd}-${mm}-${yyyy}`;
  const coords: Record<string, { latitude: number; longitude: number }> = {
    Karachi: { latitude: 24.8608, longitude: 67.0104 },
    Lahore: { latitude: 31.5497, longitude: 74.3436 },
    Islamabad: { latitude: 33.6844, longitude: 73.0479 },
  };
  const c = coords[city] ?? coords.Karachi;
  const parse = (json: unknown): Record<string, unknown> | null => {
    const data = (json as Record<string, unknown>)?.data as Record<string, unknown> | undefined;
    const timings = data?.timings as Record<string, unknown> | undefined;
    if (!data || !timings) return null;
    const ok = PRAYER_KEYS.every((k) => typeof timings[k] === "string" && /^\d{2}:\d{2}$/.test(timings[k] as string));
    if (!ok) return null;
    return {
      ok: true, available: true, source: "aladhan", city, country: "Pakistan",
      date: typeof data.date === "object" && data.date !== null
        ? ((data.date as Record<string, unknown>).readable as string | undefined) ?? datePath
        : datePath,
      timings: {
        fajr: timings.Fajr, sunrise: timings.Sunrise, dhuhr: timings.Dhuhr,
        asr: timings.Asr, maghrib: timings.Maghrib, isha: timings.Isha,
      },
      attribution: "Prayer times by Aladhan (api.aladhan.com)",
    };
  };
  const primary = await fetchJsonText(
    textFetch,
    `https://api.aladhan.com/v1/timingsByCity/${datePath}?city=${encodeURIComponent(city)}&country=Pakistan&method=1`,
  );
  if (primary.ok) {
    try {
      const parsed = parse(JSON.parse(primary.text));
      if (parsed) return { ok: true, value: parsed, source: "aladhan", effectiveDate: `${yyyy}-${mm}-${dd}` };
    } catch {
      // Fall through to the coordinates endpoint.
    }
  }
  const fallback = await fetchJsonText(
    textFetch,
    `https://api.aladhan.com/v1/timings/${datePath}?latitude=${c.latitude}&longitude=${c.longitude}&method=1`,
  );
  if (!fallback.ok) return { ok: false, message: "The prayer-times service could not be reached right now." };
  try {
    const parsed = parse(JSON.parse(fallback.text));
    if (!parsed) return { ok: false, message: "The prayer-times service answered but without today's timetable." };
    return { ok: true, value: { ...parsed, fallback: true }, source: "aladhan", effectiveDate: `${yyyy}-${mm}-${dd}` };
  } catch {
    return { ok: false, message: "The prayer-times service answered with unreadable data." };
  }
}

const NEWS_TOPICS: Record<string, string> = {
  top: "rss.xml",
  world: "world/rss.xml",
  business: "business/rss.xml",
  technology: "technology/rss.xml",
  health: "health/rss.xml",
  sport: "sport/rss.xml",
};

function parseRssItems(xml: string, limit = 10): Array<{ title: string; link: string | null; publishedAt: string | null }> {
  if (typeof xml !== "string" || !xml.includes("<item")) return [];
  const items: Array<{ title: string; link: string | null; publishedAt: string | null }> = [];
  for (const block of xml.split(/<item[\s>]/i).slice(1)) {
    const chunk = block.split(/<\/item>/i)[0];
    const tag = (name: string): string | null => {
      const m = chunk.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
      if (!m) return null;
      return m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").trim() || null;
    };
    const title = tag("title");
    if (!title) continue;
    items.push({ title, link: tag("link"), publishedAt: tag("pubDate") });
    if (items.length >= limit) break;
  }
  return items;
}

/** News: BBC RSS topic feed, falling back to the BBC top feed. */
export async function fetchNewsEdge(
  fetchFn: FetchFn,
  topic = "top",
): Promise<
  | { ok: true; value: Record<string, unknown>; source: string; effectiveDate: string | null }
  | { ok: false; message: string }
> {
  const textFetch = fetchFn as unknown as TextFetchFn;
  const tryFeed = async (t: string): Promise<ReturnType<typeof parseRssItems> | null> => {
    const feed = NEWS_TOPICS[t] ?? NEWS_TOPICS.top;
    const res = await fetchJsonText(textFetch, `https://feeds.bbci.co.uk/news/${feed}`);
    if (!res.ok) return null;
    const items = parseRssItems(res.text, 10);
    return items.length > 0 ? items : null;
  };
  const items = (await tryFeed(topic)) ?? (topic !== "top" ? await tryFeed("top") : null);
  if (!items) return { ok: false, message: "The news feed did not answer — headlines are never invented." };
  return {
    ok: true,
    value: {
      ok: true, available: true, source: "bbc-news-rss", sourceName: "BBC News",
      topic, count: items.length, headlines: items,
      note: "Headlines only, as published by the BBC. Full stories open at the linked BBC page.",
    },
    source: "bbc-news-rss",
    effectiveDate: new Date().toISOString().slice(0, 10),
  };
}

// --- Dollar fallback (fawazahmed0 currency-api, CDN) ------------------------

const DOLLAR_FALLBACK_URL =
  "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json";

async function fetchDollarWithFallback(
  fetchFn: FetchFn,
): Promise<
  | { ok: true; value: Record<string, unknown>; source: string; effectiveDate: string | null }
  | { ok: false; message: string }
> {
  const primary = await getDollarRate({ fetchFn });
  if (primary.ok) {
    return {
      ok: true,
      value: { rate: primary.rate, date: primary.date, currency: "PKR", base: "USD" },
      source: primary.source,
      effectiveDate: primary.date,
    };
  }
  // One fallback attempt (free, no key). When it also fails, the
  // PRIMARY failure is what the caller hears.
  try {
    const res = await (fetchFn as unknown as TextFetchFn)(DOLLAR_FALLBACK_URL, { headers: { Accept: "application/json" } });
    const j = (await res.json()) as Record<string, unknown>;
    const usd = j?.usd as Record<string, unknown> | undefined;
    const rate = usd?.pkr;
    if (res.status < 200 || res.status >= 300 || typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) {
      return { ok: false, message: primary.message };
    }
    const date = typeof j.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(j.date)
      ? j.date
      : new Date().toISOString().slice(0, 10);
    return {
      ok: true,
      value: { rate, date, currency: "PKR", base: "USD" },
      source: "fawazahmed0/currency-api (jsDelivr CDN)",
      effectiveDate: date,
    };
  } catch {
    return { ok: false, message: primary.message };
  }
}

// --- Crypto fallback (CoinGecko free, 5 board coins) -----------------------
//
// Same rule as Node: only when CoinMarketCap failed AND there is no
// usable cached top-100 row — a fresh 5-coin row is better than
// nothing, but it never overwrites a usable top-100 row.

const COINGECKO_BOARD_COINS = [
  { id: "bitcoin", symbol: "BTC", name: "Bitcoin" },
  { id: "ethereum", symbol: "ETH", name: "Ethereum" },
  { id: "binancecoin", symbol: "BNB", name: "BNB" },
  { id: "solana", symbol: "SOL", name: "Solana" },
  { id: "ripple", symbol: "XRP", name: "XRP" },
] as const;

export async function fetchBoardCoinsFromCoinGeckoEdge(
  fetchFn: FetchFn,
  now = Date.now(),
): Promise<
  | { ok: true; value: Array<Record<string, unknown>>; source: string; effectiveDate: string | null }
  | { ok: false; message: string }
> {
  try {
    const ids = COINGECKO_BOARD_COINS.map((c) => c.id).join(",");
    const res = await fetchFn(
      `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=usd,pkr`,
      { headers: { Accept: "application/json" } },
    );
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, message: "The CoinGecko fallback did not answer." };
    }
    const j = (await res.json()) as Record<string, Record<string, unknown>>;
    const value: Array<Record<string, unknown>> = [];
    for (const coin of COINGECKO_BOARD_COINS) {
      const row = j?.[coin.id];
      const usd = row?.usd;
      if (typeof usd !== "number" || !Number.isFinite(usd) || usd <= 0) {
        return { ok: false, message: `The CoinGecko fallback answered without a price for ${coin.symbol}.` };
      }
      value.push({
        symbol: coin.symbol, name: coin.name, usd,
        pkr: typeof row.pkr === "number" && Number.isFinite(row.pkr) ? row.pkr : null,
      });
    }
    return { ok: true, value, source: "coingecko", effectiveDate: new Date(now).toISOString().slice(0, 10) };
  } catch (e) {
    return { ok: false, message: String((e as Error)?.message ?? e).slice(0, 160) };
  }
}

// --- Refresh -----------------------------------------------------------------

export interface RefreshResult {
  source: string;
  cacheKey: string;
  ok: boolean;
  fromCache: boolean;
  stale: boolean;
  fetchedAt: number | null;
  provider: string | null;
  fallbackUsed: boolean;
  error: string | null;
}

async function refreshOne(
  db: Db,
  source: CacheRefreshSource,
  fetchFn: FetchFn,
  keys: ReturnType<typeof cmcKeysFromEnv>,
  now: number,
): Promise<RefreshResult> {
  const cacheKey = SOURCE_CACHE_KEY[source];
  const ttlMs = SOURCE_TTL_MS[source];
  const fail = (error: string, provider: string | null = null): RefreshResult => ({
    source, cacheKey, ok: false, fromCache: false, stale: true,
    fetchedAt: null, provider, fallbackUsed: false, error,
  });
  try {
    if (source === "crypto") {
      const r = await getCryptoPrices(db, { fetchFn, keys, now, force: true });
      if (r.ok && !r.fetchFailed) {
        return {
          source, cacheKey, ok: true, fromCache: false,
          stale: false, fetchedAt: r.fetchedAt ?? now,
          provider: "coinmarketcap", fallbackUsed: false, error: null,
        };
      }
      // CMC failed. A usable top-100 row (fresh, or stale-but-served)
      // is left alone; the CoinGecko fallback only fires when there
      // is no row or the row is expired.
      const cached = await db.getDailyValue("crypto");
      const expired = !cached || now - cached.fetchedAt >= VALUE_TTL_MS.crypto;
      if (!expired) {
        return {
          source, cacheKey, ok: true, fromCache: true,
          stale: true, fetchedAt: cached!.fetchedAt,
          provider: "coinmarketcap", fallbackUsed: false,
          error: (r as { message?: string }).message ?? "CoinMarketCap refresh failed — serving the last known prices.",
        };
      }
      const cg = await fetchBoardCoinsFromCoinGeckoEdge(fetchFn, now);
      if (!cg.ok) {
        return {
          source, cacheKey, ok: r.ok === true, fromCache: r.fromCache === true,
          stale: true, fetchedAt: cached?.fetchedAt ?? null,
          provider: "coinmarketcap", fallbackUsed: false,
          error: cg.message,
        };
      }
      const written = await getCachedValue(db, "crypto", {
        ttlMs: VALUE_TTL_MS.crypto, fetcher: async () => cg, now, force: true,
      });
      return {
        source, cacheKey, ok: written.ok === true, fromCache: false,
        stale: false, fetchedAt: written.ok ? now : (cached?.fetchedAt ?? null),
        provider: "coingecko", fallbackUsed: true,
        error: written.ok ? null : (written.message ?? "CoinGecko fallback could not be cached."),
      };
    }
    if (source === "weather" || source === "prayer") {
      const results: Array<{ ok: boolean; fetchedAt: number | null; provider: string | null; fallbackUsed: boolean; error: string | null }> = [];
      for (const city of DEFAULT_CITIES) {
        const key = source === "weather" ? `weather:${city.toLowerCase()}` : `prayer:${city.toLowerCase()}`;
        const fetcher = source === "weather"
          ? () => fetchWeatherEdge(fetchFn, city)
          : () => fetchPrayerEdge(fetchFn, city);
        const r = await getCachedValue(db, key, { ttlMs, fetcher, now, force: true });
        results.push({
          ok: r.ok === true, fetchedAt: r.fetchedAt ?? null,
          provider: (r.value as Record<string, unknown> | undefined)?.source as string | null ?? (r.source ?? null),
          fallbackUsed: ((r.value as Record<string, unknown> | undefined)?.fallback as boolean | undefined) === true,
          // A stale row served after a failed refresh still reports
          // the failure (fetchFailed) — ok:true must not hide it.
          error: !r.ok ? (r.message ?? "Refresh failed.") : (r.fetchFailed ? (r.message ?? "Refresh failed — serving the last known value.") : null),
        });
      }
      const first = results[0];
      return {
        source, cacheKey, ok: first.ok, fromCache: false, stale: !first.ok,
        fetchedAt: first.fetchedAt, provider: first.provider,
        fallbackUsed: results.some((x) => x.fallbackUsed),
        error: first.ok ? null : first.error,
      };
    }
    if (source === "news") {
      const r = await getCachedValue(db, "news:top:en", {
        ttlMs, now, force: true, fetcher: () => fetchNewsEdge(fetchFn, "top"),
      });
      return {
        source, cacheKey, ok: r.ok === true, fromCache: r.fromCache === true,
        stale: r.stale === true, fetchedAt: r.fetchedAt ?? null,
        provider: "bbc-news-rss", fallbackUsed: false,
        error: !r.ok ? (r.message ?? "News refresh failed.") : (r.fetchFailed ? (r.message ?? "News refresh failed — serving the last known headlines.") : null),
      };
    }
    const fetcher = async (): Promise<
      { ok: true; value: unknown; source: string; effectiveDate?: string | null } | { ok: false; message: string }
    > => {
      if (source === "fuel") {
        const r = await getFuelPrices({ fetchFn, now });
        if (!r.ok) return { ok: false, message: r.message };
        return { ok: true, value: { prices: r.prices, effectiveDate: r.effectiveDate, stale: r.stale }, source: r.source, effectiveDate: r.effectiveDate };
      }
      if (source === "dollar") return fetchDollarWithFallback(fetchFn);
      if (source === "gold") {
        const dollarRow = await db.getDailyValue("dollar");
        const dollarRate = dollarRow?.value && typeof (dollarRow.value as Record<string, unknown>).rate === "number"
          ? { rate: (dollarRow.value as Record<string, unknown>).rate as number, date: ((dollarRow.value as Record<string, unknown>).date as string | undefined) ?? "" }
          : null;
        const r = await getGoldPrice({ fetchFn, dollarRate });
        if (!r.ok) return { ok: false, message: r.message };
        return {
          ok: true,
          value: { priceUsdPerOunce: r.priceUsdPerOunce, pkrPerTola: r.pkrPerTola, dollarRateDate: r.dollarRateDate, updatedAt: r.updatedAt },
          source: r.source, effectiveDate: r.updatedAt ?? null,
        };
      }
      if (source === "silver") {
        const r = await getSilverPrice({ fetchFn });
        if (!r.ok) return { ok: false, message: r.message };
        return { ok: true, value: { priceUsdPerOunce: r.value.priceUsdPerOunce, updatedAt: r.value.updatedAt }, source: r.source, effectiveDate: r.effectiveDate };
      }
      const r = await getOilPrice({ fetchFn });
      if (!r.ok) return { ok: false, message: r.message };
      return {
        ok: true,
        value: { priceUsdPerBarrel: r.value.priceUsdPerBarrel, benchmark: r.value.benchmark, contractMonth: r.value.contractMonth, updatedAt: r.value.updatedAt },
        source: r.source, effectiveDate: r.effectiveDate,
      };
    };
    const r = await getCachedValue(db, cacheKey, { ttlMs, fetcher, now, force: true });
    return {
      source, cacheKey, ok: r.ok === true, fromCache: r.fromCache === true,
      stale: r.stale === true, fetchedAt: r.fetchedAt ?? null,
      provider: r.source ?? null, fallbackUsed: false,
      // A stale row served after a failed refresh still reports the
      // failure (fetchFailed) — ok:true must not hide it.
      error: !r.ok ? (r.message ?? "Refresh failed.") : (r.fetchFailed ? (r.message ?? "Refresh failed — serving the last known value.") : null),
    };
  } catch (e) {
    return fail(String((e as Error)?.message ?? e).slice(0, 200));
  }
}

export async function handleCacheRefresh(
  req: Request,
  clients: Clients,
  opts: { fetchFn?: FetchFn } = {},
): Promise<Response> {
  try {
    if (req.method !== "POST") return methodNotAllowed("POST");
    const secret = clients.env("CACHE_REFRESH_SECRET");
    if (!secret) {
      return json(503, { error: { code: "not_configured", message: "Cache refresh is not configured — set the CACHE_REFRESH_SECRET Edge Function secret first." } });
    }
    const provided = req.headers.get("x-cache-refresh-secret");
    if (!provided || provided !== secret) {
      return json(401, { error: { code: "unauthorized", message: "A valid x-cache-refresh-secret header is required." } });
    }
    let body: Record<string, unknown> = {};
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }
    let wanted: CacheRefreshSource[] = [...CACHE_REFRESH_SOURCES];
    if (Array.isArray(body.sources) && body.sources.length > 0) {
      const unknown = (body.sources as unknown[]).filter(
        (s) => typeof s !== "string" || !(CACHE_REFRESH_SOURCES as readonly string[]).includes(s),
      );
      if (unknown.length > 0) {
        return json(400, { error: { code: "validation_failed", message: `Unknown cache source(s): ${unknown.join(", ")} (one of: ${CACHE_REFRESH_SOURCES.join(", ")}).` } });
      }
      wanted = [...new Set(body.sources as CacheRefreshSource[])];
    }
    const db = clients.db;
    const fetchFn = opts.fetchFn ?? (globalThis.fetch as unknown as FetchFn);
    const keys = cmcKeysFromEnv(clients.env);
    const now = Date.now();
    const results: RefreshResult[] = [];
    for (const source of wanted) {
      results.push(await refreshOne(db, source, fetchFn, keys, now));
    }
    return json(200, {
      ok: true,
      refreshedAt: now,
      schedulerNote: "Supabase has no long-running process: this endpoint must be called on a timer by an external scheduler (see docs/CENTRAL-CACHE.md). When it is not called, the prices function keeps serving the last cached rows, labelled stale.",
      results,
    });
  } catch (e) {
    return errorResponse(e);
  }
}


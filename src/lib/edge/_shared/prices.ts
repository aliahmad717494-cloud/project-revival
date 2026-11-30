// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — prices: cache, fetchers, CMC rotation,
// commodities, previous+change. Ported from server/lib/value-cache.js,
// server/lib/crypto-prices.js, server/lib/commodities.js,
// server/lib/price-change.js, server/lib/currency.js, server/lib/info.js
// (fuel only) and server/lib/coin-aliases.js.
//
// Rules preserved verbatim:
// * TTLs: petrol/diesel/dollar/gold/silver/oil 24h, crypto 30min.
//   Lazy refresh on first read after TTL; failed refresh serves
//   last-known labelled stale; no background cron (none exists).
// * CMC: ONE listings call per refresh, top-100, 15,000 credits/month
//   per key. Slot 1 primary, slot 2 secondary, slot 3 EMERGENCY ONLY
//   (both routine slots dead/exhausted). TWO-KEYS-PER-DAY rule:
//   routine traffic uses at most TWO distinct keys per day; the
//   emergency activation of slot 3 is the sole exception. Slot 2
//   keep-alive max 1/day; slot 3 keep-alive max 1/week, manual only.
//   Near-exhaustion >= 80% (12,000/month) skips a key; all exhausted
//   -> budget_exhausted, ZERO calls. No key -> no_key, ZERO calls.
//   Keys come ONLY from Edge Function secrets (CMC_API_KEY_1/2/3) —
//   never from the DB, never from frontend code. Only masked labels
//   (last 4 chars) are ever shown.
// * USD->PKR at FETCH time from the cached dollar rate; pkr null when
//   no dollar rate is cached. Never invent a rate.
// * Previous+change (v35): the outgoing value is saved to
//   price_history BEFORE the cache row is overwritten. First price ->
//   previous null, "first recorded price", never invented.
// * Oil is the OilPriceAPI keyless DEMO endpoint (25 req/day/IP) and
//   can be withdrawn; the fallback is a free OilPriceAPI key (50/day,
//   no card) — NOT requested without Ali's call.
// * Coin aliases are DYNAMIC from the cached top-100 list, never
//   hardcoded; plus the one documented extra alias "ether" -> ETH.
import type { Db, DailyValue } from "./types.ts";
import { utcDay, utcMonth } from "./types.ts";

export const VALUE_TTL_MS: Record<string, number> = {
  petrol: 24 * 60 * 60 * 1000,
  diesel: 24 * 60 * 60 * 1000,
  dollar: 24 * 60 * 60 * 1000,
  gold: 24 * 60 * 60 * 1000,
  silver: 24 * 60 * 60 * 1000,
  oil: 24 * 60 * 60 * 1000,
  crypto: 30 * 60 * 1000,
  weather: 60 * 60 * 1000,
};

export const CRYPTO_CACHE_KEY = "crypto";
export const COINMARKETCAP_LISTINGS_URL =
  "https://pro-api.coinmarketcap.com/v1/cryptocurrency/listings/latest?limit=100&convert=USD";
export const CMC_MONTHLY_LIMIT = 15000;
export const CMC_NEAR_EXHAUSTED_PCT = 0.8;
export const CMC_TERTIARY_KEEPALIVE_MIN_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
export const CRYPTO_COINS = ["BTC", "ETH", "BNB", "SOL", "XRP"];
export const SILVER_API_URL = "https://api.gold-api.com/price/XAG";
export const OIL_API_URL = "https://api.oilpriceapi.com/v1/demo/prices";
export const OIL_BENCHMARK_CODE = "BRENT_CRUDE_USD";
export const SILVER_SOURCE = "gold-api.com";
export const OIL_SOURCE = "OilPriceAPI (demo endpoint)";
export const GOLD_API_URL = "https://api.gold-api.com/price/XAU";
export const DOLLAR_API_URL = "https://open.er-api.com/v6/latest/USD";
export const FUEL_API_URL = "https://oilprices.pk/api/latest";
export const GRAMS_PER_TROY_OUNCE = 31.1034768;
export const GRAMS_PER_TOLA = 11.6638038;
export const FUEL_STALE_AFTER_DAYS = 4;
export const FETCH_TIMEOUT_MS = 8000;

export const COINS_WAITING_FOR_KEY_MESSAGE =
  "Crypto live prices are waiting for the CoinMarketCap API key — ask the admin to add it.";
export const CMC_BUDGET_EXHAUSTED_MESSAGE =
  "The CoinMarketCap monthly budget is nearly exhausted — crypto prices may be stale. They will refresh next month.";
export const FINANCIAL_DISCLAIMER =
  "This is not financial advice — prices are live snapshots for information only, not investment advice.";

export type FetchFn = (url: string, init?: Record<string, unknown>) => Promise<{
  status: number;
  json: () => Promise<unknown>;
}>;

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/** Change between two prices (server/lib/price-change.js). Null when
 * either side is missing; changePct null when the previous price is 0. */
export function computeChange(current: number, previous: number): { change: number; changePct: number | null } | null {
  if (!isFiniteNumber(current) || !isFiniteNumber(previous)) return null;
  const change = round2(current - previous);
  const changePct = previous === 0 ? null : round2(((current - previous) / previous) * 100);
  return { change, changePct };
}

export function maskedLabel(key: string): string {
  const tail = key.trim().slice(-4);
  return `••••…${tail}`;
}

async function fetchJson({ fetchFn, url, timeoutMs = FETCH_TIMEOUT_MS, headers }: {
  fetchFn: FetchFn; url: string; timeoutMs?: number; headers?: Record<string, string>;
}): Promise<{ ok: true; json: unknown } | { ok: false; reason: string; status?: number }> {
  let res;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      res = await fetchFn(url, { signal: controller.signal, headers: { Accept: "application/json", ...(headers ?? {}) } });
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return { ok: false, reason: "unavailable" };
  }
  if (!res || typeof res.status !== "number" || res.status < 200 || res.status >= 300) {
    return { ok: false, reason: res?.status === 429 ? "rate_limited" : "unavailable", status: res?.status };
  }
  try {
    return { ok: true, json: await res.json() };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

// --- CoinMarketCap parsing -------------------------------------------------
function cmcUsdPrice(asset: Record<string, unknown>): number | null {
  const q = asset.quote as Record<string, unknown> | unknown[] | undefined;
  let price: unknown;
  if (Array.isArray(q)) price = (q[0] as Record<string, unknown>)?.price;
  else if (q && typeof q === "object") price = (q.USD as Record<string, unknown>)?.price;
  return isFiniteNumber(price) && (price as number) > 0 ? (price as number) : null;
}

function cmcPercentChange24h(asset: Record<string, unknown>): number | null {
  const q = asset.quote as Record<string, unknown> | unknown[] | undefined;
  let v: unknown;
  if (Array.isArray(q)) v = (q[0] as Record<string, unknown>)?.percent_change_24h;
  else if (q && typeof q === "object") v = (q.USD as Record<string, unknown>)?.percent_change_24h;
  return isFiniteNumber(v) ? (v as number) : null;
}

export interface CoinEntry {
  symbol: string;
  name: string;
  usd: number;
  pkr: number | null;
  percentChange24h?: number;
}

/** Parse a CMC listings payload. Requires all five board coins with
 * finite positive USD prices — otherwise the whole payload is
 * rejected, never served partial. */
export function parseCoinMarketCapListings(json: unknown): Array<{ symbol: string; name: string; usd: number; percentChange24h?: number }> | null {
  const data = (json as Record<string, unknown>)?.data;
  if (!Array.isArray(data) || data.length === 0) return null;
  const out: Array<{ symbol: string; name: string; usd: number; percentChange24h?: number }> = [];
  for (const asset of data as Array<Record<string, unknown>>) {
    if (!asset || typeof asset.symbol !== "string" || !asset.symbol.trim()) continue;
    const usd = cmcUsdPrice(asset);
    if (usd === null) continue;
    const pct = cmcPercentChange24h(asset);
    out.push({
      symbol: asset.symbol.toUpperCase(),
      name: typeof asset.name === "string" && asset.name.trim() ? asset.name.trim() : asset.symbol.toUpperCase(),
      usd,
      ...(pct !== null ? { percentChange24h: pct } : {}),
    });
  }
  if (out.length === 0) return null;
  const have = new Set(out.map((c) => c.symbol));
  for (const symbol of CRYPTO_COINS) {
    if (!have.has(symbol)) return null;
  }
  return out;
}

export async function fetchCryptoListingsUsd({ fetchFn, apiKey, timeoutMs = FETCH_TIMEOUT_MS }: {
  fetchFn: FetchFn; apiKey: string; timeoutMs?: number;
}): Promise<{ ok: true; coins: Array<{ symbol: string; name: string; usd: number; percentChange24h?: number }> } | { ok: false; code: string; message: string; status?: number }> {
  if (!apiKey || !apiKey.trim()) {
    return { ok: false, code: "no_key", message: COINS_WAITING_FOR_KEY_MESSAGE };
  }
  const r = await fetchJson({ fetchFn, url: COINMARKETCAP_LISTINGS_URL, timeoutMs, headers: { "X-CMC_PRO_API_KEY": apiKey.trim() } });
  if (!r.ok) {
    if (r.reason === "rate_limited") return { ok: false, code: "rate_limited", message: "CoinMarketCap rate-limited this key — try again in a little while.", status: r.status };
    return { ok: false, code: "fetch_failed", message: "CoinMarketCap could not be reached right now.", status: r.status };
  }
  const parsed = parseCoinMarketCapListings(r.json);
  if (!parsed) {
    return { ok: false, code: "bad_payload", message: "CoinMarketCap answered but without usable coin prices." };
  }
  return { ok: true, coins: parsed };
}

// --- Commodities -----------------------------------------------------------
export function parseSilverResponse(json: unknown): { priceUsdPerOunce: number; updatedAt: string | null } | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  if (j.symbol !== "XAG") return null;
  if (!isFiniteNumber(j.price) || (j.price as number) <= 0) return null;
  return { priceUsdPerOunce: j.price as number, updatedAt: typeof j.updatedAt === "string" ? j.updatedAt : null };
}

export function parseOilResponse(json: unknown): { priceUsdPerBarrel: number; benchmark: string; contractMonth: string | null; updatedAt: string | null } | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  if (j.status !== "success") return null;
  const prices = (j.data as Record<string, unknown>)?.prices;
  if (!Array.isArray(prices)) return null;
  const brent = prices.find((p) => p && typeof p === "object" && (p as Record<string, unknown>).code === OIL_BENCHMARK_CODE) as Record<string, unknown> | undefined;
  if (!brent) return null;
  if (!isFiniteNumber(brent.price) || (brent.price as number) <= 0) return null;
  return {
    priceUsdPerBarrel: brent.price as number,
    benchmark: OIL_BENCHMARK_CODE,
    contractMonth: typeof brent.contract_month === "string" ? brent.contract_month : null,
    updatedAt: typeof brent.updated_at === "string" ? brent.updated_at : null,
  };
}

export async function getSilverPrice({ fetchFn }: { fetchFn: FetchFn }): Promise<
  | { ok: true; value: { priceUsdPerOunce: number; updatedAt: string | null }; source: string; effectiveDate: string | null }
  | { ok: false; reason: string; message: string }> {
  const r = await fetchJson({ fetchFn, url: SILVER_API_URL });
  if (!r.ok) {
    return { ok: false, reason: r.reason, message: r.reason === "rate_limited" ? "The silver-price service is rate-limited right now — try again in a little while." : "The silver-price service could not be reached right now — try again in a moment." };
  }
  const parsed = parseSilverResponse(r.json);
  if (!parsed) return { ok: false, reason: "unavailable", message: "The silver-price service answered but without a silver price — try again in a moment." };
  return { ok: true, value: { priceUsdPerOunce: parsed.priceUsdPerOunce, updatedAt: parsed.updatedAt }, source: SILVER_SOURCE, effectiveDate: parsed.updatedAt ?? null };
}

export async function getOilPrice({ fetchFn }: { fetchFn: FetchFn }): Promise<
  | { ok: true; value: { priceUsdPerBarrel: number; benchmark: string; contractMonth: string | null; updatedAt: string | null }; source: string; effectiveDate: string | null }
  | { ok: false; reason: string; message: string }> {
  const r = await fetchJson({ fetchFn, url: OIL_API_URL });
  if (!r.ok) {
    return { ok: false, reason: r.reason, message: r.reason === "rate_limited" ? "The oil-price service is rate-limited right now — try again in a little while." : "The oil-price service could not be reached right now — try again in a moment." };
  }
  const parsed = parseOilResponse(r.json);
  if (!parsed) return { ok: false, reason: "unavailable", message: "The oil-price service answered but without a Brent crude price — try again in a moment." };
  return { ok: true, value: { priceUsdPerBarrel: parsed.priceUsdPerBarrel, benchmark: parsed.benchmark, contractMonth: parsed.contractMonth, updatedAt: parsed.updatedAt }, source: OIL_SOURCE, effectiveDate: parsed.updatedAt ?? null };
}

// --- Dollar / gold / fuel --------------------------------------------------
export async function getDollarRate({ fetchFn }: { fetchFn: FetchFn }): Promise<
  | { ok: true; rate: number; date: string; source: string; rates: Record<string, number> | null }
  | { ok: false; reason: string; message: string }> {
  const r = await fetchJson({ fetchFn, url: DOLLAR_API_URL });
  if (!r.ok) {
    return { ok: false, reason: r.reason, message: r.reason === "rate_limited" ? "The dollar-rate service has used up its free daily limit — try again tomorrow." : "I couldn't reach the live dollar-rate service — try again in a moment." };
  }
  const j = r.json as Record<string, unknown>;
  const rate = (j?.rates as Record<string, unknown>)?.PKR;
  if (j?.result !== "success" || !isFiniteNumber(rate) || (rate as number) <= 0) {
    return { ok: false, reason: "unavailable", message: "The dollar-rate service answered but without a PKR rate — try again in a moment." };
  }
  const date = new Date().toISOString().slice(0, 10);
  // P6 (25 Nov 2026): keep the full rates map from the SAME free
  // payload (units of each currency per 1 USD) so the board can show
  // a non-Pakistan user their own currency at the cached daily rate
  // — no extra call, no new source. Only finite positive numbers.
  const rates: Record<string, number> = {};
  const rawRates = j?.rates as Record<string, unknown> | undefined;
  if (rawRates && typeof rawRates === "object") {
    for (const [code, v] of Object.entries(rawRates)) {
      if (isFiniteNumber(v) && (v as number) > 0) rates[code] = v as number;
    }
  }
  return { ok: true, rate: rate as number, date, source: "ExchangeRate-API (open.er-api.com)", rates: Object.keys(rates).length ? rates : null };
}

/**
 * P6 (25 Nov 2026) — ISO 4217 currency per country, for the prices
 * board's local-currency leg. Only codes listed here get a local
 * leg; any other country honestly gets USD only — a currency is
 * never guessed. Eurozone members share EUR. Mirrors
 * `server/lib/countries.js` (CURRENCY_BY_COUNTRY) in the main tree.
 */
export const CURRENCY_BY_COUNTRY: Record<string, string> = {
  AE: "AED", AF: "AFN", AL: "ALL", DZ: "DZD", AO: "AOA", AR: "ARS", AM: "AMD",
  AU: "AUD", AT: "EUR", AZ: "AZN", BH: "BHD", BD: "BDT", BB: "BBD", BY: "BYN",
  BE: "EUR", BZ: "BZD", BO: "BOB", BA: "BAM", BW: "BWP", BR: "BRL", BN: "BND",
  BG: "BGN", KH: "KHR", CA: "CAD", CL: "CLP", CN: "CNY", CO: "COP", CR: "CRC",
  HR: "EUR", CU: "CUP", CY: "EUR", CZ: "CZK", DK: "DKK", DO: "DOP", EC: "USD",
  EG: "EGP", SV: "USD", EE: "EUR", ET: "ETB", FJ: "FJD", FI: "EUR", FR: "EUR",
  GE: "GEL", DE: "EUR", GH: "GHS", GR: "EUR", GT: "GTQ", HN: "HNL", HK: "HKD",
  HU: "HUF", IS: "ISK", IN: "INR", ID: "IDR", IR: "IRR", IQ: "IQD", IE: "EUR",
  IL: "ILS", IT: "EUR", JM: "JMD", JP: "JPY", JO: "JOD", KZ: "KZT", KE: "KES",
  KR: "KRW", KW: "KWD", KG: "KGS", LV: "EUR", LB: "LBP", LT: "EUR", LU: "EUR",
  MY: "MYR", MT: "EUR", MU: "MUR", MX: "MXN", MD: "MDL", MN: "MNT", MA: "MAD",
  MZ: "MZN", MM: "MMK", NA: "NAD", NP: "NPR", NL: "EUR", NZ: "NZD", NI: "NIO",
  NG: "NGN", NO: "NOK", OM: "OMR", PK: "PKR", PA: "PAB", PY: "PYG", PE: "PEN",
  PH: "PHP", PL: "PLN", PT: "EUR", QA: "QAR", RO: "RON", RU: "RUB", SA: "SAR",
  RS: "RSD", SG: "SGD", SK: "EUR", SI: "EUR", ZA: "ZAR", ES: "EUR", LK: "LKR",
  SE: "SEK", CH: "CHF", TW: "TWD", TZ: "TZS", TH: "THB", TT: "TTD", TN: "TND",
  TR: "TRY", UG: "UGX", UA: "UAH", GB: "GBP", US: "USD", UY: "UYU", UZ: "UZS",
  VE: "VES", VN: "VND", YE: "YER", ZM: "ZMW", ZW: "ZWL",
};

export function currencyCodeForCountry(code: string | null | undefined): string | null {
  if (typeof code !== "string") return null;
  return CURRENCY_BY_COUNTRY[code.trim().toUpperCase()] ?? null;
}

/**
 * P6 — the signed-in user's LOCAL currency from the cached
 * ExchangeRate-API rates map. Null for Pakistan (PKR is already the
 * board's local leg), for USD countries, for unmapped countries, and
 * when the cached dollar row has no rates map — then the board
 * honestly shows USD only.
 */

/**
 * P6 gaps (25 Nov 2026) — country code -> display name, GENERATED
 * from the Node server canonical list (server/lib/countries.js).
 * The prices board returns the MAIN shape (see prices/index.ts),
 * whose `locationName` is the country name, not the code.
 */
export const COUNTRY_NAMES: Record<string, string> = {
  AF: "Afghanistan",
  AL: "Albania",
  DZ: "Algeria",
  AD: "Andorra",
  AO: "Angola",
  AG: "Antigua and Barbuda",
  AR: "Argentina",
  AM: "Armenia",
  AU: "Australia",
  AT: "Austria",
  AZ: "Azerbaijan",
  BS: "Bahamas",
  BH: "Bahrain",
  BD: "Bangladesh",
  BB: "Barbados",
  BY: "Belarus",
  BE: "Belgium",
  BZ: "Belize",
  BJ: "Benin",
  BT: "Bhutan",
  BO: "Bolivia",
  BA: "Bosnia and Herzegovina",
  BW: "Botswana",
  BR: "Brazil",
  BN: "Brunei",
  BG: "Bulgaria",
  BF: "Burkina Faso",
  BI: "Burundi",
  CV: "Cabo Verde",
  KH: "Cambodia",
  CM: "Cameroon",
  CA: "Canada",
  CF: "Central African Republic",
  TD: "Chad",
  CL: "Chile",
  CN: "China",
  CO: "Colombia",
  KM: "Comoros",
  CG: "Congo",
  CD: "Congo (Democratic Republic)",
  CR: "Costa Rica",
  HR: "Croatia",
  CU: "Cuba",
  CY: "Cyprus",
  CZ: "Czechia",
  DK: "Denmark",
  DJ: "Djibouti",
  DM: "Dominica",
  DO: "Dominican Republic",
  EC: "Ecuador",
  EG: "Egypt",
  SV: "El Salvador",
  GQ: "Equatorial Guinea",
  ER: "Eritrea",
  EE: "Estonia",
  SZ: "Eswatini",
  ET: "Ethiopia",
  FJ: "Fiji",
  FI: "Finland",
  FR: "France",
  GA: "Gabon",
  GM: "Gambia",
  GE: "Georgia",
  DE: "Germany",
  GH: "Ghana",
  GR: "Greece",
  GD: "Grenada",
  GT: "Guatemala",
  GN: "Guinea",
  GW: "Guinea-Bissau",
  GY: "Guyana",
  HT: "Haiti",
  HN: "Honduras",
  HU: "Hungary",
  IS: "Iceland",
  IN: "India",
  ID: "Indonesia",
  IR: "Iran",
  IQ: "Iraq",
  IE: "Ireland",
  IL: "Israel",
  IT: "Italy",
  JM: "Jamaica",
  JP: "Japan",
  JO: "Jordan",
  KZ: "Kazakhstan",
  KE: "Kenya",
  KI: "Kiribati",
  KW: "Kuwait",
  KG: "Kyrgyzstan",
  LA: "Laos",
  LV: "Latvia",
  LB: "Lebanon",
  LS: "Lesotho",
  LR: "Liberia",
  LY: "Libya",
  LI: "Liechtenstein",
  LT: "Lithuania",
  LU: "Luxembourg",
  MG: "Madagascar",
  MW: "Malawi",
  MY: "Malaysia",
  MV: "Maldives",
  ML: "Mali",
  MT: "Malta",
  MH: "Marshall Islands",
  MR: "Mauritania",
  MU: "Mauritius",
  MX: "Mexico",
  FM: "Micronesia",
  MD: "Moldova",
  MC: "Monaco",
  MN: "Mongolia",
  ME: "Montenegro",
  MA: "Morocco",
  MZ: "Mozambique",
  MM: "Myanmar",
  NA: "Namibia",
  NR: "Nauru",
  NP: "Nepal",
  NL: "Netherlands",
  NZ: "New Zealand",
  NI: "Nicaragua",
  NE: "Niger",
  NG: "Nigeria",
  KP: "North Korea",
  MK: "North Macedonia",
  NO: "Norway",
  OM: "Oman",
  PK: "Pakistan",
  PW: "Palau",
  PS: "Palestine",
  PA: "Panama",
  PG: "Papua New Guinea",
  PY: "Paraguay",
  PE: "Peru",
  PH: "Philippines",
  PL: "Poland",
  PT: "Portugal",
  QA: "Qatar",
  RO: "Romania",
  RU: "Russia",
  RW: "Rwanda",
  KN: "Saint Kitts and Nevis",
  LC: "Saint Lucia",
  VC: "Saint Vincent and the Grenadines",
  WS: "Samoa",
  SM: "San Marino",
  ST: "Sao Tome and Principe",
  SA: "Saudi Arabia",
  SN: "Senegal",
  RS: "Serbia",
  SC: "Seychelles",
  SL: "Sierra Leone",
  SG: "Singapore",
  SK: "Slovakia",
  SI: "Slovenia",
  SB: "Solomon Islands",
  SO: "Somalia",
  ZA: "South Africa",
  KR: "South Korea",
  SS: "South Sudan",
  ES: "Spain",
  LK: "Sri Lanka",
  SD: "Sudan",
  SR: "Suriname",
  SE: "Sweden",
  CH: "Switzerland",
  SY: "Syria",
  TW: "Taiwan",
  TJ: "Tajikistan",
  TZ: "Tanzania",
  TH: "Thailand",
  TL: "Timor-Leste",
  TG: "Togo",
  TO: "Tonga",
  TT: "Trinidad and Tobago",
  TN: "Tunisia",
  TR: "Turkey",
  TM: "Turkmenistan",
  TV: "Tuvalu",
  UG: "Uganda",
  UA: "Ukraine",
  AE: "United Arab Emirates",
  GB: "United Kingdom",
  US: "United States",
  UY: "Uruguay",
  UZ: "Uzbekistan",
  VU: "Vanuatu",
  VA: "Vatican City",
  VE: "Venezuela",
  VN: "Vietnam",
  YE: "Yemen",
  ZM: "Zambia",
  ZW: "Zimbabwe",
};

/** Display name for an ISO country code, or null when unknown. */
export function countryNameForCode(code: string | null | undefined): string | null {
  if (!code) return null;
  return COUNTRY_NAMES[code.trim().toUpperCase()] ?? null;
}
export function localCurrencyForCountry(
  country: string | null | undefined,
  dollarValue: { rates?: Record<string, number> | null } | null,
  source?: string | null,
): { code: string; rateVsUsd: number; source: string } | null {
  if (!country || country === "PK") return null;
  const currency = currencyCodeForCountry(country);
  if (!currency || currency === "USD") return null;
  const rates = dollarValue?.rates;
  const rateVsUsd = rates && isFiniteNumber(rates[currency]) ? (rates[currency] as number) : null;
  if (rateVsUsd === null) return null;
  return { code: currency, rateVsUsd, source: source ?? "ExchangeRate-API" };
}

export async function getGoldPrice({ fetchFn, dollarRate }: { fetchFn: FetchFn; dollarRate?: { rate: number; date: string } | null }): Promise<
  | { ok: true; priceUsdPerOunce: number; pkrPerTola: number | null; dollarRateDate: string | null; updatedAt: string | null; source: string }
  | { ok: false; reason: string; message: string }> {
  const r = await fetchJson({ fetchFn, url: GOLD_API_URL });
  if (!r.ok) {
    return { ok: false, reason: r.reason, message: r.reason === "rate_limited" ? "The gold-price service is rate-limited right now — try again in a little while." : "I couldn't reach the live gold-price service — try again in a moment." };
  }
  const j = r.json as Record<string, unknown>;
  if (j?.symbol !== "XAU" || !isFiniteNumber(j.price) || (j.price as number) <= 0) {
    return { ok: false, reason: "unavailable", message: "The gold-price service answered but without a gold price — try again in a moment." };
  }
  const price = j.price as number;
  let pkrPerTola: number | null = null;
  let dollarRateDate: string | null = null;
  if (dollarRate && isFiniteNumber(dollarRate.rate)) {
    pkrPerTola = (price / GRAMS_PER_TROY_OUNCE) * dollarRate.rate * GRAMS_PER_TOLA;
    dollarRateDate = dollarRate.date ?? null;
  }
  return { ok: true, priceUsdPerOunce: price, pkrPerTola, dollarRateDate, updatedAt: typeof j.updatedAt === "string" ? j.updatedAt : null, source: "gold-api.com" };
}

const FUEL_PRODUCT_MAP: Array<{ match: RegExp; key: string; label: string }> = [
  { match: /\bpetrol\b/i, key: "petrol", label: "Petrol" },
  { match: /diesel/i, key: "diesel", label: "High-Speed Diesel" },
];

export async function getFuelPrices({ fetchFn, now = Date.now() }: { fetchFn: FetchFn; now?: number }): Promise<
  | { ok: true; prices: Array<{ fuel: string; label: string; price: number; currency: string; unit: string }>; effectiveDate: string; stale: boolean; source: string }
  | { ok: false; reason: string; message: string }> {
  const r = await fetchJson({ fetchFn, url: FUEL_API_URL });
  if (!r.ok) {
    return { ok: false, reason: r.reason, message: r.reason === "rate_limited" ? "The fuel-price service is rate-limited right now — try again in a little while." : "I couldn't reach the live fuel-price service — try again in a moment." };
  }
  const j = r.json as Record<string, unknown>;
  const effectiveDate = j?.effectiveDate;
  const products = j?.products;
  if (typeof effectiveDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) || !Array.isArray(products)) {
    return { ok: false, reason: "unavailable", message: "The fuel-price service answered but without prices — try again in a moment." };
  }
  const prices: Array<{ fuel: string; label: string; price: number; currency: string; unit: string }> = [];
  for (const p of products as Array<Record<string, unknown>>) {
    if (!p || typeof p.product !== "string" || !isFiniteNumber(p.pricePkr)) continue;
    const mapped = FUEL_PRODUCT_MAP.find((m) => m.match.test(p.product as string));
    if (!mapped) continue;
    prices.push({ fuel: mapped.key, label: mapped.label, price: p.pricePkr as number, currency: "PKR", unit: typeof p.unit === "string" ? p.unit : "litre" });
  }
  const petrol = prices.find((p) => p.fuel === "petrol");
  const diesel = prices.find((p) => p.fuel === "diesel");
  if (!petrol || !diesel) {
    return { ok: false, reason: "unavailable", message: "The fuel-price service answered but without petrol and diesel prices — try again in a moment." };
  }
  const effectiveMs = Date.parse(`${effectiveDate}T00:00:00Z`);
  const ageDays = Number.isFinite(effectiveMs) ? (now - effectiveMs) / 86400000 : null;
  const stale = ageDays === null ? true : ageDays > FUEL_STALE_AFTER_DAYS;
  return { ok: true, prices, effectiveDate, stale, source: "oilprices.pk" };
}

// --- Cache-through getter --------------------------------------------------
export interface CachedResult {
  ok: boolean;
  value?: unknown;
  source?: string;
  effectiveDate?: string | null;
  fetchedAt?: number;
  fromCache?: boolean;
  stale?: boolean;
  fetchFailed?: boolean;
  code?: string;
  message?: string;
}

type Fetcher = () => Promise<{ ok: true; value: unknown; source: string; effectiveDate?: string | null } | { ok: false; message: string }>;

/** Lazy refresh on read (value-cache.js getCachedValue). The outgoing
 * current value is saved to price_history BEFORE the cache row is
 * overwritten. Failed refresh serves last-known, labelled stale. */
export async function getCachedValue(
  db: Db,
  key: string,
  { ttlMs, fetcher, now = Date.now(), force = false }: { ttlMs: number; fetcher: Fetcher; now?: number; force?: boolean },
): Promise<CachedResult> {
  const cached: DailyValue | null = await db.getDailyValue(key);
  if (!force && cached && now - cached.fetchedAt < ttlMs) {
    return { ok: true, value: cached.value, source: cached.source, effectiveDate: cached.effectiveDate, fetchedAt: cached.fetchedAt, fromCache: true, stale: cached.stale };
  }
  let fresh: Awaited<ReturnType<Fetcher>>;
  try {
    fresh = await fetcher();
  } catch (e) {
    fresh = { ok: false, message: String((e as Error)?.message ?? e).slice(0, 160) };
  }
  if (fresh && fresh.ok) {
    await recordPreviousForCacheKey(db, key, cached, now);
    await db.setDailyValue(key, fresh.value, fresh.source, fresh.effectiveDate ?? null, now, false);
    return { ok: true, value: fresh.value, source: fresh.source, effectiveDate: fresh.effectiveDate ?? null, fetchedAt: now, fromCache: false, stale: false };
  }
  if (cached) {
    return { ok: true, value: cached.value, source: cached.source, effectiveDate: cached.effectiveDate, fetchedAt: cached.fetchedAt, fromCache: true, stale: true, fetchFailed: true, message: (fresh as { message?: string })?.message ?? undefined };
  }
  return { ok: false, code: "fetch_failed", message: (fresh as { message?: string })?.message ?? "Could not fetch the live value right now." };
}

/** Save the outgoing value(s) as the previous value(s). Crypto lists
 * save one price_history row per coin (crypto:<SYMBOL>); every other
 * key saves under its own key. */
export async function recordPreviousForCacheKey(db: Db, key: string, cached: DailyValue | null, now: number): Promise<void> {
  if (!cached || cached.value === undefined || cached.value === null) return;
  if (key === CRYPTO_CACHE_KEY && Array.isArray(cached.value)) {
    for (const coin of cached.value as Array<Record<string, unknown>>) {
      if (coin && typeof coin.symbol === "string") {
        await db.savePreviousPrice(`crypto:${coin.symbol.toUpperCase()}`, coin, cached.fetchedAt);
      }
    }
    return;
  }
  if (key === "fuel" && cached.value && typeof cached.value === "object") {
    // The outgoing fuel row object ({ fuel, price, ... }) is saved
    // per fuel ('petrol' / 'diesel'), like Node (v35).
    const prices = ((cached.value as Record<string, unknown>).prices as Array<Record<string, unknown>>) ?? [];
    for (const row of prices) {
      if (row && typeof row.fuel === "string") {
        await db.savePreviousPrice(row.fuel, row, cached.fetchedAt);
      }
    }
    return;
  }
  await db.savePreviousPrice(key, cached.value, cached.fetchedAt);
  void now;
}

// --- CMC rotation ----------------------------------------------------------
export interface CmcKey {
  slotNo: number;
  key: string;
  label: string;
}

/** Keys come ONLY from Edge Function secrets (env CMC_API_KEY_1/2/3).
 * Slot roles are by creation order: 1 primary, 2 secondary,
 * 3 tertiary reserve. */
export function cmcKeysFromEnv(env: (name: string) => string | undefined): CmcKey[] {
  const out: CmcKey[] = [];
  for (let n = 1; n <= 3; n++) {
    const key = env(`CMC_API_KEY_${n}`);
    if (key && key.trim()) out.push({ slotNo: n, key: key.trim(), label: maskedLabel(key) });
  }
  return out;
}

export function cmcRoutineSlotAllowed(todaySlots: number[], slotNo: number, emergency: boolean): boolean {
  if (todaySlots.includes(slotNo)) return true; // already started today
  // Slot 3 is already the active emergency key today: starting a new
  // routine slot would make THREE distinct keys today.
  if (emergency) return false;
  return todaySlots.length < 2; // at most TWO distinct keys per day
}

export interface CmcBudgetSlot {
  slotNo: number;
  label: string;
  used: number;
  limit: number;
  nearExhausted: boolean;
}

export async function cryptoBudgetState(db: Db, keys: CmcKey[], now = Date.now()): Promise<{
  slots: CmcBudgetSlot[];
  dailySlotsUsed: number[];
  emergencyActivatedToday: boolean;
  monthlyLimit: number;
}> {
  const month = utcMonth(now);
  const today = utcDay(now);
  const daily = await db.getCmcDailyState(today);
  const slots: CmcBudgetSlot[] = [];
  for (const k of keys) {
    const used = await db.getCmcSlotUsage(k.slotNo, month);
    slots.push({ slotNo: k.slotNo, label: k.label, used, limit: CMC_MONTHLY_LIMIT, nearExhausted: used >= CMC_MONTHLY_LIMIT * CMC_NEAR_EXHAUSTED_PCT });
  }
  return { slots, dailySlotsUsed: daily.slots, emergencyActivatedToday: daily.emergency, monthlyLimit: CMC_MONTHLY_LIMIT };
}

/** The CMC refresh with the full §AJ three-key policy. Returns the
 * coin list (with PKR converted at fetch time) or an honest failure
 * with ZERO HTTP calls when there is no key or the budget is gone. */
export async function getCryptoPrices(
  db: Db,
  { fetchFn, keys, now = Date.now(), force = false }: { fetchFn: FetchFn; keys: CmcKey[]; now?: number; force?: boolean },
): Promise<CachedResult & { budget?: Awaited<ReturnType<typeof cryptoBudgetState>> }> {
  const budget = await cryptoBudgetState(db, keys, now);
  const dollarRow = await db.getDailyValue("dollar");
  const dollarRate =
    dollarRow && dollarRow.value && typeof (dollarRow.value as Record<string, unknown>).rate === "number"
      ? ((dollarRow.value as Record<string, unknown>).rate as number)
      : null;

  const fetcher: Fetcher = async () => {
    if (keys.length === 0) return { ok: false, message: COINS_WAITING_FOR_KEY_MESSAGE };
    const today = utcDay(now);
    const month = utcMonth(now);
    const daily = await db.getCmcDailyState(today);
    const usage = new Map<number, number>();
    for (const k of keys) usage.set(k.slotNo, await db.getCmcSlotUsage(k.slotNo, month));

    // Routine candidates: slots 1+2 only, healthy, under budget, and
    // allowed by the two-keys-per-day rule. Slot 3 is NEVER a routine
    // candidate. When slot 3 is already the active emergency key
    // today, slot 2 is excluded (starting it would be a third key).
    const routine = keys.filter((k) => k.slotNo !== 3)
      .filter((k) => (usage.get(k.slotNo) ?? 0) < CMC_MONTHLY_LIMIT * CMC_NEAR_EXHAUSTED_PCT)
      .filter((k) => cmcRoutineSlotAllowed(daily.slots, k.slotNo, daily.emergency));
    // Emergency candidate: slot 3, attempted ONLY after the routine
    // slots have both failed with 429/401/403 (or when no routine
    // slot is usable at all). It is the sole exception to the
    // two-keys-per-day rule, recorded with emergency: true.
    const emergencyKey = keys.find((k) => k.slotNo === 3);
    const emergencyUsable = emergencyKey !== undefined &&
      (usage.get(3) ?? 0) < CMC_MONTHLY_LIMIT * CMC_NEAR_EXHAUSTED_PCT;

    const attempts: CmcKey[] = [...routine.slice(0, 2)];
    if (emergencyUsable && emergencyKey && !attempts.some((a) => a.slotNo === 3)) attempts.push(emergencyKey);
    if (attempts.length === 0) {
      const allExhausted = keys.every((k) => (usage.get(k.slotNo) ?? 0) >= CMC_MONTHLY_LIMIT * CMC_NEAR_EXHAUSTED_PCT);
      return { ok: false, message: allExhausted ? CMC_BUDGET_EXHAUSTED_MESSAGE : "No CoinMarketCap key is available for a routine refresh right now." };
    }

    // Try the primary; on a 429 shift ONCE to the next attempt (the
    // secondary, or the emergency slot 3 when both routine slots
    // failed). A 401/403 marks the slot error and shifts once. Any
    // other failure does NOT burn the next key.
    let lastError = "CoinMarketCap could not be reached right now.";
    for (let i = 0; i < attempts.length; i++) {
      const attempt = attempts[i];
      const isEmergency = attempt.slotNo === 3;
      const res = await fetchCryptoListingsUsd({ fetchFn, apiKey: attempt.key });
      await db.recordCmcSlotUsage(attempt.slotNo, month);
      await db.recordCmcDailySlotUse(attempt.slotNo, isEmergency, today);
      if (res.ok) {
        const coins: CoinEntry[] = res.coins.map((c) => ({
          symbol: c.symbol,
          name: c.name,
          usd: c.usd,
          pkr: dollarRate !== null ? Math.round(c.usd * dollarRate) : null,
          ...(c.percentChange24h !== undefined ? { percentChange24h: c.percentChange24h } : {}),
        }));
        return { ok: true, value: coins, source: "coinmarketcap", effectiveDate: today };
      }
      lastError = res.message;
      // Retry ONCE, and only for the two cases the §AJ policy names:
      // a 429 (shift to the secondary / emergency key) or a 401/403
      // (bad key — mark error by shifting). A soft failure (timeout,
      // 500, bad payload) does NOT burn the next key.
      const retryable =
        res.code === "rate_limited" ||
        (res.code === "fetch_failed" && (res.status === 401 || res.status === 403));
      if (!retryable) break;
      if (i + 1 >= attempts.length) break;
    }
    return { ok: false, message: lastError };
  };

  const result = await getCachedValue(db, CRYPTO_CACHE_KEY, { ttlMs: VALUE_TTL_MS.crypto, fetcher, now, force });
  return { ...result, budget };
}

// --- Dynamic coin aliases --------------------------------------------------
export interface CoinAliasIndex {
  byPhrase: Map<string, string>; // normalised phrase -> SYMBOL
  collisions: Array<{ phrase: string; kept: string; dropped: string }>;
}

/** Build the alias map DYNAMICALLY from the cached top-100 list —
 * never a hardcoded coin list. Aliases per coin: full name, symbol,
 * and the "btc usd" pair forms. Plus ONE documented extra alias:
 * "ether" -> ETH. Longest-phrase-first, whole words only. */
export function buildCoinAliasIndex(coins: Array<{ symbol: string; name: string }>): CoinAliasIndex {
  const byPhrase = new Map<string, string>();
  const collisions: Array<{ phrase: string; kept: string; dropped: string }> = [];
  const add = (phrase: string, symbol: string) => {
    const p = phrase.toLowerCase().trim();
    if (!p) return;
    const existing = byPhrase.get(p);
    if (existing && existing !== symbol) {
      collisions.push({ phrase: p, kept: existing, dropped: symbol });
      return;
    }
    byPhrase.set(p, symbol);
  };
  for (const coin of coins) {
    const sym = coin.symbol.toUpperCase();
    add(coin.name, sym);
    add(sym, sym);
    add(`${sym.toLowerCase()} usd`, sym);
    add(`${sym.toLowerCase()}/usd`, sym);
    add(`${sym.toLowerCase()}-usd`, sym);
  }
  add("ether", "ETH");
  return { byPhrase, collisions };
}

/** Find a coin in a message: longest phrase first, whole words only. */
export function findCoinInText(text: string, index: CoinAliasIndex): string | null {
  const norm = text.toLowerCase().replace(/[^a-z0-9\s/$-]/g, " ").replace(/\s+/g, " ").trim();
  const phrases = [...index.byPhrase.keys()].sort((a, b) => b.length - a.length);
  for (const phrase of phrases) {
    const re = new RegExp(`(^|\\s)${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`);
    if (re.test(norm)) return index.byPhrase.get(phrase) ?? null;
  }
  return null;
}

const PRICE_WORDS = ["price", "rate", "qeemat", "keemat", "daam", "kitne", "kitna", "kitni", "kya chal", "chal rahi", "chal raha", "batao"];

/** Does the message ask for a coin's PRICE (needs BOTH a coin word
 * AND a price word — "bitcoin kya hai" falls through to the KB)? */
export function messageAsksCoinPrice(text: string, index: CoinAliasIndex): string | null {
  const symbol = findCoinInText(text, index);
  if (!symbol) return null;
  const norm = text.toLowerCase();
  if (!PRICE_WORDS.some((w) => norm.includes(w)) && !/\brs\b|\bpkr\b|\$/.test(norm)) return null;
  return symbol;
}

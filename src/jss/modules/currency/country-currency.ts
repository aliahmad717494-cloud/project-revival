// @ts-nocheck
/**
 * Country -> ISO 4217 currency map for the CLIENT (P6 gaps round,
 * 25 Nov 2026).
 *
 * GENERATED from the server canonical map
 * (server/lib/countries.js CURRENCY_BY_COUNTRY) — the server is
 * the authority; do not edit by hand. Eurozone countries map to EUR.
 * Unmapped countries return null: the client then honestly shows USD
 * only and never guesses a currency.
 *
 * Used by the voice dollar/fuel actions, the finance panels and the
 * GST/News country labelling. Amounts stored server-side stay PKR
 * (see server/lib/local-currency.js); this map only decides HOW an
 * amount is DISPLAYED for the signed-in user country.
 */

export const CURRENCY_BY_COUNTRY: Record<string, string> = {
  AE: 'AED',
  AF: 'AFN',
  AL: 'ALL',
  DZ: 'DZD',
  AO: 'AOA',
  AR: 'ARS',
  AM: 'AMD',
  AU: 'AUD',
  AT: 'EUR',
  AZ: 'AZN',
  BH: 'BHD',
  BD: 'BDT',
  BB: 'BBD',
  BY: 'BYN',
  BE: 'EUR',
  BZ: 'BZD',
  BO: 'BOB',
  BA: 'BAM',
  BW: 'BWP',
  BR: 'BRL',
  BN: 'BND',
  BG: 'BGN',
  KH: 'KHR',
  CA: 'CAD',
  CL: 'CLP',
  CN: 'CNY',
  CO: 'COP',
  CR: 'CRC',
  HR: 'EUR',
  CU: 'CUP',
  CY: 'EUR',
  CZ: 'CZK',
  DK: 'DKK',
  DO: 'DOP',
  EC: 'USD',
  EG: 'EGP',
  SV: 'USD',
  EE: 'EUR',
  ET: 'ETB',
  FJ: 'FJD',
  FI: 'EUR',
  FR: 'EUR',
  GE: 'GEL',
  DE: 'EUR',
  GH: 'GHS',
  GR: 'EUR',
  GT: 'GTQ',
  HN: 'HNL',
  HK: 'HKD',
  HU: 'HUF',
  IS: 'ISK',
  IN: 'INR',
  ID: 'IDR',
  IR: 'IRR',
  IQ: 'IQD',
  IE: 'EUR',
  IL: 'ILS',
  IT: 'EUR',
  JM: 'JMD',
  JP: 'JPY',
  JO: 'JOD',
  KZ: 'KZT',
  KE: 'KES',
  KR: 'KRW',
  KW: 'KWD',
  KG: 'KGS',
  LV: 'EUR',
  LB: 'LBP',
  LT: 'EUR',
  LU: 'EUR',
  MY: 'MYR',
  MT: 'EUR',
  MU: 'MUR',
  MX: 'MXN',
  MD: 'MDL',
  MN: 'MNT',
  MA: 'MAD',
  MZ: 'MZN',
  MM: 'MMK',
  NA: 'NAD',
  NP: 'NPR',
  NL: 'EUR',
  NZ: 'NZD',
  NI: 'NIO',
  NG: 'NGN',
  NO: 'NOK',
  OM: 'OMR',
  PK: 'PKR',
  PA: 'PAB',
  PY: 'PYG',
  PE: 'PEN',
  PH: 'PHP',
  PL: 'PLN',
  PT: 'EUR',
  QA: 'QAR',
  RO: 'RON',
  RU: 'RUB',
  SA: 'SAR',
  RS: 'RSD',
  SG: 'SGD',
  SK: 'EUR',
  SI: 'EUR',
  ZA: 'ZAR',
  ES: 'EUR',
  LK: 'LKR',
  SE: 'SEK',
  CH: 'CHF',
  TW: 'TWD',
  TZ: 'TZS',
  TH: 'THB',
  TT: 'TTD',
  TN: 'TND',
  TR: 'TRY',
  UG: 'UGX',
  UA: 'UAH',
  GB: 'GBP',
  US: 'USD',
  UY: 'UYU',
  UZ: 'UZS',
  VE: 'VES',
  VN: 'VND',
  YE: 'YER',
  ZM: 'ZMW',
  ZW: 'ZWL',

};

/** ISO 4217 currency code for a country code, or null when unmapped. */
export function currencyCodeForCountry(code: string | null | undefined): string | null {
  if (!code) return null;
  return CURRENCY_BY_COUNTRY[code.trim().toUpperCase()] ?? null;
}

/**
 * Format an amount in a currency code, e.g. `Rs 1,500`, `$5.43`,
 * `£4.14`. PKR keeps the app's existing `Rs` style; other codes use
 * Intl narrow symbols with the code as a fallback when the runtime
 * has no symbol for the currency.
 */
export function formatMoney(amount: number, currency: string | null | undefined): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '—';
  const code = (currency ?? 'PKR').toUpperCase();
  if (code === 'PKR') return `Rs ${n.toLocaleString('en-PK', { maximumFractionDigits: 2 })}`;
  try {
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).format(n);
  } catch {
    return `${code} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}

/**
 * One-line display for a PKR-stored amount converted at the cached
 * daily rate: the local amount first, the original PKR second, e.g.
 * `$5.43 (Rs 1,500)`. When no conversion is available the PKR
 * amount is shown on its own — never a guessed conversion.
 */
export function formatConvertedPkr(
  amountPkr: number,
  local: { local?: number | null; localCurrency?: string | null } | null | undefined,
): string {
  const pkr = formatMoney(amountPkr, 'PKR');
  if (!local || typeof local.local !== 'number' || !local.localCurrency) return pkr;
  return `${formatMoney(local.local, local.localCurrency)} (${pkr})`;
}

/** Default news topic for a country (P6 gap (e)): Pakistan keeps
 * its Pakistan topic; every other country gets World, because the
 * BBC RSS backend has no per-country feed — a country name as a
 * topic would silently fall back to the top feed. */
export function defaultNewsTopic(locationCountry: string | null | undefined): string {
  return locationCountry && locationCountry.trim().toUpperCase() === 'PK' ? 'Pakistan' : 'World';
}

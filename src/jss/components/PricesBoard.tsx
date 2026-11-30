// @ts-nocheck
/**
 * Live Prices Board — client panel (§AI Stream 2, 20 Nov 2026).
 *
 * Talks to the REAL board route (GET /api/v1/prices/board), which
 * reads the server's daily live-value cache (§O, 24h TTL) — the
 * server fetches each value once per day and every client reads the
 * cached value, so this panel never triggers a per-user fetch.
 *
 * - Pakistan location: petrol, diesel, gold (PKR + USD) and five
 *   crypto coins (BTC, ETH, BNB, SOL, XRP — PKR + USD) from the ONE
 *   'crypto' cache key.
 * - Every location: silver (USD + PKR per tola, gold-api.com) and
 *   Brent crude oil (USD + PKR per barrel, OilPriceAPI keyless
 *   endpoint — verified 26 Nov 2026 to track the live market, see
 *   verify-logs/final-website/impl/d3-tools/README.md) — §AJ Stream 4, international market prices.
 * - COPY (§AJ Stream 4): the five main prices — petrol, diesel,
 *   BTC, Ethereum, gold — each have a Copy button that copies
 *   "<Label>: <price> — checked <date>" to the clipboard (UI-only,
 *   no server call). The date comes from the value's own fetchedAt.
 * - Any other location: gold + the five coins (USD); the fuel rows are
 *   honestly ABSENT (null in the response, never zero, never another
 *   country's prices) with a note that fuel prices are Pakistan-only.
 * - P6 (25 Nov 2026 — Global country-aware prices): a non-Pakistan
 *   user NEVER sees PKR here. Gold/silver render per troy ounce in USD
 *   plus their own local currency (from `board.localCurrency`, converted
 *   at the cached daily rate and labelled); coins and oil render in USD
 *   plus the local currency; when no local rate exists they render USD
 *   only. Pakistan rendering is unchanged (PKR + USD, per tola).
 * - Every row shows its "last updated" time; a stale or unavailable
 *   value is labelled honestly — a number is never invented.
 * - Coins: fetched live from CoinMarketCap (Phase 3 correction,
 *   22 Nov 2026 — the "key still awaited" note was stale: Ali
 *   supplied three CMC keys on 20–21 Nov 2026, all three slots read
 *   `ok` in the live DB, and the board's crypto cache refreshes from
 *   CoinMarketCap once per day like every other value; verified live
 *   22 Nov 2026 with BTC $59,193). A coin row with no cached value
 *   honestly says "unavailable" with the server's reason.
 *
 * The location comes from the signed-in user's profile (server-side);
 * this component sends no location of its own.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { buildCopyText, copyTextToClipboard } from '../modules/ai/copy-price';

export interface BoardValue {
  available: boolean;
  reason?: string;
  symbol?: string;
  pricePkrPerLitre?: number;
  usdPerOunce?: number | null;
  usdPerTola?: number | null;
  pkrPerTola?: number | null;
  usd?: number | null;
  pkr?: number | null;
  /** §AJ Stream 4: oil row (USD/PKR per barrel) + benchmark label. */
  usdPerBarrel?: number | null;
  pkrPerBarrel?: number | null;
  benchmark?: string | null;
  contractMonth?: string | null;
  pkrConvertedFromUsd?: boolean;
  usdConvertedFromPkr?: boolean;
  /** P6: local-currency leg for a non-Pakistan user (converted from USD
   *  at the cached daily rate; null when no rate exists — USD only). */
  localPerOunce?: number | null;
  localPerBarrel?: number | null;
  local?: number | null;
  localCode?: string | null;
  localConvertedFromUsd?: boolean;
  /** §AJ Stream 2: previous price (same shape as the current row, subset) + change vs it. Null previous = first recorded price — never a fabricated number. */
  previous?: {
    pricePkrPerLitre?: number;
    usdPerOunce?: number | null;
    usdPerTola?: number | null;
    pkrPerTola?: number | null;
    usd?: number | null;
    pkr?: number | null;
    usdPerBarrel?: number | null;
    fetchedAt?: number;
  } | null;
  change?: number | null;
  changePct?: number | null;
  changeBasis?: string | null;
  /** CoinMarketCap 24h % change where the listings payload provided it (24h window — separate from the previous-vs-current change). */
  percentChange24h?: number | null;
  source?: string;
  effectiveDate?: string | null;
  fetchedAt?: number;
  stale?: boolean;
  fetchFailed?: boolean;
  rate?: number;
  date?: string | null;
}

export interface PricesBoardData {
  ok: boolean;
  locationCountry: string | null;
  locationName: string | null;
  isPakistan: boolean;
  /** P6: the user's own currency (null for Pakistan — PKR is the local
   *  leg there — and null when no cached rate exists). */
  localCurrency?: { code: string; rateVsUsd: number; source: string } | null;
  generatedAt: number;
  lastUpdated: number | null;
  fuelNote: string | null;
  locationNote: string | null;
  values: {
    petrol: BoardValue | null;
    diesel: BoardValue | null;
    gold: BoardValue;
    silver: BoardValue;
    oil: BoardValue;
    coins: Record<string, BoardValue>;
    dollarRate: BoardValue;
  };
}

interface Props {
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

function formatUpdated(fetchedAt: number | undefined | null): string {
  if (!fetchedAt) return 'Last updated: unknown';
  return `Last updated: ${new Date(fetchedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function staleLabel(value: BoardValue): string {
  if (value.fetchFailed) return ' (last known value — a fresh value could not be fetched)';
  if (value.stale) return ' (last known value — may not be current)';
  return '';
}

/**
 * §AJ Stream 2 — previous + change line for one row. `formatAmount`
 * renders an absolute amount in the row's own unit (e.g. Rs 1 per
 * litre, $100). No previous → the honest "first price" note, never
 * a fabricated number. Null change/changePct → no change part.
 */
function changeLine(
  value: BoardValue,
  previousText: string | null,
  formatAmount: (n: number) => string,
): string {
  if (!value.available) return '';
  if (previousText === null) return ' · First recorded price — no previous price yet.';
  if (value.change === null || value.change === undefined || value.changePct === null || value.changePct === undefined) {
    return ` · Previously: ${previousText}`;
  }
  const dir = value.change > 0 ? 'up' : value.change < 0 ? 'down' : 'unchanged';
  const pctNum = Number(value.changePct.toFixed(1));
  const pct = value.changePct > 0 ? `+${pctNum}%` : `${pctNum}%`;
  if (value.change === 0) return ` · Previously: ${previousText} · Change: unchanged (0%)`;
  return ` · Previously: ${previousText} · Change: ${dir} ${formatAmount(Math.abs(value.change))} (${pct})`;
}

function pct24hLine(percentChange24h: number | null | undefined): string {
  if (percentChange24h === null || percentChange24h === undefined) return '';
  const sign = percentChange24h > 0 ? '+' : '';
  return ` · 24h: ${sign}${Number(percentChange24h.toFixed(1))}%`;
}

/**
 * §AJ Stream 4 — Copy button for one of the five main prices.
 * Copies "<Label>: <price> — checked <date>" (date from the
 * value's own fetchedAt) via the clipboard API with a textarea
 * fallback. UI-only — no server call. Shows "Copied" briefly on
 * success; the button is only rendered when a copy text exists.
 */
function CopyPriceButton({ label, priceText, fetchedAt, testId }: {
  label: string;
  priceText: string | null | undefined;
  fetchedAt: number | undefined | null;
  testId: string;
}) {
  const [copied, setCopied] = useState(false);
  const text = buildCopyText(label, priceText, fetchedAt);
  if (text === null) return null;
  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={`Copy ${label} price`}
      onClick={() => {
        void copyTextToClipboard(text).then((ok) => {
          if (!ok) return;
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        });
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

export default function PricesBoard({ fetchFn, baseUrl = getApiBaseUrl() }: Props) {
  const fetchImpl = fetchFn ?? fetch;
  const [board, setBoard] = useState<PricesBoardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchImpl(`${baseUrl}/prices/board`, { credentials: 'same-origin' });
      if (!res.ok) {
        if (res.status === 401) {
          setLoadError('Sign in to see your live prices board.');
          return;
        }
        let message = 'Could not load the live prices board.';
        try {
          const body = (await res.json()) as { error?: { message?: string } };
          if (body?.error?.message) message = body.error.message;
        } catch { /* keep the default */ }
        setLoadError(message);
        return;
      }
      const data = (await res.json()) as PricesBoardData;
      setBoard(data);
    } catch {
      setLoadError('Chat backend unavailable — the backend could not be reached. Please try again later.');
    } finally {
      setLoading(false);
    }
  }, [fetchImpl, baseUrl]);

  useEffect(() => {
    void load();
  }, [load]);

  const fmtPkr = (n: number): string => `Rs ${n.toLocaleString('en-PK')}`;
  const fmtUsd = (n: number): string => `$${n.toLocaleString('en-US')}`;
  /** P6: Pakistan users see PKR; everyone else sees USD + their own
   *  currency (never PKR). `board` is null while loading. */
  const isPakistan = board?.isPakistan ?? false;
  const localCode = !isPakistan ? (board?.localCurrency?.code ?? null) : null;
  const fmtLocal = (n: number, code: string): string => `${code} ${n.toLocaleString('en-US')}`;
  /** Local-currency leg for one USD-based row, e.g. " / GBP 3,100 per
   *  troy ounce (converted from USD at the cached daily rate)". Empty
   *  when there is no local currency — USD only, never invented. */
  const localLeg = (amount: number | null | undefined, unit: string): string => {
    if (!localCode || amount === null || amount === undefined) return '';
    return ` / ${fmtLocal(amount, localCode)}${unit ? ` per ${unit}` : ''} (converted from USD at the cached daily rate)`;
  };
  /** USD leg for a metal row: per tola first for Pakistan (unchanged),
   *  per troy ounce first for everyone else. */
  const usdMetalText = (value: BoardValue): string => {
    if (isPakistan) {
      if (value.usdPerTola !== null && value.usdPerTola !== undefined) return `${fmtUsd(value.usdPerTola)} per tola`;
      if (value.usdPerOunce !== null && value.usdPerOunce !== undefined) return `${fmtUsd(value.usdPerOunce)} per troy ounce`;
      return 'price in USD unavailable';
    }
    if (value.usdPerOunce !== null && value.usdPerOunce !== undefined) return `${fmtUsd(value.usdPerOunce)} per troy ounce`;
    if (value.usdPerTola !== null && value.usdPerTola !== undefined) return `${fmtUsd(value.usdPerTola)} per tola`;
    return 'price in USD unavailable';
  };
  /** PKR leg for a metal row (Pakistan only, unchanged). */
  const pkrMetalText = (value: BoardValue): string => (value.pkrPerTola !== null && value.pkrPerTola !== undefined
    ? ` / ${fmtPkr(value.pkrPerTola)} per tola${value.pkrConvertedFromUsd ? ' (PKR converted from USD at the cached dollar rate)' : ''}`
    : ' / PKR price unavailable');
  /** Previous-price text for a metal row: the existing changeBasis
   *  logic for Pakistan; USD-per-ounce only for everyone else, so a
   *  PKR "previously" can never leak to a non-Pakistan user. */
  const metalPrevText = (value: BoardValue): string | null => (value.changeBasis === 'usdPerOunce'
    ? (typeof value.previous?.usdPerOunce === 'number' ? `${fmtUsd(value.previous.usdPerOunce)} per troy ounce` : null)
    : (typeof value.previous?.pkrPerTola === 'number' ? `${fmtPkr(value.previous.pkrPerTola)} per tola` : null));
  const metalPrevTextUsd = (value: BoardValue): string | null => (
    typeof value.previous?.usdPerOunce === 'number' ? `${fmtUsd(value.previous.usdPerOunce)} per troy ounce` : null);
  const metalFmtChange = (value: BoardValue) => (n: number): string => (
    value.changeBasis === 'usdPerOunce' ? `${fmtUsd(n)} per troy ounce` : `${fmtPkr(n)} per tola`);
  const metalFmtChangeUsd = (n: number): string => `${fmtUsd(n)} per troy ounce`;

  return (
    <section aria-label="Live prices" data-testid="prices-board" className="panel">
      <h2>Live prices</h2>
      {loading ? <p>Loading live prices…</p> : null}
      {loadError ? <p role="alert">{loadError}</p> : null}
      {!loading && !loadError && board ? (
        <>
          <p>
            {board.locationName ? `Prices for ${board.locationName}.` : 'Your country is not set yet.'}{' '}
            {board.lastUpdated ? formatUpdated(board.lastUpdated) : 'No prices have been fetched yet.'}
          </p>
          {board.locationNote ? <p className="honest-note">{board.locationNote}</p> : null}
          {board.fuelNote ? <p className="honest-note">{board.fuelNote}</p> : null}
          <ul>
            {board.values.petrol ? (
              <li data-testid="prices-board-petrol">
                Petrol: {board.values.petrol.available && typeof board.values.petrol.pricePkrPerLitre === 'number'
                  ? `${fmtPkr(board.values.petrol.pricePkrPerLitre)} per litre${board.values.petrol.effectiveDate ? ` (effective ${board.values.petrol.effectiveDate})` : ''}${staleLabel(board.values.petrol)}${changeLine(board.values.petrol, typeof board.values.petrol.previous?.pricePkrPerLitre === 'number' ? `${fmtPkr(board.values.petrol.previous.pricePkrPerLitre)} per litre` : null, (n) => `${fmtPkr(n)} per litre`)}`
                  : `Unavailable — ${board.values.petrol.reason ?? 'no price right now.'}`}{' '}
                {board.values.petrol.available ? formatUpdated(board.values.petrol.fetchedAt) : null}{' '}
                {board.values.petrol.available && typeof board.values.petrol.pricePkrPerLitre === 'number' ? (
                  <CopyPriceButton label="Petrol" priceText={`${fmtPkr(board.values.petrol.pricePkrPerLitre)}/L`} fetchedAt={board.values.petrol.fetchedAt} testId="copy-petrol" />
                ) : null}
              </li>
            ) : null}
            {board.values.diesel ? (
              <li data-testid="prices-board-diesel">
                Diesel: {board.values.diesel.available && typeof board.values.diesel.pricePkrPerLitre === 'number'
                  ? `${fmtPkr(board.values.diesel.pricePkrPerLitre)} per litre${board.values.diesel.effectiveDate ? ` (effective ${board.values.diesel.effectiveDate})` : ''}${staleLabel(board.values.diesel)}${changeLine(board.values.diesel, typeof board.values.diesel.previous?.pricePkrPerLitre === 'number' ? `${fmtPkr(board.values.diesel.previous.pricePkrPerLitre)} per litre` : null, (n) => `${fmtPkr(n)} per litre`)}`
                  : `Unavailable — ${board.values.diesel.reason ?? 'no price right now.'}`}{' '}
                {board.values.diesel.available ? formatUpdated(board.values.diesel.fetchedAt) : null}{' '}
                {board.values.diesel.available && typeof board.values.diesel.pricePkrPerLitre === 'number' ? (
                  <CopyPriceButton label="Diesel" priceText={`${fmtPkr(board.values.diesel.pricePkrPerLitre)}/L`} fetchedAt={board.values.diesel.fetchedAt} testId="copy-diesel" />
                ) : null}
              </li>
            ) : null}
            <li data-testid="prices-board-gold">
              Gold: {board.values.gold.available
                ? (
                  <>
                    {usdMetalText(board.values.gold)}
                    {isPakistan ? pkrMetalText(board.values.gold) : localLeg(board.values.gold.localPerOunce, 'troy ounce')}
                    {board.values.gold.usdConvertedFromPkr ? ' (USD converted from PKR at the cached dollar rate)' : ''}
                    {staleLabel(board.values.gold)}
                    {changeLine(
                      board.values.gold,
                      isPakistan ? metalPrevText(board.values.gold) : metalPrevTextUsd(board.values.gold),
                      isPakistan ? metalFmtChange(board.values.gold) : metalFmtChangeUsd,
                    )}
                  </>
                )
                : `Unavailable — ${board.values.gold.reason ?? 'no price right now.'}`}{' '}
              {board.values.gold.available ? formatUpdated(board.values.gold.fetchedAt) : null}{' '}
              {board.values.gold.available ? (
                <CopyPriceButton
                  label="Gold"
                  priceText={isPakistan
                    ? (board.values.gold.pkrPerTola !== null && board.values.gold.pkrPerTola !== undefined
                      ? `${fmtPkr(board.values.gold.pkrPerTola)}/tola`
                      : board.values.gold.usdPerTola !== null && board.values.gold.usdPerTola !== undefined
                        ? `${fmtUsd(board.values.gold.usdPerTola)} per tola`
                        : null)
                    : (board.values.gold.usdPerOunce !== null && board.values.gold.usdPerOunce !== undefined
                      ? `${fmtUsd(board.values.gold.usdPerOunce)} per troy ounce`
                      : board.values.gold.usdPerTola !== null && board.values.gold.usdPerTola !== undefined
                        ? `${fmtUsd(board.values.gold.usdPerTola)} per tola`
                        : null)}
                  fetchedAt={board.values.gold.fetchedAt}
                  testId="copy-gold"
                />
              ) : null}
            </li>
            {board.values.silver ? (
              <li data-testid="prices-board-silver">
                Silver: {board.values.silver.available
                  ? (
                    <>
                      {usdMetalText(board.values.silver)}
                      {isPakistan ? pkrMetalText(board.values.silver) : localLeg(board.values.silver.localPerOunce, 'troy ounce')}
                      {board.values.silver.usdConvertedFromPkr ? ' (USD converted from PKR at the cached dollar rate)' : ''}
                      {staleLabel(board.values.silver)}
                      {changeLine(
                        board.values.silver,
                        isPakistan ? metalPrevText(board.values.silver) : metalPrevTextUsd(board.values.silver),
                        isPakistan ? metalFmtChange(board.values.silver) : metalFmtChangeUsd,
                      )}
                    </>
                  )
                  : `Unavailable — ${board.values.silver.reason ?? 'no price right now.'}`}{' '}
                {board.values.silver.available ? formatUpdated(board.values.silver.fetchedAt) : null}
              </li>
            ) : null}
            {board.values.oil ? (
              <li data-testid="prices-board-oil">
                Oil ({board.values.oil.benchmark ?? 'Brent crude'}): {board.values.oil.available
                  ? (
                    <>
                      {board.values.oil.usdPerBarrel !== null && board.values.oil.usdPerBarrel !== undefined
                        ? `${fmtUsd(board.values.oil.usdPerBarrel)} per barrel`
                        : 'price in USD unavailable'}
                      {isPakistan
                        ? (board.values.oil.pkrPerBarrel !== null && board.values.oil.pkrPerBarrel !== undefined
                          ? ` / ${fmtPkr(board.values.oil.pkrPerBarrel)} per barrel${board.values.oil.pkrConvertedFromUsd ? ' (PKR converted from USD at the cached dollar rate)' : ''}`
                          : ' / PKR price unavailable')
                        : localLeg(board.values.oil.localPerBarrel, 'barrel')}
                      {board.values.oil.contractMonth ? ` (contract ${board.values.oil.contractMonth})` : ''}
                      {` (source: OilPriceAPI (keyless endpoint))`}
                      {staleLabel(board.values.oil)}
                      {changeLine(
                        board.values.oil,
                        typeof board.values.oil.previous?.usdPerBarrel === 'number' ? `${fmtUsd(board.values.oil.previous.usdPerBarrel)} per barrel` : null,
                        (n) => `${fmtUsd(n)} per barrel`,
                      )}
                    </>
                  )
                  : `Unavailable — ${board.values.oil.reason ?? 'no price right now.'}`}{' '}
                {board.values.oil.available ? formatUpdated(board.values.oil.fetchedAt) : null}
              </li>
            ) : null}
            {['BTC', 'ETH', 'BNB', 'SOL', 'XRP'].map((symbol) => {
              const coin = board.values.coins?.[symbol];
              const label = symbol === 'BTC' ? 'Bitcoin' : symbol === 'ETH' ? 'Ethereum' : symbol === 'BNB' ? 'BNB' : symbol === 'SOL' ? 'Solana' : 'XRP';
              return (
                <li key={symbol} data-testid={`prices-board-coin-${symbol}`}>
                  {label}: {!coin || !coin.available
                    ? `Unavailable — ${coin?.reason ?? 'no price right now.'}`
                    : (
                      <>
                        {coin.usd !== null && coin.usd !== undefined ? fmtUsd(coin.usd) : 'price in USD unavailable'}
                        {isPakistan
                          ? (coin.pkr !== null && coin.pkr !== undefined
                            ? ` / ${fmtPkr(coin.pkr)}${coin.pkrConvertedFromUsd ? ' (PKR converted from USD at the cached dollar rate)' : ''}`
                            : ' / PKR price unavailable')
                          : localLeg(coin.local, '')}
                        {staleLabel(coin)}
                        {changeLine(coin, typeof coin.previous?.usd === 'number' ? fmtUsd(coin.previous.usd) : null, (n) => fmtUsd(n))}
                        {pct24hLine(coin.percentChange24h)}
                      </>
                    )}{' '}
                  {coin?.available ? formatUpdated(coin.fetchedAt) : null}{' '}
                  {coin?.available && (symbol === 'BTC' || symbol === 'ETH') && typeof coin.usd === 'number' ? (
                    <CopyPriceButton label={label} priceText={fmtUsd(coin.usd)} fetchedAt={coin.fetchedAt} testId={`copy-${symbol.toLowerCase()}`} />
                  ) : null}
                </li>
              );
            })}
          </ul>
          {/* Binding disclaimer (Ali, 20 Nov 2026 ~18:30 PKT): shown
              HIGHLIGHTED (red, bold) directly under the prices, in
              addition to the L7 spoken disclaimer on price answers. */}
          <p data-testid="prices-disclaimer" style={{ color: '#ff5252', fontWeight: 700 }}>
            This is not a financial advice
          </p>
          <p className="honest-note">
            Prices come from the server&apos;s daily cache (fetched once per day, shared by all users) —
            petrol/diesel from OGRA via oilprices.pk, gold and silver from gold-api.com, Brent crude oil
            from OilPriceAPI (keyless endpoint), dollar from ExchangeRate-API.
            Crypto prices come from CoinMarketCap (daily cache, fetched once per day, shared by all users).
            {!isPakistan && localCode ? ` ${localCode} figures are converted from USD at the cached daily ExchangeRate-API rate.` : ''}
            A stale value is always labelled as last known, never as fresh.
          </p>
          <button type="button" className="btn small-btn" onClick={() => void load()}>Refresh prices</button>
        </>
      ) : null}
    </section>
  );
}

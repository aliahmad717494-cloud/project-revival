// @ts-nocheck
/**
 * Crypto Prices Panel — dedicated section (§AI Stream 2, 20 Nov 2026
 * ~18:30 PKT, Ali's orders).
 *
 * A DEDICATED crypto prices section showing as many coins as
 * possible — up to 100 coins (top by market cap). It reads Stream 3's
 * crypto data endpoint (GET /api/v1/prices/crypto: cached top-100
 * list + fetchedAt + stale + budget state; agreed cache key
 * `crypto`, each entry { symbol, name, usd, pkr }). The board's five
 * coins (BTC/ETH/BNB/SOL/XRP) come from that same list.
 *
 * - SEARCH: the user can search any coin in the list — client-side
 *   filtering of the already-fetched cached list, NO extra API calls.
 *   Silver and Brent crude oil (from the board endpoint, §AJ Stream
 *   4) are appended to the same searchable list, so "silver", "XAG",
 *   "oil" or "brent" find them too — still no extra provider calls.
 * - COPY (§AJ Stream 4): the BTC and Ethereum rows have a Copy
 *   button ("<Label>: <price> — checked <date>", date from the
 *   value's own fetchedAt). UI-only, no server call.
 * - Until Stream 3's wiring lands, the coins stay honestly
 *   "unavailable — waiting for the API key" (never a fake price,
 *   never a stale price presented as live).
 * - This panel NEVER calls any coin API itself and never writes any
 *   key anywhere — the data layer is Stream 3's job; it only reads
 *   the endpoint.
 * - Honest last-updated / stale labels, and the Pakistan vs
 *   non-Pakistan rule: PKR prices are shown only when `showPkr` is
 *   true (App passes the signed-in user's location); otherwise USD
 *   only. Fuel is not part of this panel at all.
 * - Binding disclaimer (Ali, 20 Nov 2026 ~18:30 PKT): "This is not
 *   a financial advice" — HIGHLIGHTED (red, bold) directly under
 *   the prices.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { buildCopyText, copyTextToClipboard } from '../modules/ai/copy-price';

export interface CryptoCoin {
  symbol: string;
  name?: string | null;
  usd?: number | null;
  pkr?: number | null;
  /** §AJ Stream 4: 'commodity' for the board's silver/oil rows appended to the searchable list; 'coin' (default) for CMC coins. */
  kind?: 'coin' | 'commodity';
  fetchedAt?: number | null;
  /** §AJ Stream 2: previous price + change (USD basis) and the CMC 24h % change. Null previous = first recorded price — never a fabricated number. */
  previous?: { usd?: number | null; pkr?: number | null; fetchedAt?: number } | null;
  change?: number | null;
  changePct?: number | null;
  changeBasis?: string | null;
  percentChange24h?: number | null;
}

export interface CryptoPanelData {
  ok?: boolean;
  available?: boolean;
  reason?: string;
  coins?: CryptoCoin[] | Record<string, CryptoCoin>;
  fetchedAt?: number | null;
  lastUpdated?: number | null;
  stale?: boolean;
  isPakistan?: boolean;
  budget?: {
    used?: number | null;
    usedThisMonth?: number | null;
    monthlyUsed?: number | null;
    limit?: number | null;
    monthlyLimit?: number | null;
    remaining?: number | null;
    [key: string]: unknown;
  } | null;
}

/** Path of the crypto board relative to the API base (getApiBaseUrl()). */
export const CRYPTO_PANEL_PATH = '/prices/crypto';
export const COINS_WAITING_FOR_KEY_TEXT = 'Crypto live prices are unavailable — waiting for the CoinMarketCap API key from Ali. No price is shown rather than a fake or stale one.';

interface Props {
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  baseUrl?: string;
  /** Show PKR prices too (App: true only for Pakistan users). USD is always shown. */
  showPkr?: boolean;
}

function formatUpdated(fetchedAt: number | undefined | null): string {
  if (!fetchedAt) return 'Last updated: unknown';
  return `Last updated: ${new Date(fetchedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function normalizeCoins(data: CryptoPanelData | null): CryptoCoin[] {
  if (!data || !data.coins) return [];
  if (Array.isArray(data.coins)) return data.coins.slice(0, 100);
  return Object.entries(data.coins).map(([symbol, entry]) => ({
    symbol,
    name: entry?.name ?? null,
    usd: entry?.usd ?? null,
    pkr: entry?.pkr ?? null,
    previous: entry?.previous ?? null,
    change: entry?.change ?? null,
    changePct: entry?.changePct ?? null,
    changeBasis: entry?.changeBasis ?? null,
    percentChange24h: entry?.percentChange24h ?? null,
  })).slice(0, 100);
}

/** §AJ Stream 2 — previous + change line for one coin (USD basis). */
function coinChangeLine(coin: CryptoCoin, fmtUsd: (n: number) => string): string {
  if (!coin.previous || typeof coin.previous.usd !== 'number') {
    return ' · First recorded price — no previous price yet.';
  }
  if (coin.change === null || coin.change === undefined || coin.changePct === null || coin.changePct === undefined) {
    return ` · Previously: ${fmtUsd(coin.previous.usd)}`;
  }
  const dir = coin.change > 0 ? 'up' : coin.change < 0 ? 'down' : 'unchanged';
  const pctNum = Number(coin.changePct.toFixed(1));
  const pct = coin.changePct > 0 ? `+${pctNum}%` : `${pctNum}%`;
  if (coin.change === 0) return ` · Previously: ${fmtUsd(coin.previous.usd)} · Change: unchanged (0%)`;
  return ` · Previously: ${fmtUsd(coin.previous.usd)} · Change: ${dir} ${fmtUsd(Math.abs(coin.change))} (${pct})`;
}

function pct24hLine(percentChange24h: number | null | undefined): string {
  if (percentChange24h === null || percentChange24h === undefined) return '';
  const sign = percentChange24h > 0 ? '+' : '';
  return ` · 24h: ${sign}${Number(percentChange24h.toFixed(1))}%`;
}

function budgetText(budget: CryptoPanelData['budget']): string | null {
  if (!budget || typeof budget !== 'object') return null;
  const used = budget.used ?? budget.usedThisMonth ?? budget.monthlyUsed;
  const limit = budget.limit ?? budget.monthlyLimit;
  if (typeof used === 'number' && typeof limit === 'number') {
    return `API budget: ${used.toLocaleString('en-US')} of ${limit.toLocaleString('en-US')} requests used this month.`;
  }
  if (typeof used === 'number') return `API budget: ${used.toLocaleString('en-US')} requests used this month.`;
  return null;
}

/**
 * §AJ Stream 4 — board silver/oil rows as searchable panel entries.
 * Maps each available commodity row onto the coin shape (USD basis,
 * previous on USD) so the panel's search, change line and display
 * work unchanged. Unavailable rows are skipped — never a fake price.
 * Pure and exported for tests.
 */
export function commoditiesToCoins(boardData: {
  values?: {
    silver?: { available?: boolean; reason?: string | null; usdPerOunce?: number | null; pkrPerTola?: number | null; previous?: { usdPerOunce?: number | null } | null; change?: number | null; changePct?: number | null; changeBasis?: string | null; fetchedAt?: number } | null;
    oil?: { available?: boolean; reason?: string | null; benchmark?: string | null; usdPerBarrel?: number | null; pkrPerBarrel?: number | null; previous?: { usdPerBarrel?: number | null } | null; change?: number | null; changePct?: number | null; changeBasis?: string | null; fetchedAt?: number } | null;
  } | null;
} | null): CryptoCoin[] {
  if (!boardData || !boardData.values) return [];
  const out: CryptoCoin[] = [];
  const silver = boardData.values.silver;
  if (silver?.available && typeof silver.usdPerOunce === 'number') {
    out.push({
      symbol: 'XAG',
      name: 'Silver',
      kind: 'commodity',
      usd: silver.usdPerOunce,
      pkr: typeof silver.pkrPerTola === 'number' ? silver.pkrPerTola : null,
      previous: typeof silver.previous?.usdPerOunce === 'number' ? { usd: silver.previous.usdPerOunce } : null,
      change: silver.change ?? null,
      changePct: silver.changePct ?? null,
      changeBasis: silver.changeBasis ?? null,
      fetchedAt: silver.fetchedAt ?? null,
    });
  }
  const oil = boardData.values.oil;
  if (oil?.available && typeof oil.usdPerBarrel === 'number') {
    out.push({
      symbol: 'BRENT',
      name: `Oil (${oil.benchmark ?? 'Brent crude'})`,
      kind: 'commodity',
      usd: oil.usdPerBarrel,
      pkr: typeof oil.pkrPerBarrel === 'number' ? oil.pkrPerBarrel : null,
      previous: typeof oil.previous?.usdPerBarrel === 'number' ? { usd: oil.previous.usdPerBarrel } : null,
      change: oil.change ?? null,
      changePct: oil.changePct ?? null,
      changeBasis: oil.changeBasis ?? null,
      fetchedAt: oil.fetchedAt ?? null,
    });
  }
  return out;
}

/**
 * §AJ Stream 4 — Copy button for one of the five main prices
 * (BTC / Ethereum in this panel). Copies
 * "<Label>: <price> — checked <date>" (date from the value's own
 * fetchedAt). UI-only — no server call.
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

export default function CryptoPricesPanel({ fetchFn, baseUrl = getApiBaseUrl(), showPkr = false }: Props) {
  const fetchImpl = fetchFn ?? fetch;
  const [coins, setCoins] = useState<CryptoCoin[]>([]);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [stale, setStale] = useState(false);
  const [budgetLine, setBudgetLine] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchImpl(`${baseUrl}${CRYPTO_PANEL_PATH}`, { credentials: 'same-origin' });
      if (res.status === 401) {
        setLoadError('Sign in to see live crypto prices.');
        return;
      }
      if (res.status === 404) {
        // Endpoint not wired yet (Stream 3) — honest waiting state.
        setLoadError(COINS_WAITING_FOR_KEY_TEXT);
        return;
      }
      if (!res.ok) {
        let message = 'Could not load crypto prices right now.';
        try {
          const body = (await res.json()) as { error?: { message?: string }; reason?: string };
          if (body?.error?.message) message = body.error.message;
          else if (body?.reason) message = body.reason;
        } catch { /* keep the default */ }
        setLoadError(message);
        return;
      }
      const data = (await res.json()) as CryptoPanelData;
      if (data.available === false || (data.coins !== undefined && normalizeCoins(data).length === 0)) {
        setLoadError(data.reason ?? COINS_WAITING_FOR_KEY_TEXT);
        setCoins([]);
        return;
      }
      const coinList = normalizeCoins(data);
      setCoins(coinList);
      setFetchedAt(data.fetchedAt ?? data.lastUpdated ?? null);
      setStale(data.stale === true);
      setBudgetLine(budgetText(data.budget ?? null));
      // §AJ Stream 4: append the board's silver/oil rows to the
      // searchable list (best-effort — a board failure never breaks
      // the coin panel, and no provider API is called here).
      try {
        const boardRes = await fetchImpl(`${baseUrl}/prices/board`, { credentials: 'same-origin' });
        if (boardRes.ok) {
          const boardData = (await boardRes.json()) as Parameters<typeof commoditiesToCoins>[0];
          const extra = commoditiesToCoins(boardData);
          if (extra.length > 0) setCoins([...coinList, ...extra]);
        }
      } catch { /* coins-only panel */ }
    } catch {
      setLoadError('Chat backend unavailable — the backend could not be reached. Please try again later.');
    } finally {
      setLoading(false);
    }
  }, [fetchImpl, baseUrl]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return coins;
    return coins.filter((c) =>
      c.symbol.toLowerCase().includes(q) || (c.name ?? '').toLowerCase().includes(q));
  }, [coins, query]);

  const fmtPkr = (n: number): string => `Rs ${n.toLocaleString('en-PK')}`;
  const fmtUsd = (n: number): string => `$${n.toLocaleString('en-US')}`;
  const hasCommodities = coins.some((c) => c.kind === 'commodity');

  return (
    <section aria-label="Crypto prices" data-testid="crypto-prices-panel" className="panel">
      <h2>Crypto prices</h2>
      {loading ? <p>Loading crypto prices…</p> : null}
      {loadError ? <p role="alert">{loadError}</p> : null}
      {!loading && !loadError && coins.length > 0 ? (
        <>
          <p>
            {formatUpdated(fetchedAt)}
            {stale ? ' (last known prices — may not be current)' : ''}
            {budgetLine ? ` · ${budgetLine}` : ''}
          </p>
          <label>
            Search coins
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name or symbol, e.g. Bitcoin or SOL"
              aria-label="Search coins"
            />
          </label>
          <p data-testid="crypto-panel-count">
            Showing {filtered.length} of {coins.length} {hasCommodities ? 'prices' : 'coins'}
            {query.trim() ? ` matching “${query.trim()}”` : ''}
          </p>
          <ul>
            {filtered.map((coin) => (
              <li key={coin.symbol} data-testid={`crypto-panel-coin-${coin.symbol}`}>
                {coin.name ? `${coin.name} (${coin.symbol})` : coin.symbol}:{' '}
                {typeof coin.usd === 'number'
                  ? fmtUsd(coin.usd)
                  : 'price in USD unavailable'}
                {showPkr && typeof coin.pkr === 'number' ? ` / ${fmtPkr(coin.pkr)}` : ''}
                {stale ? ' (last known)' : ''}
                {typeof coin.usd === 'number' ? coinChangeLine(coin, fmtUsd) : ''}
                {pct24hLine(coin.percentChange24h)}
                {(coin.symbol === 'BTC' || coin.symbol === 'ETH') && typeof coin.usd === 'number' ? (
                  <>
                    {' '}
                    <CopyPriceButton
                      label={coin.symbol === 'BTC' ? 'Bitcoin' : 'Ethereum'}
                      priceText={fmtUsd(coin.usd)}
                      fetchedAt={coin.fetchedAt ?? fetchedAt}
                      testId={`copy-${coin.symbol.toLowerCase()}`}
                    />
                  </>
                ) : null}
              </li>
            ))}
          </ul>
          {filtered.length === 0 ? <p>No coins match that search.</p> : null}
          {/* Binding disclaimer (Ali, 20 Nov 2026 ~18:30 PKT): shown
              HIGHLIGHTED (red, bold) directly under the prices. */}
          <p data-testid="crypto-disclaimer" style={{ color: '#ff5252', fontWeight: 700 }}>
            This is not a financial advice
          </p>
          <p className="honest-note">
            Crypto prices come from the server&apos;s CoinMarketCap cache
            (top 100 by market cap, refreshed server-side) — never a
            per-user API call. A stale price is always labelled as last
            known, never as fresh.
          </p>
        </>
      ) : null}
      {!loading && !loadError && coins.length === 0 ? (
        <p>{COINS_WAITING_FOR_KEY_TEXT}</p>
      ) : null}
    </section>
  );
}

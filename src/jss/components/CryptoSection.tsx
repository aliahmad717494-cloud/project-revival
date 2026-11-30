// @ts-nocheck
/**
 * Crypto section (Track S4, G86 + H3-62 portfolio; S2 contract).
 *
 *   GET  /api/v1/crypto/prices?ids=    -> { prices: { bitcoin: { usd, pkr } }, fetchedDate }
 *        (CoinGecko free tier, no key; prices are indicative and rate-limited)
 *   POST/GET /api/v1/portfolio         { asset_type, symbol, amount } -> { holdings }
 *   GET  /api/v1/stocks/price          -> always 503 needs-key (Alpha Vantage key, admin-entered)
 *
 * Prices come from the server response only. There is NO server route
 * for crypto price alerts (/api/v1/crypto/alerts does not exist in S2's
 * modules) — the alerts panel below calls the specified contract and is
 * WIRED-BUT-BLOCKED until S2 adds it. Stocks show a "needs a key" state —
 * prices are never invented.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { CrudPanel, BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface CryptoSectionProps extends SectionProps {}

export function CryptoSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: CryptoSectionProps) {
  const email = userEmail ?? 'local@device.local';
  const [prices, setPrices] = useState<Record<string, any>>({});
  const [fetchedDate, setFetchedDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);

  const loadPrices = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/crypto/prices?ids=bitcoin,ethereum`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.message ?? body?.error?.message ?? `Prices load nahi ho sakay (server answered ${res.status}).`);
      } else {
        setPrices(body?.prices ?? {});
        setFetchedDate(body?.fetchedDate ?? null);
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void loadPrices();
  }, [loadPrices, skipInitialLoad]);

  const entries = Object.entries(prices);

  return (
    <section aria-label="Crypto" data-testid="crypto-section">
      <h2>Crypto</h2>
      <p>Crypto prices from the server (CoinGecko free tier).</p>
      <div data-testid="crypto-prices">
        <h3>Prices</h3>
        {loading ? <p>Loading…</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        {entries.length === 0 && !loading ? <p>No crypto prices right now — the price service may be unavailable.</p> : null}
        {fetchedDate ? <p>Fetched: {fetchedDate}</p> : null}
        <ul>
          {entries.map(([id, p]: [string, any]) => (
            <li key={id}>{id}: ${p?.usd ?? 'not reported'}{p?.pkr ? ` / Rs ${p.pkr}` : ''}</li>
          ))}
        </ul>
        <button type="button" onClick={() => void loadPrices()}>Refresh prices</button>
      </div>
      <CrudPanel
        userEmail={email} baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} skipInitialLoad={skipInitialLoad}
        title="Price alerts (awaiting server route)" description="No server route for crypto alerts exists yet."
        testId="crypto-alerts"
        listUrl={`/crypto/alerts?user_email=${encodeURIComponent(email)}`} createUrl="/crypto/alerts"
        listKey="alerts" emptyText="No price alerts set."
        fields={[
          { key: 'coin', label: 'Coin', placeholder: 'bitcoin' },
          { key: 'targetPrice', label: 'Target price (USD)', type: 'number', placeholder: '100000' },
          { key: 'direction', label: 'Direction', options: ['above', 'below'] },
        ]}
        submitLabel="Add alert" deleteUrlPrefix="/crypto/alerts"
        renderItem={(a: any) => `${a.coin} ${a.direction ?? ''} ${a.targetPrice ?? ''}`}
      />
      <CrudPanel
        userEmail={email} baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} skipInitialLoad={skipInitialLoad}
        title="Portfolio" testId="crypto-portfolio"
        listUrl={`/portfolio?user_email=${encodeURIComponent(email)}`} createUrl="/portfolio"
        listKey="holdings" emptyText="Portfolio is empty."
        fields={[
          { key: 'asset_type', label: 'Asset type', options: ['crypto', 'gold', 'stock'] },
          { key: 'symbol', label: 'Symbol', placeholder: 'bitcoin' },
          { key: 'amount', label: 'Amount held', type: 'number', placeholder: '0.5' },
        ]}
        submitLabel="Add holding" deleteUrlPrefix="/portfolio"
        renderItem={(h: any) => `${h.symbol}: ${h.amount} (${h.assetType ?? h.asset_type ?? ''})`}
      />
      <div data-testid="stocks-state">
        <h3>Stocks</h3>
        <p>Stock prices aren&rsquo;t available yet — they need a key from your admin (Alpha Vantage).</p>
      </div>
    </section>
  );
}

export default CryptoSection;

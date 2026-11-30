// @ts-nocheck
/**
 * Budget section (Track S4, G51/G53; S2 contract).
 *
 *   PUT /api/v1/budget          { user_email, month, category, limit_pkr }
 *   GET /api/v1/budget?user_email=&month=     (list of per-category budgets)
 *   GET /api/v1/budget/status?user_email=&month=[&category=]
 *       -> { spentPkr, limitPkr, remainingPkr, over, unbudgetedSpentPkr, totalSpentPkr, alert }
 *
 * Shows spent vs limit with an honest "over budget" state.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { formatConvertedPkr } from '../modules/currency/country-currency';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, currentMonth, type SectionProps } from './_shared/SectionKit';

export interface BudgetSectionProps extends SectionProps {}

export function BudgetSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false, locationCountry }: BudgetSectionProps) {
  const isNonPk = !!locationCountry && locationCountry.trim().toUpperCase() !== 'PK';
  const email = userEmail ?? 'local@device.local';
  const [limit, setLimit] = useState<number | ''>('');
  const [month, setMonth] = useState(currentMonth());
  const [category, setCategory] = useState('Food');
  const [status, setStatus] = useState<any>(null);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const [bRes, sRes] = await Promise.all([
        doFetch(`${baseUrl}/budget?user_email=${encodeURIComponent(email)}&month=${encodeURIComponent(month)}`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/budget/status?user_email=${encodeURIComponent(email)}&month=${encodeURIComponent(month)}`, { headers: authHeaders(csrfToken, 'GET') }),
      ]);
      const bBody = await readBody(bRes);
      const sBody = await readBody(sRes);
      if (bRes.ok && bBody?.ok !== false) {
        const budgets = Array.isArray(bBody?.budgets) ? bBody.budgets : Array.isArray(bBody) ? bBody : [];
        const mine = budgets.find((b: any) => b.category === category);
        if (mine && typeof mine.limitPkr === 'number') setLimit(mine.limitPkr);
      }
      if (sRes.ok && sBody?.ok !== false) setStatus(sBody);
      else if (!sRes.ok) setError(sBody?.error?.message ?? `Budget status load nahi ho saka (server answered ${sRes.status}).`);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, email, month, category, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function save() {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    setSaved(false);
    try {
      const res = await doFetch(`${baseUrl}/budget`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ user_email: email, month, category, limit_pkr: Number(limit) }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) setError(body?.error?.message ?? 'Budget save nahi ho saka.');
      else {
        setSaved(true);
        await load();
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  const spent = status?.spentPkr ?? null;
  // P6 gaps (c): limits/spending are stored in PKR; the server also
  // returns converted local amounts (cached daily rate) for non-PK.
  const localCode = (status as any)?.localCurrency?.currency ?? null;
  const money = (pkr: number | null | undefined, local: number | null | undefined) =>
    typeof pkr === 'number' ? formatConvertedPkr(pkr, { local: local ?? null, localCurrency: localCode }) : 'not reported';
  const lim = status?.limitPkr ?? (limit === '' ? null : limit);
  const over = status?.over === true || (spent !== null && lim !== null && spent > lim);

  return (
    <section aria-label="Budget" data-testid="budget-section">
      <h2>Budget</h2>
      <p>Monthly spending limit vs what you have spent.</p>
      {isNonPk ? <p>Limits are set in PKR (that is how they are stored) and shown below converted into your currency at the cached daily rate.</p> : null}
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {saved ? <p>Saved.</p> : null}
      {spent !== null || lim !== null ? (
        <div>
          <p>
            Spent ({month}): {spent !== null ? money(spent, status?.spentLocal) : 'not reported'} / Limit: {lim !== null ? money(lim, status?.limitLocal) : 'not set'}
            {over ? ' — OVER BUDGET' : ''}
            {status?.remainingPkr !== undefined && status?.remainingPkr !== null ? ` — remaining: ${money(status.remainingPkr, status?.remainingLocal)}` : ''}
          </p>
          {status?.localCurrency?.currency ? <p>Converted from PKR at the cached daily ExchangeRate-API rate{status.localCurrency?.date ? ` (${status.localCurrency.date})` : ''}.</p> : null}
          {status?.localCurrency?.reason ? <p>{String(status.localCurrency.reason)}</p> : null}
          {status?.unbudgetedSpentPkr ? <p>Unbudgeted spending: {money(status.unbudgetedSpentPkr, status?.unbudgetedSpentLocal)} (shown separately, never hidden).</p> : null}
          {status?.totalSpentPkr !== undefined ? <p>Total spent (all categories): {money(status.totalSpentPkr, status?.totalSpentLocal)}</p> : null}
          {status?.alert ? <p role="alert">{status.alert}</p> : null}
        </div>
      ) : (
        <p>No budget status yet — set a limit below.</p>
      )}
      <label>
        Month
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
      </label>
      <label>
        Category
        <input type="text" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Food" />
      </label>
      <label>
        Monthly limit (Rs)
        <input type="number" value={limit} onChange={(e) => setLimit(e.target.value === '' ? '' : Number(e.target.value))} placeholder="50000" />
      </label>
      <button type="button" onClick={() => void save()}>Save budget</button>
    </section>
  );
}

export default BudgetSection;

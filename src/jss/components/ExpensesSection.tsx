// @ts-nocheck
/**
 * Expenses section (Track S4, G51/G53; S2 contract).
 *
 *   POST /api/v1/expenses   { user_email, amount_pkr, category, note?, date? }
 *   GET  /api/v1/expenses?user_email=&month=
 *   GET  /api/v1/expenses/summary?month=YYYY-MM  -> { totalPkr, byCategory: [{ category, totalPkr }] }
 *
 * Amounts are user-entered; the summary totals come from the server.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { formatConvertedPkr } from '../modules/currency/country-currency';
import { CrudPanel, BACKEND_UNAVAILABLE, authHeaders, readBody, currentMonth, type SectionProps } from './_shared/SectionKit';
import { FeatureDisabledNotice, useFeatureVisibility } from './tools/s3-shared';

export interface ExpensesSectionProps extends SectionProps {}

export function ExpensesSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false, locationCountry }: ExpensesSectionProps) {
  // Patch-applier (26 Nov 2026, D2 handoff): gate on the visible list (key seeded per (d)).
  const visibility = useFeatureVisibility('tool_expense_tracker', 'Expense Tracker', { fetchFn, baseUrl, userEmail, skipInitialLoad });
  // P6 gaps (c): amounts are stored in PKR; the server also returns
  // the converted local amount (cached daily rate) for a non-PK user.
  const isNonPk = !!locationCountry && locationCountry.trim().toUpperCase() !== 'PK';
  const email = userEmail ?? 'local@device.local';
  const [month, setMonth] = useState(currentMonth());
  const [summary, setSummary] = useState<any>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    try {
      const res = await doFetch(`${baseUrl}/expenses/summary?month=${encodeURIComponent(month)}&user_email=${encodeURIComponent(email)}`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (res.ok && body?.ok !== false) setSummary(body);
      else setSummaryError(body?.error?.message ?? `Summary load nahi ho saka (server answered ${res.status}).`);
    } catch {
      setSummaryError(BACKEND_UNAVAILABLE);
    }
  }, [baseUrl, month, email, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void loadSummary();
  }, [loadSummary, skipInitialLoad]);

  return (
    <section aria-label="Expenses" data-testid="expenses-section">
      <h2>Expenses</h2>
      <p>Your spending, entered by you.</p>
      {visibility.blocked && visibility.message ? (
        <FeatureDisabledNotice message={visibility.message} />
      ) : null}
      {visibility.blocked ? null : (
      <>
      {isNonPk ? <p>Amounts are entered in PKR (that is how they are stored) and shown below converted into your currency at the cached daily rate.</p> : null}
      <label>
        Month
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
      </label>
      <button type="button" onClick={() => void loadSummary()}>Refresh summary</button>
      {summaryError ? <p role="alert">{summaryError}</p> : null}
      {summary ? (
        <div>
          <p>
            Spent in {month}: {typeof summary.totalPkr === 'number' ? formatConvertedPkr(summary.totalPkr, { local: summary.totalLocal, localCurrency: summary.localCurrency?.currency ?? null }) : 'not reported'}
            {Array.isArray(summary.byCategory) ? ` — by category: ${summary.byCategory.map((c: any) => `${c.category} ${typeof c.totalPkr === 'number' ? formatConvertedPkr(c.totalPkr, { local: c.local, localCurrency: c.localCurrency ?? summary.localCurrency?.currency ?? null }) : 'not reported'}`).join(', ')}` : ''}
          </p>
          {summary.localCurrency?.currency ? <p>Converted from PKR at the cached daily ExchangeRate-API rate{summary.localCurrency?.date ? ` (${summary.localCurrency.date})` : ''}.</p> : null}
          {summary.localCurrency?.reason ? <p>{String(summary.localCurrency.reason)}</p> : null}
        </div>
      ) : null}
      <CrudPanel
        userEmail={email} baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} skipInitialLoad={skipInitialLoad}
        title="Expense entries" testId="expenses-list"
        listUrl={`/expenses?user_email=${encodeURIComponent(email)}`} createUrl="/expenses"
        listKey="expenses" emptyText="Koi expense nahi hai."
        // Phase 3B (26 Nov 2026): re-fetch the summary right after an
        // add/delete so it no longer reads Rs 0 in-session until Refresh.
        onItemsChanged={() => void loadSummary()}
        fields={[
          { key: 'amount_pkr', label: 'Amount (Rs)', type: 'number', placeholder: '1500' },
          { key: 'category', label: 'Category', placeholder: 'Food, transport, …' },
          { key: 'note', label: 'Note', placeholder: 'Grocery, fuel, …' },
          { key: 'date', label: 'Date', type: 'date' },
        ]}
        submitLabel="Add expense" deleteUrlPrefix="/expenses"
        renderItem={(e: any) => `${typeof e.amountPkr === 'number' ? formatConvertedPkr(e.amountPkr, { local: e.amountLocal, localCurrency: e.localCurrency }) : `Rs ${e.amountPkr}`} — ${e.category}${e.note ? ` — ${e.note}` : ''}${e.date ? ` — ${e.date}` : ''}`}
      />
      </>
      )}
    </section>
  );
}

export default ExpensesSection;

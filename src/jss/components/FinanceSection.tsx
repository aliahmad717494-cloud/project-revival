// @ts-nocheck
/**
 * Finance section (Track S4, H3-63..68,70; S2 contract).
 *
 *   POST /api/v1/tax/calc        { income, year? } (slabs admin-entered; empty -> 503 needs_tax_slabs)
 *       -> { taxPkr, effectiveRatePct, appliedSlab, slabsUsed, note }
 *   POST /api/v1/finance/emi     { principal, annual_rate, months } -> { monthlyPayment, totalPayment }
 *   POST/GET /api/v1/fx/alerts   { pair, target, direction }
 *   POST /api/v1/finance/zakat   { cash, gold_tola, silver_tola, debts }
 *       -> { zakatPkr, zakatablePkr, nisabPkr, goldSource, goldDate, note }
 *   POST/GET /api/v1/approvals
 *   POST/GET /api/v1/price-watch { item, target_pkr } -> { watches }
 *
 * HONESTY: tax slabs are admin-entered — with no slabs configured the tax
 * panel says "no slabs configured" instead of guessing a rate. Zakat uses
 * the live gold price the server reports, with its source and date.
 */
import { useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { formatConvertedPkr } from '../modules/currency/country-currency';
import { countryNameForCode } from '../modules/ai/countries';
import { CalcPanel, CrudPanel, ReadPanel, TabBar, type SectionProps } from './_shared/SectionKit';

export interface FinanceSectionProps extends SectionProps {}

const TABS = ['Tax', 'EMI', 'FX alerts', 'Zakat', 'Approvals', 'Price watch'];

export function FinanceSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false, locationCountry }: FinanceSectionProps) {
  const [tab, setTab] = useState('Tax');
  // P6 gaps (c)+(d): amounts are stored/calculated in PKR; the server
  // also returns converted local amounts for a non-PK user. The tax
  // calculator itself is Pakistan's (FBR slabs) — labelled as such.
  const isNonPk = !!locationCountry && locationCountry.trim().toUpperCase() !== 'PK';
  const countryName = locationCountry ? countryNameForCode(locationCountry) ?? locationCountry : null;
  const money = (r: any, pkrKey: string, localKey: string) =>
    typeof r?.[pkrKey] === 'number' ? formatConvertedPkr(r[pkrKey], { local: r?.[localKey], localCurrency: r?.localCurrency?.currency ?? null }) : 'not calculated';
  const email = userEmail ?? 'local@device.local';
  const q = `user_email=${encodeURIComponent(email)}`;
  const shared = { userEmail: email, baseUrl, csrfToken, fetchFn, skipInitialLoad };
  return (
    <section aria-label="Finance" data-testid="finance-section">
      <h2>Finance</h2>
      <p>Tax, EMI, zakat, FX alerts and price watch.</p>
      <TabBar tabs={TABS} active={tab} onChange={setTab} />
      {tab === 'Tax' ? (
        <CalcPanel {...shared} title="Tax calculator" description="Slabs are admin-entered. Empty slabs → no slabs configured." testId="finance-tax"
          url="/tax/calc" submitLabel="Calculate tax"
          fields={[{ key: 'income', label: isNonPk ? 'Annual income (Rs — Pakistan tax slabs, FBR)' : 'Annual income (Rs)', type: 'number', placeholder: '1200000' }]}
          renderResult={(r: any) => (
            <div>
              <p>Tax: {money(r, 'taxPkr', 'taxLocal')}{r.effectiveRatePct !== undefined ? ` — effective rate: ${r.effectiveRatePct}%` : ''}</p>
              {isNonPk ? <p>Pakistan income tax (FBR slabs) — this is Pakistan&apos;s tax, not {countryName ? `${countryName}'s` : 'your country&apos;s'}.</p> : null}
              {r.note ? <p>{String(r.note)}</p> : null}
            </div>
          )} />
      ) : null}
      {tab === 'EMI' ? (
        <CalcPanel {...shared} title="EMI calculator" testId="finance-emi" url="/finance/emi" submitLabel="Calculate EMI"
          fields={[
            { key: 'principal', label: 'Loan amount (Rs)', type: 'number', placeholder: '1000000' },
            { key: 'annual_rate', label: 'Annual rate (%)', type: 'number', placeholder: '12' },
            { key: 'months', label: 'Months', type: 'number', placeholder: '24' },
          ]}
          renderResult={(r: any) => <p>Monthly EMI: {money(r, 'monthlyPayment', 'monthlyPaymentLocal')}{r.totalPayment ? ` — total: ${money(r, 'totalPayment', 'totalPaymentLocal')}` : ''}</p>} />
      ) : null}
      {tab === 'FX alerts' ? (
        <CrudPanel {...shared} title="FX alerts" testId="finance-fx-alerts" listUrl={`/fx/alerts?${q}`} createUrl="/fx/alerts" listKey="alerts" emptyText="No FX alerts set."
          fields={[{ key: 'pair', label: 'Currency pair', placeholder: 'USD-PKR' }, { key: 'target', label: 'Target rate', type: 'number' }, { key: 'direction', label: 'Direction', options: ['above', 'below'] }]}
          submitLabel="Add FX alert" deleteUrlPrefix="/fx/alerts" renderItem={(a: any) => `${a.pair} ${a.direction ?? ''} ${a.target ?? ''}`} />
      ) : null}
      {tab === 'Zakat' ? (
        <CalcPanel {...shared} title="Zakat calculator" description="Uses the live gold price the server reports, with source and date." testId="finance-zakat"
          url="/finance/zakat" submitLabel="Calculate zakat"
          fields={[
            { key: 'cash', label: 'Cash (Rs)', type: 'number', placeholder: '500000' },
            { key: 'gold_tola', label: 'Gold (tola)', type: 'number', placeholder: '2' },
            { key: 'silver_tola', label: 'Silver (tola)', type: 'number', placeholder: '0' },
            { key: 'debts', label: 'Debts (Rs)', type: 'number', placeholder: '0' },
          ]}
          renderResult={(r: any) => (
            <div>
              <p>Zakat due: {money(r, 'zakatPkr', 'zakatLocal')}{r.aboveNisab === false ? ' (below nisab — no zakat due)' : ''}</p>
              <p>Nisab: {money(r, 'nisabPkr', 'nisabLocal')}</p>
              <p>Gold source: {r.goldSource ?? 'not reported'}{r.goldDate ? ` — ${r.goldDate}` : ''}</p>
              {r.note ? <p>{String(r.note)}</p> : null}
              {r.silverNote ? <p>{String(r.silverNote)}</p> : null}
            </div>
          )} />
      ) : null}
      {tab === 'Approvals' ? (
        <ReadPanel {...shared} title="Approvals" testId="finance-approvals" url={`/approvals?${q}`} listKey="approvals" emptyText="No approvals pending."
          renderItem={(a: any) => `${a.category ?? a.title ?? 'Expense'} — ${typeof a.amountPkr === 'number' ? formatConvertedPkr(a.amountPkr, { local: a.amountLocal, localCurrency: a.localCurrency }) : `Rs ${a.amountPkr ?? a.amount ?? ''}`} — ${a.status ?? 'pending'}${a.note ? ` — ${a.note}` : ''}`} />
      ) : null}
      {tab === 'Price watch' ? (
        <CrudPanel {...shared} title="Price watch" testId="finance-price-watch" listUrl={`/price-watch?${q}`} createUrl="/price-watch" listKey="watches" emptyText="Nothing on price watch yet."
          fields={[{ key: 'item', label: 'Item', placeholder: 'Gold, dollar, …' }, { key: 'target_pkr', label: 'Target price (Rs)', type: 'number' }]}
          submitLabel="Watch price" deleteUrlPrefix="/price-watch" renderItem={(i: any) => `${i.item}: target ${typeof i.targetPkr === 'number' ? formatConvertedPkr(i.targetPkr, { local: i.targetLocal, localCurrency: i.localCurrency }) : `Rs ${i.targetPkr ?? ''}`}${i.lastPricePkr ? ` — last ${formatConvertedPkr(i.lastPricePkr, { local: i.lastPriceLocal, localCurrency: i.localCurrency })}` : ''}`} />
      ) : null}
    </section>
  );
}

export default FinanceSection;

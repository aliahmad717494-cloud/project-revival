// @ts-nocheck
/**
 * #94 Income Tracker panel — on-device only (localStorage, this
 * device only), no server sync: income entered here is not visible
 * to the admin and is not part of any report.
 * Adds count against the on-device Free gate (10/day per feature).
 *
 * P1 PRIVACY FIX (25 Nov 2026): entries are scoped to the SIGNED-IN
 * account (userEmail) — one localStorage key per owner, and the
 * panel refuses to show or accept entries with no signed-in user.
 * Each entry carries its own currency (the owner's currency when it
 * was entered) and is ALWAYS displayed in that currency: a PKR
 * amount is never relabelled as USD (or vice versa) for a different
 * viewer. Pre-fix unscoped entries are quarantined by the store, not
 * shown here; see src/modules/tools-s6/stores.ts.
 */
import { useEffect, useState } from 'react';
import { listIncome, addIncome, deleteIncome, incomeTotalForMonth, incomeTotalsByCurrency, setIncomeOwner, dayString, type IncomeEntry } from '../../modules/tools-s6/stores';
import { gateBlockedMessage, reserveToolUse } from '../../modules/tools-s6/gate';
import { currencyCodeForCountry, formatMoney } from '../../modules/currency/country-currency';

export function IncomePanel({ userEmail, locationCountry }: { userEmail?: string | null; locationCountry?: string | null } = {}) {
  const currency = currencyCodeForCountry(locationCountry) ?? 'PKR';
  const isNonPk = !!locationCountry && locationCountry.trim().toUpperCase() !== 'PK';
  const signedIn = typeof userEmail === 'string' && userEmail.includes('@');
  // Scope the store to this signed-in account before the first read,
  // and re-scope whenever the account (or its currency) changes, so
  // an account switch never shows the previous user's entries.
  const [entries, setEntries] = useState<IncomeEntry[]>(() => {
    setIncomeOwner(userEmail ?? null, currency);
    return listIncome();
  });
  const [amount, setAmount] = useState('');
  const [source, setSource] = useState('');
  const [date, setDate] = useState(() => dayString(new Date()));
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setIncomeOwner(userEmail ?? null, currency);
    setEntries(listIncome());
  }, [userEmail, currency]);

  const refresh = () => setEntries(listIncome());
  const month = dayString(new Date()).slice(0, 7);
  const monthTotal = incomeTotalForMonth(month, currency);
  const monthByCurrency = incomeTotalsByCurrency(month);
  const otherCurrencyTotals = Object.entries(monthByCurrency)
    .filter(([code]) => code !== currency)
    .map(([code, total]) => `${formatMoney(total, code)}`);

  const onAdd = () => {
    if (!signedIn) { setNotice('Sign in to record income — entries belong to the signed-in account.'); return; }
    const value = Number(amount.replace(/,/g, ''));
    if (!Number.isFinite(value) || value <= 0 || !source.trim()) { setNotice('Enter a positive amount and a source.'); return; }
    const gate = reserveToolUse('tool_income');
    if (!gate.allowed) { setNotice(gateBlockedMessage(gate, 'Income Tracker')); return; }
    const entry = addIncome(value, source, date || dayString(new Date()));
    if (!entry) { setNotice('Enter a valid amount, source and date (YYYY-MM-DD).'); return; }
    setAmount(''); setSource(''); setNotice('');
    refresh();
  };

  return (
    <section aria-label="Income Tracker" data-testid="income-panel">
      <h2>Income Tracker</h2>
      {signedIn ? (
        <p>Your on-device income log for {userEmail} — saved on this device only. Each entry is shown in the currency it was entered in{isNonPk ? '; entries made before this change were recorded in PKR' : ''}.</p>
      ) : (
        <p>Sign in to see your income log — entries belong to the signed-in account and are never shown to another account on this device.</p>
      )}
      <p>Income this month ({month}): {formatMoney(monthTotal, currency)}{otherCurrencyTotals.length > 0 ? ` (plus ${otherCurrencyTotals.join(', ')} in other currencies)` : ''}</p>
      {notice ? <p role="alert">{notice}</p> : null}
      <div>
        <label>Amount ({currency}) <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 50000" inputMode="decimal" disabled={!signedIn} /></label>
        <label>Source <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="e.g. Salary" disabled={!signedIn} /></label>
        <label>Date <input type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={!signedIn} /></label>
        <button type="button" onClick={onAdd} disabled={!signedIn}>Add income</button>
      </div>
      {!signedIn ? null : entries.length === 0 ? <p>No income recorded yet.</p> : (
        <ul>
          {entries.slice(0, 20).map((e) => (
            <li key={e.id}>{formatMoney(e.amount, e.currency ?? 'PKR')} — {e.source} ({e.date}) <button type="button" onClick={() => { deleteIncome(e.id); refresh(); }}>Delete</button></li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default IncomePanel;

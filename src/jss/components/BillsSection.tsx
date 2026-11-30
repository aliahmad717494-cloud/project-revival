// @ts-nocheck
/**
 * Bills section — bill reminders (Stream 4, Master Final Build, §F8 #6).
 *
 * The client adds bills with a due date; due bills (today / tomorrow)
 * surface here and in the briefing. Server routes:
 *   GET    /api/v1/bills?user_email=…        list
 *   GET    /api/v1/bills/due?user_email=…    due today or tomorrow
 *   POST   /api/v1/bills                     { user_email, title, amount, due_date }
 *   DELETE /api/v1/bills/:id                 { user_email }
 *
 * HONESTY: there is NO background push on the web — a bill is shown
 * only when the app is opened. The panel says so.
 *
 * Presentation (UI/UX transformation, 23 Nov 2026, Agent B): premium
 * glass card, labelled inputs, due-date status pills. No behaviour
 * changed — the stored amount format is identical.
 *
 * Agent D (23 Nov 2026): the form fields and action buttons now use
 * the shared premium-ui primitives (TextField, PrimaryButton,
 * DestructiveButton); the pf-* list / pill layout stays — no clean
 * primitive mapping for the bill rows.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { LOCAL_DEVICE_EMAIL } from '../modules/ai/http-client';
import { DestructiveButton, PrimaryButton, TextField } from './_shared/premium-ui';
import './_shared/premium-forms.css';

export interface Bill {
  id: string;
  userEmail: string;
  title: string;
  amount: string | null;
  dueDate: string;
  reminded: boolean;
  createdAt: number;
}

export interface BillsSectionProps {
  userEmail?: string | null;
  baseUrl?: string;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  /** Test seam: skip the initial load (render the empty form only). */
  skipInitialLoad?: boolean;
}

/** Friendly client-facing message for a backend that cannot be reached. */
export const BILLS_UNAVAILABLE_MESSAGE = 'The service is unavailable right now. Please try again.';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function dueStatus(dueDate: string): { label: string; pillClass: string } {
  const today = todayIso();
  if (dueDate < today) return { label: 'Overdue', pillClass: 'pf-pill-bad' };
  if (dueDate === today) return { label: 'Due today', pillClass: 'pf-pill-warn' };
  return { label: 'Due soon', pillClass: 'pf-pill-info' };
}

function formatAmount(amount: string | null): string {
  return amount === null || amount.trim() === '' ? '—' : `Rs ${amount}`;
}

export default function BillsSection({
  userEmail = LOCAL_DEVICE_EMAIL,
  baseUrl = getApiBaseUrl(),
  fetchFn,
  skipInitialLoad = false,
}: BillsSectionProps) {
  const email = userEmail ?? LOCAL_DEVICE_EMAIL;
  const [bills, setBills] = useState<Bill[]>([]);
  const [due, setDue] = useState<Bill[]>([]);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState(todayIso());
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const [allRes, dueRes] = await Promise.all([
        doFetch(`${baseUrl}/bills?user_email=${encodeURIComponent(email)}`),
        doFetch(`${baseUrl}/bills/due?user_email=${encodeURIComponent(email)}`),
      ]);
      const allBody = (await allRes.json()) as { ok?: boolean; bills?: Bill[] };
      const dueBody = (await dueRes.json()) as { ok?: boolean; bills?: Bill[] };
      if (allBody.ok) setBills(Array.isArray(allBody.bills) ? allBody.bills : []);
      if (dueBody.ok) setDue(Array.isArray(dueBody.bills) ? dueBody.bills : []);
      if (!allBody.ok) setError('Bills could not be loaded.');
    } catch {
      setError(BILLS_UNAVAILABLE_MESSAGE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, email, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function addBill() {
    if (!title.trim()) {
      setError('Please enter a bill name.');
      return;
    }
    if (amount.trim() !== '' && !/^\d+(\.\d{1,2})?$/.test(amount.trim())) {
      setError('Please enter a valid amount.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      setError('Please choose a due date.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/bills`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_email: email, title: title.trim(), amount: amount.trim() || null, due_date: dueDate }),
      });
      const body = (await res.json()) as { ok?: boolean; bill?: Bill; error?: { message?: string } };
      if (!res.ok || !body.ok) {
        setError(body?.error?.message ?? 'The bill could not be saved.');
        return;
      }
      setTitle('');
      setAmount('');
      await load();
    } catch {
      setError(BILLS_UNAVAILABLE_MESSAGE);
    } finally {
      setSaving(false);
    }
  }

  async function removeBill(id: string) {
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/bills/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_email: email }),
      });
      if (res.ok) await load();
    } catch {
      setError(BILLS_UNAVAILABLE_MESSAGE);
    }
  }

  return (
    <section aria-label="Bills" data-testid="bills-section" className="panel pf-card">
      <h2>Bills</h2>
      <p className="pf-lede">
        Due bills sirf app kholne par, ya briefing mein, dikhte hain.
      </p>
      {loading ? <p role="status">Loading bills…</p> : null}
      {error ? <p role="alert" className="pf-error">{error}</p> : null}
      {due.length > 0 ? (
        <div>
          <h3>Due — aaj ya kal</h3>
          <ul className="pf-list">
            {due.map((b) => {
              const status = dueStatus(b.dueDate);
              return (
                <li key={b.id} className="pf-row">
                  <span className="pf-row-main">
                    <strong>{b.title}</strong>
                    <span className="pf-row-sub">{formatAmount(b.amount)} · due {b.dueDate}</span>
                  </span>
                  <span className={`pf-pill ${status.pillClass}`}>{status.label}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      <h3>All bills</h3>
      {bills.length === 0 && !loading ? <p>Koi bill nahi hai.</p> : null}
      <ul className="pf-list">
        {bills.map((b) => {
          const status = dueStatus(b.dueDate);
          return (
            <li key={b.id} className="pf-row">
              <span className="pf-row-main">
                <strong>{b.title}</strong>
                <span className="pf-row-sub">{formatAmount(b.amount)} · due {b.dueDate}</span>
              </span>
              <span className={`pf-pill ${status.pillClass}`}>{status.label}</span>
              <DestructiveButton className="small-btn pf-btn-danger" onClick={() => void removeBill(b.id)} aria-label={`Delete ${b.title}`}>
                Delete
              </DestructiveButton>
            </li>
          );
        })}
      </ul>
      <h3>Add a bill</h3>
      <form
        className="pf-form"
        onSubmit={(e) => {
          e.preventDefault();
          void addBill();
        }}
      >
        <TextField
          label="Bill name"
          id="bill-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Electricity, gas, phone…"
          aria-label="Bill name"
        />
        <div className="pf-field-row">
          <TextField
            label="Amount (Rs)"
            id="bill-amount"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="5000"
            aria-label="Amount in rupees"
          />
          <TextField
            label="Due date"
            id="bill-due-date"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            aria-label="Due date"
          />
        </div>
        <div className="pf-actions">
          <PrimaryButton type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Add bill'}
          </PrimaryButton>
        </div>
      </form>
    </section>
  );
}

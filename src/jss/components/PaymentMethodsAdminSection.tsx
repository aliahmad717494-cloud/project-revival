// @ts-nocheck
/**
 * Payment methods admin section (round §AD, Stream 7, 20 Nov 2026).
 *
 *   GET /api/v1/admin/payment-methods   all 4 methods + full config (admin only)
 *   PUT /api/v1/admin/payment-methods   { method, config } — save / clear one method
 *
 * Bank card, JazzCash, Easypaisa, Binance (crypto). ALL EMPTY by
 * default — the admin fills in his own details here; nothing is ever
 * seeded and no fake number, address or gateway detail is ever
 * shown. Until a method is configured it is honestly "not set up
 * yet". Configuring a method does NOT enable payments: there is no
 * payment provider integrated, checkout always answers 501, and no
 * payment is ever taken — a configured method only lets checkout
 * show the payment details as information. Config values are sent
 * only to the admin endpoint and are never logged.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface PaymentMethodsAdminSectionProps extends SectionProps {}

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  card: 'Bank card',
  jazzcash: 'JazzCash',
  easypaisa: 'Easypaisa',
  binance: 'Binance (crypto)',
};

export const PAYMENT_METHOD_FIELDS: Record<string, { key: string; label: string; placeholder: string }[]> = {
  card: [
    { key: 'gatewayName', label: 'Card gateway name', placeholder: 'e.g. your card gateway' },
    { key: 'merchantId', label: 'Merchant ID', placeholder: 'Your merchant ID' },
    { key: 'accountTitle', label: 'Account title', placeholder: 'Account title (optional)' },
  ],
  jazzcash: [
    { key: 'accountNumber', label: 'JazzCash number', placeholder: 'Your JazzCash number' },
    { key: 'accountTitle', label: 'Account title', placeholder: 'Account title (optional)' },
  ],
  easypaisa: [
    { key: 'accountNumber', label: 'Easypaisa number', placeholder: 'Your Easypaisa number' },
    { key: 'accountTitle', label: 'Account title', placeholder: 'Account title (optional)' },
  ],
  binance: [
    { key: 'walletAddress', label: 'Binance wallet address', placeholder: 'Your Binance wallet address' },
    { key: 'network', label: 'Network', placeholder: 'e.g. BEP20 (optional)' },
  ],
};

export const PAYMENT_METHOD_IDS = ['card', 'jazzcash', 'easypaisa', 'binance'];

interface AdminMethod {
  id: string;
  label: string;
  configured: boolean;
  config: Record<string, string> | null;
}

export function PaymentMethodsAdminSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: PaymentMethodsAdminSectionProps) {
  const [methods, setMethods] = useState<AdminMethod[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/payment-methods`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? `Payment methods load nahi ho sakay (server answered ${res.status}).`);
      } else {
        const list: AdminMethod[] = Array.isArray(body?.methods) ? body.methods : [];
        setMethods(list);
        const next: Record<string, Record<string, string>> = {};
        for (const m of list) next[m.id] = { ...(m.config ?? {}) };
        setDrafts(next);
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  function setDraft(methodId: string, key: string, value: string) {
    setDrafts((prev) => ({ ...prev, [methodId]: { ...(prev[methodId] ?? {}), [key]: value } }));
  }

  async function saveMethod(methodId: string, config: Record<string, string>) {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    setSaved(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/payment-methods`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ method: methodId, config }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Payment method save nahi ho saka.');
        return;
      }
      await load();
      setSaved(PAYMENT_METHOD_LABELS[methodId] ?? methodId);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function clearMethod(methodId: string) {
    await saveMethod(methodId, {});
  }

  return (
    <section className="admin-section" aria-label="Payment methods" data-testid="payment-methods-admin-section">
      <h2>Payment Methods</h2>
      <p>Bank card, JazzCash, Easypaisa and Binance (crypto) for subscription checkout. All empty by default — fill in your own details. No payment provider is integrated. No payment is ever taken.</p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {saved ? <p role="status">{saved} saved.</p> : null}
      {methods.length === 0 && !loading ? <p>Payment methods not reported by the server yet.</p> : null}
      <ul>
        {methods.map((m) => (
          <li key={m.id}>
            <h3>{m.label}</h3>
            <p>{m.configured ? 'Configured — checkout will show these details as information only. No payment is taken.' : 'Not set up yet — clients who choose this method are told it is not set up yet and cannot pay.'}</p>
            {(PAYMENT_METHOD_FIELDS[m.id] ?? []).map((field) => (
              <label key={field.key}>
                {field.label}
                <input
                  type="text"
                  value={drafts[m.id]?.[field.key] ?? ''}
                  onChange={(e) => setDraft(m.id, field.key, e.target.value)}
                  placeholder={field.placeholder}
                  autoComplete="off"
                />
              </label>
            ))}
            <button type="button" onClick={() => void saveMethod(m.id, drafts[m.id] ?? {})}>Save {m.label}</button>
            {m.configured ? <button type="button" onClick={() => void clearMethod(m.id)}>Clear (set back to not set up)</button> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default PaymentMethodsAdminSection;

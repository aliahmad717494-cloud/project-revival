// @ts-nocheck
/**
 * Admin agency-info editor (MASTER FINAL BUILD, Stream 1 — Identity).
 *
 * Backlog §F1 (lines 369-371): the services list, phone number and all
 * details are added by Ali himself from the Admin Panel. This section
 * is that editor. It NEVER invents values: the record is seeded with
 * the name only (SHANNI SERVICES, services [], phone/details empty),
 * and every field stays empty until the Admin types something. The
 * agency answer clients hear comes from the KB fact (name only) until
 * Ali adds details here.
 *
 * Admin-gated: GET /api/v1/agency + PUT /api/v1/agency (server/lib/
 * agency.js). A 401 shows the sign-in pointer and no form. Mutations
 * send the X-CSRF-Token from GET /api/v1/admin/session, like the other
 * admin sections.
 */
import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';

export interface AgencyInfo {
  id: number;
  name: string;
  services: string[];
  phone: string | null;
  details: string | null;
  updatedBy: string | null;
  updatedAt: number | null;
}

export interface AgencyInfoSectionProps {
  /** fetch implementation (tests inject a mock; defaults to global fetch). */
  fetchFn?: typeof fetch;
  /** API base, default '/api/v1'. */
  baseUrl?: string;
}

type LoadState = 'loading' | 'locked' | 'ready' | 'down';

export default function AgencyInfoSection({ fetchFn, baseUrl = getApiBaseUrl() }: AgencyInfoSectionProps) {
  const [state, setState] = useState<LoadState>('loading');
  const [agency, setAgency] = useState<AgencyInfo | null>(null);
  const [name, setName] = useState('');
  const [servicesText, setServicesText] = useState('');
  const [phone, setPhone] = useState('');
  const [details, setDetails] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const doFetch = fetchFn ?? fetch;
    (async () => {
      try {
        const res = await doFetch(`${baseUrl}/agency`);
        if (cancelled) return;
        if (res.status === 401 || res.status === 403) {
          setState('locked');
          return;
        }
        if (!res.ok) {
          setState('down');
          setError(`Agency info could not be loaded (HTTP ${res.status}).`);
          return;
        }
        const body = (await res.json()) as { agency?: AgencyInfo };
        if (cancelled || !body.agency) {
          setState('down');
          setError('Agency info could not be loaded (unexpected response).');
          return;
        }
        setAgency(body.agency);
        setName(body.agency.name);
        setServicesText((body.agency.services ?? []).join('\n'));
        setPhone(body.agency.phone ?? '');
        setDetails(body.agency.details ?? '');
        setState('ready');
      } catch (e) {
        if (cancelled) return;
        setState('down');
        setError(`Agency info could not be loaded (${e instanceof Error ? e.message : 'network error'}).`);
      }
    })();
    return () => { cancelled = true; };
  }, [fetchFn, baseUrl]);

  async function save() {
    setSaving(true);
    setError(null);
    setSavedAt(null);
    const doFetch = fetchFn ?? fetch;
    try {
      // CSRF token from the admin session, like the other admin sections.
      let csrfToken: string | null = null;
      try {
        const sessionRes = await doFetch(`${baseUrl}/admin/session`);
        if (sessionRes.ok) {
          const session = (await sessionRes.json()) as { csrfToken?: string };
          csrfToken = session.csrfToken ?? null;
        }
      } catch { /* session fetch failure surfaces as the save's 401/403 below */ }
      const services = servicesText.split('\n').map((s) => s.trim()).filter((s) => s.length > 0);
      const res = await doFetch(`${baseUrl}/agency`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
        },
        body: JSON.stringify({
          name: name.trim(),
          services,
          phone: phone.trim() === '' ? null : phone.trim(),
          details: details.trim() === '' ? null : details.trim(),
        }),
      });
      if (res.status === 401 || res.status === 403) {
        setState('locked');
        setError('Sign-in required — sign in again on the sign-in page and retry.');
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(body?.error?.message ?? `Could not save agency info (HTTP ${res.status}).`);
        return;
      }
      const body = (await res.json()) as { agency: AgencyInfo };
      setAgency(body.agency);
      setSavedAt(Date.now());
    } catch (e) {
      setError(`Could not save agency info (${e instanceof Error ? e.message : 'network error'}).`);
    } finally {
      setSaving(false);
    }
  }

  if (state === 'loading') {
    return (
      <section className="admin-section" aria-label="Agency info">
        <h2>Agency info</h2>
        <p>Loading…</p>
      </section>
    );
  }

  if (state === 'locked') {
    return (
      <section className="admin-section" aria-label="Agency info">
        <h2>Agency info</h2>
        <p>Sign in with the admin account on the sign-in page to view or edit the agency info.</p>
        {error && <p role="alert">{error}</p>}
      </section>
    );
  }

  if (state === 'down' || !agency) {
    return (
      <section className="admin-section" aria-label="Agency info">
        <h2>Agency info</h2>
        <p>Agency info is unavailable.</p>
        {error && <p role="alert">{error}</p>}
      </section>
    );
  }

  return (
    <section className="admin-section" aria-label="Agency info">
      <h2>Agency info</h2>
      <p>
        The agency clients hear about is <strong>{agency.name}</strong>. Services, phone number and details are
        added by Ali himself here — nothing is invented: leave a field empty until he adds it.
      </p>
      <label>
        <span>Agency name</span>{' '}
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        <span>Services (one per line)</span>{' '}
        <textarea
          value={servicesText}
          onChange={(e) => setServicesText(e.target.value)}
          placeholder={'Web development\nSoftware development\nApp development'}
          rows={5}
        />
      </label>
      <label>
        <span>Phone</span>{' '}
        <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Added by Ali — leave empty until then" />
      </label>
      <label>
        <span>Details</span>{' '}
        <textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={4} placeholder="Added by Ali — leave empty until then" />
      </label>
      <button type="button" onClick={() => void save()} disabled={saving || name.trim() === ''}>
        {saving ? 'Saving…' : 'Save agency info'}
      </button>
      {savedAt !== null && <p>Saved.</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

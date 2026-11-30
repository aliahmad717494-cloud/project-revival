// @ts-nocheck
/**
 * MASTER UPGRADE (26 Nov 2026) — Admin verified-users section.
 *
 * Admin-only management of the blue "Verified by JSS" badge:
 * search clients, open a client profile, grant / revoke the badge
 * with an optional internal reason, current status, who
 * granted/revoked it and when, plus verification history.
 *
 * The admin chooses who gets a badge — granting is never automatic.
 * The badge is an admin-granted JSS mark, NOT an external
 * identity-provider verification.
 */
import { useCallback, useEffect, useState } from 'react';
import { createCommunityApi, type VerificationAuditEntry, type VerifiedUserEntry } from '../modules/community/community-api';
import { getApiBaseUrl } from '../modules/config';
import { VerifiedBadge } from './VerifiedBadge';

interface Props {
  csrfToken: string;
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

interface ClientHit {
  uid: string;
  email: string;
  name: string | null;
  username: string | null;
}

export function VerifiedUsersAdminSection({ csrfToken, fetchFn, baseUrl = getApiBaseUrl() }: Props) {
  const [users, setUsers] = useState<VerifiedUserEntry[]>([]);
  const [history, setHistory] = useState<VerificationAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [email, setEmail] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  // Client search (GET /api/v1/admin/clients?q=) — find the client
  // first, then grant/revoke by their email.
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<ClientHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ClientHit | null>(null);

  function api() {
    return createCommunityApi({ baseUrl, fetchFn, csrfToken, csrfRefresh: 'admin' });
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api().listVerified();
      if (!res.ok) {
        if (res.unavailable) setUnavailable(true);
        else setError(res.error ?? 'Verified users could not be loaded — try again.');
        return;
      }
      setUnavailable(false);
      setUsers(res.users);
      setHistory(res.history);
    } catch {
      setError('Verified users could not be loaded — try again.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseUrl, fetchFn, csrfToken]);

  useEffect(() => { void load(); }, [load]);

  async function searchClients() {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setSearchError(null);
    setHits([]);
    try {
      const doFetch: typeof fetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/admin/clients?q=${encodeURIComponent(q)}&limit=50`, {
        credentials: 'same-origin',
        headers: csrfToken ? { 'X-CSRF-Token': csrfToken } : {},
      });
      if (!res.ok) {
        setSearchError(res.status === 404 || res.status === 501
          ? 'Client search is not available yet.'
          : `Client search answered ${res.status}.`);
        return;
      }
      const body = (await res.json()) as { clients?: unknown[]; users?: unknown[] };
      const rows = Array.isArray(body.clients) ? body.clients : Array.isArray(body.users) ? body.users : [];
      setHits(rows.filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null).map((r) => ({
        uid: String(r.uid ?? r.id ?? ''),
        email: typeof r.email === 'string' ? r.email : '',
        name: typeof r.name === 'string' ? r.name : null,
        username: typeof r.username === 'string' ? r.username : null,
      })).filter((h) => h.email !== ''));
    } catch {
      setSearchError('Client search could not run — try again.');
    } finally {
      setSearching(false);
    }
  }

  async function grantOrRevoke(action: 'grant' | 'revoke', targetEmail: string) {
    const clean = targetEmail.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      setActionError('Enter a client email address first.');
      return;
    }
    setBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const a = api();
      const res = action === 'grant' ? await a.grantBadge(clean, { reason: reason.trim() || undefined }) : await a.revokeBadge(clean, { reason: reason.trim() || undefined });
      if (!res.ok) {
        setActionError(res.unavailable
          ? 'Verification is not available yet — the server verification endpoint is not live yet.'
          : (res.error ?? `The badge could not be ${action === 'grant' ? 'granted' : 'revoked'} — try again.`));
        return;
      }
      setActionNotice(`Badge ${action === 'grant' ? 'granted to' : 'revoked from'} ${clean}.`);
      setReason('');
      await load();
    } catch {
      setActionError('The badge change could not be saved — try again.');
    } finally {
      setBusy(false);
    }
  }

  const verifiedNow = users.filter((u) => u.verified && !u.revokedAt);

  return (
    <section className="admin-section" id="admin-community-verified" aria-label="Verified users" data-testid="verified-users-admin-section">
      <h3>Verified users — blue badge</h3>
      <p>
        Grant or revoke the blue “Verified by JSS” badge. Only an admin can do this — it is never automatic.
        The badge is a JSS admin&apos;s mark, not an external identity-provider verification.
      </p>
      <div>
        <button type="button" className="btn small-btn" onClick={() => void load()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
      {loading ? <p role="status">Loading verified users…</p> : null}
      {unavailable ? (
        <p role="status">Verification is not available yet — the server verification endpoint is not live yet.</p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {actionError ? <p role="alert">{actionError}</p> : null}
      {actionNotice ? <p role="status">{actionNotice}</p> : null}

      <h4>Find a client</h4>
      <form onSubmit={(e) => { e.preventDefault(); void searchClients(); }}>
        <label>
          Search clients by email, name or UID
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. ahmed@example.com"
            aria-label="Search clients by email, name or UID"
          />
        </label>
        <button type="submit" className="btn small-btn" disabled={searching || !query.trim()}>
          {searching ? 'Searching…' : 'Search'}
        </button>
      </form>
      {searchError ? <p role="alert">{searchError}</p> : null}
      {hits.length > 0 ? (
        <ul>
          {hits.map((h) => (
            <li key={h.uid || h.email}>
              <strong>{h.name ?? h.email}</strong> · {h.email}
              {h.username ? ` · @${h.username}` : ''}
              <button
                type="button"
                className="btn small-btn"
                onClick={() => { setSelected(h); setEmail(h.email); }}
              >
                Open client profile
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {selected ? (
        <div data-testid="verified-client-profile">
          <p>
            <strong>{selected.name ?? selected.email}</strong> · {selected.email}
            {selected.username ? ` · @${selected.username}` : ''}
            {' · '}UID: {selected.uid}
          </p>
          {(() => {
            const entry = users.find((u) => u.email.toLowerCase() === selected.email.toLowerCase());
            return entry ? (
              <p>
                Badge: {entry.verified && !entry.revokedAt ? <><VerifiedBadge /> Verified by JSS</> : 'not verified'}
                {entry.grantedBy ? ` · granted by ${entry.grantedBy}` : ''}
                {entry.grantedAt ? ` · ${new Date(entry.grantedAt).toLocaleString()}` : ''}
                {entry.revokedAt ? ` · revoked ${new Date(entry.revokedAt).toLocaleString()}${entry.revokedBy ? ` by ${entry.revokedBy}` : ''}` : ''}
              </p>
            ) : <p>Badge: not verified (no verification record).</p>;
          })()}
        </div>
      ) : null}

      <h4>Grant or revoke by email</h4>
      <label>
        Client email
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="client@example.com"
          aria-label="Client email"
          autoComplete="off"
        />
      </label>
      <label>
        Internal reason (optional — shown in the audit history)
        <input
          type="text"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. long-standing client, public figure"
          aria-label="Internal reason (optional)"
          maxLength={500}
        />
      </label>
      <div>
        <button type="button" className="btn small-btn" onClick={() => void grantOrRevoke('grant', email)} disabled={busy || !email.trim()}>
          {busy ? 'Saving…' : 'Grant badge'}
        </button>{' '}
        <button type="button" className="btn small-btn" onClick={() => void grantOrRevoke('revoke', email)} disabled={busy || !email.trim()}>
          {busy ? 'Saving…' : 'Revoke badge'}
        </button>
      </div>

      <h4>Currently verified ({verifiedNow.length})</h4>
      {!loading && !unavailable && verifiedNow.length === 0 ? (
        <p role="status">No verified users yet — grant the first badge above.</p>
      ) : null}
      <ul>
        {verifiedNow.map((u) => (
          <li key={u.email} data-testid="verified-user-row">
            <VerifiedBadge /> <strong>{u.displayName ?? u.username ?? u.email}</strong>
            {u.username ? ` · @${u.username}` : ''} · {u.email}
            {u.grantedBy ? ` · granted by ${u.grantedBy}` : ''}
            {u.grantedAt ? ` · ${new Date(u.grantedAt).toLocaleString()}` : ''}
            {u.reason ? ` · ${u.reason}` : ''}
            {' '}
            <button type="button" className="btn small-btn" onClick={() => void grantOrRevoke('revoke', u.email)} disabled={busy}>
              Revoke
            </button>
          </li>
        ))}
      </ul>

      <h4>Verification history ({history.length})</h4>
      {history.length === 0 && !loading ? <p role="status">No verification changes recorded yet.</p> : null}
      <ul>
        {history.map((h, i) => (
          <li key={`${h.email}-${h.at ?? i}-${h.action}`} data-testid="verification-history-row">
            {h.action === 'grant' ? 'Granted to' : 'Revoked from'} {h.email}
            {h.by ? ` by ${h.by}` : ''}
            {h.at ? ` · ${new Date(h.at).toLocaleString()}` : ''}
            {h.reason ? ` · ${h.reason}` : ''}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default VerifiedUsersAdminSection;

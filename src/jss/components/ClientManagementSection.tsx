// @ts-nocheck
/**
 * Client Management — Control Center (Stream B, UI, 24 Nov 2026).
 *
 * Search by name/email/user ID, filters by plan / registration date /
 * account status, sorting + pagination, individual client profile +
 * activity overview, export of permitted reports, suspend/reactivate
 * where the backend supports them — all through the single adapter.
 *
 * NEVER display passwords, tokens, API secrets or private credentials
 * anywhere in this section. The server never returns them and this UI
 * never asks for them.
 */
import { useCallback, useEffect, useState } from 'react';
import { createControlCenterApi, type ClientDetail, type ClientItem, type ClientProfileView } from '../modules/admin/control-center-api';
import { EmptyState, PrimaryButton, SecondaryButton, SectionHeader, Select, Skeleton, TextField } from './_shared/premium-ui';
import type { SectionProps } from './_shared/SectionKit';

const PAGE_SIZE = 10;

export function ClientManagementSection({ csrfToken, fetchFn, baseUrl, skipInitialLoad = false, onOpenDeepProfile }: SectionProps & {
  /** Stage C4 (§6) — open the deep client profile (ratings,
   *  statement, analytics, tamper) for this client's UID, in the
   *  Client Profiles section below. The canonical search lives
   *  here; the deep view is linked from it, not searched twice. */
  onOpenDeepProfile?: (uid: string) => void;
}) {
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'down' | 'unavailable'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [plan, setPlan] = useState('');
  const [accountStatus, setAccountStatus] = useState('');
  const [sort, setSort] = useState('registered_desc');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<ClientDetail | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Stage C2 — the selected client's user-profile (username, display
  // name, bio, visibility) + the username-management form.
  const [clientProfile, setClientProfile] = useState<ClientProfileView | null>(null);
  const [profileForm, setProfileForm] = useState({ displayName: '', username: '', bio: '', visibility: 'private' as 'private' | 'public' });
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const api = () => createControlCenterApi({ baseUrl, csrfToken, fetchFn });

  const load = useCallback(async (opts: { q?: string; plan?: string; status?: string; sort?: string; page?: number } = {}) => {
    setStatus('loading'); setError(null);
    const r = await api().listClients({ q: opts.q, plan: opts.plan, status: opts.status, sort: opts.sort, page: opts.page ?? 1, limit: PAGE_SIZE });
    if (!r.ok) { setStatus(r.unavailable ? 'unavailable' : 'down'); setError(r.error ?? 'Clients could not be loaded.'); return; }
    setClients(r.data?.clients ?? []); setTotal(r.data?.total ?? 0); setStatus('ready');
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => { if (!skipInitialLoad) void load(); }, [load, skipInitialLoad]);
  if (skipInitialLoad) return null;

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function search() { setPage(1); void load({ q: q.trim() || undefined, plan: plan || undefined, status: accountStatus || undefined, sort, page: 1 }); }

  async function openClient(id: string) {
    const r = await api().getClient(id);
    if (!r.ok) { setNotice(r.unavailable ? 'Client detail is not available yet on the server.' : (r.error ?? 'Client detail failed.')); return; }
    setSelected(r.data ?? null);
    setClientProfile(null);
    setProfileError(null);
    const pr = await api().getClientProfile(id);
    if (pr.ok && pr.data) {
      setClientProfile(pr.data);
      setProfileForm({
        displayName: pr.data.profile.displayName ?? '',
        username: pr.data.profile.username ?? '',
        bio: pr.data.profile.bio ?? '',
        visibility: pr.data.profile.visibility ?? 'private',
      });
    }
  }

  async function saveClientProfile() {
    if (!selected) return;
    setProfileBusy(true);
    setProfileError(null);
    const r = await api().updateClientProfile(selected.id, {
      displayName: profileForm.displayName.trim() ? profileForm.displayName.trim() : null,
      username: profileForm.username.trim() ? profileForm.username.trim() : null,
      bio: profileForm.bio.trim() ? profileForm.bio.trim() : null,
      visibility: profileForm.visibility,
    });
    setProfileBusy(false);
    if (!r.ok) { setProfileError(r.unavailable ? 'Profile management is not available yet on the server.' : (r.error ?? 'Profile update failed.')); return; }
    setNotice('Client profile updated (audited).');
    void openClient(selected.id);
    void load({ q: q.trim() || undefined, plan: plan || undefined, status: accountStatus || undefined, sort, page });
  }

  async function revokeUsername() {
    if (!selected) return;
    setProfileBusy(true);
    setProfileError(null);
    const r = await api().updateClientProfile(selected.id, { username: null });
    setProfileBusy(false);
    if (!r.ok) { setProfileError(r.unavailable ? 'Profile management is not available yet on the server.' : (r.error ?? 'Revoke failed.')); return; }
    setNotice('Username revoked — the released name is held for 90 days (audited).');
    void openClient(selected.id);
  }

  async function setSuspended(id: string, suspend: boolean) {
    setBusyId(id);
    const r = suspend ? await api().suspendClient(id) : await api().reactivateClient(id);
    setBusyId(null);
    if (!r.ok) { setNotice(r.unavailable ? `${suspend ? 'Suspend' : 'Reactivate'} is not available yet on the server.` : (r.error ?? 'Action failed.')); return; }
    setNotice(suspend ? 'Client suspended.' : 'Client reactivated.');
    void load({ q: q.trim() || undefined, plan: plan || undefined, status: accountStatus || undefined, sort, page });
  }

  async function exportReport() {
    const r = await api().exportClients();
    if (!r.ok) { setNotice(r.unavailable ? 'Export is not available yet on the server.' : (r.error ?? 'Export failed.')); return; }
    const csv = r.data?.csv;
    if (csv) {
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = r.data?.filename ?? 'jss-clients.csv';
      a.click();
      URL.revokeObjectURL(url);
      setNotice(`Export downloaded (${r.data?.total ?? '?'} clients, permitted fields only — never passwords or secrets).`);
    } else {
      setNotice('Export ready from the server.');
    }
  }

  return (
    <section className="admin-section" id="admin-control-clients" aria-label="Client Management" data-testid="admin-control-clients">
      <SectionHeader title="Client Management" subtitle="Search, filter, inspect and manage clients. Passwords and secrets are never shown here." />
      {notice ? <p role="status">{notice}</p> : null}
      <div className="premium-form-row">
        <TextField label="Search by name, email or user ID" id="cc-client-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. 494motors@gmail.com or JS-0001" />
        <Select label="Plan" id="cc-client-plan" value={plan} onChange={(e) => setPlan(e.target.value)} options={[{ value: '', label: 'All plans' }, { value: 'free', label: 'Free' }, { value: 'basic', label: 'Basic' }, { value: 'standard', label: 'Standard' }, { value: 'premium', label: 'Premium' }]} />
        <Select label="Account status" id="cc-client-status" value={accountStatus} onChange={(e) => setAccountStatus(e.target.value)} options={[{ value: '', label: 'All statuses' }, { value: 'active', label: 'Active' }, { value: 'suspended', label: 'Suspended' }]} />
        <Select label="Sort" id="cc-client-sort" value={sort} onChange={(e) => setSort(e.target.value)} options={[{ value: 'registered_desc', label: 'Newest first' }, { value: 'registered_asc', label: 'Oldest first' }, { value: 'name_asc', label: 'Name A–Z' }, { value: 'usage_desc', label: 'Most usage first' }]} />
        <PrimaryButton onClick={search}>Search</PrimaryButton>
        <SecondaryButton onClick={() => void exportReport()}>Export permitted report</SecondaryButton>
      </div>
      {status === 'loading' ? (
        <div role="status" aria-label="Loading clients"><Skeleton height={20} /><Skeleton height={20} /></div>
      ) : status !== 'ready' ? (
        <EmptyState
          title={status === 'unavailable' ? 'Client management not available yet' : 'Clients could not be loaded'}
          body={status === 'unavailable' ? 'The clients endpoint (GET /api/v1/admin/clients) is not built on the server yet.' : (error ?? 'The chat backend did not answer.')}
          action={<button type="button" className="premium-btn premium-btn-secondary" onClick={() => void load()}>Retry</button>}
        />
      ) : clients.length === 0 ? (
        <EmptyState title="No clients match" body="Try a different search or clear the filters." />
      ) : (
        <>
          <p role="status">{total} client{total === 1 ? '' : 's'} · page {page} of {pages}</p>
          <ul className="cc-list">
            {clients.map((c) => (
              <li key={c.id}>
                <div className="cc-row">
                  <div>
                    <strong>{c.name ?? c.email ?? c.id}</strong>
                    {c.username ? <span> · @{c.username}</span> : null}
                    <p className="privacy-note">{c.email ?? 'No email on record'} · ID: {c.uid ?? c.id} · Plan: {c.plan ?? '—'} · Status: {c.status ?? '—'}
                    {c.registeredAt ? ` · Registered: ${typeof c.registeredAt === 'number' ? new Date(c.registeredAt).toLocaleDateString() : c.registeredAt}` : ''}
                    {c.usageCount != null ? ` · Usage: ${c.usageCount}` : ''}</p>
                  </div>
                  <div className="cc-actions">
                    <SecondaryButton onClick={() => void openClient(c.id)}>View profile</SecondaryButton>
                    {c.status === 'suspended' || c.status === 'blocked' ? (
                      <PrimaryButton disabled={busyId === c.id} onClick={() => void setSuspended(c.id, false)}>Reactivate</PrimaryButton>
                    ) : (
                      <SecondaryButton disabled={busyId === c.id} onClick={() => void setSuspended(c.id, true)}>Suspend</SecondaryButton>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="cc-actions">
            <SecondaryButton disabled={page <= 1} onClick={() => { const p = page - 1; setPage(p); void load({ q: q.trim() || undefined, plan: plan || undefined, status: accountStatus || undefined, sort, page: p }); }}>Previous page</SecondaryButton>
            <SecondaryButton disabled={page >= pages} onClick={() => { const p = page + 1; setPage(p); void load({ q: q.trim() || undefined, plan: plan || undefined, status: accountStatus || undefined, sort, page: p }); }}>Next page</SecondaryButton>
          </div>
        </>
      )}
      {selected ? (
        <div className="premium-card" role="dialog" aria-label={`Client profile — ${selected.email ?? selected.id}`}>
          <h3>Client profile — {selected.name ?? selected.email ?? selected.id}</h3>
          <ul>
            <li>Email: {selected.email ?? '—'}</li>
            <li>User ID: {selected.uid ?? selected.id}</li>
            <li>Plan: {selected.plan ?? '—'}</li>
            <li>Status: {selected.status ?? '—'}</li>
            <li>Registered: {selected.registeredAt ? (typeof selected.registeredAt === 'number' ? new Date(selected.registeredAt).toLocaleString() : selected.registeredAt) : '—'}</li>
            <li>Last seen: {selected.lastSeenAt ? (typeof selected.lastSeenAt === 'number' ? new Date(selected.lastSeenAt).toLocaleString() : selected.lastSeenAt) : '—'}</li>
            <li>Usage events: {selected.usageEvents ?? '—'}</li>
            <li>Feedback submitted: {selected.feedbackCount ?? '—'}</li>
            <li>Notifications sent: {selected.notificationCount ?? '—'}</li>
          </ul>
          <h4>Activity overview</h4>
          {!selected.activity?.length ? <p className="privacy-note">No activity recorded for this client yet.</p> : (
            <ul>{selected.activity.map((a) => <li key={a.label}>{a.label}: <strong>{a.count}</strong></li>)}</ul>
          )}
          <h4>Per-feature usage</h4>
          {!selected.features?.length ? <p className="privacy-note">No per-feature usage recorded yet.</p> : (
            <ul>{selected.features.map((f) => <li key={f.feature}>{f.feature}: <strong>{f.count}</strong></li>)}</ul>
          )}
          <h4>User profile (username, display name, bio, visibility)</h4>
          {clientProfile ? (
            <ul>
              <li>Username: {clientProfile.profile.username ? `@${clientProfile.profile.username}` : '— none claimed'}</li>
              <li>Display name: {clientProfile.profile.displayName ?? '—'}</li>
              <li>Bio: {clientProfile.profile.bio ?? '—'}</li>
              <li>Visibility: {clientProfile.profile.visibility}</li>
              <li>Username last changed: {clientProfile.profile.usernameChangedAt ? new Date(clientProfile.profile.usernameChangedAt).toLocaleString() : '—'}</li>
            </ul>
          ) : (
            <p className="privacy-note">No user-profile record yet — the client has not set a display name or username.</p>
          )}
          <div className="premium-form-row">
            <TextField label="Display name" id="cc-client-display-name" value={profileForm.displayName} onChange={(e) => setProfileForm({ ...profileForm, displayName: e.target.value })} placeholder="Display name" />
            <TextField label="Username" id="cc-client-username" value={profileForm.username} onChange={(e) => setProfileForm({ ...profileForm, username: e.target.value })} placeholder="username (blank to leave unchanged)" />
            <TextField label="Bio" id="cc-client-bio" value={profileForm.bio} onChange={(e) => setProfileForm({ ...profileForm, bio: e.target.value })} placeholder="Bio (up to 500 characters)" />
            <Select label="Visibility" id="cc-client-visibility" value={profileForm.visibility} onChange={(e) => setProfileForm({ ...profileForm, visibility: e.target.value as 'private' | 'public' })} options={[{ value: 'private', label: 'Private' }, { value: 'public', label: 'Public' }]} />
            <PrimaryButton disabled={profileBusy} onClick={() => void saveClientProfile()}>Save profile</PrimaryButton>
            <SecondaryButton disabled={profileBusy || !clientProfile?.profile.username} onClick={() => void revokeUsername()}>Revoke username</SecondaryButton>
          </div>
          <p className="privacy-note">Admin username changes bypass the client&apos;s 30-day cooldown but still respect validation, uniqueness and the 90-day hold. Every change is written to the audit log. Revoking releases the name into the 90-day hold.</p>
          {profileError ? <p role="alert">{profileError}</p> : null}
          {(selected.clientUid ?? selected.uid) ? (
            <SecondaryButton onClick={() => onOpenDeepProfile?.((selected.clientUid ?? selected.uid)!)}>Open deep profile (ratings, statement, analytics)</SecondaryButton>
          ) : null}
          <SecondaryButton onClick={() => { setSelected(null); setClientProfile(null); }}>Close profile</SecondaryButton>
        </div>
      ) : null}
    </section>
  );
}

export default ClientManagementSection;

// @ts-nocheck
/**
 * Admin Provider Manager (Stream 6) — wired to the REAL chat backend
 * (src/modules/ai/admin-api.ts over /api/v1). It fills the three empty
 * Admin Panel sections (Backend connection, API provider configuration,
 * Usage limits) plus a Usage analytics section.
 *
 * API KEY MANAGEMENT (50 slots, 16 Nov 2026): the credential sections are
 * gated ONLY by the server admin session (HttpOnly cookie + in-memory
 * CSRF token — ChatAdminApi.getSession/logout). The old localStorage
 * role switch (src/modules/settings/roles.ts) no longer gates anything
 * here and is not imported. Locked = no tables/values, plus a pointer
 * to the ONE unified sign-in page (24 Nov 2026 ~16:21 PKT — there is
 * no separate admin sign-in form here any more; the unified login
 * mints the admin session, and "Check again" re-probes it).
 * Unlocked = signed-in email + Sign out. The 50-slot cap is shown from
 * the server's `keyManagement` block, never counted client-side.
 *
 * Honesty rules (binding):
 * - When the backend is not running, EVERY section shows the honest
 *   "chat backend unavailable" state — never fake data.
 * - Keys are shown masked only (server `maskedKey`, last 4 chars). A key
 *   input is cleared the moment its slot is created; the full key is
 *   never rendered, never logged, never stored in this component's state
 *   after submit.
 * - "Remaining quota" is shown as "unknown" wherever the provider/server
 *   does not report it. Application limits and provider limits are shown
 *   as SEPARATE things, always.
 * - "Successful responses" is not split out by GET /api/v1/usage (its
 *   `requests` counts every reserved request, including ones that later
 *   failed at the provider), so the analytics say that instead of
 *   inventing a success count. Per-model request counts are likewise not
 *   reported by the usage endpoint.
 * - `source_url` is provenance only (where the key was created) — it is
 *   never fetched and never used as an API endpoint. `endpoint` is the
 *   API URL a slot calls (local / custom only). The two are never confused.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChatAdminApi, ChatAdminError, GLOBAL_LIMIT_PRESETS, PER_USER_LIMIT_PRESETS, isAuthError,
  validateSourceUrlClient,
  type AdminModel, type AdminProvider, type CapacityBlock, type CredentialSlot, type GlobalLimits,
  type KeyManagementInfo, type ProviderDetail, type SlotTestResult, type UsageReport, type UserLimitRow,
  type ServerDiagnostics,
} from '../modules/ai/admin-api';
import { LOCAL_DEVICE_EMAIL } from '../modules/ai/http-client';
import { getBackendUnavailableMessage } from '../modules/config';
import { ANSWER_LAYER_LABELS, type AnswerLayer } from '../modules/ai/answer-layers';
import { isValidChatEmail } from '../modules/ai/chat-identity';
import { AI_PROVIDER_DESCRIPTIONS } from '../modules/ai/provider';

/** Server-reported per-provider slot cap (5); the UI never invents its own cap. */
const FALLBACK_SLOTS_PER_PROVIDER = 5;
/** Fallback split for servers too old to report `keyManagement.unmanagedProviders`. */
const LEGACY_UNMANAGED_PROVIDER_IDS = ['openai', 'local', 'custom'];
const QUOTA_SCOPES = ['account', 'project', 'organization', 'ip', 'key'] as const;
const QUOTA_SCOPE_LABELS: Record<string, string> = { account: 'Account', project: 'Project', organization: 'Organization', ip: 'IP', key: 'Key' };
/** [Stream C, 25 Nov 2026] Tell the Admin Panel that the admin session
 * changed (sign-in / sign-out on the unified sign-in page, after the
 * panel mounted), so it re-fetches the admin CSRF token and its sections
 * reload instead of staying in their locked state
 * with a stale/empty token. No payload — the token itself is never
 * put in the event. */
function notifyAdminSessionChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('ali-admin-session-changed'));
}


interface Props {
  /**
   * @deprecated No longer gates anything. Credential operations are gated
   * only by the server admin session (see `auth` state below). Kept so
   * existing callers (AdminPanel) keep compiling; it is ignored.
   */
  isAdmin?: boolean;
  /** Admin-assigned chat email (null = none assigned yet). */
  chatUserEmail: string | null;
  onChatUserEmailChange: (email: string | null) => void;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

function fmtDate(ms: number | null | undefined): string {
  if (!ms) return 'never';
  return new Date(ms).toLocaleString();
}

function fmtInt(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return n.toLocaleString();
}

interface SlotDraft {
  label: string;
  key: string;
  /** Key source (where this key was created) — provenance only, never fetched. Starts EMPTY, never pre-filled. */
  sourceUrl: string;
  /** API endpoint URL the slot calls — local / custom only; hidden for the ten managed providers. */
  endpoint: string;
  projectId: string;
  organizationId: string;
  model: string;
  quotaScope: string;
  enabled: boolean;
}

function emptySlotDraft(): SlotDraft {
  return { label: '', key: '', sourceUrl: '', endpoint: '', projectId: '', organizationId: '', model: '', quotaScope: 'account', enabled: true };
}

/** A slot that holds a key has a non-placeholder masked key. */
function slotHasKey(slot: CredentialSlot): boolean {
  return slot.maskedKey !== '' && slot.maskedKey !== '—';
}

export default function AdminProviderManager({ chatUserEmail, onChatUserEmailChange, fetchFn, baseUrl }: Props) {
  const api = useMemo(() => new ChatAdminApi({ baseUrl, fetchFn }), [baseUrl, fetchFn]);
  const [status, setStatus] = useState<'loading' | 'down' | 'ready'>('loading');
  // Admin session: the ONLY gate for every credential / limit / usage
  // operation below. 'checking' = session probe in flight; 'locked' =
  // no valid session (login form, no tables); 'unlocked' = signed in.
  const [auth, setAuth] = useState<'checking' | 'locked' | 'unlocked'>('checking');
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [providers, setProviders] = useState<AdminProvider[]>([]);
  /** Server-reported 50-slot totals (GET /providers `keyManagement` block). Never computed client-side. */
  const [keyManagement, setKeyManagement] = useState<KeyManagementInfo | null>(null);
  /** Server-reported free-capacity picture (GET /providers `capacity` block). Never computed client-side. */
  const [capacity, setCapacity] = useState<CapacityBlock | null>(null);
  const [details, setDetails] = useState<Record<string, ProviderDetail>>({});
  const [models, setModels] = useState<AdminModel[]>([]);
  const [globalLimits, setGlobalLimits] = useState<GlobalLimits | null>(null);
  const [userLimits, setUserLimits] = useState<UserLimitRow[]>([]);
  const [usage, setUsage] = useState<UsageReport | null>(null);
  const [usage7, setUsage7] = useState<number>(0);
  const [usage30, setUsage30] = useState<number>(0);
  const [diagnostics, setDiagnostics] = useState<ServerDiagnostics | null>(null);
  const [catalogueReviewed, setCatalogueReviewed] = useState<string | null>(null);
  const [health, setHealth] = useState<{ configured: boolean; activeProviders: string[]; timeUtc: string } | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, SlotTestResult>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [slotDrafts, setSlotDrafts] = useState<Record<string, SlotDraft>>({});
  /** Per-slot edit form drafts (Edit → Save API Key). Key fields start empty, never pre-filled. */
  const [editDrafts, setEditDrafts] = useState<Record<string, SlotDraft & { editing: boolean }>>({});
  /** Per-slot replacement-key input (Replace Key). Cleared the moment it is saved. */
  const [replaceKeys, setReplaceKeys] = useState<Record<string, string>>({});
  /** Slot id awaiting Remove confirmation (inline alertdialog — no silent delete). */
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  /** Inline source-URL validation message per add/edit form, keyed by provider or slot id. */
  const [sourceUrlErrors, setSourceUrlErrors] = useState<Record<string, string>>({});
  const [globalDraft, setGlobalDraft] = useState<{ maxRequestsPerDay: number; custom: string; maxRequestsPerUserPerDay: string; paidDefaultDailyLimit: string; maxRequestsPerMinutePerUser: string }>({ maxRequestsPerDay: 1000, custom: '', maxRequestsPerUserPerDay: '50', paidDefaultDailyLimit: '200', maxRequestsPerMinutePerUser: '10' });
  const [globalPreset, setGlobalPreset] = useState<number | 'custom'>(1000);
  const [overrideDrafts, setOverrideDrafts] = useState<Record<string, string>>({});
  const [newUser, setNewUser] = useState({ email: '', plan: 'free' as 'free' | 'paid', override: '' });
  const [emailDraft, setEmailDraft] = useState(chatUserEmail ?? '');

  /** Flip the panel to locked on any 401/403 from an admin call. Returns true when it locked. */
  const lockOnAuthError = useCallback((e: unknown): boolean => {
    if (isAuthError(e)) {
      setAuth('locked');
      setAdminEmail(null);
      setNotice({ kind: 'error', text: 'Your session expired — sign in again on the sign-in page.' });
      return true;
    }
    return false;
  }, []);

  const loadAll = useCallback(async () => {
    setStatus('loading');
    // NOTE: the notice is NOT cleared here — an action's result (e.g. a
    // Test Connection outcome) must survive the data reload that follows it.
    let healthResult: { configured: boolean; activeProviders: string[]; timeUtc: string };
    try {
      healthResult = await api.getHealth();
    } catch {
      setStatus('down');
      return;
    }
    setHealth(healthResult);
    // Session first: without it every admin read below answers 401 and
    // there is nothing to render — show the login form, not empty tables.
    try {
      const session = await api.getSession();
      setAuth('unlocked');
      setAdminEmail(session.admin.email);
      setSetupNeeded(false);
    } catch (e) {
      if (e instanceof ChatAdminError && e.status === 401) {
        setAuth('locked');
        setAdminEmail(null);
        setSetupNeeded(e.code === 'admin_not_setup');
        setStatus('ready');
        return;
      }
      if (e instanceof ChatAdminError && e.code === 'chat-backend-unavailable') {
        setStatus('down');
        return;
      }
      setAuth('locked');
      setAdminEmail(null);
      setStatus('ready');
      return;
    }
    const settled = await Promise.allSettled([
      api.listProviders(),
      api.listModels(),
      api.getGlobalLimits(),
      api.listUserLimits(),
      api.getUsage(),
      api.getUsageSeries(new Date().toISOString().slice(0, 10), 7),
      api.getUsageSeries(new Date().toISOString().slice(0, 10), 30),
      api.getDiagnostics(),
    ]);
    const [provRes, modelRes, globalRes, usersRes, usageRes, usage7Res, usage30Res, diagRes] = settled;
    if (provRes.status === 'rejected' && provRes.reason instanceof ChatAdminError && provRes.reason.code === 'chat-backend-unavailable') {
      setStatus('down');
      return;
    }
    // A 401/403 on any admin read means the session died mid-load.
    for (const r of settled) {
      if (r.status === 'rejected' && lockOnAuthError(r.reason)) {
        setStatus('ready');
        return;
      }
    }
    if (provRes.status === 'fulfilled') {
      setProviders(provRes.value.providers);
      setKeyManagement(provRes.value.keyManagement ?? null);
      setCapacity(provRes.value.capacity ?? null);
      setCatalogueReviewed(provRes.value.catalogueLastReviewed);
      // Slot detail per provider (masked slots + models) — one call each.
      const detailResults = await Promise.allSettled(provRes.value.providers.map((p) => api.getProvider(p.id)));
      const nextDetails: Record<string, ProviderDetail> = {};
      detailResults.forEach((r, i) => {
        if (r.status === 'fulfilled') nextDetails[provRes.value.providers[i].id] = r.value;
      });
      setDetails(nextDetails);
    }
    if (modelRes.status === 'fulfilled') setModels(modelRes.value.models);
    if (globalRes.status === 'fulfilled') {
      setGlobalLimits(globalRes.value);
      setGlobalDraft({
        maxRequestsPerDay: globalRes.value.maxRequestsPerDay,
        custom: String(globalRes.value.maxRequestsPerDay),
        maxRequestsPerUserPerDay: String(globalRes.value.maxRequestsPerUserPerDay),
        paidDefaultDailyLimit: String(globalRes.value.paidDefaultDailyLimit),
        maxRequestsPerMinutePerUser: String(globalRes.value.maxRequestsPerMinutePerUser),
      });
      setGlobalPreset((GLOBAL_LIMIT_PRESETS as readonly number[]).includes(globalRes.value.maxRequestsPerDay) ? globalRes.value.maxRequestsPerDay : 'custom');
    }
    if (usersRes.status === 'fulfilled') setUserLimits(usersRes.value.users);
    if (usageRes.status === 'fulfilled') setUsage(usageRes.value);
    if (usage7Res.status === 'fulfilled') setUsage7(usage7Res.value.days.reduce((n, d) => n + d.requests, 0));
    if (usage30Res.status === 'fulfilled') setUsage30(usage30Res.value.days.reduce((n, d) => n + d.requests, 0));
    if (diagRes.status === 'fulfilled') setDiagnostics(diagRes.value);
    setStatus('ready');
  }, [api, lockOnAuthError]);

  useEffect(() => { void loadAll(); }, [loadAll]);
  useEffect(() => { setEmailDraft(chatUserEmail ?? ''); }, [chatUserEmail]);

  const guard = (): boolean => {
    if (auth === 'unlocked') return true;
    setNotice({ kind: 'error', text: 'Sign in with the admin account on the sign-in page to manage API keys and limits — there is no separate admin sign-in here.' });
    return false;
  };

  // No separate admin sign-in lives in this panel any more (24 Nov 2026
  // ~16:21 PKT, Ali): there is ONE unified sign-in page, and the admin
  // session it mints is picked up by re-probing GET /admin/session.
  // "Check again" below re-probes after signing in on that page.

  const signOut = async () => {
    try {
      await api.logout();
    } catch {
      // Logout is best-effort client-side: the in-memory CSRF token is
      // cleared by the API client either way; the panel locks regardless.
    }
    setAuth('locked');
    setAdminEmail(null);
    setProviders([]);
    setDetails({});
    setKeyManagement(null);
    setNotice({ kind: 'info', text: 'Signed out. The admin session was revoked on the server.' });
    notifyAdminSessionChanged();
  };

  const runAction = async (key: string, fn: () => Promise<void>) => {
    if (!guard()) return;
    setBusy((b) => ({ ...b, [key]: true }));
    try {
      await fn();
    } catch (e) {
      if (lockOnAuthError(e)) return;
      setNotice({ kind: 'error', text: e instanceof ChatAdminError ? e.message : 'That change failed — the chat server did not accept it.' });
    } finally {
      setBusy((b) => ({ ...b, [key]: false }));
    }
  };

  const refresh = () => { void loadAll(); };

  const usageForProvider = (id: string) => usage?.byProvider.find((u) => u.providerId === id);
  const diagForProvider = (id: string) => diagnostics?.providers.find((p) => p.id === id);
  const modelsFor = (providerId: string) => models.filter((m) => m.providerId === providerId);

  // Key-management split — from the SERVER's keyManagement block when
  // present (authoritative); the three legacy ids are only the fallback
  // for a server too old to report the split.
  const unmanagedIds = useMemo(
    () => new Set(keyManagement?.unmanagedProviders ?? LEGACY_UNMANAGED_PROVIDER_IDS),
    [keyManagement],
  );
  const managedProviders = providers.filter((p) => !unmanagedIds.has(p.id));
  const unmanagedProvidersList = providers.filter((p) => unmanagedIds.has(p.id));
  const slotLimit = keyManagement?.slotsPerProvider ?? FALLBACK_SLOTS_PER_PROVIDER;
  // Free-provider expansion (migration v6): the server reports the split —
  // 50 for the selected ten + 45 for the nine new free providers = 95
  // managed slots in total. Older servers report only the 50; fall back
  // to the old product so the display never invents a number.
  const managedSlotTotal = keyManagement !== null
    ? (keyManagement.managedSlotsTotal ?? keyManagement.managedProviders * keyManagement.slotsPerProvider)
    : null;
  const managedSlotsUsed = keyManagement !== null
    ? keyManagement.managedSlots + (keyManagement.newFreeSlots ?? 0)
    : null;
  const managedCapReached = keyManagement !== null && managedSlotTotal !== null
    && managedSlotsUsed !== null && managedSlotsUsed >= managedSlotTotal;

  const providerRows = (list: AdminProvider[]) => list.map((p) => {
    const used = usageForProvider(p.id);
    const diag = diagForProvider(p.id);
    const rateLimits = [...new Set(modelsFor(p.id).map((m) => m.rateLimit).filter((r): r is string => !!r))];
    const activeModels = modelsFor(p.id).filter((m) => m.enabled).length;
    return (
      <tr key={p.id}>
        <td><strong>{p.label}</strong>{p.keyless ? <span className="chip chip-ready"> Keyless — no key required</span> : null}{p.fallbackOnly ? <span className="chip"> Fallback-only</span> : null}<br /><small>{p.costNote}</small>{p.keyless && p.id === 'pollinations' ? <><br /><small>Keyless default — active in a fresh install with no key, no account, no source URL. Anonymous lane: 1 text request at a time, ≥ 30 s apart.</small></> : null}{p.keyless && p.id === 'blockrun' ? <><br /><small>Second keyless lane — active in a fresh install with no key, no account, no source URL. Free tier: 30 req/min burst, 300 req/hour per IP.</small></> : null}{p.keyless && p.id === 'ovhcloud' ? <><br /><small>Fallback-only keyless lane — routes only when no other keyless lane is selectable. Anonymous lane: 2 req/min per IP per model.</small></> : null}</td>
        <td>
          <button className={`switch ${p.enabled ? 'on' : ''}`} role="switch" aria-checked={p.enabled} aria-label={`Enable ${p.label}`}
            disabled={!!busy[`provider-${p.id}`]}
            onClick={() => void runAction(`provider-${p.id}`, async () => { await api.updateProvider(p.id, { enabled: !p.enabled }); setNotice({ kind: 'ok', text: `${p.label} ${!p.enabled ? 'enabled' : 'disabled'}.` }); refresh(); })}>
            <span className="knob" />
          </button>
        </td>
        <td>{p.slots === 0 ? <span className="chip chip-unsupported">Not Configured</span> : <span className={`chip chip-${p.status === 'ok' ? 'ready' : p.status === 'error' ? 'failed' : 'model_required'}`}>{p.status}</span>}</td>
        <td>{p.slots}</td>
        <td>{p.slotsHealthy}</td>
        <td>{activeModels}</td>
        <td>{used ? fmtInt(used.requests) : '0'}</td>
        <td>unknown<small><br />provider does not report it</small></td>
        <td>{rateLimits.length > 0 ? rateLimits.join('; ') : 'unknown'}</td>
        <td>UTC midnight</td>
        <td>{diag?.lastErrorCode ?? 'none reported'}</td>
        <td>{fmtDate(p.lastTestAt)}</td>
        <td><button className="btn small-btn" onClick={() => setExpanded(expanded === p.id ? null : p.id)}>{expanded === p.id ? 'Close' : 'Manage'}</button></td>
      </tr>
    );
  });

  const providerTableHead = (
    <thead><tr><th>Provider</th><th>Enabled</th><th>API connection status</th><th>Keys configured</th><th>Healthy slots</th><th>Active models</th><th>Requests today</th><th>Remaining quota (provider)</th><th>Rate limit</th><th>Quota reset</th><th>Last error</th><th>Last successful test</th><th></th></tr></thead>
  );

  const saveEmail = () => {
    if (!guard()) return;
    const value = emailDraft.trim();
    if (value !== '' && !isValidChatEmail(value)) {
      setNotice({ kind: 'error', text: 'Enter a valid email address, e.g. ali@example.com.' });
      return;
    }
    onChatUserEmailChange(value === '' ? null : value.toLowerCase());
    setNotice({ kind: 'ok', text: value === '' ? 'Admin-assigned chat email cleared — chat now counts under the shared device identity.' : `Chat user email set to ${value.toLowerCase()}. Voice turns and the client chat will send this email; per-user limits are keyed by it.` });
  };

  const downBlock = (
    <p className="privacy-note" role="status">
      <strong>{getBackendUnavailableMessage()}</strong> The chat server is not
      reachable, so no provider, limit or usage data can be shown — nothing
      below is live data. Press Refresh to retry.
    </p>
  );

  const lockedBlock = (
    <p className="privacy-note" role="status">
      <strong>Sign in with the admin account to manage API keys and limits.</strong> No
      provider, slot, limit or usage data is shown until an admin signs in on the sign-in page —
      the server returns 401 for all of it without a session.
    </p>
  );

  return (
    <>
      {notice && <p className={`notice notice-${notice.kind}`} role="status">{notice.text}</p>}
      <div className="admin-actions">
        <button className="btn" onClick={refresh} disabled={status === 'loading'}>{status === 'loading' ? 'Loading…' : 'Refresh from server'}</button>
        {auth === 'unlocked' && adminEmail && (
          <>
            <span>Signed in as <strong>{adminEmail}</strong></span>
            <button className="btn" onClick={() => void signOut()}>Sign out</button>
          </>
        )}
      </div>

      {auth === 'locked' && status !== 'down' && (
        <section className="admin-section" aria-label="Sign in required">
          <h3>Sign in required</h3>
          <p className="privacy-note">
            Sign in with the admin account on the sign-in page to manage API keys and limits — there is no separate admin sign-in here.
          </p>
          {setupNeeded && <p className="privacy-note"><strong>No admin account exists yet.</strong> Run first setup on the server first.</p>}
          <div className="admin-actions">
            <button className="btn primary" onClick={() => { setNotice(null); refresh(); }}>Check again</button>
          </div>
        </section>
      )}
      {auth === 'checking' && status !== 'down' && <p className="privacy-note">Checking admin session…</p>}

      <section className="admin-section">
        <h3>Backend connection</h3>
        {status === 'loading' && <p className="privacy-note">Loading provider data from the chat server…</p>}
        {status === 'down' && downBlock}
        {status === 'ready' && health && (
          <>
            <ul className="privacy-list">
              <li>Chat server: <strong>reachable</strong> ({health.configured ? 'a provider is configured' : 'no provider configured yet — chat will answer that no provider is connected'})</li>
              <li>Active providers: <strong>{health.activeProviders.length > 0 ? health.activeProviders.join(', ') : 'none'}</strong></li>
              <li>Server time (UTC): <strong>{health.timeUtc}</strong> — daily limits reset at UTC midnight.</li>
            </ul>
            <p className="privacy-note">
              The chat server runs on this machine only (loopback).
            </p>
          </>
        )}
        {status === 'ready' && auth !== 'unlocked' && lockedBlock}
        {status === 'ready' && auth === 'unlocked' && (
        <div className="field">
          <span>Admin-assigned chat user email</span>
          <div className="add-phrase-row">
            <input
              type="email" value={emailDraft}
              onChange={(e) => setEmailDraft(e.target.value)}
              placeholder="e.g. ali@example.com" aria-label="Admin-assigned chat user email"
            />
            <button className="btn primary" onClick={saveEmail}>Save email</button>
            <button className="btn" onClick={() => { if (!guard()) return; onChatUserEmailChange(null); setEmailDraft(''); setNotice({ kind: 'info', text: 'Admin-assigned chat email cleared.' }); }}>Clear</button>
          </div>
          <small>
            This app has no accounts. The email you assign here is the identity the
            server counts per-user limits against — voice turns and the client chat
            send exactly this email. {chatUserEmail
              ? <>Currently assigned: <strong>{chatUserEmail}</strong>.</>
              : <>No email is assigned yet, so chat counts under the shared device identity <code>{LOCAL_DEVICE_EMAIL}</code> — per-user limits cannot tell users apart until you assign one.</>}
          </small>
        </div>
        )}
      </section>

      <section className="admin-section">
        <h3>API provider configuration</h3>
        <p className="privacy-note">
          {AI_PROVIDER_DESCRIPTIONS.openai.cost} {AI_PROVIDER_DESCRIPTIONS.gemini.cost} Local is free.
          Providers are rows in the server database — this table lists exactly what the server returns.
        </p>
        {status === 'loading' && <p className="privacy-note">Loading provider data from the chat server…</p>}
        {status === 'down' && downBlock}
        {status === 'ready' && auth !== 'unlocked' && lockedBlock}
        {status === 'ready' && auth === 'unlocked' && (
          <>
            {providers.length === 0 && <p className="privacy-note">The server returned no providers.</p>}
            <h4>API keys — {keyManagement !== null && managedSlotsUsed !== null
              ? `${managedSlotsUsed} of ${managedSlotTotal} managed slots used (${keyManagement.managedProviders} selected providers × ${keyManagement.slotsPerProvider} = 50${keyManagement.newFreeProviders ? `, + ${keyManagement.newFreeProviders} free-expansion providers × ${keyManagement.slotsPerProvider} = ${keyManagement.newFreeSlots ?? 0} of ${(keyManagement.newFreeProviders ?? 0) * (keyManagement.slotsPerProvider ?? 5)}` : ''}) · ${keyManagement.managedSlotsKeyed + (keyManagement.newFreeSlotsKeyed ?? 0)} keys configured`
              : 'managed slot totals not reported by this server version'}</h4>
            {keyManagement !== null && managedCapReached && (
              <p className="privacy-note" role="status"><strong>{managedSlotTotal} managed slots used.</strong> The managed cap is reached — delete a slot to add a new one. No further managed slot can be created.</p>
            )}
            {keyManagement?.overLimit && keyManagement.overLimit.length > 0 && (
              <p className="privacy-note" role="status"><strong>Over the slot limit:</strong> {keyManagement.overLimit.join(', ')} — delete the excess slots to get back to {slotLimit} per provider.</p>
            )}
            {capacity !== null && (
              <>
                <h4>Free capacity vs the 500,000/day goal</h4>
                <p className="privacy-note">
                  Goal: {capacity.goalPerDay.toLocaleString()} credits/day ({capacity.usersTarget.toLocaleString()} users × {capacity.creditsPerUserPerDay} credits/day; 1 credit = 1 logical question/message). Verified free capacity: {capacity.totalVerifiedRequestsPerDay.toLocaleString()} requests/day ({capacity.percentOfGoalVerified}% of goal) · Partially verified (unconfirmed): {capacity.totalPartiallyVerifiedRequestsPerDay.toLocaleString()}/day · Gap: {capacity.gapToGoal.toLocaleString()}/day{capacity.gapIfPartialConfirms !== capacity.gapToGoal ? ` (${capacity.gapIfPartialConfirms.toLocaleString()}/day if the partially-verified figures confirm)` : ''} · Usable now (verified): {capacity.usableVerifiedRequestsPerDay.toLocaleString()}/day — {capacity.keysConfigured} provider(s) keyed{capacity.keylessActiveProviders && capacity.keylessActiveProviders.length > 0 ? ` · Keyless active: ${capacity.keylessActiveProviders.map((id) => ({ pollinations: 'Pollinations (default)', blockrun: 'BlockRun', ovhcloud: 'OVHcloud (fallback-only)', local: 'Local' } as Record<string, string>)[id] ?? id).join(', ')} — chat works with no keys. The keyless lanes publish no daily cap, so they add 0 requests/day to the verified total above; their derived ceiling is shown separately below.` : ' · No keyless lane active — enable Pollinations, BlockRun or OVHcloud for keyless chat, or add a key.'} This is provider-side free allowance, not the app&apos;s own daily limits.
                </p>
                {capacity.keylessDerived && (
                  <p className="privacy-note">
                    Derived keyless ceiling — {capacity.keylessDerived.label}: {capacity.keylessDerived.combinedPerDay.toLocaleString()}/day combined ({capacity.keylessDerived.providers.map((p) => `${p.label} ≈ ${p.derivedPerDay.toLocaleString()}`).join(' + ')}) · Optimistic {capacity.keylessDerived.combinedOptimisticPerDay.toLocaleString()}/day ({capacity.keylessDerived.optimisticBasis}) · Combined with the verified keyed {capacity.totalVerifiedRequestsPerDay.toLocaleString()}/day: {capacity.keylessDerived.combinedWithVerifiedPerDay.toLocaleString()}/day ({capacity.keylessDerived.combinedWithVerifiedPercentOfGoal}% of goal) · Gap after combined: {capacity.keylessDerived.gapAfterCombined.toLocaleString()}/day. The 500,000/day goal is NOT reached keyless — what would close it is keys/accounts, user-pays, on-device inference, or paid capacity (see docs/KEYLESS-CAPACITY.md).
                  </p>
                )}
                <div role="progressbar" aria-valuenow={capacity.percentOfGoalVerified} aria-valuemin={0} aria-valuemax={100} aria-label="Verified free capacity vs the 500,000 per day goal" style={{ height: 10, background: '#e5e7eb', borderRadius: 5, overflow: 'hidden', margin: '8px 0' }}>
                  <div style={{ width: `${Math.min(100, capacity.percentOfGoalVerified)}%`, height: '100%', background: '#16a34a' }} />
                </div>
                <table className="data-table">
                  <thead><tr><th>Provider</th><th>Daily free capacity</th><th>Refresh</th><th>Scope</th><th>RPM</th><th>Verification</th></tr></thead>
                  <tbody>
                    {capacity.providers.map((p) => (
                      <tr key={p.providerId}>
                        <td>{p.label}</td>
                        <td>{p.requestsPerDay !== null
                          ? `${p.requestsPerDay.toLocaleString()} requests/day${p.dailyEquivalentNote ? ` (${p.dailyEquivalentNote})` : ''}`
                          : p.alternateCapacity
                            ? `${p.alternateCapacity.value.toLocaleString()} ${p.alternateCapacity.unit}/${p.alternateCapacity.period}`
                            : p.derivedDailyCeiling
                              ? `≈ ${p.derivedDailyCeiling.value.toLocaleString()}/day (derived ceiling, not a cap)`
                              : 'unknown — no numeric daily cap published'}</td>
                        <td>{p.refresh}</td>
                        <td>{p.scope}</td>
                        <td>{p.rpm === null ? '—' : String(p.rpm)}</td>
                        <td>{p.verification}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <small>Counting rules: only documented daily request caps count toward the verified total.</small>
              </>
            )}
            <table className="data-table">
              {providerTableHead}
              <tbody>
                {providerRows(managedProviders)}
              </tbody>
            </table>

            {unmanagedProvidersList.length > 0 && (
              <>
                <h4>Outside the 50 — legacy / local / custom</h4>
                <p className="privacy-note">
                  These providers keep their existing slots. They are not part of the
                  50 managed key slots. Local needs no key — its slots hold an endpoint URL. The public keyless lanes (Pollinations, the default; BlockRun; OVHcloud, fallback-only) need no key and no account — they live in the managed table above, marked “Keyless — no key required”.
                </p>
                <table className="data-table">
                  {providerTableHead}
                  <tbody>
                    {providerRows(unmanagedProvidersList)}
                  </tbody>
                </table>
              </>
            )}
            <small>“Remaining quota (provider)” is unknown because no provider reports a remaining quota through this server — only the application remaining (global limit minus today&apos;s requests) is known, and it is shown separately in Usage analytics. “Last successful request” is not reported by the server API; the last successful connection test is shown instead. Catalogue last reviewed: {catalogueReviewed ?? 'unknown'}.</small>

            {expanded && details[expanded] && (() => {
              const detail = details[expanded];
              const slots: CredentialSlot[] = detail.slots;
              const draft = slotDrafts[expanded] ?? emptySlotDraft();
              const providerModels = modelsFor(expanded);
              const providerIsManaged = !unmanagedIds.has(expanded);
              const atProviderCap = slots.length >= slotLimit;
              const capBlocked = atProviderCap || (providerIsManaged && managedCapReached);
              const showEndpointField = expanded === 'local' || expanded === 'custom';
              const updateDraft = (patch: Partial<SlotDraft>) => setSlotDrafts((d) => ({ ...d, [expanded]: { ...draft, ...patch } }));
              return (
                <div className="field" key={detail.id}>
                  <h4>Credential slots — {detail.label} ({slots.length} of {slotLimit} used)</h4>
                  <p className="privacy-note">All slots start empty — the Admin enters keys later. A slot&apos;s remaining quota is “unknown” unless the provider reports it.</p>
                  {expanded === 'local' && <p className="privacy-note"><strong>Local (Ollama) — no key, no account, no source URL.</strong> This provider talks to Ollama running on this PC (http://127.0.0.1:11434).</p>}
                  {slots.length === 0 && <p className="privacy-note"><strong>Not Configured</strong> — this provider has no credential slots. Add one below to configure it.</p>}
                  {slots.map((slot) => {
                    const result = testResults[slot.id];
                    const edit = editDrafts[slot.id];
                    const hasKey = slotHasKey(slot);
                    const missingSource = hasKey && !slot.sourceUrl;
                    return (
                      <div className="profile-row" key={slot.id}>
                        <strong>{slot.label}</strong>{' '}
                        <span>Key: <code>{slot.maskedKey}</code></span>{' '}
                        <span>Model: {slot.model ?? '—'}</span>{' '}
                        <span>Scope: {QUOTA_SCOPE_LABELS[slot.quotaScope] ?? slot.quotaScope}{slot.quotaScope === 'project' && slot.projectId ? ` (${slot.projectId})` : ''}{slot.quotaScope === 'organization' && slot.organizationId ? ` (${slot.organizationId})` : ''}</span>{' '}
                        <span>Status: {slot.status}</span>{' '}
                        <span>Last test: {fmtDate(slot.lastTestAt)}</span>{' '}
                        <span>Remaining quota: {slot.quotaKnown ? String(slot.quotaRemaining ?? 'unknown') : 'unknown'}</span>{' '}
                        <span>Usage: not reported per slot by the server API</span>{' '}
                        <span>Key source: {slot.sourceUrl
                          ? <a href={slot.sourceUrl} target="_blank" rel="noopener noreferrer" title={slot.sourceUrl}>{slot.sourceUrl.length > 48 ? `${slot.sourceUrl.slice(0, 48)}…` : slot.sourceUrl}</a>
                          : '—'}</span>
                        {(slot.sourceUrlMissing || missingSource) && (
                          <span role="status"><strong>Source URL missing — add it.</strong> </span>
                        )}
                        <div className="phrase-actions">
                          <button className="btn small-btn"
                            disabled={!!busy[`test-${slot.id}`]}
                            onClick={() => void runAction(`test-${slot.id}`, async () => {
                              const r = await api.testSlot(detail.id, slot.id);
                              setTestResults((t) => ({ ...t, [slot.id]: r }));
                              setNotice(r.ok
                                ? { kind: 'ok', text: `Test connection for “${slot.label}” succeeded (${r.latencyMs} ms).` }
                                : { kind: 'error', text: `Test connection for “${slot.label}” failed: ${r.message ?? r.errorCode ?? 'provider rejected the credential'}.` });
                              refresh();
                            })}>
                            {busy[`test-${slot.id}`] ? 'Testing…' : 'Test Connection'}
                          </button>
                          <button className="btn small-btn"
                            onClick={() => {
                              if (edit?.editing) {
                                setEditDrafts((d) => ({ ...d, [slot.id]: { ...edit, editing: false } }));
                              } else {
                                setEditDrafts((d) => ({
                                  ...d,
                                  [slot.id]: {
                                    editing: true, label: slot.label, key: '',
                                    sourceUrl: slot.sourceUrl ?? '', endpoint: slot.endpoint ?? '',
                                    projectId: slot.projectId ?? '', organizationId: slot.organizationId ?? '',
                                    model: slot.model ?? '', quotaScope: slot.quotaScope, enabled: slot.enabled,
                                  },
                                }));
                              }
                            }}>
                            {edit?.editing ? 'Close edit' : 'Edit'}
                          </button>
                          <button className="btn small-btn"
                            disabled={!!busy[`slot-toggle-${slot.id}`]}
                            onClick={() => void runAction(`slot-toggle-${slot.id}`, async () => { await api.updateSlot(detail.id, slot.id, { enabled: !slot.enabled }); setNotice({ kind: 'ok', text: `Slot “${slot.label}” ${!slot.enabled ? 'enabled' : 'disabled'}.` }); refresh(); })}>
                            {slot.enabled ? 'Disable' : 'Enable'}
                          </button>
                          <button className="btn small-btn"
                            disabled={!!busy[`slot-del-${slot.id}`]}
                            onClick={() => setConfirmDelete(slot.id)}>
                            Remove Key
                          </button>
                        </div>
                        {result && (
                          <small role="status">
                            Last test: {result.ok ? `OK (${result.httpStatus}, ${result.latencyMs} ms, ${fmtDate(result.testedAt)})` : `Failed — ${result.message ?? result.errorCode ?? 'provider rejected the credential'} (${result.httpStatus ?? 'no HTTP status'}, ${result.latencyMs} ms)`}
                          </small>
                        )}
                        {confirmDelete === slot.id && (
                          <div role="alertdialog" aria-label={`Confirm removal of ${slot.label}`}>
                            <p><strong>Remove the key in “{slot.label}”?</strong> The key is wiped on the server and cannot be recovered.</p>
                            <div className="phrase-actions">
                              <button className="btn small-btn" disabled={!!busy[`slot-del-${slot.id}`]}
                                onClick={() => void runAction(`slot-del-${slot.id}`, async () => {
                                  await api.deleteSlot(detail.id, slot.id);
                                  setConfirmDelete(null);
                                  setNotice({ kind: 'ok', text: `Slot “${slot.label}” deleted — its key was wiped, not soft-deleted.` });
                                  refresh();
                                })}>
                                {busy[`slot-del-${slot.id}`] ? 'Removing…' : 'Remove key'}
                              </button>
                              <button className="btn small-btn" onClick={() => setConfirmDelete(null)}>Cancel</button>
                            </div>
                          </div>
                        )}
                        {edit?.editing && (
                          <div className="field">
                            <span>Edit slot — {slot.label}</span>
                            <div className="add-phrase-row">
                              <input type="text" value={edit.label} placeholder="Account label" aria-label="Edit slot label"
                                onChange={(e) => setEditDrafts((d) => ({ ...d, [slot.id]: { ...edit, label: e.target.value } }))} />
                              <select value={edit.model} aria-label="Edit slot model"
                                onChange={(e) => setEditDrafts((d) => ({ ...d, [slot.id]: { ...edit, model: e.target.value } }))}>
                                <option value="">No model (provider default)</option>
                                {providerModels.map((m) => (<option key={m.id} value={m.id}>{m.label}</option>))}
                              </select>
                              <select value={edit.quotaScope} aria-label="Edit quota scope"
                                onChange={(e) => setEditDrafts((d) => ({ ...d, [slot.id]: { ...edit, quotaScope: e.target.value } }))}>
                                {QUOTA_SCOPES.map((s) => (<option key={s} value={s}>{QUOTA_SCOPE_LABELS[s]}</option>))}
                              </select>
                            </div>
                            <div className="add-phrase-row">
                              <input type="text" value={edit.projectId} placeholder="Project ID (optional)" aria-label="Edit project ID"
                                onChange={(e) => setEditDrafts((d) => ({ ...d, [slot.id]: { ...edit, projectId: e.target.value } }))} />
                              <input type="text" value={edit.organizationId} placeholder="Organization ID (optional)" aria-label="Edit organization ID"
                                onChange={(e) => setEditDrafts((d) => ({ ...d, [slot.id]: { ...edit, organizationId: e.target.value } }))} />
                              {showEndpointField && (
                                <input type="url" value={edit.endpoint} placeholder="API endpoint URL, e.g. https://example.invalid/v1" aria-label="Edit API endpoint URL"
                                  onChange={(e) => setEditDrafts((d) => ({ ...d, [slot.id]: { ...edit, endpoint: e.target.value } }))} />
                              )}
                            </div>
                            <div className="add-phrase-row">
                              <input type="url" value={edit.sourceUrl} placeholder="Key source URL, e.g. https://console.example.com/keys" aria-label="Edit key source URL" autoComplete="off"
                                onChange={(e) => setEditDrafts((d) => ({ ...d, [slot.id]: { ...edit, sourceUrl: e.target.value } }))} />
                            </div>
                            <small>Key source (where this key was created) — provenance only. Required on any slot that holds a key.</small>
                            {sourceUrlErrors[`edit-${slot.id}`] && <p className="notice notice-error" role="status">{sourceUrlErrors[`edit-${slot.id}`]}</p>}
                            <div className="phrase-actions">
                              <button className="btn primary small-btn" disabled={!!busy[`slot-save-${slot.id}`]}
                                onClick={() => void runAction(`slot-save-${slot.id}`, async () => {
                                  if (!edit.label.trim()) { setNotice({ kind: 'error', text: 'Give the slot an account label first.' }); return; }
                                  const sourceUrl = edit.sourceUrl.trim();
                                  if (sourceUrl !== '') {
                                    const err = validateSourceUrlClient(sourceUrl);
                                    if (err) { setSourceUrlErrors((m) => ({ ...m, [`edit-${slot.id}`]: err })); setNotice({ kind: 'error', text: err }); return; }
                                  }
                                  setSourceUrlErrors((m) => ({ ...m, [`edit-${slot.id}`]: '' }));
                                  await api.updateSlot(detail.id, slot.id, {
                                    label: edit.label.trim(),
                                    model: edit.model || null,
                                    quotaScope: edit.quotaScope,
                                    ...(showEndpointField ? { endpoint: edit.endpoint.trim() || null } : {}),
                                    projectId: edit.projectId.trim() || null,
                                    organizationId: edit.organizationId.trim() || null,
                                    ...(sourceUrl !== '' ? { sourceUrl } : {}),
                                  });
                                  setEditDrafts((d) => ({ ...d, [slot.id]: { ...edit, editing: false } }));
                                  setNotice({ kind: 'ok', text: `Slot “${edit.label.trim()}” saved.` });
                                  refresh();
                                })}>
                                {busy[`slot-save-${slot.id}`] ? 'Saving…' : 'Save API Key'}
                              </button>
                            </div>
                            <div className="add-phrase-row">
                              <input type="password" value={replaceKeys[slot.id] ?? ''} placeholder="New API key (replaces the old one)" autoComplete="off" aria-label="Replacement API key"
                                onChange={(e) => setReplaceKeys((r) => ({ ...r, [slot.id]: e.target.value }))} />
                              <button className="btn small-btn" disabled={!!busy[`slot-replace-${slot.id}`]}
                                onClick={() => void runAction(`slot-replace-${slot.id}`, async () => {
                                  const newKey = replaceKeys[slot.id] ?? '';
                                  if (newKey.length < 8 && expanded !== 'local' && expanded !== 'pollinations') { setNotice({ kind: 'error', text: 'The replacement API key must be at least 8 characters.' }); return; }
                                  const effectiveSource = edit.sourceUrl.trim() || slot.sourceUrl || '';
                                  if (newKey !== '') {
                                    const err = validateSourceUrlClient(effectiveSource);
                                    if (err) { setSourceUrlErrors((m) => ({ ...m, [`edit-${slot.id}`]: err })); setNotice({ kind: 'error', text: err }); return; }
                                  }
                                  await api.updateSlot(detail.id, slot.id, { key: newKey, sourceUrl: effectiveSource || undefined });
                                  // The replacement key leaves state immediately — never rendered back.
                                  setReplaceKeys((r) => ({ ...r, [slot.id]: '' }));
                                  setNotice({ kind: 'ok', text: `Key replaced for “${slot.label}” — the old key was wiped on the server.` });
                                  refresh();
                                })}>
                                {busy[`slot-replace-${slot.id}`] ? 'Replacing…' : 'Replace Key'}
                              </button>
                            </div>
                            <small>Replace Key wipes the old key on the server and saves the new one.</small>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {capBlocked ? (
                    <p className="privacy-note" role="status">
                      {atProviderCap
                        ? `Slot limit reached for this provider (${slotLimit} slots maximum). Delete a slot to add a new one.`
                        : `${managedSlotTotal} managed slots used — the managed cap is reached. Delete a slot to add a new one.`}
                    </p>
                  ) : (
                    <div className="field">
                      <span>Add API Key ({slots.length + 1} of {slotLimit})</span>
                      <div className="add-phrase-row">
                        <input type="text" value={draft.label} placeholder="Account label, e.g. Ali — main key" aria-label="Slot label"
                          onChange={(e) => updateDraft({ label: e.target.value })} />
                        <input type="password" value={draft.key} placeholder="API key (sent once, never shown again)" autoComplete="off" aria-label="API key"
                          onChange={(e) => updateDraft({ key: e.target.value })} />
                        <select value={draft.model} aria-label="Slot model"
                          onChange={(e) => updateDraft({ model: e.target.value })}>
                          <option value="">No model (provider default)</option>
                          {providerModels.map((m) => (<option key={m.id} value={m.id}>{m.label}</option>))}
                        </select>
                        <select value={draft.quotaScope} aria-label="Quota scope"
                          onChange={(e) => updateDraft({ quotaScope: e.target.value })}>
                          {QUOTA_SCOPES.map((s) => (<option key={s} value={s}>{QUOTA_SCOPE_LABELS[s]}</option>))}
                        </select>
                      </div>
                      <div className="add-phrase-row">
                        <input type="url" value={draft.sourceUrl} placeholder="Key source URL, e.g. https://console.example.com/keys" autoComplete="off" aria-label="Key source URL"
                          onChange={(e) => updateDraft({ sourceUrl: e.target.value })} />
                        {showEndpointField && (
                          <input type="url" value={draft.endpoint} placeholder="API endpoint URL, e.g. https://example.invalid/v1" aria-label="API endpoint URL"
                            onChange={(e) => updateDraft({ endpoint: e.target.value })} />
                        )}
                        <input type="text" value={draft.projectId} placeholder="Project ID (optional)" aria-label="Project ID"
                          onChange={(e) => updateDraft({ projectId: e.target.value })} />
                        <input type="text" value={draft.organizationId} placeholder="Organization ID (optional)" aria-label="Organization ID"
                          onChange={(e) => updateDraft({ organizationId: e.target.value })} />
                        <button className="btn primary" disabled={!!busy[`slot-add-${expanded}`]}
                          onClick={() => void runAction(`slot-add-${expanded}`, async () => {
                            if (!draft.label.trim()) { setNotice({ kind: 'error', text: 'Give the slot an account label first.' }); return; }
                            if (draft.key.length < 8 && expanded !== 'local' && expanded !== 'pollinations') { setNotice({ kind: 'error', text: 'The API key must be at least 8 characters.' }); return; }
                            // Source URL is required whenever a key is set
                            // (keyless local / Pollinations slots with no key are the exceptions).
                            const needsSource = draft.key !== '';
                            const sourceUrl = draft.sourceUrl.trim();
                            if (needsSource) {
                              const err = validateSourceUrlClient(sourceUrl);
                              if (err) { setSourceUrlErrors((m) => ({ ...m, [expanded]: err })); setNotice({ kind: 'error', text: err }); return; }
                            } else if (sourceUrl !== '') {
                              const err = validateSourceUrlClient(sourceUrl);
                              if (err) { setSourceUrlErrors((m) => ({ ...m, [expanded]: err })); setNotice({ kind: 'error', text: err }); return; }
                            }
                            setSourceUrlErrors((m) => ({ ...m, [expanded]: '' }));
                            await api.createSlot(expanded, {
                              label: draft.label.trim(), key: draft.key,
                              model: draft.model || null,
                              ...(showEndpointField && draft.endpoint.trim() !== '' ? { endpoint: draft.endpoint.trim() } : {}),
                              sourceUrl: sourceUrl === '' ? null : sourceUrl,
                              projectId: draft.projectId.trim() || null,
                              organizationId: draft.organizationId.trim() || null,
                              quotaScope: draft.quotaScope, enabled: draft.enabled,
                            });
                            // The key leaves state immediately after submit — it is never rendered back.
                            setSlotDrafts((d) => ({ ...d, [expanded]: emptySlotDraft() }));
                            setNotice({ kind: 'ok', text: `Credential slot added for ${detail.label}. The key is stored encrypted on the server and is shown masked from now on.` });
                            refresh();
                          })}>
                          {busy[`slot-add-${expanded}`] ? 'Adding…' : 'Add API Key'}
                        </button>
                      </div>
                      <small>Key source (where this key was created) — the provider page where this key was created, for your records. Required whenever a key is set.</small>
                      {showEndpointField && <small>API endpoint URL — the API URL this slot calls. Only local / custom slots use it.</small>}
                      {sourceUrlErrors[expanded] && <p className="notice notice-error" role="status">{sourceUrlErrors[expanded]}</p>}
                    </div>
                  )}
                  <h4>Models — {detail.label}</h4>
                  {providerModels.length === 0 && <p className="privacy-note">No models catalogued for this provider.</p>}
                  <table className="data-table">
                    <thead><tr><th>Model</th><th>Free / paid</th><th>Availability</th><th>Rate limit</th><th>Health</th><th>Enabled</th></tr></thead>
                    <tbody>
                      {providerModels.map((m) => (
                        <tr key={m.id}>
                          <td><strong>{m.label}</strong><br /><small><code>{m.id}</code> · context {fmtInt(m.contextLimit)} tokens</small></td>
                          <td>{m.free ? 'free tier' : ''}{m.free && m.paid ? ' + ' : ''}{m.paid ? 'paid' : ''}{!m.free && !m.paid ? '—' : ''}</td>
                          <td>{m.availability}</td>
                          <td>{m.rateLimit ?? 'unknown'}</td>
                          <td>{m.health}</td>
                          <td>
                            <button className={`switch ${m.enabled ? 'on' : ''}`} role="switch" aria-checked={m.enabled} aria-label={`Enable model ${m.label}`}
                              disabled={!!busy[`model-${m.id}`]}
                              onClick={() => void runAction(`model-${m.id}`, async () => { await api.updateModel(m.id, { enabled: !m.enabled }); refresh(); })}>
                              <span className="knob" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })()}
          </>
        )}
      </section>

      <section className="admin-section">
        <h3>Usage limits</h3>
        <p className="privacy-note">
          These are <strong>our application limits</strong> — the maximum the app
          itself will serve per day. They are <strong>not</strong> the providers&apos;
          limits: a provider can still reject a request under its own rate limit
          or quota even when the application limit has room left, and raising an
          application limit never raises a provider&apos;s limit.
        </p>
        {status === 'loading' && <p className="privacy-note">Loading provider data from the chat server…</p>}
        {status === 'down' && downBlock}
        {status === 'ready' && auth !== 'unlocked' && lockedBlock}
        {status === 'ready' && auth === 'unlocked' && globalLimits && (
          <>
            <div className="field">
              <span>Global daily limit (application limit — requests per day, all users)</span>
              <div className="preset-buttons" role="group" aria-label="Global daily limit">
                {GLOBAL_LIMIT_PRESETS.map((v) => (
                  <button key={v} className={`btn preset-btn ${globalPreset === v ? 'active' : ''}`}
                    aria-pressed={globalPreset === v}
                    onClick={() => { setGlobalPreset(v); setGlobalDraft((d) => ({ ...d, maxRequestsPerDay: v, custom: String(v) })); }}>
                    {v.toLocaleString()}
                  </button>
                ))}
                <button className={`btn preset-btn ${globalPreset === 'custom' ? 'active' : ''}`} aria-pressed={globalPreset === 'custom'}
                  onClick={() => setGlobalPreset('custom')}>Custom</button>
              </div>
              {globalPreset === 'custom' && (
                <input type="number" min={0} value={globalDraft.custom} aria-label="Custom global daily limit"
                  onChange={(e) => setGlobalDraft((d) => ({ ...d, custom: e.target.value, maxRequestsPerDay: parseInt(e.target.value, 10) || 0 }))} />
              )}
              <small>Current: <strong>{globalLimits.maxRequestsPerDay.toLocaleString()} requests/day</strong> (today: {usage ? fmtInt(usage.global.requests) : '—'} used, {usage ? fmtInt(usage.global.remaining) : '—'} remaining).</small>
            </div>
            <div className="field">
              <span>Per-user defaults</span>
              <label className="field">Default daily limit for free users (messages per day)
                <input type="number" min={0} value={globalDraft.maxRequestsPerUserPerDay} aria-label="Default daily limit for free users"
                  onChange={(e) => setGlobalDraft((d) => ({ ...d, maxRequestsPerUserPerDay: e.target.value }))} />
              </label>
              <label className="field">Default daily limit for paid users (messages per day)
                <input type="number" min={0} value={globalDraft.paidDefaultDailyLimit} aria-label="Default daily limit for paid users"
                  onChange={(e) => setGlobalDraft((d) => ({ ...d, paidDefaultDailyLimit: e.target.value }))} />
              </label>
              <label className="field">Per-user rate guard (requests per minute)
                <input type="number" min={1} value={globalDraft.maxRequestsPerMinutePerUser} aria-label="Per-user rate guard"
                  onChange={(e) => setGlobalDraft((d) => ({ ...d, maxRequestsPerMinutePerUser: e.target.value }))} />
              </label>
              <small>Current: free default {globalLimits.maxRequestsPerUserPerDay}/day, paid default {globalLimits.paidDefaultDailyLimit}/day, {globalLimits.maxRequestsPerMinutePerUser}/minute per user. An individual override (below) beats these defaults.</small>
            </div>
            <div className="admin-actions">
              <button className="btn primary" disabled={!!busy['global-limits']}
                onClick={() => void runAction('global-limits', async () => {
                  const patch = {
                    maxRequestsPerDay: globalDraft.maxRequestsPerDay,
                    maxRequestsPerUserPerDay: parseInt(globalDraft.maxRequestsPerUserPerDay, 10),
                    paidDefaultDailyLimit: parseInt(globalDraft.paidDefaultDailyLimit, 10),
                    maxRequestsPerMinutePerUser: parseInt(globalDraft.maxRequestsPerMinutePerUser, 10),
                  };
                  if (Object.values(patch).some((v) => !Number.isInteger(v) || v < 0)) { setNotice({ kind: 'error', text: 'Limits must be whole numbers (0 or more).' }); return; }
                  await api.updateGlobalLimits(patch);
                  setNotice({ kind: 'ok', text: `Global application limit saved: ${patch.maxRequestsPerDay.toLocaleString()} requests/day (free default ${patch.maxRequestsPerUserPerDay}/day, paid default ${patch.paidDefaultDailyLimit}/day).` });
                  refresh();
                })}>
                {busy['global-limits'] ? 'Saving…' : 'Save global limits'}
              </button>
            </div>

            <h4>Per-user limits</h4>
            <p className="privacy-note">An individual override beats the plan default.</p>
            {userLimits.length === 0 && <p className="privacy-note">No per-user limit rows yet — add a user below, or send a chat message with an assigned email and a row will be created by the Admin.</p>}
            <table className="data-table">
              <thead><tr><th>User email</th><th>Plan</th><th>Effective daily limit (from)</th><th>Override (messages/day)</th><th>Used today</th><th>Remaining today</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {userLimits.map((u) => {
                  const disabled = u.effectiveDailyLimit === 0;
                  const draft = overrideDrafts[u.email] ?? (u.overrideDailyLimit === null ? '' : String(u.overrideDailyLimit));
                  return (
                    <tr key={u.email}>
                      <td><strong>{u.email}</strong></td>
                      <td>
                        <select value={u.plan} aria-label={`Plan for ${u.email}`}
                          onChange={(e) => void runAction(`user-plan-${u.email}`, async () => { await api.updateUserLimit(u.email, { plan: e.target.value as 'free' | 'paid' }); refresh(); })}>
                          <option value="free">free</option>
                          <option value="paid">paid</option>
                        </select>
                      </td>
                      <td>{u.effectiveDailyLimit} <small>({u.effectiveFrom})</small></td>
                      <td>
                        <select value={draft === '' ? '' : (PER_USER_LIMIT_PRESETS as readonly number[]).includes(parseInt(draft, 10)) && String(parseInt(draft, 10)) === draft ? draft : 'custom'} aria-label={`Override preset for ${u.email}`}
                          onChange={(e) => {
                            if (e.target.value === 'custom') { setOverrideDrafts((d) => ({ ...d, [u.email]: draft === '' ? '25' : draft })); return; }
                            if (e.target.value === '') { setOverrideDrafts((d) => ({ ...d, [u.email]: '' })); return; }
                            setOverrideDrafts((d) => ({ ...d, [u.email]: e.target.value }));
                          }}>
                          <option value="">Plan default</option>
                          {PER_USER_LIMIT_PRESETS.map((v) => (<option key={v} value={String(v)}>{v}</option>))}
                          <option value="custom">Custom</option>
                        </select>
                        {((draft !== '' && !(PER_USER_LIMIT_PRESETS as readonly number[]).includes(parseInt(draft, 10))) || draft === '25') && (
                          <input type="number" min={0} value={draft} aria-label={`Custom override for ${u.email}`} style={{ width: '5rem' }}
                            onChange={(e) => setOverrideDrafts((d) => ({ ...d, [u.email]: e.target.value }))} />
                        )}
                        <button className="btn small-btn" disabled={!!busy[`user-override-${u.email}`]}
                          onClick={() => void runAction(`user-override-${u.email}`, async () => {
                            const value = draft === '' ? null : parseInt(draft, 10);
                            if (value !== null && (!Number.isInteger(value) || value < 0)) { setNotice({ kind: 'error', text: 'The override must be a whole number of messages per day, or empty for the plan default.' }); return; }
                            await api.updateUserLimit(u.email, { overrideDailyLimit: value });
                            setNotice({ kind: 'ok', text: value === null ? `Override cleared for ${u.email} — the plan default now applies.` : `Daily limit for ${u.email} set to ${value} messages/day (override beats the plan default).` });
                            refresh();
                          })}>
                          Save
                        </button>
                      </td>
                      <td>{u.usedToday}</td>
                      <td>{u.remainingToday}</td>
                      <td>{disabled ? 'Disabled' : 'Enabled'}</td>
                      <td>
                        <button className="btn small-btn"
                          onClick={() => void runAction(`user-toggle-${u.email}`, async () => {
                            await api.updateUserLimit(u.email, { overrideDailyLimit: disabled ? null : 0 });
                            setNotice({ kind: 'ok', text: disabled ? `${u.email} re-enabled (override cleared — plan default applies).` : `${u.email} disabled (daily limit set to 0).` });
                            refresh();
                          })}>
                          {disabled ? 'Enable user' : 'Disable user'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="field">
              <span>Add a user limit</span>
              <div className="add-phrase-row">
                <input type="email" value={newUser.email} placeholder="user@example.com" aria-label="New user email"
                  onChange={(e) => setNewUser((n) => ({ ...n, email: e.target.value }))} />
                <select value={newUser.plan} aria-label="New user plan"
                  onChange={(e) => setNewUser((n) => ({ ...n, plan: e.target.value as 'free' | 'paid' }))}>
                  <option value="free">free</option>
                  <option value="paid">paid</option>
                </select>
                <input type="number" min={0} value={newUser.override} placeholder="Override (optional)" aria-label="New user override"
                  onChange={(e) => setNewUser((n) => ({ ...n, override: e.target.value }))} />
                <button className="btn primary" disabled={!!busy['user-add']}
                  onClick={() => void runAction('user-add', async () => {
                    if (!isValidChatEmail(newUser.email)) { setNotice({ kind: 'error', text: 'Enter a valid email address for the new user.' }); return; }
                    const override = newUser.override === '' ? null : parseInt(newUser.override, 10);
                    if (override !== null && (!Number.isInteger(override) || override < 0)) { setNotice({ kind: 'error', text: 'The override must be a whole number of messages per day.' }); return; }
                    await api.updateUserLimit(newUser.email, { plan: newUser.plan, overrideDailyLimit: override });
                    setNewUser({ email: '', plan: 'free', override: '' });
                    setNotice({ kind: 'ok', text: `Per-user limit saved for ${newUser.email.toLowerCase()}.` });
                    refresh();
                  })}>
                  {busy['user-add'] ? 'Saving…' : 'Add user'}
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      <section className="admin-section">
        <h3>Usage analytics</h3>
        <p className="privacy-note">
          Counts only — never message text, never transcripts. Application limits
          and provider limits are shown as <strong>separate</strong> things below:
          the application limit is what this app enforces; a provider&apos;s own
          rate limit / quota is what the provider enforces, and this server
          does not receive a remaining-quota number from any provider.
        </p>
        {status === 'loading' && <p className="privacy-note">Loading provider data from the chat server…</p>}
        {status === 'down' && downBlock}
        {status === 'ready' && auth !== 'unlocked' && lockedBlock}
        {status === 'ready' && auth === 'unlocked' && usage && (
          <>
            <ul className="privacy-list">
              <li>Total logical user requests (today, {usage.day}): <strong>{usage.global.requests}</strong></li>
              <li>Total provider attempts (today): <strong>{usage.global.attempts}</strong></li>
              <li>Successful responses (today): <strong>not split out by the server API</strong></li>
              <li>Failed requests — provider attempts that errored (today): <strong>{usage.byProvider.reduce((n, p) => n + p.errors, 0)}</strong></li>
              <li>Policy-blocked requests (today): <strong>{usage.global.policyBlocked}</strong> · Daily-limit rejections (today): <strong>{usage.global.quotaExceeded}</strong></li>
              <li>Daily usage (today): <strong>{usage.global.requests} requests</strong> · Last 7 days: <strong>{usage7} requests</strong> · Last 30 days (monthly usage): <strong>{usage30} requests</strong></li>
              <li>Average response time (today, across providers with a measured latency): <strong>{(() => { const measured = usage.byProvider.filter((p) => p.avgLatencyMs !== null && p.attempts > 0); if (measured.length === 0) return 'unknown — no provider attempt reported a latency yet'; const total = measured.reduce((n, p) => n + (p.avgLatencyMs ?? 0) * p.attempts, 0); const attempts = measured.reduce((n, p) => n + p.attempts, 0); return `${Math.round(total / attempts)} ms`; })()}</strong></li>
              <li>Tokens (today): <strong>{fmtInt(usage.global.inputTokens)} in / {fmtInt(usage.global.outputTokens)} out</strong></li>
            </ul>
            <h4>Application limits (ours)</h4>
            <ul className="privacy-list">
              <li>Global daily application limit: <strong>{globalLimits ? globalLimits.maxRequestsPerDay.toLocaleString() : '—'} requests/day</strong> — used today {usage.global.requests}, remaining {usage.global.remaining}.</li>
              <li>Per-user application limits: free default {globalLimits?.maxRequestsPerUserPerDay ?? '—'}/day, paid default {globalLimits?.paidDefaultDailyLimit ?? '—'}/day; individual overrides in the Usage limits section above.</li>
            </ul>
            <h4>Provider limits (theirs — separate from ours)</h4>
            <ul className="privacy-list">
              <li>Actual quota remaining per provider: <strong>{(() => { const known = usage.byProvider.filter((p) => p.quotaKnown); if (known.length === 0) return 'unknown'; return known.map((p) => `${p.providerId}: ${p.quotaRemaining ?? 'unknown'}`).join('; '); })()}</strong>{usage.byProvider.some((p) => p.quotaKnown) ? ' — reported by the provider through the server (see Provider health below for reset times).' : ' — no provider reports a remaining quota through this server. Do not treat the application remaining above as a provider quota.'}</li>
              {models.map((m) => (
                <li key={m.id}>{m.label} ({m.providerId}): rate limit {m.rateLimit ?? 'unknown'}{m.paid ? ' — paid model' : m.free ? ' — free tier' : ''}</li>
              ))}
            </ul>
            <h4>Requests per provider (today)</h4>
            <table className="data-table">
              <thead><tr><th>Provider</th><th>Requests</th><th>Attempts</th><th>Errors</th><th>Error rate (24 h)</th><th>Avg response time</th><th>Tokens in / out</th></tr></thead>
              <tbody>
                {usage.byProvider.length === 0 && <tr><td colSpan={7}>No provider requests today.</td></tr>}
                {usage.byProvider.map((p) => {
                  const diag = diagForProvider(p.providerId);
                  return (
                    <tr key={p.providerId}>
                      <td><strong>{p.providerId}</strong></td>
                      <td>{p.requests}</td>
                      <td>{p.attempts}</td>
                      <td>{p.errors}</td>
                      <td>{diag ? `${(diag.errorRate24h * 100).toFixed(1)}%` : 'unknown'}</td>
                      <td>{p.avgLatencyMs === null ? 'unknown' : `${p.avgLatencyMs} ms`}</td>
                      <td>{fmtInt(p.inputTokens)} / {fmtInt(p.outputTokens)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <h4>Provider health (routing state — read-only)</h4>
            <p className="privacy-note">
              Live routing state from the usage and diagnostics responses — the same
              persisted health the server router reads (Stream 5). Error rate is the
              24-hour rate; latency is the EMA (alpha 0.2), the routing tiebreak.
              A provider in cooldown or with quota 0 is skipped by the router until
              the cooldown / reset passes; an unhealthy provider is deprioritised,
              never skipped outright. Unknown means the server has no data yet —
              never a zero.
            </p>
            <table className="data-table">
              <thead><tr><th>Provider</th><th>Error rate (24 h)</th><th>Latency EMA</th><th>Successes</th><th>Failures</th><th>429s</th><th>Timeouts</th><th>Cooldown</th><th>Quota remaining</th><th>Health</th><th>Last error</th><th>Last success</th></tr></thead>
              <tbody>
                {usage.byProvider.length === 0 && <tr><td colSpan={12}>No provider health yet — no provider has been attempted today.</td></tr>}
                {usage.byProvider.map((p) => {
                  const diag = diagForProvider(p.providerId);
                  const errorRate = p.errorRate24h ?? diag?.errorRate24h ?? null;
                  const ema = p.latencyEmaMs ?? diag?.latencyEmaMs ?? null;
                  const cooldownUntil = p.cooldownUntil ?? diag?.cooldownUntil ?? null;
                  const inCooldown = cooldownUntil !== null && cooldownUntil !== undefined && cooldownUntil > Date.now();
                  const quotaKnown = p.quotaKnown ?? diag?.quotaKnown ?? false;
                  const quotaRemaining = p.quotaRemaining ?? diag?.quotaRemaining ?? null;
                  const unhealthy = p.unhealthy ?? diag?.unhealthy ?? false;
                  return (
                    <tr key={p.providerId}>
                      <td><strong>{p.providerId}</strong></td>
                      <td>{errorRate === null || errorRate === undefined ? 'unknown' : `${(errorRate * 100).toFixed(1)}%`}</td>
                      <td>{ema === null || ema === undefined ? 'unknown' : `${ema} ms`}</td>
                      <td>{p.successes ?? diag?.successes ?? 0}</td>
                      <td>{p.failures ?? diag?.failures ?? 0}</td>
                      <td>{p.rateLimited ?? diag?.rateLimited ?? 0}</td>
                      <td>{p.timeouts ?? diag?.timeouts ?? 0}</td>
                      <td>{inCooldown ? `cooling down until ${fmtDate(cooldownUntil)}` : 'none'}</td>
                      <td>{quotaKnown ? String(quotaRemaining ?? 'unknown') : 'unknown'}</td>
                      <td>{unhealthy ? 'unhealthy (deprioritised)' : 'healthy'}</td>
                      <td>{p.lastError ?? diag?.lastError ?? diag?.lastErrorCode ?? 'none reported'}</td>
                      <td>{fmtDate(p.lastSuccessAt ?? diag?.lastSuccessAt ?? null)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <h4>Requests per model</h4>
            <p className="privacy-note">Per-model request counts are <strong>unknown</strong> and are not shown as numbers. Enabled models: {models.filter((m) => m.enabled).map((m) => m.label).join(', ') || 'none'}.</p>
            <h4>Per-user usage (today)</h4>
            <table className="data-table">
              <thead><tr><th>User email</th><th>Requests</th><th>Tokens in / out</th><th>Policy blocked</th></tr></thead>
              <tbody>
                {usage.byUser.length === 0 && <tr><td colSpan={4}>No user requests today.</td></tr>}
                {usage.byUser.map((u) => (
                  <tr key={u.email}>
                    <td><strong>{u.email}</strong></td>
                    <td>{u.requests}</td>
                    <td>{fmtInt(u.inputTokens)} / {fmtInt(u.outputTokens)}</td>
                    <td>{u.policyBlocked}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {diagnostics && diagnostics.today.answerLayers && Object.keys(diagnostics.today.answerLayers).length > 0 && (
              <>
                <h4>Answers by layer (today — read-only)</h4>
                <p className="privacy-note">
                  Which layer actually answered each chat today (local-first pipeline, Stream 3).
                  Local voice commands never reach the server, so they are not counted here.
                  Counts come from the server audit log; answers from before this round are
                  derived from the provider that answered.
                </p>
                <ul className="privacy-list">
                  {(Object.entries(diagnostics.today.answerLayers) as [AnswerLayer, number][]).map(([layer, n]) => (
                    <li key={layer}>{ANSWER_LAYER_LABELS[layer]}: <strong>{n}</strong></li>
                  ))}
                </ul>
              </>
            )}
            {diagnostics && diagnostics.lastErrors.length > 0 && (
              <>
                <h4>Recent provider errors (categories only — no message content)</h4>
                <ul className="privacy-list">
                  {diagnostics.lastErrors.slice(0, 5).map((e, i) => (
                    <li key={`${e.at}-${i}`}>{new Date(e.at).toLocaleString()} — {e.category} (request {e.requestId})</li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </section>
    </>
  );
}

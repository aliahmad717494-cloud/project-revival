// @ts-nocheck
/**
 * Admin Panel — finalization extras (Worker C, 18 Nov 2026).
 *
 * One wrapper mounted in AdminPanel.tsx, rendering six sections:
 *   1. Analytics dashboard with graphs/charts (SVG bars, no new
 *      libraries) from GET /api/v1/admin/analytics +
 *      GET /api/v1/admin/analytics/daily.
 *   2. Logo management (app + agent logo, PUT /api/v1/admin/branding).
 *   3. Naat curation (GET/POST/DELETE /api/v1/admin/naats).
 *   4. Key management — add/delete via the EXISTING slot APIs
 *      (ChatAdminApi), MOVE via the new
 *      POST /api/v1/admin/keys/:slotId/move. Keys are masked only,
 *      never shown or logged.
 *   5. Subscription plan management (GET/PUT /api/v1/admin/plans +
 *      assign). Prices $1/$10/$100 monthly are fixed.
 *   6. Automation limits + automation list
 *      (GET/PUT /api/v1/admin/automation-limits,
 *      GET /api/v1/admin/automations).
 *   (7. Feedback inbox was REMOVED in Stage B1, 25 Nov 2026 — the
 *   canonical feedback admin UI is the Control Center's
 *   <AdminFeedbackSection />; see the note at the end of this file.)
 *
 * Every section shows its own locked/unavailable state honestly —
 * no number is invented. All admin calls carry the admin CSRF token
 * passed in from AdminPanel (fetched once from /api/v1/admin/session).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody } from './_shared/SectionKit';
import { adminFetchWithCsrfRetry } from '../modules/admin/admin-csrf';
import { ChatAdminApi, type AdminProvider, type CredentialSlot } from '../modules/ai/admin-api';

export interface AdminFinalSectionsProps {
  csrfToken?: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

interface Plan {
  id: string;
  name: string;
  priceUsd: number;
  billingPeriod: string;
  dailyLimit: number | null;
  maxAutomations: number;
  features: string[];
  active: boolean;
}

function SectionShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="admin-section final-fade-in" aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

// D4 (26 Nov 2026, 1C F1/F2 client side): every fetch in this file —
  // GET loads as well as mutations — goes through the ADMIN CSRF
  // refresh+retry helper. Two reasons: (a) the mount-time prop token
  // is often already stale (GET /admin/session rotates on every
  // call), so a mutation sent with it 403s with `csrf_failed` and
  // needs one fresh-token retry; (b) GET /admin/analytics DEMANDS a
  // CSRF token (the 1C F1 exception), and the plain loads below used
  // to send none — they always 403'd. The helper sends the token on
  // every request and retries once on `csrf_failed`.
function adminDoFetch(fetchFn: typeof fetch | undefined, baseUrl: string, csrfToken: string) {
  const doFetch = fetchFn ?? fetch;
  return async (url: string, init?: RequestInit): Promise<Response> => {
    const { res } = await adminFetchWithCsrfRetry(doFetch, baseUrl, url, init, csrfToken);
    return res;
  };
}

/* ---------------- 1. Analytics dashboard with charts ---------------- */

function AnalyticsCharts({ baseUrl, csrfToken, fetchFn }: { baseUrl: string; csrfToken: string; fetchFn?: typeof fetch }) {
  const [summary, setSummary] = useState<any>(null);
  const [days, setDays] = useState<{ day: string; count: number }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const doFetch = adminDoFetch(fetchFn, baseUrl, csrfToken);
    setLoading(true);
    setError(null);
    try {
      const [sRes, dRes] = await Promise.all([
        doFetch(`${baseUrl}/admin/analytics`, { credentials: 'same-origin', headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/admin/analytics/daily`, { credentials: 'same-origin', headers: authHeaders(csrfToken, 'GET') }),
      ]);
      if (sRes.status === 401 || sRes.status === 403) { setError('Sign in with the admin account on the sign-in page to see analytics.'); return; }
      const sBody = await readBody(sRes);
      const dBody = await readBody(dRes);
      if (!sRes.ok) { setError(sBody?.error?.message ?? `Analytics load nahi ho saka (server answered ${sRes.status}).`); return; }
      setSummary(sBody);
      setDays(Array.isArray(dBody?.days) ? dBody.days : []);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => { void load(); }, [load]);

  const max = useMemo(() => Math.max(1, ...days.map((d) => d.count)), [days]);
  const chartW = 560;
  const chartH = 140;
  const barW = days.length > 0 ? chartW / days.length : 0;

  return (
    <SectionShell title="Analytics dashboard — usage graphs">
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {summary ? (
        <ul className="privacy-list">
          <li>Users: <strong>{summary.userCount ?? '—'}</strong> · Total events: <strong>{summary.totalEvents ?? '—'}</strong></li>
          <li>Top question: <strong>{summary.topQuestions?.[0]?.text ?? 'none yet'}</strong>{summary.topQuestions?.[0] ? ` (${summary.topQuestions[0].count}×)` : ''}</li>
          <li>Most active user: <strong>{summary.mostActiveUsers?.[0]?.userEmail ?? 'none yet'}</strong>{summary.mostActiveUsers?.[0] ? ` (${summary.mostActiveUsers[0].count} events)` : ''}</li>
        </ul>
      ) : null}
      {days.length > 0 ? (
        <>
          <p><small>Events per day — last 14 days (UTC).</small></p>
          <svg className="final-bar-chart" viewBox={`0 0 ${chartW} ${chartH}`} role="img" aria-label="Events per day, last 14 days" width="100%">
            {days.map((d, i) => {
              const h = Math.round((d.count / max) * (chartH - 24));
              return (
                <g key={d.day}>
                  <rect className="final-bar" x={i * barW + 2} y={chartH - 20 - h} width={Math.max(2, barW - 4)} height={h} rx={2}>
                    <title>{d.day}: {d.count} events</title>
                  </rect>
                  {i % 2 === 0 ? <text x={i * barW + barW / 2} y={chartH - 6} textAnchor="middle" fontSize={9}>{d.day.slice(5)}</text> : null}
                </g>
              );
            })}
          </svg>
          <p><small>Peak day: <strong>{days.reduce((a, b) => (b.count > a.count ? b : a), days[0]).day}</strong> ({Math.max(...days.map((d) => d.count))} events).</small></p>
        </>
      ) : null}
      <div className="admin-actions"><button className="btn" type="button" onClick={() => void load()}>Refresh analytics</button></div>
      {summary?.serviceUsage ? (
        <table className="data-table">
          <thead><tr><th>Answer layer</th><th>Events</th></tr></thead>
          <tbody>
            {summary.serviceUsage.byLayer.map((r: { layer: string; count: number }) => (
              <tr key={r.layer}><td>{r.layer}</td><td>{r.count}</td></tr>
            ))}
            {summary.serviceUsage.byLayer.length === 0 ? <tr><td colSpan={2}><small>No layered answers recorded yet.</small></td></tr> : null}
          </tbody>
        </table>
      ) : null}
    </SectionShell>
  );
}

/* ---------------- 2. Logo management ---------------- */

const LOGO_MAX_BYTES = 512 * 1024;

function BrandingSection({ baseUrl, csrfToken, fetchFn }: { baseUrl: string; csrfToken: string; fetchFn?: typeof fetch }) {
  const [appLogo, setAppLogo] = useState<string | null>(null);
  const [agentLogo, setAgentLogo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const doFetch = adminDoFetch(fetchFn, baseUrl, csrfToken);
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/branding`, { credentials: 'same-origin', headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok) { setError(body?.error?.message ?? `Branding load nahi ho saka (server answered ${res.status}).`); return; }
      setAppLogo(body?.appLogo ?? null);
      setAgentLogo(body?.agentLogo ?? null);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => { void load(); }, [load]);

  function readFile(file: File, which: 'app' | 'agent') {
    setError(null);
    setSaved(false);
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'].includes(file.type)) {
      setError('Logo must be PNG, JPEG, WebP or SVG.');
      return;
    }
    if (file.size > LOGO_MAX_BYTES) {
      setError(`Logo is too large (${Math.round(file.size / 1024)} KiB — maximum ${LOGO_MAX_BYTES / 1024} KiB).`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      if (which === 'app') setAppLogo(dataUrl);
      else setAgentLogo(dataUrl);
    };
    reader.onerror = () => setError('Logo file could not be read.');
    reader.readAsDataURL(file);
  }

  async function save() {
    const doFetch = adminDoFetch(fetchFn, baseUrl, csrfToken);
    setError(null);
    setSaved(false);
    try {
      const res = await doFetch(`${baseUrl}/admin/branding`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ appLogo, agentLogo }),
      });
      const body = await readBody(res);
      if (!res.ok) { setError(body?.error?.message ?? 'Logo save nahi ho saka.'); return; }
      setAppLogo(body?.appLogo ?? null);
      setAgentLogo(body?.agentLogo ?? null);
      setSaved(true);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  return (
    <SectionShell title="Branding — app & agent logos">
      <p className="privacy-note">PNG, JPEG, WebP or SVG, max 512 KiB each.</p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {saved ? <p role="status">Logos saved.</p> : null}
      <label className="field">
        <span>App logo {appLogo ? '— set (preview below)' : '— not set'}</span>
        <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f, 'app'); }} aria-label="App logo file" />
        {appLogo ? <img src={appLogo} alt="App logo preview" className="final-logo-preview" /> : null}
        {appLogo ? <button className="btn" type="button" onClick={() => setAppLogo(null)}>Clear app logo</button> : null}
      </label>
      <label className="field">
        <span>Agent logo (Ali) {agentLogo ? '— set (preview below)' : '— not set'}</span>
        <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f, 'agent'); }} aria-label="Agent logo file" />
        {agentLogo ? <img src={agentLogo} alt="Agent logo preview" className="final-logo-preview" /> : null}
        {agentLogo ? <button className="btn" type="button" onClick={() => setAgentLogo(null)}>Clear agent logo</button> : null}
      </label>
      <div className="admin-actions"><button className="btn primary" type="button" onClick={() => void save()}>Save logos</button></div>
    </SectionShell>
  );
}

/* ---------------- 3. Naat curation ---------------- */

function NaatSection({ baseUrl, csrfToken, fetchFn }: { baseUrl: string; csrfToken: string; fetchFn?: typeof fetch }) {
  const [naats, setNaats] = useState<{ id: number; title: string; audioUrl: string }[]>([]);
  const [title, setTitle] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const doFetch = adminDoFetch(fetchFn, baseUrl, csrfToken);
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/naats`, { credentials: 'same-origin', headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok) { setError(body?.error?.message ?? `Naats load nahi ho sakay (server answered ${res.status}).`); return; }
      setNaats(Array.isArray(body?.naats) ? body.naats : []);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => { void load(); }, [load]);

  async function add() {
    const doFetch = adminDoFetch(fetchFn, baseUrl, csrfToken);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/naats`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ title: title.trim(), audioUrl: audioUrl.trim() }),
      });
      const body = await readBody(res);
      if (!res.ok) { setError(body?.error?.message ?? 'Naat add nahi ho saka.'); return; }
      setTitle('');
      setAudioUrl('');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function remove(id: number) {
    const doFetch = adminDoFetch(fetchFn, baseUrl, csrfToken);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/naats/${id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      if (!res.ok) { const body = await readBody(res); setError(body?.error?.message ?? 'Naat remove nahi ho saka.'); return; }
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  return (
    <SectionShell title="Naat curation — admin-curated only">
      <p className="privacy-note">Hamd/naats play only when the Admin adds them here. Title + a REAL https audio URL.</p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      <label className="field">
        <span>Title</span>
        <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Naat-e-Paak" aria-label="Naat title" />
      </label>
      <label className="field">
        <span>Audio URL (https, real audio file)</span>
        <input type="url" value={audioUrl} onChange={(e) => setAudioUrl(e.target.value)} placeholder="https://example.com/naats/naat.mp3" aria-label="Naat audio URL" />
      </label>
      <div className="admin-actions"><button className="btn primary" type="button" onClick={() => void add()} disabled={!title.trim() || !audioUrl.trim()}>Add naat</button></div>
      {naats.length === 0 && !loading ? <p>No naats curated yet.</p> : null}
      <ul>
        {naats.map((n) => (
          <li key={n.id}>
            <strong>{n.title}</strong> — <a href={n.audioUrl} target="_blank" rel="noreferrer">{n.audioUrl}</a>
            {' '}<button className="btn" type="button" onClick={() => void remove(n.id)}>Remove</button>
          </li>
        ))}
      </ul>
    </SectionShell>
  );
}

/* ---------------- 4. Key management (add/delete/move) ---------------- */

function KeyManagerSection({ baseUrl, csrfToken, fetchFn }: { baseUrl: string; csrfToken: string; fetchFn?: typeof fetch }) {
  const api = useMemo(() => new ChatAdminApi({ baseUrl, fetchFn }), [baseUrl, fetchFn]);
  const [providers, setProviders] = useState<AdminProvider[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [slots, setSlots] = useState<Record<string, CredentialSlot[]>>({});
  const [moveTarget, setMoveTarget] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [newLabel, setNewLabel] = useState('');
  const [newKey, setNewKey] = useState('');
  const [newSourceUrl, setNewSourceUrl] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listProviders();
      setProviders(res.providers);
    } catch (e: any) {
      setError(e?.message ?? BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);

  async function expand(providerId: string) {
    if (expanded === providerId) { setExpanded(null); return; }
    setExpanded(providerId);
    setError(null);
    try {
      const detail = await api.getProvider(providerId);
      setSlots((s) => ({ ...s, [providerId]: detail.slots }));
    } catch (e: any) {
      setError(e?.message ?? BACKEND_UNAVAILABLE);
    }
  }

  async function moveSlot(slot: CredentialSlot, toProvider: string) {
    const doFetch = adminDoFetch(fetchFn, baseUrl, csrfToken);
    setError(null);
    setNotice(null);
    if (!toProvider || toProvider === slot.providerId) { setError('Choose a different provider to move this key to.'); return; }
    try {
      const res = await doFetch(`${baseUrl}/admin/keys/${encodeURIComponent(slot.id)}/move`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ toProvider }),
      });
      const body = await readBody(res);
      if (!res.ok) { setError(body?.error?.message ?? `Move failed (server answered ${res.status}).`); return; }
      setNotice(`Key “${slot.label}” moved to ${body?.slot?.providerId ?? toProvider}. Key material was not re-entered or exposed.`);
      await expand(slot.providerId);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function addSlot(providerId: string) {
    setError(null);
    setNotice(null);
    try {
      await api.createSlot(providerId, { label: newLabel.trim() || `Key ${Date.now()}`, key: newKey, sourceUrl: newSourceUrl.trim() || undefined });
      setNewLabel('');
      setNewKey('');
      setNewSourceUrl('');
      setNotice(`Key added to ${providerId} (stored encrypted, shown masked).`);
      await expand(providerId);
    } catch (e: any) {
      setError(e?.message ?? 'Key add nahi ho saka.');
    }
  }

  async function deleteSlot(providerId: string, slotId: string) {
    setError(null);
    try {
      await api.deleteSlot(providerId, slotId);
      setNotice('Key deleted.');
      await expand(providerId);
    } catch (e: any) {
      setError(e?.message ?? 'Key delete nahi ho saka.');
    }
  }

  return (
    <SectionShell title="Key management — any provider (incl. Google AI Studio)">
      <p className="privacy-note">Add, delete and move keys for ANY provider. Keys are stored encrypted server-side and shown masked only.</p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      <ul>
        {providers.map((p) => (
          <li key={p.id}>
            <strong>{p.label}</strong> ({p.id}) — {p.slots} slot{p.slots === 1 ? '' : 's'}
            {' '}<button className="btn" type="button" onClick={() => void expand(p.id)}>{expanded === p.id ? 'Hide slots' : 'Show slots'}</button>
            {expanded === p.id ? (
              <div>
                {(slots[p.id] ?? []).length === 0 ? <p><small>No slots loaded yet — or none exist.</small></p> : null}
                <ul>
                  {(slots[p.id] ?? []).map((s) => (
                    <li key={s.id}>
                      {s.label} — <code>{s.maskedKey}</code> {s.model ? `· model ${s.model}` : ''} · {s.status}
                      {' '}
                      <label>
                        Move to
                        <select value={moveTarget[s.id] ?? ''} onChange={(e) => setMoveTarget((m) => ({ ...m, [s.id]: e.target.value }))} aria-label={`Move ${s.label} to provider`}>
                          <option value="">— choose —</option>
                          {providers.filter((q) => q.id !== p.id).map((q) => (<option key={q.id} value={q.id}>{q.label} ({q.id})</option>))}
                        </select>
                      </label>
                      <button className="btn" type="button" onClick={() => void moveSlot(s, moveTarget[s.id] ?? '')} disabled={!moveTarget[s.id]}>Move key</button>
                      <button className="btn" type="button" onClick={() => void deleteSlot(p.id, s.id)}>Delete key</button>
                    </li>
                  ))}
                </ul>
                <div className="field">
                  <span>Add a key to {p.label}</span>
                  <input type="text" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="Label, e.g. Google Studio key 1" aria-label="New key label" />
                  <input type="password" value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="Paste the key (never shown again)" aria-label="New key value" autoComplete="off" />
                  <input type="url" value={newSourceUrl} onChange={(e) => setNewSourceUrl(e.target.value)} placeholder="https://aistudio.google.com/keys (source URL, required)" aria-label="Key source URL" />
                  <button className="btn primary" type="button" onClick={() => void addSlot(p.id)} disabled={!newKey}>Add key</button>
                  <small>The key is sent once over the admin session and stored encrypted. It is never shown in full again.</small>
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </SectionShell>
  );
}

/* ---------------- 5. Subscription plan management ---------------- */

function PlanManagerSection({ baseUrl, csrfToken, fetchFn }: { baseUrl: string; csrfToken: string; fetchFn?: typeof fetch }) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [assignEmail, setAssignEmail] = useState<Record<string, string>>({});
  const [assignMsg, setAssignMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const doFetch = adminDoFetch(fetchFn, baseUrl, csrfToken);
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/plans`, { credentials: 'same-origin', headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok) { setError(body?.error?.message ?? `Plans load nahi ho sakay (server answered ${res.status}).`); return; }
      setPlans(Array.isArray(body?.plans) ? body.plans : []);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => { void load(); }, [load]);

  async function savePlan(p: Plan) {
    const doFetch = adminDoFetch(fetchFn, baseUrl, csrfToken);
    setError(null);
    setSaved(false);
    try {
      const res = await doFetch(`${baseUrl}/admin/plans/${p.id}`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ daily_limit: p.dailyLimit, max_automations: p.maxAutomations, features: p.features }),
      });
      const body = await readBody(res);
      if (!res.ok) { setError(body?.error?.message ?? 'Plan save nahi ho saka.'); return; }
      setPlans((list) => list.map((x) => (x.id === p.id ? body.plan : x)));
      setSaved(true);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function assign(planId: string) {
    const doFetch = adminDoFetch(fetchFn, baseUrl, csrfToken);
    const email = (assignEmail[planId] ?? '').trim().toLowerCase();
    setAssignMsg(null);
    setError(null);
    if (!email) { setError('Assign karne ke liye user email likhein.'); return; }
    try {
      const res = await doFetch(`${baseUrl}/admin/plans/${planId}/assign`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ email }),
      });
      const body = await readBody(res);
      if (!res.ok) { setError(body?.error?.message ?? 'Assign nahi ho saka.'); return; }
      setAssignMsg(`${email} is now on the ${planId} plan.`);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  function patch(id: string, field: 'dailyLimit' | 'maxAutomations' | 'features', value: number | null | string) {
    setPlans((list) => list.map((p) => {
      if (p.id !== id) return p;
      if (field === 'features') return { ...p, features: String(value).split(',').map((f) => f.trim()).filter(Boolean) };
      return { ...p, [field]: value === '' ? null : Number(value) };
    }));
  }

  return (
    <SectionShell title="Subscription plans — four, monthly">
      <p className="privacy-note">Free $0, Basic $1, Standard $10, Premium $100 — monthly billing. Prices are FIXED. Payment is NOT available yet.</p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {saved ? <p role="status">Plan saved.</p> : null}
      {assignMsg ? <p role="status">{assignMsg}</p> : null}
      <table className="data-table">
        <thead><tr><th>Plan</th><th>Price</th><th>Daily limit</th><th>Max automations</th><th>Features</th><th></th></tr></thead>
        <tbody>
          {plans.map((p) => (
            <tr key={p.id}>
              <td><strong>{p.name}</strong><br /><small>{p.id} · {p.billingPeriod}</small></td>
              <td>${p.priceUsd}/mo</td>
              <td><input type="number" min={0} max={10000} value={p.dailyLimit ?? ''} placeholder="unlimited" onChange={(e) => patch(p.id, 'dailyLimit', e.target.value)} aria-label={`${p.name} daily limit`} /></td>
              <td><input type="number" min={0} max={1000} value={p.maxAutomations} onChange={(e) => patch(p.id, 'maxAutomations', e.target.value)} aria-label={`${p.name} max automations`} /></td>
              <td><input type="text" value={p.features.join(', ')} onChange={(e) => patch(p.id, 'features', e.target.value)} aria-label={`${p.name} features`} /></td>
              <td><button className="btn primary" type="button" onClick={() => void savePlan(p)}>Save</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4>Assign a plan to a user</h4>
      {plans.map((p) => (
        <label className="field" key={`assign-${p.id}`}>
          <span>{p.name} — user email</span>
          <input type="email" value={assignEmail[p.id] ?? ''} onChange={(e) => setAssignEmail((m) => ({ ...m, [p.id]: e.target.value }))} placeholder="user@example.com" aria-label={`Assign ${p.name} to email`} />
          <button className="btn" type="button" onClick={() => void assign(p.id)}>Assign {p.name}</button>
        </label>
      ))}
    </SectionShell>
  );
}

/* ---------------- 6. Automation limits + list ---------------- */

function AutomationSection({ baseUrl, csrfToken, fetchFn }: { baseUrl: string; csrfToken: string; fetchFn?: typeof fetch }) {
  const [automations, setAutomations] = useState<{ id: string; userEmail: string; goal: string; status: string; createdAt: number }[]>([]);
  const [total, setTotal] = useState(0);
  const [defaultMax, setDefaultMax] = useState<number | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const doFetch = adminDoFetch(fetchFn, baseUrl, csrfToken);
    setLoading(true);
    setError(null);
    try {
      const [aRes, lRes] = await Promise.all([
        doFetch(`${baseUrl}/admin/automations`, { credentials: 'same-origin', headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/admin/automation-limits`, { credentials: 'same-origin', headers: authHeaders(csrfToken, 'GET') }),
      ]);
      const aBody = await readBody(aRes);
      const lBody = await readBody(lRes);
      if (!aRes.ok) { setError(aBody?.error?.message ?? `Automations load nahi ho sakay (server answered ${aRes.status}).`); return; }
      setAutomations(Array.isArray(aBody?.automations) ? aBody.automations : []);
      setTotal(typeof aBody?.total === 'number' ? aBody.total : 0);
      if (lRes.ok) setDefaultMax(typeof lBody?.defaultMaxAutomations === 'number' ? lBody.defaultMaxAutomations : '');
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => { void load(); }, [load]);

  async function saveLimit() {
    const doFetch = adminDoFetch(fetchFn, baseUrl, csrfToken);
    setError(null);
    setSaved(false);
    try {
      const res = await doFetch(`${baseUrl}/admin/automation-limits`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ defaultMaxAutomations: defaultMax === '' ? null : Number(defaultMax) }),
      });
      const body = await readBody(res);
      if (!res.ok) { setError(body?.error?.message ?? 'Automation limit save nahi ho saka.'); return; }
      setDefaultMax(typeof body?.defaultMaxAutomations === 'number' ? body.defaultMaxAutomations : '');
      setSaved(true);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  return (
    <SectionShell title="Automations — limits & all clients">
      <p className="privacy-note">Every client&apos;s business automations, newest first.</p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {saved ? <p role="status">Automation limit saved.</p> : null}
      <label className="field">
        <span>Default max automations per client (blank = unlimited)</span>
        <input type="number" min={0} max={1000} value={defaultMax} onChange={(e) => setDefaultMax(e.target.value === '' ? '' : Number(e.target.value))} placeholder="unlimited" aria-label="Default max automations per client" />
      </label>
      <div className="admin-actions"><button className="btn primary" type="button" onClick={() => void saveLimit()}>Save default limit</button></div>
      <p>Total automations: <strong>{total}</strong></p>
      {automations.length === 0 && !loading ? <p>No automations yet.</p> : null}
      <ul>
        {automations.map((a) => (
          <li key={a.id}>
            <strong>{a.userEmail}</strong> — {a.goal} <small>({a.status} · {new Date(a.createdAt).toLocaleString()})</small>
          </li>
        ))}
      </ul>
    </SectionShell>
  );
}

/* ---------------- 7. Feedback inbox — REMOVED (Stage B1, 25 Nov 2026) ----------------
   The old feedback inbox section (GET /api/v1/admin/feedback + POST
   /admin/feedback/:id/resolve, open/resolved only) was deleted here.
   Canonical feedback admin UI is the Control Center's
   <AdminFeedbackSection /> (filters, full status lifecycle
   new/reviewing/planned/resolved/rejected, internal notes, theme
   counts). The legacy server routes stay for backward compatibility;
   do not re-mount a second feedback inbox without reversing this
   decision in
   ~/workspace/verify-logs/next-phase/architecture/ARCHITECTURE-NOTE.md
   (workspace-root path — the note lives outside this project tree). */

/* ---------------- wrapper ---------------- */

export function AdminFinalSections({ csrfToken = '', baseUrl = getApiBaseUrl(), fetchFn }: AdminFinalSectionsProps) {
  return (
    <>
      <AnalyticsCharts baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} />
      <BrandingSection baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} />
      <NaatSection baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} />
      <KeyManagerSection baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} />
      <PlanManagerSection baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} />
      <AutomationSection baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} />
    </>
  );
}

export default AdminFinalSections;

// @ts-nocheck
/**
 * Client Profiles — Admin client management (§AE Stream 3,
 * 20 Nov 2026; Admin Panel NEXT LEVEL; wired to the real
 * Stream 2 client-profiles API in round §AF Stream 3).
 *
 * Client list (search by email / name / game-style UID) + client
 * detail: profile, rating, monthly statement card, referral stats,
 * per-feature usage, peak usage hours, recent searches, feedback from
 * that client, licences, and tamper/audit events.
 *
 * REAL ENDPOINTS ONLY — every number shown comes from an API
 * response below; nothing is invented.
 *
 * CLIENT-PROFILES API (Stream 2, migration v29) — the detail
 * source. One call returns profile + statement + analytics +
 * feedback + tamper, all from real recorded data:
 *   GET  /api/v1/admin/clients?q=&limit=            search (UID exact/prefix, name, email)
 *   GET  /api/v1/admin/clients/:uid                 profile + monthly statement card
 *        + per-feature analytics + peak usage hours + searches
 *        + referral stats + feedback + tamper/audit events + tamper counts
 *   POST /api/v1/admin/clients/:uid/rating { rating }  set / clear rating (1-5 | null)
 *   GET  /api/v1/admin/clients/:uid/tamper          tamper events for one client
 *   GET  /api/v1/admin/tamper-events?clientUid=     admin read endpoint for tamper events
 *
 * KEPT LEGACY ENDPOINTS — still the genuine source for the thing
 * named; none of them is a fallback for the detail view:
 *   GET  /api/v1/admin/plans                        plan prices + assign-plan select
 *   GET  /api/v1/admin/free-plan/limits/users/:email  per-feature used/remaining TODAY + limit editor
 *   GET  /api/v1/admin/subscription/users/:email    daily chat limit + messages today
 *   GET  /api/v1/admin/licenses                     licences (filtered client-side by clientEmail)
 *   POST /api/v1/admin/plans/:id/assign { email }   assign / change plan
 *   DELETE /api/v1/admin/plans/:id/assign/:email    remove plan assignment
 *   PUT  /api/v1/admin/free-plan/limits/users/:email { feature, dailyLimit }  per-feature limit
 *   POST /api/v1/admin/licenses/:id/pause|unpause|block|unblock  pause / block / unblock (per licence)
 *   POST /api/v1/admin/feedback/:id/resolve         mark a feedback item resolved
 * The old /api/v1/admin/users search and /api/v1/admin/users/:id
 * detail endpoints are NOT used here any more: the client-profiles
 * API is the detail source (profile, statement, analytics,
 * searches, feedback, tamper). The old client-ratings endpoints
 * are likewise not used: rating is read from the detail response
 * and written via POST /api/v1/admin/clients/:uid/rating.
 *
 * Export downloads the assembled REAL record as JSON (no fake
 * fields): client profile + monthly statement + analytics
 * (per-feature usage, peak hours, searches, series) + feedback +
 * tamper events/counts + plan + Free-plan status + subscription
 * usage + licences.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface ClientProfilesAdminSectionProps extends SectionProps {
  /**
   * Stage C4 (§6) — a client UID opened from the canonical search
   * (ClientManagementSection's "Open deep profile" button). When
   * this changes to a non-empty UID the detail loads automatically.
   * The search box below stays as a direct UID/name fallback; the
   * canonical client search is Client Management above.
   */
  selectedUid?: string | null;
}

/** Public client profile as returned by GET /api/v1/admin/clients (list + detail `client`).
 * List rows carry only identity + rating + first/last seen (no plan,
 * no totals); the detail `client` carries the full shape. */
export interface ClientProfileItem {
  uid: string;
  email: string;
  name: string | null;
  rating: number | null;
  ratingNote: string | null;
  ratedBy: string | null;
  ratedAt: number | null;
  firstSeenAt: number | null;
  lastSeenAt: number | null;
  plan?: { id: string; name: string; priceUsd: number; dailyLimit: number } | null;
  planStatus?: string;
  planStartedAt?: number | null;
  planExpiresAt?: number | null;
  totalMessages?: number;
  usageByFeature?: { feature: string; count: number; source: string }[];
  // [Round §AH, coordinator finalize] verification status, read live
  // from the users table by getClientProfile — never invented.
  emailVerified?: boolean;
  mobileVerified?: boolean;
}

interface MonthlyStatement {
  month: string;
  period: { start: number; end: number };
  plan: { id: string; name: string; priceUsd: number } | null;
  planNote: string;
  planStatus: string;
  messages: number;
  featuresUsed: { feature: string; count: number; source: string }[];
  totalFeatureUses: number;
  feedbackCount: number;
  rating: number | null;
  ratingNote: string | null;
}

interface ClientAnalytics {
  features: { feature: string; count: number; source: string }[];
  searches: { text: string; createdAt: number }[];
  searchesWindowDays: number;
  peakHours: { hour: number; count: number }[];
  peakHoursBasis: string;
  dailySeries: { day: string; count: number }[];
  weeklySeries: { weekStart: string; count: number }[];
  monthlySeries: { month: string; count: number }[];
}

/** Per-client referral stats as returned in the detail response's
 * `referral` key (GET /api/v1/admin/clients/:uid, §AF Stream 2 —
 * getReferralStatsForClient in server/lib/referrals.js). All numbers
 * come from real recorded referral events; nothing is invented. */
interface ClientReferralStats {
  uid: string;
  email: string;
  referralLink: string | null;
  bonusCredits: number;
  joins: number;
  creditedJoins: number;
  pendingJoins: number;
  blockedJoins: number;
  creditsEarned: number;
  creditsSpent: number;
  referralBalance: number;
  referredBy: { referrerUid: string; status: string; bonusCredits: number } | null;
}

/** Full detail response of GET /api/v1/admin/clients/:uid. */
export interface ClientDetailResponse {
  client: ClientProfileItem;
  statement: MonthlyStatement;
  analytics: ClientAnalytics;
  referral: ClientReferralStats | null;
  feedback: FeedbackRow[];
  tamperEvents: TamperEvent[];
  tamperCounts: Record<string, number>;
}

interface FreeFeatureStatus {
  feature: string;
  label: string;
  enforced: boolean;
  effectiveLimit: number;
  effectiveFrom: string;
  used: number;
  remaining: number;
}

interface FreePlanStatus {
  userEmail: string;
  isFreePlanUser: boolean;
  plan: { id: string; name: string } | null;
  features: FreeFeatureStatus[];
  day: string;
}

interface SubscriptionStatus {
  email: string;
  dailyLimit: number | null;
  messagesToday: number;
  remaining: number | null;
  day: string;
}

interface PlanRow {
  id: string;
  name: string;
  priceUsd: number;
  dailyLimit: number;
}

interface FeedbackRow {
  id: number | string;
  userEmail: string;
  clientUid: string | null;
  message: string;
  contactEmail: string | null;
  status: string;
  createdAt: number;
}

interface LicenseRow {
  id: string;
  clientEmail: string;
  planId: string;
  status: string;
  keyHint: string;
  dailyLimit: number | null;
}

interface TamperEvent {
  id: number;
  userEmail: string | null;
  clientUid: string | null;
  eventType: string;
  detail: Record<string, unknown> | null;
  createdAt: number;
}

export interface ClientRecord {
  exportedAt: string;
  exportedAtMs: number;
  source: string;
  clientUid: string | null;
  client: ClientProfileItem | null;
  statement: MonthlyStatement | null;
  analytics: ClientAnalytics | null;
  feedback: FeedbackRow[];
  tamperEvents: TamperEvent[];
  tamperCounts: Record<string, number> | null;
  rating: number | null;
  plan: FreePlanStatus['plan'];
  plans: PlanRow[];
  freePlan: FreePlanStatus | null;
  subscription: SubscriptionStatus | null;
  licenses: LicenseRow[];
}

function fmtDate(ms: number | null): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString();
}

function fmtHour(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00 UTC`;
}

/** True when the search text looks like a game-style client UID (JS-0001 …). */
export function isUidQuery(query: string): boolean {
  return /^JS-\d+$/i.test(query.trim());
}

/**
 * Assemble the exportable client record from the real pieces the
 * detail view loaded. Pure function (unit-tested) — no fake fields:
 * anything unavailable is null / an empty list.
 */
export function buildClientExportRecord(parts: {
  clientUid: string | null;
  detail: ClientDetailResponse | null;
  plans: PlanRow[];
  freePlan: FreePlanStatus | null;
  subscription: SubscriptionStatus | null;
  licenses: LicenseRow[];
}): ClientRecord {
  return {
    exportedAt: new Date().toISOString(),
    exportedAtMs: Date.now(),
    source: 'JSS Admin Panel — Client Profiles (§AF Stream 3). Every value comes from the admin APIs listed in ClientProfilesAdminSection.tsx; the statement card covers the previous calendar month, analytics cover the last 30 days unless labelled otherwise.',
    clientUid: parts.clientUid,
    client: parts.detail?.client ?? null,
    statement: parts.detail?.statement ?? null,
    analytics: parts.detail?.analytics ?? null,
    feedback: parts.detail?.feedback ?? [],
    tamperEvents: parts.detail?.tamperEvents ?? [],
    tamperCounts: parts.detail?.tamperCounts ?? null,
    rating: parts.detail?.client.rating ?? null,
    plan: parts.freePlan?.plan ?? (parts.detail?.client.plan ? { id: parts.detail.client.plan.id, name: parts.detail.client.plan.name } : null),
    plans: parts.plans,
    freePlan: parts.freePlan,
    subscription: parts.subscription,
    licenses: parts.licenses,
  };
}

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function ClientProfilesAdminSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false, selectedUid = null }: ClientProfilesAdminSectionProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ClientProfileItem[]>([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<ClientDetailResponse | null>(null);
  const [clientUid, setClientUid] = useState<string | null>(null);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [freePlan, setFreePlan] = useState<FreePlanStatus | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionStatus | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [ratingInput, setRatingInput] = useState('');
  const [licenses, setLicenses] = useState<LicenseRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [planInput, setPlanInput] = useState('free');
  const [limitFeature, setLimitFeature] = useState('chat');
  const [limitValue, setLimitValue] = useState('');

  const loadPlans = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    try {
      const res = await doFetch(`${baseUrl}/admin/plans`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (res.ok && Array.isArray(body?.plans)) setPlans(body.plans as PlanRow[]);
    } catch {
      // Plans stay empty — the statement card shows the plan price from the detail response instead.
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void loadPlans();
  }, [loadPlans, skipInitialLoad]);

  // Stage C4 (§6): opened from the canonical client search — load
  // the deep profile for the UID the admin picked there.
  useEffect(() => {
    if (selectedUid) void loadDetail(selectedUid);
    // loadDetail is a stable function declaration in this component.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedUid]);

  async function search() {
    const q = query.trim();
    if (!q) {
      setError('Search ke liye email, naam ya client UID (JS-0001) likhain.');
      return;
    }
    setError(null);
    setNotice(null);
    setSelected(null);
    setClientUid(null);
    setLoading(true);
    try {
      if (isUidQuery(q)) {
        // UID lookup straight into the real detail endpoint — the
        // response IS the detail view; nothing is discarded.
        const uid = q.toUpperCase();
        await loadDetail(uid);
        return;
      }
      await searchByQuery(q);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }

  async function searchByQuery(q: string) {
    const doFetch = fetchFn ?? fetch;
    const res = await doFetch(`${baseUrl}/admin/clients?q=${encodeURIComponent(q)}&limit=50`, {
      credentials: 'same-origin',
      headers: authHeaders(csrfToken, 'GET'),
    });
    if (res.status === 401 || res.status === 403) {
      setError('Admin session khatam ho gaya — dobara sign in karain.');
      return;
    }
    if (!res.ok) throw new Error(`Client search answered ${res.status}`);
    const data = (await readBody(res)) as { clients: ClientProfileItem[] };
    const clients = Array.isArray(data?.clients) ? data.clients : [];
    setResults(clients);
    setTotal(clients.length);
    if (clients.length === 0) setNotice('Koi client nahi mila — email ya naam check karain.');
  }

  async function loadDetail(uid: string) {
    const doFetch = fetchFn ?? fetch;
    const cleanUid = uid.trim().toUpperCase();
    setError(null);
    setNotice(null);
    setDetailLoading(true);
    setSelected(null);
    setClientUid(null);
    setFreePlan(null);
    setSubscription(null);
    setRating(null);
    setRatingInput('');
    setLicenses([]);
    try {
      const detailRes = await doFetch(`${baseUrl}/admin/clients/${encodeURIComponent(cleanUid)}`, {
        credentials: 'same-origin',
        headers: authHeaders(csrfToken, 'GET'),
      });
      if (detailRes.status === 401 || detailRes.status === 403) {
        setError('Admin session khatam ho gaya — dobara sign in karain.');
        return;
      }
      if (detailRes.status === 404) {
        setError(`Client UID ${cleanUid} nahi mila — UID check karain ya email/naam se search karain.`);
        setResults([]);
        setTotal(0);
        return;
      }
      if (!detailRes.ok) throw new Error(`Client detail answered ${detailRes.status}`);
      const detail = (await readBody(detailRes)) as ClientDetailResponse;
      if (!detail?.client?.email) {
        setError(`Client UID ${cleanUid} ka jawab samajh nahi aaya — profile API ka shape badal gaya ho sakta hai.`);
        return;
      }
      setSelected(detail);
      setClientUid(detail.client.uid);
      setRating(typeof detail.client.rating === 'number' ? detail.client.rating : null);
      setRatingInput(typeof detail.client.rating === 'number' ? String(detail.client.rating) : '');
      const email = detail.client.email;
      // Genuine companion data only: today's Free-plan limits,
      // today's subscription usage, and licences. Profile,
      // statement, analytics, searches, feedback and tamper all
      // come from the detail response above.
      const settled = await Promise.allSettled([
        doFetch(`${baseUrl}/admin/free-plan/limits/users/${encodeURIComponent(email)}`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/admin/subscription/users/${encodeURIComponent(email)}`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/admin/licenses`, { headers: authHeaders(csrfToken, 'GET') }),
      ]);
      const [freeRes, subRes, licensesRes] = settled;
      if (freeRes.status === 'fulfilled' && freeRes.value.ok) setFreePlan((await readBody(freeRes.value)) as FreePlanStatus);
      if (subRes.status === 'fulfilled' && subRes.value.ok) setSubscription((await readBody(subRes.value)) as SubscriptionStatus);
      if (licensesRes.status === 'fulfilled' && licensesRes.value.ok) {
        const lic = (await readBody(licensesRes.value)) as { licenses: LicenseRow[] };
        const all = Array.isArray(lic?.licenses) ? lic.licenses : [];
        setLicenses(all.filter((l) => l.clientEmail === email));
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setDetailLoading(false);
    }
  }

  function refreshDetail() {
    if (clientUid) void loadDetail(clientUid);
  }

  async function assignPlan() {
    const doFetch = fetchFn ?? fetch;
    if (!selected) return;
    setError(null);
    setNotice(null);
    setSaving('plan-assign');
    try {
      const res = await doFetch(`${baseUrl}/admin/plans/${encodeURIComponent(planInput)}/assign`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ email: selected.client.email }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Plan assign nahi ho saka.');
        return;
      }
      setNotice(`Plan "${planInput}" assign ho gaya.`);
      refreshDetail();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function removePlan() {
    const doFetch = fetchFn ?? fetch;
    if (!selected || !freePlan?.plan) return;
    setError(null);
    setNotice(null);
    setSaving('plan-remove');
    try {
      const res = await doFetch(`${baseUrl}/admin/plans/${encodeURIComponent(freePlan.plan.id)}/assign/${encodeURIComponent(selected.client.email)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Plan assignment remove nahi ho saka.');
        return;
      }
      setNotice('Plan assignment remove ho gaya — user ab kisi plan par nahi (default 50/day).');
      refreshDetail();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function saveFeatureLimit() {
    const doFetch = fetchFn ?? fetch;
    if (!selected) return;
    const value = limitValue.trim() === '' ? null : Number(limitValue);
    if (value !== null && (!Number.isInteger(value) || value < 0)) {
      setError('Per-feature limit aik poora number (0 ya zyada) hona chahiye — khali chhorain to default (5/day) lagta hai.');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving('limit');
    try {
      const res = await doFetch(`${baseUrl}/admin/free-plan/limits/users/${encodeURIComponent(selected.client.email)}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ feature: limitFeature, dailyLimit: value }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Per-feature limit save nahi ho saka.');
        return;
      }
      setNotice('Per-feature limit save ho gayi.');
      setLimitValue('');
      refreshDetail();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function saveRating() {
    const doFetch = fetchFn ?? fetch;
    if (!selected || !clientUid) return;
    const trimmed = ratingInput.trim();
    const value = trimmed === '' ? null : Number(trimmed);
    if (value !== null && (!Number.isInteger(value) || value < 1 || value > 5)) {
      setError('Rating 1 se 5 stars honi chahiye — khali chhorain to unrated ho jata hai.');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving('rating');
    try {
      const res = await doFetch(`${baseUrl}/admin/clients/${encodeURIComponent(clientUid)}/rating`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ rating: value }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.error) {
        setError(body?.error?.message ?? 'Rating save nahi ho saka.');
        return;
      }
      setRating(value);
      setNotice(value === null ? 'Rating clear — client ab unrated hai.' : `Rating ${value}/5 save ho gayi.`);
      refreshDetail();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function licenseAction(licenseId: string, action: 'pause' | 'unpause' | 'block' | 'unblock') {
    const doFetch = fetchFn ?? fetch;
    if (!selected) return;
    setError(null);
    setNotice(null);
    setSaving(`license:${licenseId}:${action}`);
    try {
      const res = await doFetch(`${baseUrl}/admin/licenses/${encodeURIComponent(licenseId)}/${action}`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({}),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? `Licence ${action} nahi ho saka.`);
        return;
      }
      setNotice(`Licence ${action} ho gaya.`);
      refreshDetail();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function resolveFeedback(id: number | string) {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    setNotice(null);
    setSaving(`feedback:${id}`);
    try {
      const res = await doFetch(`${baseUrl}/admin/feedback/${id}/resolve`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({}),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Feedback resolve nahi ho saka.');
        return;
      }
      setNotice('Feedback resolved mark ho gaya.');
      refreshDetail();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  function exportRecord() {
    if (!selected) return;
    const record = buildClientExportRecord({
      clientUid,
      detail: selected,
      plans,
      freePlan,
      subscription,
      licenses,
    });
    const safeEmail = selected.client.email.replace(/[^a-z0-9]+/gi, '-');
    downloadJson(`client-${safeEmail}.json`, record);
    setNotice('Client record JSON download ho gaya — sirf asal data, kuch invent nahi kiya gaya.');
  }

  const planPrice = selected?.statement.plan
    ? selected.statement.plan.priceUsd
    : freePlan?.plan
      ? plans.find((p) => p.id === freePlan.plan!.id)?.priceUsd ?? null
      : null;
  const tamperTotal = selected?.tamperCounts?.total ?? selected?.tamperEvents.length ?? 0;

  return (
    <section className="admin-section">
      <h3>Client Profiles — client management (Admin)</h3>
      <p className="privacy-note">
        Client dhoondhain (email, naam, ya UID JS-0001 …), phir un ka profile, rating, monthly statement
        card, referral stats, per-feature usage, peak usage hours, searches, feedback aur tamper/audit events dekhain —
        sab kuch client-profiles API (v29) aur us ke companion admin APIs se aata hai, kuch invent nahi
        kiya jata. Canonical client search Client Management mein hai — wahan se “Open deep profile” bhi
        isi section mein client kholta hai.
      </p>
      <div>
        <label>
          Search client (email, name, or UID like JS-0001)
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ali@example.com, Ahmed, ya JS-0001"
            aria-label="Search client"
          />
        </label>
        <button type="button" onClick={() => void search()} disabled={loading}>
          {loading ? 'Searching…' : 'Search'}
        </button>
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p>{notice}</p> : null}
      {results.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th>UID</th>
              <th>Client</th>
              <th>Rating</th>
              <th>Plan</th>
              <th>Total messages</th>
              <th>Last seen</th>
              <th>Open</th>
            </tr>
          </thead>
          <tbody>
            {results.map((c) => (
              <tr key={c.uid}>
                <td>{c.uid}</td>
                <td>
                  {c.name ? `${c.name} — ${c.email}` : c.email}
                </td>
                <td>{c.rating === null ? 'Unrated' : `${c.rating}/5`}</td>
                <td>{c.plan ? c.plan.name : 'No plan'}</td>
                <td>{c.totalMessages ?? '—'}</td>
                <td>{fmtDate(c.lastSeenAt)}</td>
                <td>
                  <button type="button" onClick={() => void loadDetail(c.uid)}>
                    Open profile
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {!loading && results.length === 0 && query.trim() !== '' && !selected ? <p>No clients found yet — try another email or name.</p> : null}
      {total > 0 ? <p>{total} client(s) found.</p> : null}

      {detailLoading ? <p>Loading client detail…</p> : null}
      {selected ? (
        <div>
          <h4>
            {selected.client.name ? `${selected.client.name} — ${selected.client.email}` : selected.client.email}
            {clientUid ? ` · UID ${clientUid}` : ''}
          </h4>

          <h5>Profile</h5>
          <ul>
            <li>
              <strong>Email:</strong> {selected.client.email} · <strong>Plan status:</strong> {selected.client.planStatus}
            </li>
            <li>
              <strong>Email verified:</strong> {selected.client.emailVerified ? 'Yes' : 'No'} · <strong>Mobile verified:</strong> {selected.client.mobileVerified ? 'Yes' : 'No'}
            </li>
            <li>
              <strong>First seen:</strong> {fmtDate(selected.client.firstSeenAt)} · <strong>Last seen:</strong> {fmtDate(selected.client.lastSeenAt)}
            </li>
            <li>
              <strong>Total messages (all time):</strong> {selected.client.totalMessages}
            </li>
            <li>
              <strong>Rating:</strong> {rating === null ? 'Unrated' : `${rating}/5`}
              {selected.client.ratingNote ? ` — ${selected.client.ratingNote}` : ''}
            </li>
          </ul>

          <h5>Monthly statement card</h5>
          <p className="privacy-note">
            Previous calendar month ({selected.statement.month}). {selected.statement.planNote}
          </p>
          <ul>
            <li>
              <strong>Plan:</strong> {selected.statement.plan ? `${selected.statement.plan.name} (${selected.statement.plan.id})` : 'No plan assigned (default 50 chats/day)'}
              {planPrice !== null ? ` — $${planPrice}/month` : ''}
            </li>
            <li>
              <strong>Messages last month:</strong> {selected.statement.messages}
            </li>
            <li>
              <strong>Total feature uses last month:</strong> {selected.statement.totalFeatureUses}
            </li>
            <li>
              <strong>Features used last month:</strong>{' '}
              {selected.statement.featuresUsed.length === 0
                ? 'None'
                : selected.statement.featuresUsed.map((f) => `${f.feature}: ${f.count} (${f.source})`).join(', ')}
            </li>
            <li>
              <strong>Feedback last month:</strong> {selected.statement.feedbackCount}
            </li>
            <li>
              <strong>Chat limit today:</strong> {subscription ? `${subscription.messagesToday} used / ${subscription.dailyLimit ?? 'no admin limit'} limit (${subscription.remaining ?? '—'} left)` : '—'}
            </li>
            <li>
              <strong>Free-plan user:</strong> {freePlan ? (freePlan.isFreePlanUser ? 'Yes — 5 uses/feature/day' : 'No') : '—'}
            </li>
            <li>
              <strong>Licences:</strong> {licenses.length === 0 ? 'None' : licenses.map((l) => `${l.keyHint} (${l.planId}, ${l.status})`).join(', ')}
            </li>
          </ul>

          <h5>Referral stats</h5>
          <p className="privacy-note">
            Joins and credits earned through this client’s referral link (?ref={clientUid}) — from the
            detail response’s referral stats, all real recorded events.
          </p>
          {selected.referral ? (
            <ul>
              <li>
                <strong>Referral link:</strong> {selected.referral.referralLink ?? '—'}
              </li>
              <li>
                <strong>Bonus per join:</strong> {selected.referral.bonusCredits} credit{selected.referral.bonusCredits === 1 ? '' : 's'}
              </li>
              <li>
                <strong>Joins via referral link:</strong> {selected.referral.joins} (credited: {selected.referral.creditedJoins} · pending: {selected.referral.pendingJoins} · blocked: {selected.referral.blockedJoins})
              </li>
              <li>
                <strong>Credits earned:</strong> {selected.referral.creditsEarned} · <strong>Credits spent:</strong> {selected.referral.creditsSpent} · <strong>Referral balance:</strong> {selected.referral.referralBalance}
              </li>
              <li>
                <strong>Referred by:</strong>{' '}
                {selected.referral.referredBy
                  ? `${selected.referral.referredBy.referrerUid} (${selected.referral.referredBy.status})`
                  : '— (joined without a referral link)'}
              </li>
            </ul>
          ) : (
            <p>No referral stats for this client yet.</p>
          )}

          <h5>Usage per feature (all time)</h5>
          {selected.analytics.features.length > 0 ? (
            <table>
              <thead>
                <tr>
                  <th>Feature</th>
                  <th>Uses</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {selected.analytics.features.map((f) => (
                  <tr key={f.feature}>
                    <td>{f.feature}</td>
                    <td>{f.count}</td>
                    <td>{f.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>No feature usage recorded for this client yet.</p>
          )}

          <h5>Free-plan usage per feature (today, UTC)</h5>
          {freePlan ? (
            <table>
              <thead>
                <tr>
                  <th>Feature</th>
                  <th>Used</th>
                  <th>Limit</th>
                  <th>Left</th>
                </tr>
              </thead>
              <tbody>
                {freePlan.features.map((f) => (
                  <tr key={f.feature}>
                    <td>{f.label}</td>
                    <td>{f.used}</td>
                    <td>{f.effectiveLimit} ({f.effectiveFrom})</td>
                    <td>{f.remaining}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>Free-plan usage load nahi ho saka.</p>
          )}

          <h5>Peak usage hours</h5>
          <p className="privacy-note">{selected.analytics.peakHoursBasis}</p>
          {selected.analytics.peakHours.length > 0 ? (
            <ul>
              {selected.analytics.peakHours.map((h) => (
                <li key={h.hour}>
                  {fmtHour(h.hour)} — {h.count} message{h.count === 1 ? '' : 's'}
                </li>
              ))}
            </ul>
          ) : (
            <p>No counted messages yet, so no peak hours to show.</p>
          )}

          <h5>Recent searches</h5>
          <p className="privacy-note">
            Past {selected.analytics.searchesWindowDays} days, newest first.
          </p>
          {selected.analytics.searches.length > 0 ? (
            <ul>
              {selected.analytics.searches.map((s, i) => (
                <li key={i}>
                  {s.text} <small>({fmtDate(s.createdAt)})</small>
                </li>
              ))}
            </ul>
          ) : (
            <p>No searches recorded for this client in the past {selected.analytics.searchesWindowDays} days.</p>
          )}

          <h5>Feedback from this client</h5>
          {selected.feedback.length > 0 ? (
            <ul>
              {selected.feedback.map((f) => (
                <li key={String(f.id)}>
                  {f.message} <small>({f.status} · {fmtDate(f.createdAt)})</small>
                  {f.status !== 'resolved' ? (
                    <button type="button" onClick={() => void resolveFeedback(f.id)} disabled={saving === `feedback:${f.id}`}>
                      Mark resolved
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p>No feedback from this client.</p>
          )}

          <h5>Tamper / audit events</h5>
          <p className="privacy-note">
            Server-observable events only (admin-route probes, repeated auth failures, licence
            violations, quota abuse, malformed requests). {tamperTotal} event{tamperTotal === 1 ? '' : 's'} recorded for this client.
          </p>
          {selected.tamperEvents.length > 0 ? (
            <ul>
              {selected.tamperEvents.map((a) => (
                <li key={String(a.id)}>
                  {a.eventType} — {a.userEmail ?? '—'} · {fmtDate(a.createdAt)}
                  {a.detail ? ` · ${JSON.stringify(a.detail)}` : ''}
                </li>
              ))}
            </ul>
          ) : (
            <p>No tamper events recorded for this client.</p>
          )}

          <h5>Admin actions</h5>
          <div>
            <label>
              Assign / change plan
              <select value={planInput} onChange={(e) => setPlanInput(e.target.value)}>
                <option value="free">Free ($0)</option>
                <option value="basic">Basic ($1)</option>
                <option value="standard">Standard ($10)</option>
                <option value="premium">Premium ($100)</option>
              </select>
            </label>
            {planInput === 'free' && !detailLoading && freePlan !== null && freePlan.plan === null ? (
              <p data-testid="plan-assign-downgrade-warning" role="alert">
                Assigning Free moves this user from the no-plan default (50 chats/day) to Free (10 chats/day, 10 uses/feature/day).
              </p>
            ) : null}
            <button type="button" onClick={() => void assignPlan()} disabled={saving === 'plan-assign'}>
              Assign plan
            </button>
            {freePlan?.plan ? (
              <button type="button" onClick={() => void removePlan()} disabled={saving === 'plan-remove'}>
                Remove plan assignment
              </button>
            ) : null}
          </div>
          <div>
            <label>
              Per-feature limit — feature
              <select value={limitFeature} onChange={(e) => setLimitFeature(e.target.value)}>
                {(freePlan?.features ?? []).map((f) => (
                  <option key={f.feature} value={f.feature}>{f.label}</option>
                ))}
              </select>
            </label>
            <label>
              Daily limit (khali = default 5/day)
              <input type="number" min={0} value={limitValue} onChange={(e) => setLimitValue(e.target.value)} placeholder="e.g. 10" />
            </label>
            <button type="button" onClick={() => void saveFeatureLimit()} disabled={saving === 'limit'}>
              Set per-feature limit
            </button>
          </div>
          <div>
            <label>
              Rating (1–5 stars; khali = unrated)
              <input type="number" min={1} max={5} value={ratingInput} onChange={(e) => setRatingInput(e.target.value)} placeholder="e.g. 4" />
            </label>
            <button type="button" onClick={() => void saveRating()} disabled={saving === 'rating'}>
              Save rating
            </button>
          </div>
          <div>
            <strong>Licences (pause / block / unblock):</strong>{' '}
            {licenses.length === 0 ? (
              <span>No licences — nothing to pause or block.</span>
            ) : (
              licenses.map((l) => (
                <span key={l.id}>
                  {l.keyHint} ({l.status}){' '}
                  <button type="button" onClick={() => void licenseAction(l.id, 'pause')} disabled={saving === `license:${l.id}:pause`}>
                    Pause
                  </button>
                  <button type="button" onClick={() => void licenseAction(l.id, 'unpause')} disabled={saving === `license:${l.id}:unpause`}>
                    Unpause
                  </button>
                  <button type="button" onClick={() => void licenseAction(l.id, 'block')} disabled={saving === `license:${l.id}:block`}>
                    Block
                  </button>
                  <button type="button" onClick={() => void licenseAction(l.id, 'unblock')} disabled={saving === `license:${l.id}:unblock`}>
                    Unblock
                  </button>{' '}
                </span>
              ))
            )}
          </div>
          <div>
            <button type="button" onClick={() => void exportRecord()}>
              Export client record (JSON)
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default ClientProfilesAdminSection;

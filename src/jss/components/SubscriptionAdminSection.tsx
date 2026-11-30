// @ts-nocheck
/**
 * Subscription admin section (Track S4, N13 subscription system; S1 contract).
 *
 *   GET /api/v1/admin/subscription            global daily limit
 *   PUT /api/v1/admin/subscription            { dailyLimit }
 *   GET /api/v1/admin/subscription/users/:email
 *   PUT /api/v1/admin/subscription/users/:email { dailyLimit }
 *   GET /api/v1/admin/users?search=           (existing admin user search)
 *
 * Exact limit message users hear (Ali, 17 Nov 2026):
 * "Aap ki aaj ki limit khatam ho chuki hai, barah-e-meharbani kal message
 *  kijiye ga, kal hamara rabta hoga InshaAllah"
 * Limits apply to today's counts (UTC day, as the API reports in `day`).
 * PUT bodies use snake_case `daily_limit` (null = unlimited / fall back
 * to global). Mounted: server/lib/subscriptions.js registers this exact
 * contract on the admin stream (handlers.js:666, after the central admin
 * gate) and the user stream (handlers.js:595) — corrected 28 Nov 2026;
 * an earlier version of this comment said the routes were not mounted.
 * The same data is also live today under GET/PUT /api/v1/limits/global
 * and /api/v1/limits/users.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface SubscriptionAdminSectionProps extends SectionProps {}

export const LIMIT_REACHED_MESSAGE =
  'Aap ki aaj ki limit khatam ho chuki hai, barah-e-meharbani kal message kijiye ga, kal hamara rabta hoga InshaAllah';

export function SubscriptionAdminSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: SubscriptionAdminSectionProps) {
  const [dailyLimit, setDailyLimit] = useState<number | ''>('');
  const [day, setDay] = useState<string | null>(null);
  const [totalUsers, setTotalUsers] = useState<number | null>(null);
  const [totalMessagesToday, setTotalMessagesToday] = useState<number | null>(null);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [search, setSearch] = useState('');
  const [users, setUsers] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [userLimit, setUserLimit] = useState<number | ''>('');

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/subscription`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? `Subscription settings load nahi ho sakay (server answered ${res.status}).`);
      } else {
        setDailyLimit(typeof body?.dailyLimit === 'number' ? body.dailyLimit : '');
        setDay(body?.day ?? null);
        setTotalUsers(typeof body?.totalUsers === 'number' ? body.totalUsers : null);
        setTotalMessagesToday(typeof body?.totalMessagesToday === 'number' ? body.totalMessagesToday : null);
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

  async function saveGlobal() {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    setSaved(false);
    try {
      const res = await doFetch(`${baseUrl}/admin/subscription`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ daily_limit: Number(dailyLimit) }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Global limit save nahi ho saka.');
        return;
      }
      setDay(body?.day ?? null);
      setTotalUsers(typeof body?.totalUsers === 'number' ? body.totalUsers : null);
      setTotalMessagesToday(typeof body?.totalMessagesToday === 'number' ? body.totalMessagesToday : null);
      setSaved(true);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function searchUsers() {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/users?search=${encodeURIComponent(search)}`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok) {
        setError(body?.error?.message ?? 'User search nahi ho saka.');
        return;
      }
      setUsers(Array.isArray(body?.users) ? body.users : Array.isArray(body) ? body : []);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function loadUser(email: string) {
    const doFetch = fetchFn ?? fetch;
    try {
      const res = await doFetch(`${baseUrl}/admin/subscription/users/${encodeURIComponent(email)}`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (res.ok) {
        setSelected(body);
        setUserLimit(typeof body?.dailyLimit === 'number' ? body.dailyLimit : '');
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function saveUser() {
    if (!selected?.email) return;
    const doFetch = fetchFn ?? fetch;
    try {
      const res = await doFetch(`${baseUrl}/admin/subscription/users/${encodeURIComponent(selected.email)}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ daily_limit: Number(userLimit) }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) setError(body?.error?.message ?? 'Per-user limit save nahi ho saka.');
      else setSelected(body);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  return (
    <section className="admin-section" aria-label="Subscription limits" data-testid="subscription-admin-section">
      <h2>Subscription Limits</h2>
      <p>Daily message limits — global and per user.</p>
      <p>Users hear this exact message when their limit ends: “{LIMIT_REACHED_MESSAGE}”</p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {saved ? <p>Saved.</p> : null}
      <label>
        Global daily limit (messages per user per day)
        <input type="number" value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value === '' ? '' : Number(e.target.value))} placeholder="5" />
      </label>
      <button type="button" onClick={() => void saveGlobal()}>Update global limit</button>
      {day ? <p>Day (UTC): {day} — total users: {totalUsers ?? 'not reported'} — messages today: {totalMessagesToday ?? 'not reported'}</p> : <p>Day not reported by the server yet.</p>}
      <h3>Per-user limit</h3>
      <label>
        Search users (email, name, mobile)
        <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ali@example.com" />
        <button type="button" onClick={() => void searchUsers()}>Search</button>
      </label>
      {users.length === 0 ? <p>No users found yet — search by email, name or mobile.</p> : null}
      <ul>
        {users.map((u: any) => (
          <li key={u.email ?? u.id}>
            {u.name ? `${u.name} — ` : ''}{u.email}
            {u.mobile ? ` — ${u.mobile}` : ''}
            <button type="button" onClick={() => void loadUser(u.email)}>Edit limit</button>
          </li>
        ))}
      </ul>
      {selected ? (
        <div>
          <h4>Limit for {selected.email}</h4>
          <p>Messages today: {selected.messagesToday ?? 'not reported'} — remaining: {selected.remaining ?? 'not reported'} — effective limit: {selected.dailyLimit ?? 'not reported'} (per-user override: {selected.userLimit ?? 'none — uses global'}; global: {selected.globalLimit ?? 'not reported'}) — day: {selected.day ?? 'not reported'}</p>
          <label>
            Daily limit
            <input type="number" value={userLimit} onChange={(e) => setUserLimit(e.target.value === '' ? '' : Number(e.target.value))} />
          </label>
          <button type="button" onClick={() => void saveUser()}>Update user limit</button>
        </div>
      ) : null}
    </section>
  );
}

export default SubscriptionAdminSection;

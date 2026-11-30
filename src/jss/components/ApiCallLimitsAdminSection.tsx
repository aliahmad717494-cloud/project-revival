// @ts-nocheck
/**
 * Admin per-user API-call daily limits section (§AI Stream 1,
 * 20 Nov 2026; migration v34 — Ali, 20 Nov 2026 ~18:03/18:06 PKT,
 * binding rule).
 *
 *   GET    /api/v1/admin/api-call-limits
 *   PUT    /api/v1/admin/api-call-limits              { dailyLimit }
 *   GET    /api/v1/admin/api-call-limits/users/:email
 *   PUT    /api/v1/admin/api-call-limits/users/:email { dailyLimit }
 *   DELETE /api/v1/admin/api-call-limits/users/:email
 *
 * Ali's rule: a user makes AT MOST 1 API call per user per day by
 * default; everything else is answered from the server's own stored
 * data (KB / local model), never the API. The admin can raise or
 * lower the GLOBAL default (default 1) or ONE user's override.
 * dailyLimit null / empty = back to the default (global) or clear
 * the override (per-user). 0 = the API layer disabled for that
 * user (local layers still answer; anything else gets the polite
 * limit message). Only the admin can change limits — a user
 * attempting to change their own limit gets 403 from the server.
 * Admins are never limited. This limit does NOT change any plan
 * limit: Free 10/day per-feature, plan daily limits and
 * subscription limits all stay exactly as they are.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface ApiCallLimitsAdminSectionProps extends SectionProps {}

interface UserOverrideRow {
  userEmail: string;
  dailyLimit: number;
  updatedBy: string | null;
  updatedAt: number;
}

interface UserStatus {
  userEmail: string;
  effectiveLimit: number;
  effectiveFrom: string;
  used: number;
  remaining: number;
  day: string;
  globalLimit: number | null;
  userOverride: number | null;
  defaultLimit: number;
}

export function ApiCallLimitsAdminSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: ApiCallLimitsAdminSectionProps) {
  const [globalLimit, setGlobalLimit] = useState<number | null>(null);
  const [defaultLimit, setDefaultLimit] = useState(1);
  const [globalInput, setGlobalInput] = useState('');
  const [overrides, setOverrides] = useState<UserOverrideRow[]>([]);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [overrideEmail, setOverrideEmail] = useState('');
  const [overrideLimit, setOverrideLimit] = useState('');
  const [viewEmail, setViewEmail] = useState('');
  const [viewResult, setViewResult] = useState<UserStatus | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/api-call-limits`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? `API call limits load nahi ho sakay (server answered ${res.status}).`);
      } else {
        const g = typeof body?.globalLimit === 'number' ? body.globalLimit : null;
        setGlobalLimit(g);
        setGlobalInput(g === null || g === undefined ? '' : String(g));
        setOverrides(Array.isArray(body?.overrides) ? body.overrides : []);
        if (typeof body?.defaultLimit === 'number') setDefaultLimit(body.defaultLimit);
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

  function parseLimit(raw: string): number | null | 'invalid' {
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < 0) return 'invalid';
    return n;
  }

  async function saveGlobal() {
    const doFetch = fetchFn ?? fetch;
    const value = parseLimit(globalInput);
    if (value === 'invalid') {
      setError('Limit aik poora number (0 ya zyada) hona chahiye — khali chhorain to default (1/day) lagta hai.');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving('global');
    try {
      const res = await doFetch(`${baseUrl}/admin/api-call-limits`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ dailyLimit: value }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Global limit save nahi ho saka.');
      } else {
        setNotice(value === null ? 'Global limit clear — default (1/day) lag raha hai.' : 'Global limit save ho gaya.');
        await load();
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function saveOverride() {
    const doFetch = fetchFn ?? fetch;
    const email = overrideEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('A valid user email is required.');
      return;
    }
    const value = parseLimit(overrideLimit);
    if (value === 'invalid') {
      setError('Limit aik poora number (0 ya zyada) hona chahiye — khali chhorain to override clear ho jata hai.');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving('override');
    try {
      const res = await doFetch(`${baseUrl}/admin/api-call-limits/users/${encodeURIComponent(email)}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ dailyLimit: value }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Override save nahi ho saka.');
      } else {
        setNotice(value === null ? 'Override clear ho gaya — user wapas global limit par hai.' : 'Override save ho gaya.');
        await load();
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function clearOverride(row: UserOverrideRow) {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    setNotice(null);
    setSaving(`clear:${row.userEmail}`);
    try {
      const res = await doFetch(`${baseUrl}/admin/api-call-limits/users/${encodeURIComponent(row.userEmail)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Override clear nahi ho saka.');
      } else {
        setNotice('Override clear ho gaya.');
        await load();
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function viewUser() {
    const doFetch = fetchFn ?? fetch;
    const email = viewEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('A valid user email is required.');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving('view');
    try {
      const res = await doFetch(`${baseUrl}/admin/api-call-limits/users/${encodeURIComponent(email)}`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'User API call usage load nahi ho saka.');
        setViewResult(null);
      } else {
        setViewResult({
          userEmail: body?.userEmail ?? email,
          effectiveLimit: typeof body?.effectiveLimit === 'number' ? body.effectiveLimit : defaultLimit,
          effectiveFrom: typeof body?.effectiveFrom === 'string' ? body.effectiveFrom : 'default',
          used: typeof body?.used === 'number' ? body.used : 0,
          remaining: typeof body?.remaining === 'number' ? body.remaining : 0,
          day: typeof body?.day === 'string' ? body.day : '',
          globalLimit: typeof body?.globalLimit === 'number' ? body.globalLimit : null,
          userOverride: typeof body?.userOverride === 'number' ? body.userOverride : null,
          defaultLimit: typeof body?.defaultLimit === 'number' ? body.defaultLimit : defaultLimit,
        });
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  return (
    <section className="admin-section">
      <h3>API call limits — per-user daily API calls (Admin)</h3>
      <p className="privacy-note">
        Har user roz sirf {defaultLimit} API call (default) — baaki sawal server ke apne data (KB / local model) se
        jawab diye jate hain, API se kabhi nahi. Global default ya aik user ka override yahan set karain. Khali =
        default ({defaultLimit}/day). 0 = us user ke liye API layer band (local jawab phir bhi milte hain). Sirf admin
        badal sakta hai — user apni limit khud nahi badal sakta (server 403 deta hai). Admin kabhi limited nahi hota.
        Yeh limit plan limits ko nahi badalti: Free 10/day per-feature, plan daily limits aur subscription limits
        waisay hi rehte hain.
      </p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p>{notice}</p> : null}

      <h4>Global default</h4>
      <div>
        <label>
          API calls / user / day (khali = default {defaultLimit})
          <input
            type="number"
            min={0}
            value={globalInput}
            onChange={(e) => setGlobalInput(e.target.value)}
            placeholder={`Default (${defaultLimit})`}
            aria-label="Global daily API call limit"
          />
        </label>
        <button type="button" onClick={() => void saveGlobal()} disabled={saving === 'global'}>
          {saving === 'global' ? 'Saving…' : 'Save'}
        </button>
        <span> Current global: {globalLimit === null ? `default (${defaultLimit}/day)` : `${globalLimit}/day`}</span>
      </div>

      <h4>Per-user override</h4>
      <p className="privacy-note">
        Aik user ki API limit alag set karain — override global se upar hota hai. Limit khali chhor kar save karain,
        ya Clear dabain, to override clear ho jata hai.
      </p>
      <div>
        <label>
          User email
          <input type="email" value={overrideEmail} onChange={(e) => setOverrideEmail(e.target.value)} placeholder="user@example.com" />
        </label>
        <label>
          Limit / day (khali = clear)
          <input type="number" min={0} value={overrideLimit} onChange={(e) => setOverrideLimit(e.target.value)} placeholder={`Default (${defaultLimit})`} />
        </label>
        <button type="button" onClick={() => void saveOverride()} disabled={saving === 'override'}>
          {saving === 'override' ? 'Saving…' : 'Set override'}
        </button>
      </div>

      {overrides.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th>User</th>
              <th>Limit / day</th>
              <th>Clear</th>
            </tr>
          </thead>
          <tbody>
            {overrides.map((o) => (
              <tr key={o.userEmail}>
                <td>{o.userEmail}</td>
                <td>{o.dailyLimit}</td>
                <td>
                  <button type="button" onClick={() => void clearOverride(o)} disabled={saving === `clear:${o.userEmail}`}>
                    Clear
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      <h4>Check one user&apos;s API usage today</h4>
      <div>
        <label>
          User email
          <input type="email" value={viewEmail} onChange={(e) => setViewEmail(e.target.value)} placeholder="user@example.com" />
        </label>
        <button type="button" onClick={() => void viewUser()} disabled={saving === 'view'}>
          {saving === 'view' ? 'Loading…' : 'View usage'}
        </button>
      </div>
      {viewResult ? (
        <div>
          <p>
            {viewResult.userEmail} — {viewResult.day ? `(${viewResult.day}) ` : ''}effective limit {viewResult.effectiveLimit}/day
            {' '}({viewResult.effectiveFrom}) — used today {viewResult.used}, remaining {viewResult.remaining}.
            {viewResult.userOverride !== null ? ` Override: ${viewResult.userOverride}/day.` : ''}
            {viewResult.globalLimit !== null ? ` Global: ${viewResult.globalLimit}/day.` : ` Global: default (${viewResult.defaultLimit}/day).`}
          </p>
        </div>
      ) : null}
    </section>
  );
}

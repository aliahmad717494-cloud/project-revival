// @ts-nocheck
/**
 * Admin FREE plan per-feature daily limits section (§AD Stream 6,
 * 20 Nov 2026; migration v28 — Ali, 20 Nov 2026 ~05:05 PKT).
 *
 *   GET /api/v1/admin/free-plan/limits
 *   PUT /api/v1/admin/free-plan/limits              { feature, dailyLimit }
 *   GET /api/v1/admin/free-plan/limits/users/:email
 *   PUT /api/v1/admin/free-plan/limits/users/:email { feature, dailyLimit }
 *   GET /api/v1/admin/plans                         (Free plan daily_limit, for the chat note)
 *
 * FREE plan ($0/month): ALL features work, each feature max 10 uses
 * per day by default. The admin can raise or lower the per-feature
 * limit (global for all Free users, or a per-user override).
 * dailyLimit null / empty = back to the default (10). 0 = that
 * feature disabled for Free users. Only Free-plan users are bound —
 * paid users keep their own plan limits, users with no plan keep the
 * pre-existing free default, admins are never limited.
 *
 * CHAT NOTE (load-bearing): chat is capped by BOTH the Free plan's
 * daily_limit (10) AND the per-feature chat limit (10) — the effective
 * chat cap is the smaller of the two (10 at the defaults — the two
 * caps agree since migration v32, §AG finalization 20 Nov 2026).
 * Raising one without the other does not raise chat; the section
 * shows both numbers.
 *
 * Features are all enforced since round §AE Stream 3 (20 Nov
 * 2026): chat, social_upload, whatsapp_post, whatsapp_1to1,
 * daily_post, youtube_search and automation_run each bind Free-plan
 * users to the per-feature daily limit (default 10/day). The server
 * reports each feature's `enforced` flag — this section shows it
 * and never presents a feature as enforced unless the flag says so.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface FreePlanLimitsAdminSectionProps extends SectionProps {}

interface FeatureRow {
  id: string;
  label: string;
  enforced: boolean;
  note: string;
  globalLimit: number | null;
  effectiveDefault: number;
}

interface UserOverrideRow {
  userEmail: string;
  feature: string;
  dailyLimit: number;
  updatedBy: string | null;
  updatedAt: number;
}

interface EffectiveFeatureRow {
  feature: string;
  label: string;
  enforced: boolean;
  effectiveLimit: number;
  effectiveFrom: string;
  used: number;
  remaining: number;
}

export function FreePlanLimitsAdminSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: FreePlanLimitsAdminSectionProps) {
  const [features, setFeatures] = useState<FeatureRow[]>([]);
  const [overrides, setOverrides] = useState<UserOverrideRow[]>([]);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [defaultLimit, setDefaultLimit] = useState(10);
  const [freePlanDailyLimit, setFreePlanDailyLimit] = useState<number | null>(null);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [overrideEmail, setOverrideEmail] = useState('');
  const [overrideFeature, setOverrideFeature] = useState('chat');
  const [overrideLimit, setOverrideLimit] = useState('');
  const [viewEmail, setViewEmail] = useState('');
  const [viewResult, setViewResult] = useState<{ userEmail: string; isFreePlanUser: boolean; plan: { id: string; name: string } | null; features: EffectiveFeatureRow[] } | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/free-plan/limits`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? `Free plan limits load nahi ho sakay (server answered ${res.status}).`);
      } else {
        const rows: FeatureRow[] = Array.isArray(body?.features) ? body.features : [];
        setFeatures(rows);
        setInputs(Object.fromEntries(rows.map((r) => [r.id, r.globalLimit === null || r.globalLimit === undefined ? '' : String(r.globalLimit)])));
        setOverrides(Array.isArray(body?.overrides) ? body.overrides : []);
        if (typeof body?.defaultLimit === 'number') setDefaultLimit(body.defaultLimit);
      }
      const plansRes = await doFetch(`${baseUrl}/admin/plans`, { headers: authHeaders(csrfToken, 'GET') });
      const plansBody = await readBody(plansRes);
      const free = Array.isArray(plansBody?.plans) ? plansBody.plans.find((p: any) => p?.id === 'free') : null;
      if (free && typeof free.dailyLimit === 'number') setFreePlanDailyLimit(free.dailyLimit);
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

  async function saveGlobal(featureId: string) {
    const doFetch = fetchFn ?? fetch;
    const value = parseLimit(inputs[featureId] ?? '');
    if (value === 'invalid') {
      setError('Limit aik poora number (0 ya zyada) hona chahiye — khali chhorain to default (10/day) lagta hai.');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving(`global:${featureId}`);
    try {
      const res = await doFetch(`${baseUrl}/admin/free-plan/limits`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ feature: featureId, dailyLimit: value }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Global limit save nahi ho saka.');
      } else {
        setNotice(value === null ? 'Global limit clear — default (10/day) lag raha hai.' : 'Global limit save ho gaya.');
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
      const res = await doFetch(`${baseUrl}/admin/free-plan/limits/users/${encodeURIComponent(email)}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ feature: overrideFeature, dailyLimit: value }),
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
    setSaving(`clear:${row.userEmail}:${row.feature}`);
    try {
      const res = await doFetch(`${baseUrl}/admin/free-plan/limits/users/${encodeURIComponent(row.userEmail)}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ feature: row.feature, dailyLimit: null }),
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
      const res = await doFetch(`${baseUrl}/admin/free-plan/limits/users/${encodeURIComponent(email)}`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'User limits load nahi ho sakay.');
        setViewResult(null);
      } else {
        setViewResult({
          userEmail: body?.userEmail ?? email,
          isFreePlanUser: body?.isFreePlanUser === true,
          plan: body?.plan ?? null,
          features: Array.isArray(body?.features) ? body.features : [],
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
      <h3>Free plan limits — per-feature daily uses (Admin)</h3>
      <p className="privacy-note">
        FREE plan ($0/month): sab features chalte hain, har feature sirf {defaultLimit} dafa/day (default) — global limit
        ya aik user ka override yahan set karain. Khali = default ({defaultLimit}/day). 0 = us feature par Free users ke
        liye band. Sirf Free-plan users par lagti hai — paid users ki apni plan limits rehti hain, bina plan wale users
        ki purani free default (50 chats/day) rehti hai, admin kabhi limited nahi hota.
        Chat par dono limits lagti hain: Free plan daily_limit ({freePlanDailyLimit === null ? '…' : freePlanDailyLimit}) aur
        per-feature chat limit — jo chhoti ho, wohi chat cap hai.
      </p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p>{notice}</p> : null}
      {features.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th>Feature</th>
              <th>Enforced?</th>
              <th>Global limit / day</th>
              <th>Save</th>
            </tr>
          </thead>
          <tbody>
            {features.map((f) => (
              <tr key={f.id}>
                <td>
                  {f.label}
                  <br />
                  <small>{f.note}</small>
                </td>
                <td>{f.enforced ? 'Yes — server-side' : 'Not enforced yet'}</td>
                <td>
                  <input
                    type="number"
                    min={0}
                    value={inputs[f.id] ?? ''}
                    onChange={(e) => setInputs({ ...inputs, [f.id]: e.target.value })}
                    placeholder={`Default (${defaultLimit})`}
                    aria-label={`${f.label} global daily limit`}
                  />
                </td>
                <td>
                  <button type="button" onClick={() => void saveGlobal(f.id)} disabled={saving === `global:${f.id}`}>
                    {saving === `global:${f.id}` ? 'Saving…' : 'Save'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      <h4>Per-user override</h4>
      <p className="privacy-note">
        Aik user ki limit alag set karain — override global se upar hota hai. Limit khali chhor kar save karain to override clear ho jata hai.
      </p>
      <div>
        <label>
          User email
          <input type="email" value={overrideEmail} onChange={(e) => setOverrideEmail(e.target.value)} placeholder="user@example.com" />
        </label>
        <label>
          Feature
          <select value={overrideFeature} onChange={(e) => setOverrideFeature(e.target.value)}>
            {features.map((f) => (
              <option key={f.id} value={f.id}>{f.label}</option>
            ))}
          </select>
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
              <th>Feature</th>
              <th>Limit / day</th>
              <th>Clear</th>
            </tr>
          </thead>
          <tbody>
            {overrides.map((o) => (
              <tr key={`${o.userEmail}:${o.feature}`}>
                <td>{o.userEmail}</td>
                <td>{o.feature}</td>
                <td>{o.dailyLimit}</td>
                <td>
                  <button type="button" onClick={() => void clearOverride(o)} disabled={saving === `clear:${o.userEmail}:${o.feature}`}>
                    Clear
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      <h4>Check one user&apos;s effective limits</h4>
      <div>
        <label>
          User email
          <input type="email" value={viewEmail} onChange={(e) => setViewEmail(e.target.value)} placeholder="user@example.com" />
        </label>
        <button type="button" onClick={() => void viewUser()} disabled={saving === 'view'}>
          {saving === 'view' ? 'Loading…' : 'View limits'}
        </button>
      </div>
      {viewResult ? (
        <div>
          <p>
            {viewResult.userEmail} — {viewResult.isFreePlanUser ? 'Free plan user' : 'NOT on the Free plan'}
            {viewResult.plan ? ` (plan: ${viewResult.plan.name})` : ' (no plan assigned)'}
            {!viewResult.isFreePlanUser ? ' — per-feature Free limits do not bind this user.' : ''}
          </p>
          <table>
            <thead>
              <tr>
                <th>Feature</th>
                <th>Effective limit</th>
                <th>Set by</th>
                <th>Used today</th>
                <th>Remaining</th>
              </tr>
            </thead>
            <tbody>
              {viewResult.features.map((r) => (
                <tr key={r.feature}>
                  <td>{r.label}{r.enforced ? '' : ' (not enforced yet)'}</td>
                  <td>{r.effectiveLimit}/day</td>
                  <td>{r.effectiveFrom}</td>
                  <td>{r.used}</td>
                  <td>{r.remaining}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

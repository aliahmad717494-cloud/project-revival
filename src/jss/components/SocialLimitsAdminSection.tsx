// @ts-nocheck
/**
 * Admin per-platform daily limits section (migration v23, 18 Nov
 * 2026; backlog §T — Ali: the admin sets, per platform AND per
 * user, how many uploads/posts a client may do per day — NOT a
 * flat 15/day for everyone).
 *
 *   GET /api/v1/admin/social/limits
 *   PUT /api/v1/admin/social/limits              { platform, dailyLimit }
 *   GET /api/v1/admin/social/limits/users/:email
 *   PUT /api/v1/admin/social/limits/users/:email { platform, dailyLimit }
 *
 * Effective limit = min(tier, global, per-user override, hard cap).
 * A value above the platform hard cap is rejected by the server
 * (never silently clamped). dailyLimit null = no admin limit (global)
 * / clear the override (per-user). 0 = disabled for that platform.
 * X is PAID-only (free tier closed Feb 2026) — shown as PAID here,
 * never as free.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface SocialLimitsAdminSectionProps extends SectionProps {}

interface PlatformLimitRow {
  id: string;
  label: string;
  paid: boolean;
  hardCap: number | null;
  hardCapUnit: string | null;
  globalLimit: number | null;
  note: string;
}

interface UserOverrideRow {
  userEmail: string;
  platform: string;
  dailyLimit: number;
  updatedBy: string | null;
  updatedAt: number;
}

interface EffectiveLimitRow {
  platform: string;
  label: string;
  paid: boolean;
  hardCap: number | null;
  tierLimit: number | null;
  globalLimit: number | null;
  userOverride: number | null;
  effectiveLimit: number | null;
  effectiveFrom: string;
  used: number;
  remaining: number | null;
}

const PLATFORM_IDS = ['tiktok', 'instagram', 'youtube', 'facebook', 'pinterest', 'telegram', 'x'];

export function SocialLimitsAdminSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: SocialLimitsAdminSectionProps) {
  const [platforms, setPlatforms] = useState<PlatformLimitRow[]>([]);
  const [overrides, setOverrides] = useState<UserOverrideRow[]>([]);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [overrideEmail, setOverrideEmail] = useState('');
  const [overridePlatform, setOverridePlatform] = useState('tiktok');
  const [overrideLimit, setOverrideLimit] = useState('');
  const [viewEmail, setViewEmail] = useState('');
  const [viewResult, setViewResult] = useState<{ userEmail: string; effective: EffectiveLimitRow[] } | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/social/limits`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? `Social limits load nahi ho sake (server answered ${res.status}).`);
      } else {
        const rows: PlatformLimitRow[] = Array.isArray(body?.platforms) ? body.platforms : [];
        setPlatforms(rows);
        setInputs(Object.fromEntries(rows.map((r) => [r.id, r.globalLimit === null || r.globalLimit === undefined ? '' : String(r.globalLimit)])));
        setOverrides(Array.isArray(body?.overrides) ? body.overrides : []);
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

  async function saveGlobal(platformId: string) {
    const doFetch = fetchFn ?? fetch;
    const value = parseLimit(inputs[platformId] ?? '');
    if (value === 'invalid') {
      setError('Limit aik poora number (0 ya zyada) hona chahiye — khali chhorain to koi admin limit nahi lagti.');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving(`global:${platformId}`);
    try {
      const res = await doFetch(`${baseUrl}/admin/social/limits`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ platform: platformId, dailyLimit: value }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Global limit save nahi ho saka.');
        return;
      }
      setNotice(body?.message ?? 'Global limit save ho gayi.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function saveOverride() {
    const doFetch = fetchFn ?? fetch;
    const email = overrideEmail.trim().toLowerCase();
    if (!email.includes('@')) {
      setError('Per-user override ke liye user ki email likhain.');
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
      const res = await doFetch(`${baseUrl}/admin/social/limits/users/${encodeURIComponent(email)}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ platform: overridePlatform, dailyLimit: value }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Per-user override save nahi ho saka.');
        return;
      }
      setNotice(body?.message ?? 'Per-user override save ho gaya.');
      setOverrideLimit('');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function clearOverride(userEmail: string, platformId: string) {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    setNotice(null);
    setSaving(`clear:${userEmail}:${platformId}`);
    try {
      const res = await doFetch(`${baseUrl}/admin/social/limits/users/${encodeURIComponent(userEmail)}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ platform: platformId, dailyLimit: null }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Override clear nahi ho saka.');
        return;
      }
      setNotice(body?.message ?? 'Override clear ho gaya.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function viewUser() {
    const doFetch = fetchFn ?? fetch;
    const email = viewEmail.trim().toLowerCase();
    if (!email.includes('@')) {
      setError('User dekhne ke liye us ki email likhain.');
      return;
    }
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/social/limits/users/${encodeURIComponent(email)}`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'User limits load nahi ho sake.');
        return;
      }
      setViewResult({ userEmail: body.userEmail ?? email, effective: Array.isArray(body?.effective) ? body.effective : [] });
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  return (
    <section className="admin-section">
      <h3>Social limits — per-platform daily uploads (Admin)</h3>
      <p className="privacy-note">
        Har platform ki daily limit alag set karain — sab users ke liye (global) ya aik user ke liye (override).
        Effective limit = min(plan limit, global limit, per-user override, platform hard cap). Hard cap se zyada
        limit kabhi set nahi ho sakti. Khali = koi admin limit nahi. 0 = us platform par upload band.
        X (Twitter) PAID hai, free nahi.
      </p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p>{notice}</p> : null}
      {platforms.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th>Platform</th>
              <th>Hard cap (ceiling)</th>
              <th>Global limit / day</th>
              <th>Save</th>
            </tr>
          </thead>
          <tbody>
            {platforms.map((p) => (
              <tr key={p.id}>
                <td>
                  {p.label}
                  {p.paid ? ' — PAID' : ''}
                  <br />
                  <small>{p.note}</small>
                </td>
                <td>{p.hardCap === null ? 'No daily cap' : `${p.hardCap}/day (${p.hardCapUnit ?? ''})`}</td>
                <td>
                  <input
                    type="number"
                    min={0}
                    value={inputs[p.id] ?? ''}
                    onChange={(e) => setInputs({ ...inputs, [p.id]: e.target.value })}
                    placeholder="No limit"
                    aria-label={`${p.label} global daily limit`}
                  />
                </td>
                <td>
                  <button type="button" onClick={() => void saveGlobal(p.id)} disabled={saving === `global:${p.id}`}>
                    {saving === `global:${p.id}` ? 'Saving…' : 'Save'}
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
          Platform
          <select value={overridePlatform} onChange={(e) => setOverridePlatform(e.target.value)}>
            {PLATFORM_IDS.map((id) => (
              <option key={id} value={id}>{platforms.find((p) => p.id === id)?.label ?? id}</option>
            ))}
          </select>
        </label>
        <label>
          Daily limit
          <input type="number" min={0} value={overrideLimit} onChange={(e) => setOverrideLimit(e.target.value)} placeholder="e.g. 2 (khali = clear)" />
        </label>
        <button type="button" onClick={() => void saveOverride()} disabled={saving === 'override'}>
          {saving === 'override' ? 'Saving…' : 'Set override'}
        </button>
      </div>

      {overrides.length > 0 ? (
        <div>
          <h4>Active overrides</h4>
          <table>
            <thead>
              <tr>
                <th>User</th>
                <th>Platform</th>
                <th>Limit / day</th>
                <th>Clear</th>
              </tr>
            </thead>
            <tbody>
              {overrides.map((o) => (
                <tr key={`${o.userEmail}:${o.platform}`}>
                  <td>{o.userEmail}</td>
                  <td>{platforms.find((p) => p.id === o.platform)?.label ?? o.platform}</td>
                  <td>{o.dailyLimit}</td>
                  <td>
                    <button type="button" onClick={() => void clearOverride(o.userEmail, o.platform)} disabled={saving === `clear:${o.userEmail}:${o.platform}`}>
                      Clear
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <h4>Check one user&apos;s effective limits</h4>
      <div>
        <label>
          User email
          <input type="email" value={viewEmail} onChange={(e) => setViewEmail(e.target.value)} placeholder="user@example.com" />
        </label>
        <button type="button" onClick={() => void viewUser()}>View limits</button>
      </div>
      {viewResult ? (
        <div>
          <p>
            <strong>{viewResult.userEmail}</strong> — effective limits today:
          </p>
          <ul>
            {viewResult.effective.map((row) => (
              <li key={row.platform}>
                {row.label}
                {row.paid ? ' (PAID)' : ''}: {row.effectiveLimit === null ? 'no limit' : `${row.effectiveLimit}/day (via ${row.effectiveFrom})`} — used {row.used}, remaining {row.remaining === null ? '—' : row.remaining}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

export default SocialLimitsAdminSection;

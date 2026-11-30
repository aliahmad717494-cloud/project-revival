// @ts-nocheck
/**
 * WhatsApp1to1AdminSection — admin control for semi-auto 1:1 WhatsApp
 * daily limits (migration v25, 19 Nov 2026; backlog §W).
 *
 * Default 10/day per kind (text / voice / call). The admin sets the
 * GLOBAL limit (all users) and PER-USER overrides; effective limit =
 * min(override, global, default 10). A limit of 0 disables that kind.
 * These limits count AGENT HANDOFFS (wa.me / tel: links the agent
 * opened) — WhatsApp itself has no fixed daily quota on a client
 * sending from their own app.
 *
 * Server contract (server/lib/social-routes.js):
 *   GET  /api/v1/admin/social/whatsapp-1to1/limits
 *   PUT  /api/v1/admin/social/whatsapp-1to1/limits              { kind, dailyLimit }
 *   GET  /api/v1/admin/social/whatsapp-1to1/limits/users/:email
 *   PUT  /api/v1/admin/social/whatsapp-1to1/limits/users/:email { kind, dailyLimit }
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface WhatsApp1to1AdminSectionProps extends SectionProps {}

interface KindRow {
  kind: string;
  label: string;
  defaultLimit: number;
  globalLimit: number | null;
}

interface OverrideRow {
  userEmail: string;
  kind: string;
  dailyLimit: number;
  updatedBy: string | null;
  updatedAt: number;
}

interface EffectiveRow {
  kind: string;
  label: string;
  effectiveLimit: number;
  effectiveFrom: string;
  used: number;
  remaining: number;
}

export function WhatsApp1to1AdminSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: WhatsApp1to1AdminSectionProps) {
  const [kinds, setKinds] = useState<KindRow[]>([]);
  const [overrides, setOverrides] = useState<OverrideRow[]>([]);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [overrideEmail, setOverrideEmail] = useState('');
  const [overrideKind, setOverrideKind] = useState('text');
  const [overrideLimit, setOverrideLimit] = useState('');
  const [viewEmail, setViewEmail] = useState('');
  const [viewResult, setViewResult] = useState<{ userEmail: string; effective: EffectiveRow[] } | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/social/whatsapp-1to1/limits`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? `WhatsApp 1:1 limits load nahi ho sake (server answered ${res.status}).`);
      } else {
        const rows: KindRow[] = Array.isArray(body?.kinds) ? body.kinds : [];
        setKinds(rows);
        setInputs(Object.fromEntries(rows.map((r) => [r.kind, r.globalLimit === null || r.globalLimit === undefined ? '' : String(r.globalLimit)])));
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

  async function saveGlobal(kind: string) {
    const doFetch = fetchFn ?? fetch;
    const value = parseLimit(inputs[kind] ?? '');
    if (value === 'invalid') {
      setError('Limit aik poora number (0 ya zyada) hona chahiye — khali chhorain to default 10/day lagti hai.');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving(`global:${kind}`);
    try {
      const res = await doFetch(`${baseUrl}/admin/social/whatsapp-1to1/limits`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ kind, dailyLimit: value }),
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
      const res = await doFetch(`${baseUrl}/admin/social/whatsapp-1to1/limits/users/${encodeURIComponent(email)}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ kind: overrideKind, dailyLimit: value }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Per-user override save nahi ho saka.');
        return;
      }
      setNotice(body?.message ?? 'Per-user override save ho gaya.');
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
      setError('User dekhne ke liye email likhain.');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving('view');
    try {
      const res = await doFetch(`${baseUrl}/admin/social/whatsapp-1to1/limits/users/${encodeURIComponent(email)}`, {
        headers: authHeaders(csrfToken, 'GET'),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'User limits load nahi ho sake.');
        return;
      }
      setViewResult({ userEmail: body.userEmail, effective: Array.isArray(body?.effective) ? body.effective : [] });
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  return (
    <section className="admin-section" aria-label="WhatsApp 1:1 limits (admin)">
      <h2>WhatsApp 1:1 — Daily limits (admin)</h2>
      <p>
        Default 10/day per kind (text / voice / call). Global limit sab users par lagti hai; per-user override
        sirf us user par lagta hai. Effective limit = min(override, global, default 10). Ye limits agent ke
        handoffs ki hain — WhatsApp ki taraf se koi fixed daily limit nahi hai.
      </p>
      {loading && <p>Loading…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p>{notice}</p>}

      <ul>
        {kinds.map((row) => (
          <li key={row.kind}>
            <strong>{row.label}</strong> — default {row.defaultLimit}/day, global:{' '}
            <input
              type="text"
              inputMode="numeric"
              aria-label={`${row.label} global limit`}
              value={inputs[row.kind] ?? ''}
              onChange={(e) => setInputs((prev) => ({ ...prev, [row.kind]: e.target.value }))}
              placeholder="khali = default"
            />
            <button type="button" onClick={() => void saveGlobal(row.kind)} disabled={saving === `global:${row.kind}`}>
              {saving === `global:${row.kind}` ? 'Saving…' : 'Save'}
            </button>
          </li>
        ))}
      </ul>

      <h3>Per-user override</h3>
      <div>
        <input type="email" value={overrideEmail} onChange={(e) => setOverrideEmail(e.target.value)} placeholder="user@example.com" aria-label="User email" />
        <select value={overrideKind} onChange={(e) => setOverrideKind(e.target.value)} aria-label="Kind">
          <option value="text">Text message</option>
          <option value="voice">Voice message</option>
          <option value="call">Call</option>
        </select>
        <input type="text" inputMode="numeric" value={overrideLimit} onChange={(e) => setOverrideLimit(e.target.value)} placeholder="khali = clear" aria-label="Daily limit" />
        <button type="button" onClick={() => void saveOverride()} disabled={saving === 'override'}>
          {saving === 'override' ? 'Saving…' : 'Save override'}
        </button>
      </div>

      {overrides.length > 0 && (
        <ul>
          {overrides.map((o) => (
            <li key={`${o.userEmail}:${o.kind}`}>
              {o.userEmail} — {o.kind}: {o.dailyLimit}/day
            </li>
          ))}
        </ul>
      )}

      <h3>Ek user ki effective limits dekhain</h3>
      <div>
        <input type="email" value={viewEmail} onChange={(e) => setViewEmail(e.target.value)} placeholder="user@example.com" aria-label="View user email" />
        <button type="button" onClick={() => void viewUser()} disabled={saving === 'view'}>
          {saving === 'view' ? 'Loading…' : 'Dekhain'}
        </button>
      </div>
      {viewResult && (
        <ul>
          {viewResult.effective.map((e) => (
            <li key={e.kind}>
              {e.label}: {e.used}/{e.effectiveLimit} used — {e.remaining} baqi ({e.effectiveFrom})
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default WhatsApp1to1AdminSection;

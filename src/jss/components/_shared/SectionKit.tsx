// @ts-nocheck
/**
 * Shared kit for Track S4 client UI sections (138-feature build round,
 * 17 Nov 2026; backlog §H1/§H2/§H3/§H5).
 *
 * Every S4 component follows the BillsSection pattern: props
 * { userEmail, baseUrl, csrfToken, fetchFn, skipInitialLoad }, fetch
 * against an exact server contract, and loading / error / empty states.
 * No data is invented — every number shown comes from an API response
 * or is labelled user-entered / local.
 *
 * Server contracts consumed here are the ones S1/S2 specified. Where a
 * route does not exist yet on the server, the panel calls the specified
 * contract anyway and surfaces the honest backend error; the wiring
 * manifest (docs/_wiring/s4-manifest.md) lists each missing route.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { LOCAL_DEVICE_EMAIL } from '../../modules/ai/http-client';
import { UserApi } from '../../modules/ai/settings-api';

export interface SectionProps {
  userEmail?: string | null;
  baseUrl?: string;
  /** CSRF token for mutations (admin session or user session, in memory). */
  csrfToken?: string | null;
  /**
   * P6 gaps (25 Nov 2026) — the signed-in user's signup country
   * (ISO alpha-2, from `users.location_country`). App passes
   * `user.locationCountry`. Sections use it ONLY for display
   * decisions (which currency/labels/defaults to show); amounts
   * themselves come from the server, which converts PKR at the
   * cached daily rate and returns both numbers. Absent = pre-P6
   * Pakistan-labelled rendering (tests / signed-out).
   */
  locationCountry?: string | null;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  /** Test seam: skip the initial load (render the shell only). */
  skipInitialLoad?: boolean;
}

export const BACKEND_UNAVAILABLE =
  'Chat backend unavailable — kuch der baad dobara koshish karain.';

export function resolveEmail(userEmail?: string | null): string {
  return userEmail ?? LOCAL_DEVICE_EMAIL;
}

export function authHeaders(csrfToken?: string | null, method = 'GET'): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (method !== 'GET' && method !== 'HEAD' && csrfToken) {
    headers['X-CSRF-Token'] = csrfToken;
  }
  return headers;
}

export async function readBody(res: Response): Promise<any> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** First array found in a response body (under listKey, or any array value). */
export function extractList(body: any, listKey?: string): any[] {
  if (!body || typeof body !== 'object') return [];
  if (listKey && Array.isArray(body[listKey])) return body[listKey];
  for (const key of ['items', 'results', 'data', 'list']) {
    if (Array.isArray(body[key])) return body[key];
  }
  for (const value of Object.values(body)) {
    if (Array.isArray(value)) return value;
  }
  return [];
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

/** Small tab bar for multi-area sections (Business, Finance, Comms, …). */
export function TabBar({ tabs, active, onChange }: { tabs: string[]; active: string; onChange: (t: string) => void }) {
  return (
    <div role="tablist" aria-label="Sections">
      {tabs.map((t) => (
        <button key={t} type="button" role="tab" aria-selected={active === t} onClick={() => onChange(t)}>
          {t}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// CrudPanel — list + add form + optional delete / per-item actions.
// ---------------------------------------------------------------------------

export interface FieldDef {
  key: string;
  label: string;
  type?: string;
  placeholder?: string;
  options?: string[];
}

export interface ItemAction {
  label: string;
  method?: string;
  urlFor: (item: any) => string;
  bodyFor?: (item: any) => Record<string, unknown>;
}

export interface CrudPanelProps extends SectionProps {
  title: string;
  description?: string;
  testId: string;
  listUrl: string;
  createUrl: string;
  listKey?: string;
  fields: FieldDef[];
  submitLabel: string;
  emptyText: string;
  renderItem: (item: any) => ReactNode;
  deleteUrlPrefix?: string;
  actions?: ItemAction[];
  includeUserEmail?: boolean;
  extraCreateBody?: Record<string, unknown>;
  /**
   * Phase 3B (26 Nov 2026): called after a successful add, delete or
   * item action (once the list has re-loaded). Lets a parent refresh
   * derived data — e.g. ExpensesSection re-fetches its summary, which
   * used to stay stale in-session until Refresh.
   */
  onItemsChanged?: () => void;
}

export function CrudPanel({
  userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false,
  title, description, testId, listUrl, createUrl, listKey, fields,
  submitLabel, emptyText, renderItem, deleteUrlPrefix, actions,
  includeUserEmail = true, extraCreateBody, onItemsChanged,
}: CrudPanelProps) {
  const email = resolveEmail(userEmail);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}${listUrl}`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? `Load nahi ho saka (server answered ${res.status}).`);
        setItems([]);
      } else {
        setItems(extractList(body, listKey));
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, listUrl, listKey, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  function setField(key: string, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  async function addItem() {
    const doFetch = fetchFn ?? fetch;
    const body: Record<string, unknown> = { ...(extraCreateBody ?? {}) };
    if (includeUserEmail) body.user_email = email;
    for (const f of fields) {
      const v = (values[f.key] ?? '').trim();
      if (f.type === 'checkbox') body[f.key] = values[f.key] === 'on';
      else if (v) body[f.key] = v;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}${createUrl}`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify(body),
      });
      const resp = await readBody(res);
      if (!res.ok || resp?.ok === false) {
        setError(resp?.error?.message ?? 'Save nahi ho saka.');
        return;
      }
      setValues({});
      await load();
      onItemsChanged?.();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(false);
    }
  }

  async function deleteItem(id: string) {
    if (!deleteUrlPrefix) return;
    const doFetch = fetchFn ?? fetch;
    try {
      const res = await doFetch(`${baseUrl}${deleteUrlPrefix}/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
        body: JSON.stringify(includeUserEmail ? { user_email: email } : {}),
      });
      if (res.ok) { await load(); onItemsChanged?.(); }
      else setError('Delete nahi ho saka.');
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function runAction(action: ItemAction, item: any) {
    const doFetch = fetchFn ?? fetch;
    try {
      const res = await doFetch(`${baseUrl}${action.urlFor(item)}`, {
        method: action.method ?? 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ ...(includeUserEmail ? { user_email: email } : {}), ...(action.bodyFor ? action.bodyFor(item) : {}) }),
      });
      const resp = await readBody(res);
      if (!res.ok || resp?.ok === false) setError(resp?.error?.message ?? 'Action nahi ho saka.');
      else { await load(); onItemsChanged?.(); }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  return (
    <div data-testid={testId}>
      <h3>{title}</h3>
      {description ? <p>{description}</p> : null}
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {items.length === 0 && !loading ? <p>{emptyText}</p> : null}
      <ul>
        {items.map((item, i) => (
          <li key={String(item?.id ?? i)}>
            {renderItem(item)}
            {actions?.map((a) => (
              <button key={a.label} type="button" onClick={() => void runAction(a, item)}>
                {a.label}
              </button>
            ))}
            {deleteUrlPrefix ? (
              <button type="button" onClick={() => void deleteItem(String(item?.id ?? ''))} aria-label={`Delete ${String(renderItem(item))}`}>
                Delete
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <h4>Add</h4>
      {fields.map((f) =>
        f.type === 'checkbox' ? (
          <label key={f.key}>
            <input
              type="checkbox"
              checked={values[f.key] === 'on'}
              onChange={(e) => setField(f.key, e.target.checked ? 'on' : '')}
            />{' '}
            {f.label}
          </label>
        ) : f.options ? (
          <label key={f.key}>
            {f.label}
            <select value={values[f.key] ?? ''} onChange={(e) => setField(f.key, e.target.value)}>
              <option value="">—</option>
              {f.options.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </label>
        ) : (
          <label key={f.key}>
            {f.label}
            <input
              type={f.type ?? 'text'}
              value={values[f.key] ?? ''}
              onChange={(e) => setField(f.key, e.target.value)}
              placeholder={f.placeholder ?? ''}
            />
          </label>
        ),
      )}
      <button type="button" onClick={() => void addItem()} disabled={saving}>
        {saving ? 'Saving…' : submitLabel}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ReadPanel — GET list (optionally behind a search box) with source labels.
// ---------------------------------------------------------------------------

export interface ReadPanelProps extends SectionProps {
  title: string;
  description?: string;
  testId: string;
  url: string;
  listKey?: string;
  renderItem: (item: any) => ReactNode;
  emptyText: string;
  searchParam?: string;
  searchLabel?: string;
  searchPlaceholder?: string;
}

export function ReadPanel({
  baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false,
  title, description, testId, url, listKey, renderItem, emptyText,
  searchParam, searchLabel, searchPlaceholder,
}: ReadPanelProps) {
  const [items, setItems] = useState<any[]>([]);
  const [meta, setMeta] = useState<any>(null);
  const [loading, setLoading] = useState(!skipInitialLoad && !searchParam);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState(false);

  const load = useCallback(async (u: string) => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}${u}`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? `Load nahi ho saka (server answered ${res.status}).`);
        setItems([]);
      } else {
        setItems(extractList(body, listKey));
        setMeta(body);
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn, listKey]);

  useEffect(() => {
    if (!skipInitialLoad && !searchParam) void load(url);
  }, [load, skipInitialLoad, searchParam, url]);

  function search() {
    if (!searchParam) return;
    const sep = url.includes('?') ? '&' : '?';
    setSearched(true);
    void load(`${url}${sep}${searchParam}=${encodeURIComponent(query)}`);
  }

  return (
    <div data-testid={testId}>
      <h3>{title}</h3>
      {description ? <p>{description}</p> : null}
      {searchParam ? (
        <label>
          {searchLabel ?? 'Search'}
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder ?? ''}
          />
          <button type="button" onClick={search}>Search</button>
        </label>
      ) : null}
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {items.length === 0 && !loading && (!searchParam || searched) ? <p>{emptyText}</p> : null}
      {meta?.source ? <p>Source: {String(meta.source)}{meta.date ? ` — ${String(meta.date)}` : ''}</p> : null}
      <ul>
        {items.map((item, i) => (
          <li key={String(item?.id ?? item?.title ?? i)}>{renderItem(item)}</li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// CalcPanel — POST a form, show the result (tax, EMI, zakat, research…).
// ---------------------------------------------------------------------------

export interface CalcPanelProps extends SectionProps {
  title: string;
  description?: string;
  testId: string;
  url: string;
  fields: FieldDef[];
  submitLabel: string;
  renderResult?: (result: any) => ReactNode;
  includeUserEmail?: boolean;
  approvalNote?: string;
}

export function CalcPanel({
  userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn,
  title, description, testId, url, fields, submitLabel, renderResult,
  includeUserEmail = true, approvalNote,
}: CalcPanelProps) {
  const email = resolveEmail(userEmail);
  const [values, setValues] = useState<Record<string, string>>({});
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [approved, setApproved] = useState(false);

  async function submit() {
    const doFetch = fetchFn ?? fetch;
    const body: Record<string, unknown> = {};
    if (includeUserEmail) body.user_email = email;
    for (const f of fields) {
      const v = (values[f.key] ?? '').trim();
      if (v) body[f.key] = f.type === 'number' ? Number(v) : v;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await doFetch(`${baseUrl}${url}`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify(body),
      });
      const resp = await readBody(res);
      if (!res.ok || resp?.ok === false) {
        setError(resp?.error?.message ?? `Calculation nahi ho saka (server answered ${res.status}).`);
        return;
      }
      setResult(resp);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div data-testid={testId}>
      <h3>{title}</h3>
      {description ? <p>{description}</p> : null}
      {approvalNote ? (
        <label>
          <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} /> {approvalNote}
        </label>
      ) : null}
      {fields.map((f) => (
        <label key={f.key}>
          {f.label}
          <input
            type={f.type ?? 'text'}
            value={values[f.key] ?? ''}
            onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
            placeholder={f.placeholder ?? ''}
          />
        </label>
      ))}
      <button type="button" onClick={() => void submit()} disabled={loading || (approvalNote ? !approved : false)}>
        {loading ? 'Calculating…' : submitLabel}
      </button>
      {error ? <p role="alert">{error}</p> : null}
      {result !== null && !error ? (
        <div>
          <h4>Result</h4>
          {renderResult ? renderResult(result) : <ResultJson result={result} />}
        </div>
      ) : null}
    </div>
  );
}

export function ResultJson({ result }: { result: any }) {
  if (result === null || typeof result !== 'object') return <p>{String(result)}</p>;
  return (
    <ul>
      {Object.entries(result).map(([k, v]) => (
        <li key={k}>
          {k}: {typeof v === 'object' ? JSON.stringify(v) : String(v)}
        </li>
      ))}
    </ul>
  );
}

/** Render a sources list; unverified items are labelled, never hidden. */
export function SourcesList({ sources }: { sources: any[] }) {
  if (!Array.isArray(sources) || sources.length === 0) return <p>No sources returned.</p>;
  return (
    <ul>
      {sources.map((s, i) => (
        <li key={i}>
          {String(s?.title ?? s?.source ?? s?.url ?? 'Source')}
          {s?.url ? ` — ${String(s.url)}` : ''}
          {s?.verified === false ? ' (unverified)' : ''}
          {s?.date ?? s?.fetchedDate ? ` — ${String(s?.date ?? s?.fetchedDate)}` : ''}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// SettingsFormPanel — load via GET, save via PUT (e.g. /me/settings).
// ---------------------------------------------------------------------------

export interface SettingsFormPanelProps extends SectionProps {
  title: string;
  description?: string;
  testId: string;
  loadUrl?: string;
  saveUrl: string;
  fields: FieldDef[];
  submitLabel?: string;
  savedText?: string;
}

export function SettingsFormPanel({
  userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false,
  title, description, testId, loadUrl, saveUrl, fields, submitLabel = 'Save settings', savedText = 'Saved.',
}: SettingsFormPanelProps) {
  const email = resolveEmail(userEmail);
  const [values, setValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(!skipInitialLoad && Boolean(loadUrl));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (skipInitialLoad || !loadUrl) return;
    setLoading(true);
    // GET /me re-issues the CSRF token (rotation): load it through the
    // shared UserApi.getMe() so the fresh token is stored (and concurrent
    // callers share one request). A raw fetch here would rotate the token
    // without storing it and break the next mutation (logout/settings)
    // with 403 csrf_failed — that is what the Kids Mode form did.
    const load: Promise<unknown> = loadUrl === '/me'
      ? new UserApi({ baseUrl, fetchFn }).getMe()
      : (fetchFn ?? fetch)(`${baseUrl}${loadUrl}`, { headers: authHeaders(csrfToken, 'GET') }).then((res) => readBody(res));
    load
      .then((body) => {
        const settings = ((body as { settings?: Record<string, unknown> } | null)?.settings ?? body ?? {}) as Record<string, unknown>;
        const next: Record<string, string> = {};
        for (const f of fields) {
          const v = settings[f.key];
          if (v === undefined) continue;
          next[f.key] = typeof v === 'boolean' ? (v ? 'on' : '') : String(v);
        }
        setValues((prev) => ({ ...next, ...prev }));
      })
      .catch(() => setError(BACKEND_UNAVAILABLE))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseUrl, loadUrl, skipInitialLoad]);

  async function save() {
    const doFetch = fetchFn ?? fetch;
    const body: Record<string, unknown> = { user_email: email };
    for (const f of fields) {
      if (f.type === 'checkbox') body[f.key] = values[f.key] === 'on';
      else if (values[f.key] !== undefined && values[f.key] !== '') body[f.key] = values[f.key];
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await doFetch(`${baseUrl}${saveUrl}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify(body),
      });
      const resp = await readBody(res);
      if (!res.ok || resp?.ok === false) {
        setError(resp?.error?.message ?? `Save nahi ho saka (server answered ${res.status}).`);
        return;
      }
      setSaved(true);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div data-testid={testId}>
      <h3>{title}</h3>
      {description ? <p>{description}</p> : null}
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {saved ? <p>{savedText}</p> : null}
      {fields.map((f) =>
        f.type === 'checkbox' ? (
          <label key={f.key}>
            <input
              type="checkbox"
              checked={values[f.key] === 'on'}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.checked ? 'on' : '' }))}
            />{' '}
            {f.label}
          </label>
        ) : f.options ? (
          <label key={f.key}>
            {f.label}
            <select value={values[f.key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}>
              <option value="">—</option>
              {f.options.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </label>
        ) : (
          <label key={f.key}>
            {f.label}
            <input
              type={f.type ?? 'text'}
              value={values[f.key] ?? ''}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              placeholder={f.placeholder ?? ''}
            />
          </label>
        ),
      )}
      <button type="button" onClick={() => void save()} disabled={saving}>
        {saving ? 'Saving…' : submitLabel}
      </button>
    </div>
  );
}

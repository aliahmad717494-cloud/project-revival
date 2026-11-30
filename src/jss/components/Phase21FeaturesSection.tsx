// @ts-nocheck
/**
 * Phase 21 Features section — 54 new features (22 Nov 2026).
 *
 * One generic panel for all 54: a category filter + feature list, and
 * per-feature forms rendered from the catalog (fields come from the
 * server catalog, so no per-feature UI code exists). Results render as
 * label/value lines plus an optional table plus a note.
 *
 * Record-backed features (logs/trackers) also offer a "save entry"
 * form; saved rows are the signed-in user's own and are listed under
 * the result with a delete button.
 *
 * Server contracts (phase21-routes.js):
 *   GET  /api/v1/phase21/catalog
 *   POST /api/v1/phase21/run            { feature, input }
 *   GET  /api/v1/phase21/records?feature=
 *   POST /api/v1/phase21/records        { feature, data }
 *   DELETE /api/v1/phase21/records/:id
 * A disabled feature answers 403 `feature_disabled` and the panel
 * shows the server's refusal; a spent Free-plan limit answers 429.
 * Nothing is invented client-side — every number shown comes from
 * the server response.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { PHASE21_CLIENT_CATALOG, PHASE21_RECORD_FORMS, type Phase21Feature, type Phase21Field } from '../modules/phase21/catalog';
import { authHeaders, BACKEND_UNAVAILABLE, readBody, resolveEmail, type SectionProps } from './_shared/SectionKit';
import { FeatureDisabledNotice, useFeatureVisibilityMap } from './tools/s3-shared';

// D2 (item 1): the 54 Phase 21 keys, for the visible-list gate. A key
// the server registry never had is never blocked by absence (fail
// open — the server still gates the run/records routes); a known key
// absent from the visible list renders disabled and can never run.
const P21_KEYS = PHASE21_CLIENT_CATALOG.map((f) => f.key);
const P21_LABELS: Record<string, string> = Object.fromEntries(
  PHASE21_CLIENT_CATALOG.map((f) => [f.key, f.name]),
);

const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;

function isValidJamaatTime(raw: unknown): boolean {
  return typeof raw === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.trim());
}

interface RunResult {
  ok?: boolean;
  title?: string;
  lines?: { label: string; value: string }[];
  table?: { headers: string[]; rows: string[][] };
  note?: string;
  source?: string;
  error?: { code?: string; message?: string };
}

const CATEGORIES = ['All', 'islamic', 'finance', 'health', 'automation', 'learning', 'travel', 'communication', 'business', 'system'];

function parseFieldValue(field: Phase21Field, raw: string): unknown {
  const v = raw.trim();
  if (field.type === 'json') {
    if (!v) return undefined;
    try { return JSON.parse(v); } catch { return { __invalidJson: true }; }
  }
  if (field.type === 'textarea' && (field.name === 'topics' || field.name === 'members' || field.name === 'chores' || field.name === 'staff' || field.name === 'shifts')) {
    return v ? v.split('\n').map((s) => s.trim()).filter(Boolean) : undefined;
  }
  if (field.type === 'number') return v === '' ? undefined : Number(v);
  return v === '' ? undefined : v;
}

export function Phase21FeaturesSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: SectionProps) {
  const email = resolveEmail(userEmail);
  const doFetch = fetchFn ?? fetch;
  const visibility = useFeatureVisibilityMap(P21_KEYS, P21_LABELS, { fetchFn, baseUrl, userEmail, skipInitialLoad });
  const isBlocked = useCallback(
    (key: string) => visibility[key]?.blocked === true,
    [visibility],
  );
  const blockedMessage = useCallback(
    (key: string) => visibility[key]?.message ?? null,
    [visibility],
  );
  const [category, setCategory] = useState('All');
  const [selected, setSelected] = useState<Phase21Feature | null>(null);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [saveInputs, setSaveInputs] = useState<Record<string, string>>({});
  const [result, setResult] = useState<RunResult | null>(null);
  const [records, setRecords] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const visible = useMemo(
    () => (category === 'All' ? PHASE21_CLIENT_CATALOG : PHASE21_CLIENT_CATALOG.filter((f) => f.category === category)),
    [category],
  );

  const loadRecords = useCallback(async (feature: string) => {
    try {
      const res = await doFetch(`${baseUrl}/phase21/records?feature=${encodeURIComponent(feature)}&user_email=${encodeURIComponent(email)}`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (res.ok && body?.ok) setRecords(Array.isArray(body.records) ? body.records : []);
      else setRecords([]);
    } catch { setRecords([]); }
  }, [baseUrl, csrfToken, doFetch, email]);

  useEffect(() => {
    if (skipInitialLoad || !selected) return;
    if (PHASE21_RECORD_FORMS[selected.key]) void loadRecords(selected.key);
  }, [selected, skipInitialLoad, loadRecords]);

  function pick(feature: Phase21Feature) {
    setSelected(feature);
    setInputs({});
    setSaveInputs({});
    setResult(null);
    setError(null);
    setNotice(null);
    setRecords([]);
  }

  async function run() {
    if (!selected) return;
    // D2: a hidden feature never runs — the server also refuses it,
    // but the panel must not even send the request.
    if (isBlocked(selected.key)) { setError(blockedMessage(selected.key) ?? 'This feature is not available for you right now.'); return; }
    setBusy(true); setError(null); setNotice(null);
    const input: Record<string, unknown> = {};
    for (const field of selected.fields) {
      const value = parseFieldValue(field, inputs[field.name] ?? '');
      if (value && typeof value === 'object' && (value as any).__invalidJson) {
        setError(`"${field.label}" is not valid JSON.`);
        setBusy(false);
        return;
      }
      if (value !== undefined) input[field.name] = value;
    }
    try {
      const res = await doFetch(`${baseUrl}/phase21/run`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ feature: selected.key, input, user_email: email }),
      });
      const body: RunResult | null = await readBody(res);
      if (!res.ok || !body?.ok) {
        setError(body?.error?.message || BACKEND_UNAVAILABLE);
        setResult(null);
      } else {
        setResult(body);
        if (PHASE21_RECORD_FORMS[selected.key]) void loadRecords(selected.key);
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally { setBusy(false); }
  }

  async function saveEntry() {
    if (!selected) return;
    const form = PHASE21_RECORD_FORMS[selected.key];
    if (!form) return;
    const data: Record<string, unknown> = {};
    for (const field of form) {
      let raw = saveInputs[field.name] ?? '';
      if (field.name === 'allergies') {
        data[field.name] = raw.split(',').map((s) => s.trim()).filter(Boolean);
        continue;
      }
      const value = parseFieldValue(field, raw);
      if (value !== undefined) data[field.name] = value;
    }
    // The server stamps `day` itself; the client never invents a date.
    if (selected.key === 'p21_tasbih_counter' && data.count === undefined) { setError('Enter a count to save.'); return; }
    // D2 (item 2): the Jamaat Times form is validated client-side
    // before it is sent — the server (D1) validates HH:MM + the prayer
    // enum too, but a garbage row must never leave this panel: a
    // jamaat reminder needs a real mosque name, a real prayer, and a
    // real HH:MM time to be scheduled and labelled.
    if (selected.key === 'p21_jamaat_times') {
      if (typeof data.mosque !== 'string' || data.mosque.trim() === '') { setError('Enter the mosque name — a jamaat time without a mosque cannot be labelled.'); return; }
      if (typeof data.prayer !== 'string' || !(PRAYERS as readonly string[]).includes(data.prayer)) { setError('Choose a prayer (Fajr, Dhuhr, Asr, Maghrib or Isha).'); return; }
      if (!isValidJamaatTime(data.time)) { setError('Enter the jamaat time as HH:MM (24-hour, e.g. 05:45).'); return; }
      data.mosque = (data.mosque as string).trim();
      data.time = (data.time as string).trim();
    }
    // D2: a hidden feature never saves either.
    if (isBlocked(selected.key)) { setError(blockedMessage(selected.key) ?? 'This feature is not available for you right now.'); return; }
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await doFetch(`${baseUrl}/phase21/records`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ feature: selected.key, data, user_email: email }),
      });
      const body = await readBody(res);
      if (!res.ok || !body?.ok) setError(body?.error?.message || BACKEND_UNAVAILABLE);
      else { setNotice('Saved.'); setSaveInputs({}); await loadRecords(selected.key); await run(); }
    } catch { setError(BACKEND_UNAVAILABLE); }
    finally { setBusy(false); }
  }

  async function deleteRecord(id: string) {
    try {
      const res = await doFetch(`${baseUrl}/phase21/records/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
        body: JSON.stringify({ user_email: email }),
      });
      if (res.ok && selected) { await loadRecords(selected.key); await run(); }
    } catch { /* deletion failure stays silent — the row is still listed */ }
  }

  const saveForm = selected ? PHASE21_RECORD_FORMS[selected.key] : null;

  return (
    <section aria-label="New features (Phase 21)">
      <h2>New Features</h2>
      <p>54 new tools and trackers — Qibla, savings goals, health logs, packing lists and more. Everything here is real: live values come from free sources, the rest is computed or saved by you.</p>
      <div role="tablist" aria-label="Categories">
        {CATEGORIES.map((c) => (
          <button key={c} type="button" role="tab" aria-selected={category === c} onClick={() => { setCategory(c); setSelected(null); setResult(null); }}>{c}</button>
        ))}
      </div>
      <ul>
        {visible.map((f) => {
          const blocked = isBlocked(f.key);
          return (
            <li key={f.key}>
              <button type="button" onClick={() => pick(f)} aria-pressed={selected?.key === f.key} disabled={blocked}>
                <strong>{f.name}</strong> — {f.description}
                {blocked ? ' — disabled by admin' : ''}
              </button>
            </li>
          );
        })}
      </ul>
      {selected && isBlocked(selected.key) ? (
        <div>
          <h3>{selected.name}</h3>
          <FeatureDisabledNotice message={blockedMessage(selected.key) ?? 'This feature is not available for you right now — the admin switched this feature off.'} />
        </div>
      ) : null}
      {selected && !isBlocked(selected.key) && (
        <div>
          <h3>{selected.name}</h3>
          <p>{selected.description}</p>
          {selected.fields.map((field) => (
            <label key={field.name}>
              {field.label}
              {field.type === 'select' ? (
                <select value={inputs[field.name] ?? ''} onChange={(e) => setInputs({ ...inputs, [field.name]: e.target.value })}>
                  <option value="">—</option>
                  {field.options?.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : field.type === 'textarea' ? (
                <textarea value={inputs[field.name] ?? ''} placeholder={field.placeholder} onChange={(e) => setInputs({ ...inputs, [field.name]: e.target.value })} />
              ) : (
                <input type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'} value={inputs[field.name] ?? ''} placeholder={field.placeholder} onChange={(e) => setInputs({ ...inputs, [field.name]: e.target.value })} />
              )}
            </label>
          ))}
          <button type="button" onClick={() => void run()} disabled={busy}>{busy ? 'Working…' : 'Run'}</button>
          {error && <p role="alert">{error}</p>}
          {notice && <p>{notice}</p>}
          {result && (
            <div>
              <h4>{result.title}</h4>
              <dl>
                {result.lines?.map((l, i) => (
                  <div key={i}><dt>{l.label}</dt><dd>{l.value}</dd></div>
                ))}
              </dl>
              {result.table && (
                <table>
                  <thead><tr>{result.table.headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
                  <tbody>{result.table.rows.map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
                </table>
              )}
              {result.source && <p>Source: {result.source}</p>}
              {result.note && <p>{result.note}</p>}
            </div>
          )}
          {saveForm && (
            <div>
              <h4>Save an entry</h4>
              {saveForm.map((field) => (
                <label key={field.name}>
                  {field.label}
                  {field.type === 'select' ? (
                    <select value={saveInputs[field.name] ?? ''} onChange={(e) => setSaveInputs({ ...saveInputs, [field.name]: e.target.value })}>
                      <option value="">—</option>
                      {field.options?.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : field.type === 'textarea' ? (
                    <textarea value={saveInputs[field.name] ?? ''} placeholder={field.placeholder} onChange={(e) => setSaveInputs({ ...saveInputs, [field.name]: e.target.value })} />
                  ) : (
                    <input type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'} value={saveInputs[field.name] ?? ''} placeholder={field.placeholder} onChange={(e) => setSaveInputs({ ...saveInputs, [field.name]: e.target.value })} />
                  )}
                </label>
              ))}
              <button type="button" onClick={() => void saveEntry()} disabled={busy}>Save entry</button>
              {records.length > 0 && (
                <ul>
                  {records.slice(0, 10).map((r) => (
                    <li key={r.id}>
                      {r.day ? `${r.day} — ` : ''}{Object.entries(r).filter(([k]) => !['id', 'createdAt', 'day'].includes(k)).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`).join(' · ')}
                      <button type="button" onClick={() => void deleteRecord(r.id)}>Delete</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

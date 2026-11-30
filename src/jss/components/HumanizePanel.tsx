// @ts-nocheck
/**
 * Humanize panel — "About me" (Big round, 18 Nov 2026; backlog §P P2).
 *
 * Client Panel: shows the warm greeting, the user's remembered name
 * + preferred language (editable), and the list of remembered facts
 * with delete buttons — plus the honest note that the app only
 * remembers what the user tells it. Nothing is invented: a fact
 * only appears here because the user told the app, and an empty
 * memory says so honestly.
 *
 * Server contract (server/lib/humanize-routes.js):
 *   GET    /api/v1/humanize/memory          own remembered facts
 *   POST   /api/v1/humanize/memory          { key, value }
 *   DELETE /api/v1/humanize/memory/:key     forget one fact
 *   GET    /api/v1/humanize/greeting?lang=&hour=&name=
 *
 * HONEST "not connected yet" state: if the coordinator has not wired
 * the routes yet, the server answers 404 (or the fetch fails) — the
 * panel then says so plainly instead of showing fake data. The
 * greeting is a best-effort extra: if it cannot load, the memory
 * section still works.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, resolveEmail, type SectionProps } from './_shared/SectionKit';

export interface HumanizeFact {
  key: string;
  value: string;
  updatedAt?: number;
}

export interface HumanizePanelProps extends SectionProps {
  // SectionProps: { userEmail, baseUrl, csrfToken, fetchFn, skipInitialLoad }
}

const LANGUAGE_OPTIONS = [
  { value: 'en', label: 'English' },
  { value: 'ur', label: 'Roman Urdu' },
  { value: 'ur-script', label: 'Urdu (اردو)' },
];

export function HumanizePanel({
  userEmail,
  baseUrl = getApiBaseUrl(),
  csrfToken,
  fetchFn,
  skipInitialLoad = false,
}: HumanizePanelProps) {
  const email = resolveEmail(userEmail);
  const [facts, setFacts] = useState<HumanizeFact[]>([]);
  const [greeting, setGreeting] = useState<string | null>(null);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notConnected, setNotConnected] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [langInput, setLangInput] = useState('en');
  const [factKey, setFactKey] = useState('');
  const [factValue, setFactValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    setNotConnected(false);
    try {
      const [memoryRes, greetingRes] = await Promise.all([
        doFetch(`${baseUrl}/humanize/memory`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/humanize/greeting?hour=${new Date().getHours()}`, {
          headers: authHeaders(csrfToken, 'GET'),
        }),
      ]);
      const memoryBody = await readBody(memoryRes);
      if (memoryRes.status === 404) {
        // Routes not wired yet — say so honestly, never fake data.
        setNotConnected(true);
        setFacts([]);
        setGreeting(null);
        return;
      }
      if (!memoryRes.ok) {
        setError(memoryBody?.error?.message ?? 'Could not load what the app remembers.');
      } else {
        const list: HumanizeFact[] = Array.isArray(memoryBody?.facts) ? memoryBody.facts : [];
        setFacts(list);
        const memory = memoryBody?.memory ?? {};
        setNameInput(typeof memory?.name === 'string' ? memory.name : '');
        setLangInput(
          typeof memory?.preferred_language === 'string' ? memory.preferred_language : 'en',
        );
      }
      if (greetingRes.ok) {
        const greetingBody = await readBody(greetingRes);
        if (typeof greetingBody?.greeting === 'string') setGreeting(greetingBody.greeting);
      }
      // A failed greeting is best-effort only: memory still works.
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function saveFact(key: string, value: string, label: string) {
    const k = key.trim();
    const v = value.trim();
    if (!k) {
      setError('Key likhain — for example "name".');
      return false;
    }
    if (!v) {
      setError('Value likhain — khali fact save nahi ho sakta.');
      return false;
    }
    if (k.length > 500 || v.length > 500) {
      setError('Key aur value 500 characters se zyada nahi ho sakte.');
      return false;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/humanize/memory`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ key: k, value: v }),
      });
      const data = await readBody(res);
      if (res.status === 404) {
        setNotConnected(true);
        return false;
      }
      if (!res.ok) {
        setError(data?.error?.message ?? 'Save nahi ho saka.');
        return false;
      }
      setNotice(label);
      await load();
      return true;
    } catch {
      setError(BACKEND_UNAVAILABLE);
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function deleteFact(key: string) {
    const doFetch = fetchFn ?? fetch;
    setDeletingKey(key);
    setError(null);
    setNotice(null);
    try {
      const res = await doFetch(`${baseUrl}/humanize/memory/${encodeURIComponent(key)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      if (res.status === 404) {
        setNotConnected(true);
        return;
      }
      if (!res.ok) {
        setError((await readBody(res))?.error?.message ?? 'Delete nahi ho saka.');
        return;
      }
      setNotice('Forgot it — ye baat ab yaad nahi rakhi jayegi.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setDeletingKey(null);
    }
  }

  return (
    <section aria-label="About me" data-testid="humanize-panel">
      <h2>About me</h2>
      <p>The app only remembers what you tell it.</p>
      {greeting ? <p role="status">{greeting}</p> : null}
      {loading ? <p>Loading…</p> : null}
      {notConnected ? (
        <p role="alert">
          Not connected yet — the humanize routes are not wired on this
          server yet, so nothing is shown here. No data is faked.
        </p>
      ) : null}
      {error && !notConnected ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}

      {!notConnected ? (
        <>
          <h3>Your name &amp; language</h3>
          <p>Signed in as {email}.</p>
          <label>
            Your name
            <input
              type="text"
              value={nameInput}
              maxLength={500}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Your name — as you want to be greeted"
            />
          </label>
          <label>
            Preferred language
            <select value={langInput} onChange={(e) => setLangInput(e.target.value)}>
              {LANGUAGE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              void (async () => {
                const savedName = await saveFact('name', nameInput, 'Name saved.');
                if (savedName) await saveFact('preferred_language', langInput, 'Name and language saved.');
              })();
            }}
          >
            {saving ? 'Saving…' : 'Save name & language'}
          </button>

          <h3>Things I remember about you</h3>
          {facts.length === 0 && !loading ? (
            <p>Nothing remembered yet — tell the app something and it will appear here.</p>
          ) : null}
          <ul>
            {facts.map((f) => (
              <li key={f.key}>
                <strong>{f.key}</strong>
                {': '}
                {f.value}
                {' '}
                <button
                  type="button"
                  onClick={() => void deleteFact(f.key)}
                  disabled={deletingKey === f.key}
                >
                  {deletingKey === f.key ? 'Forgetting…' : 'Forget'}
                </button>
              </li>
            ))}
          </ul>

          <h3>Remember something new</h3>
          <label>
            What to remember (key)
            <input
              type="text"
              value={factKey}
              maxLength={500}
              onChange={(e) => setFactKey(e.target.value)}
              placeholder="e.g. note:favourite-food"
            />
          </label>
          <label>
            Value
            <input
              type="text"
              value={factValue}
              maxLength={500}
              onChange={(e) => setFactValue(e.target.value)}
              placeholder="e.g. biryani"
            />
          </label>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              void (async () => {
                const saved = await saveFact(factKey, factValue, 'Remembered.');
                if (saved) {
                  setFactKey('');
                  setFactValue('');
                }
              })();
            }}
          >
            {saving ? 'Saving…' : 'Remember this'}
          </button>
          <p>Only what you type here is stored.</p>
        </>
      ) : null}
    </section>
  );
}

export default HumanizePanel;

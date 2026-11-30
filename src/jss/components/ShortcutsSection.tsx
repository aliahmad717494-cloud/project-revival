// @ts-nocheck
/**
 * Voice shortcuts section — client panel (MASTER FINAL BUILD, Stream 3).
 *
 * Spec: docs/NEXT-LEVEL-FEATURES-BACKLOG.md §E7 / §F5.
 *
 * "Create / Add New Shortcut": the client writes a phrase ("if I say
 * 'Hey Ali, good morning'") and the response ("then tell me this").
 * Shortcuts are stored PER CLIENT (GET/POST/DELETE /api/v1/shortcuts)
 * — one client's shortcuts never appear for another. Client self-add
 * needs NO admin permission. The voice turn matches them before the
 * generic parser (see src/modules/conversation/turn.ts).
 *
 * Talks to the REAL shortcuts routes. Mutations send the session
 * cookie (`credentials: 'same-origin'`) and the `X-CSRF-Token` header
 * when a `csrfToken` prop is supplied (App passes the user-session
 * token once Stream 2's login lands). A duplicate phrase shows the
 * server's 409 message; a failed load is honest, never fake data.
 */

import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';

export interface ShortcutView {
  id: string;
  phrase: string;
  response: string;
  createdAt: number;
}

interface Props {
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  baseUrl?: string;
  /** User-session CSRF token for mutations (App supplies it). */
  csrfToken?: string;
  /**
   * MASTER FINAL (Stream 7): App passes this so the voice turn
   * processor's shortcut list stays fresh when the user adds or
   * deletes a shortcut here (otherwise it would only refresh at the
   * next login). Optional — the section works without it.
   */
  onShortcutsChange?: (shortcuts: Array<{ phrase: string; response: string }>) => void;
}

export default function ShortcutsSection({ fetchFn, baseUrl = getApiBaseUrl(), csrfToken, onShortcutsChange }: Props) {
  const fetchImpl = fetchFn ?? fetch;
  const [shortcuts, setShortcuts] = useState<ShortcutView[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [phrase, setPhrase] = useState('');
  const [response, setResponse] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formOk, setFormOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchImpl(`${baseUrl}/shortcuts`, { credentials: 'same-origin' });
      if (!res.ok) {
        let message = 'Could not load your shortcuts.';
        try {
          const body = (await res.json()) as { error?: { message?: string } };
          if (body?.error?.message) message = body.error.message;
        } catch { /* keep the default */ }
        setLoadError(message);
        return;
      }
      const data = (await res.json()) as { shortcuts?: ShortcutView[] };
      const next = Array.isArray(data.shortcuts) ? data.shortcuts : [];
      setShortcuts(next);
      onShortcutsChange?.(next);
    } catch {
      setLoadError('Chat backend unavailable — the backend could not be reached. Please try again later.');
    } finally {
      setLoading(false);
    }
  }, [fetchImpl, baseUrl]);

  useEffect(() => {
    void load();
  }, [load]);

  async function create(): Promise<void> {
    setSaving(true);
    setFormError(null);
    setFormOk(null);
    try {
      const res = await fetchImpl(`${baseUrl}/shortcuts`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
        },
        body: JSON.stringify({ phrase, response }),
      });
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | ShortcutView | null;
      if (!res.ok) {
        setFormError((data as { error?: { message?: string } })?.error?.message ?? 'Could not save the shortcut.');
        return;
      }
      setPhrase('');
      setResponse('');
      setFormOk('Shortcut saved — say the phrase after “Hey Ali” and it will answer with your response.');
      await load();
    } catch {
      setFormError('Chat backend unavailable — the backend could not be reached. Please try again later.');
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string): Promise<void> {
    setFormError(null);
    try {
      const res = await fetchImpl(`${baseUrl}/shortcuts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: csrfToken ? { 'X-CSRF-Token': csrfToken } : {},
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        setFormError(data?.error?.message ?? 'Could not delete the shortcut.');
        return;
      }
      await load();
    } catch {
      setFormError('Chat backend unavailable — the backend could not be reached. Please try again later.');
    }
  }

  if (loading) return <section aria-label="Voice shortcuts"><p>Loading your shortcuts…</p></section>;
  if (loadError) {
    return (
      <section aria-label="Voice shortcuts">
        <h2>Voice shortcuts</h2>
        <p role="alert">{loadError}</p>
        <button type="button" onClick={() => void load()}>Try again</button>
      </section>
    );
  }

  return (
    <section aria-label="Voice shortcuts">
      <h2>Voice shortcuts</h2>
      <p>One phrase runs your answer.</p>
      <ul>
        {shortcuts.map((s) => (
          <li key={s.id}>
            <span data-testid={`shortcut-phrase-${s.id}`}>“{s.phrase}”</span>
            {' → '}
            <span>{s.response}</span>
            {' '}
            <button type="button" data-testid={`shortcut-delete-${s.id}`} onClick={() => void remove(s.id)}>
              Delete
            </button>
          </li>
        ))}
        {shortcuts.length === 0 ? <li>No shortcuts yet — create your first one below.</li> : null}
      </ul>
      <h3>Create / Add New Shortcut</h3>
      <label htmlFor="shortcut-phrase">
        If I say…
        <input
          id="shortcut-phrase"
          data-testid="shortcut-phrase"
          type="text"
          value={phrase}
          onChange={(e) => setPhrase(e.target.value)}
          placeholder="good morning"
        />
      </label>
      <label htmlFor="shortcut-response">
        Then tell me…
        <textarea
          id="shortcut-response"
          data-testid="shortcut-response"
          value={response}
          onChange={(e) => setResponse(e.target.value)}
          placeholder="Good morning! Here is your briefing."
        />
      </label>
      <button type="button" data-testid="shortcut-create" onClick={() => void create()} disabled={saving}>
        {saving ? 'Saving…' : 'Create shortcut'}
      </button>
      {formOk ? <p role="status">{formOk}</p> : null}
      {formError ? <p role="alert">{formError}</p> : null}
    </section>
  );
}

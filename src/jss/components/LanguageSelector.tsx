// @ts-nocheck
/**
 * Per-user language choice (MASTER FINAL BUILD, Stream 1 — Language).
 *
 * Backlog §A3 / §E2 #4: a VISIBLE language option in the Client Panel —
 * the user picks one of the six languages and the choice is SAVED.
 * Saving goes to PUT /api/v1/me/settings { language } (Stream 2 owns
 * that endpoint) and, in parallel, to localStorage on this device, so
 * the choice survives even if the server endpoint is not there yet or
 * the save fails. The server is the source of truth once it answers;
 * until then the local copy is used and the UI says so honestly —
 * it never claims the server saved a choice it did not.
 *
 * Answering in the user's language is the pipeline's job (identity
 * block + detectLanguage); this component is only the choice + save.
 */
import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { EXTENDED_LANGUAGE_IDS, LANGUAGE_REGISTRY, type ExtendedLanguageId } from '../modules/language/registry';

export const LANGUAGE_CHOICE_KEY = 'ali-ai-voice-agent.language.v1';

export interface LanguageSelectorProps {
  /** Current language (controlled). Defaults to the saved choice / 'en'. */
  value?: ExtendedLanguageId;
  /** Called whenever the user picks a language (before the save completes). */
  onChange?: (language: ExtendedLanguageId) => void;
  /** fetch implementation (tests inject a mock; defaults to global fetch). */
  fetchFn?: typeof fetch;
  /** API base, default '/api/v1'. */
  baseUrl?: string;
}

export function loadSavedLanguage(): ExtendedLanguageId | null {
  try {
    const raw = localStorage.getItem(LANGUAGE_CHOICE_KEY);
    if (raw && (EXTENDED_LANGUAGE_IDS as string[]).includes(raw)) return raw as ExtendedLanguageId;
  } catch { /* storage unavailable — no saved choice */ }
  return null;
}

export function saveLanguageLocally(language: ExtendedLanguageId): void {
  try {
    localStorage.setItem(LANGUAGE_CHOICE_KEY, language);
  } catch { /* storage unavailable — server save is the fallback */ }
}

export default function LanguageSelector({ value, onChange, fetchFn, baseUrl = getApiBaseUrl() }: LanguageSelectorProps) {
  const [language, setLanguage] = useState<ExtendedLanguageId>(value ?? loadSavedLanguage() ?? 'en');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'local-only' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (value) setLanguage(value);
  }, [value]);

  async function pick(next: ExtendedLanguageId) {
    if (next === language && status === 'saved') return;
    setLanguage(next);
    setStatus('saving');
    setError(null);
    onChange?.(next);
    saveLanguageLocally(next);
    const doFetch = fetchFn ?? fetch;
    try {
      const res = await doFetch(`${baseUrl}/me/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: next }),
      });
      if (res.ok) {
        setStatus('saved');
        return;
      }
      if (res.status === 404) {
        // Stream 2's endpoint is not live yet — the local save stands.
        setStatus('local-only');
        setError('Server language settings are not available yet — your choice is saved on this device only.');
        return;
      }
      setStatus('error');
      setError(`Could not save the language on the server (HTTP ${res.status}) — your choice is saved on this device only.`);
    } catch (e) {
      setStatus('error');
      setError(`Could not reach the server (${e instanceof Error ? e.message : 'network error'}) — your choice is saved on this device only.`);
    }
  }

  return (
    <section aria-label="Language">
      <label htmlFor="ali-language-select">
        <span>Language</span>{' '}
        <select
          id="ali-language-select"
          value={language}
          onChange={(e) => void pick(e.target.value as ExtendedLanguageId)}
        >
          {EXTENDED_LANGUAGE_IDS.map((id) => (
            <option key={id} value={id}>
              {LANGUAGE_REGISTRY[id].displayName} ({LANGUAGE_REGISTRY[id].nativeName})
            </option>
          ))}
        </select>
      </label>
      <small>
        {status === 'saving' && 'Saving…'}
        {status === 'saved' && 'Saved — the assistant will answer in this language.'}
        {status === 'local-only' && 'Saved on this device only.'}
        {status === 'idle' && 'The assistant answers in the language you choose here.'}
      </small>
      {error && status !== 'local-only' && <p role="alert">{error}</p>}
      {error && status === 'local-only' && <p>{error}</p>}
    </section>
  );
}

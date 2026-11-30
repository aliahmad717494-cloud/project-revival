// @ts-nocheck
/**
 * Client AI Chat (Stream 6) — new section 14 in the Client Panel.
 *
 * A clean text chat over the existing HttpAiProviderClient (design §3.1):
 * message input, send button, AI response area, loading indicator, daily
 * messages used / remaining, chat limit notice, and the selected language
 * from the existing 6-language system (passed in as a prop — this
 * component creates no second language system).
 *
 * What the user is NEVER shown: the API provider, the model, or any API
 * key. The HttpAiProviderClient response carries a model id internally;
 * it is deliberately not rendered here. (UI/UX transformation, 23 Nov
 * 2026, Agent B: the former keyless-default exception that named the
 * provider is removed — the panel now only ever says "Connected" /
 * "Not connected" about the service, never a provider or model name.)
 *
 * Honesty (binding):
 * - Backend down or unconfigured → a short friendly "service is
 *   unavailable" / "not configured yet" state, never a fake reply.
 * - A policy-blocked reply shows the server's exact message verbatim
 *   (the HTTP client carries it through unchanged).
 * - A limit-reached reply shows the server's daily-limit message.
 * - Loading / error states are visible, never silently swallowed.
 * - Usage counts come from GET /api/v1/limits/users/:email (the server
 *   is the source of truth for counting); when no Admin-assigned email
 *   exists, the shared device identity is used and the panel says so.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getApiBaseUrl, getBackendUnavailableMessage } from '../modules/config';
import {
  BACKEND_UNAVAILABLE_MESSAGE,
  HttpAiProviderClient,
  LOCAL_DEVICE_EMAIL,
  probeChatBackend,
  resetProbeCache,
} from '../modules/ai/http-client';
import { ChatAdminApi } from '../modules/ai/admin-api';
import { ANSWER_LAYER_LABELS, type AnswerLayer } from '../modules/ai/answer-layers';
import { LANGUAGE_REGISTRY, type LanguageId } from '../modules/language/registry';
import type { AiRequest } from '../modules/ai/types';
import './_shared/premium-forms.css';

export const CHAT_LIMIT_MESSAGE = 'Daily chat limit reached. Try again tomorrow.';

/** Friendly client-facing message when the chat backend cannot be reached. */
export const CHAT_UNAVAILABLE_MESSAGE = 'The service is unavailable right now. Please try again.';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: number;
  /** True when this assistant message is the server's verbatim policy/limit wording. */
  verbatim?: boolean;
  /** Local-first layer that actually produced this assistant reply (Stream 3). */
  answerLayer?: AnswerLayer;
}

interface Props {
  /** Admin-assigned email; null = none assigned (shared device identity). */
  userEmail: string | null;
  /** Selected language from the existing 6-language system. */
  language: LanguageId;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

type BackendState = 'checking' | 'down' | 'unconfigured' | 'ready';

interface Quota {
  usedToday: number;
  remainingToday: number;
  effectiveDailyLimit: number;
}

function uid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function AiChatPanel({ userEmail, language, fetchFn, baseUrl }: Props) {
  const effectiveEmail = userEmail ?? LOCAL_DEVICE_EMAIL;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [backendState, setBackendState] = useState<BackendState>('checking');
  const [quota, setQuota] = useState<Quota | null>(null);
  const [quotaNote, setQuotaNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const historyRef = useRef<ChatMessage[]>([]);
  historyRef.current = messages;

  const refreshBackend = useCallback(async () => {
    resetProbeCache();
    const probe = await probeChatBackend(baseUrl ?? getApiBaseUrl(), fetchFn ?? fetch);
    if (!probe.reachable) {
      setBackendState('down');
      return;
    }
    setBackendState(probe.configured ? 'ready' : 'unconfigured');
  }, [baseUrl, fetchFn]);

  const refreshQuota = useCallback(async () => {
    if (!userEmail) {
      // No Admin-assigned email: the server has no per-user row to read
      // for a named user, and the shared device identity is not a user
      // row either — say so instead of inventing a count.
      setQuota(null);
      setQuotaNote(`No Admin-assigned email yet — messages count under the shared device identity (${LOCAL_DEVICE_EMAIL}), so a per-user remaining count is not shown here. Ask the Admin to assign your email.`);
      return;
    }
    try {
      const api = new ChatAdminApi({ baseUrl, fetchFn });
      const row = await api.getUserLimit(userEmail);
      setQuota({ usedToday: row.usedToday, remainingToday: row.remainingToday, effectiveDailyLimit: row.effectiveDailyLimit });
      setQuotaNote(null);
    } catch {
      // Quota is advisory display only — a failed quota read must not
      // block chatting; the server still enforces the real limit.
      setQuota(null);
      setQuotaNote('Daily usage could not be read from the server just now — the server still enforces your limit when you send.');
    }
  }, [baseUrl, fetchFn, userEmail]);

  useEffect(() => {
    void refreshBackend();
    void refreshQuota();
  }, [refreshBackend, refreshQuota]);

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || sending) return;
    if (backendState !== 'ready') return;
    setError(null);
    const userMsg: ChatMessage = { id: uid(), role: 'user', text, at: Date.now() };
    const nextHistory = [...historyRef.current, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSending(true);
    try {
      const client = new HttpAiProviderClient({ userEmail: effectiveEmail, fetchFn });
      const req: AiRequest = {
        messages: nextHistory.slice(-20).map((m) => ({ role: m.role, text: m.text })),
        lang: language,
        context: {
          turns: nextHistory.slice(-20).map((m) => ({ role: m.role, text: m.text, at: m.at })),
          lastIntent: null,
          pendingConfirmation: null,
        },
      };
      const res = await client.chat(req);
      if (res.ok) {
        // The provider/model that answered is never shown to the user.
        // The LAYER that answered is shown (Stream 3): it names no
        // provider and no model, only where the answer came from.
        setMessages((m) => [...m, { id: uid(), role: 'assistant', text: res.text, at: Date.now(), answerLayer: res.answerLayer ?? 'api' }]);
      } else {
        // The client's failure message IS the server's wording (policy
        // block verbatim, daily-limit message) — display it as the reply,
        // never substitute our own text. The one exception is the
        // backend-down message, which is shown as the short friendly
        // client-facing line instead of the raw backend wording.
        setMessages((m) => [...m, {
          id: uid(),
          role: 'assistant',
          text: res.message === BACKEND_UNAVAILABLE_MESSAGE || res.message === getBackendUnavailableMessage() ? CHAT_UNAVAILABLE_MESSAGE : res.message,
          at: Date.now(),
          verbatim: true,
        }]);
        if (res.error === 'offline') setBackendState('down');
      }
    } catch {
      setError('The AI service is unavailable right now.');
    } finally {
      setSending(false);
      void refreshQuota();
      void refreshBackend();
    }
  }, [input, sending, backendState, effectiveEmail, fetchFn, language, refreshQuota, refreshBackend]);

  const langLabel = LANGUAGE_REGISTRY[language]?.displayName ?? language;
  const limitReached = quota !== null && quota.remainingToday <= 0;

  return (
    <div className="ai-chat-panel">
      <p className="privacy-note">
        Language: <strong>{langLabel}</strong> — change it in section 6, Language Settings.
      </p>

      {backendState === 'checking' && <p className="privacy-note" role="status">Checking the chat backend…</p>}
      {backendState === 'down' && (
        <p className="notice notice-error" role="status">{CHAT_UNAVAILABLE_MESSAGE}</p>
      )}
      {backendState === 'unconfigured' && (
        <p className="notice notice-info" role="status">
          AI chat is not configured yet — no provider is connected on the chat server.
        </p>
      )}

      <p className="live-row">
        <span>Daily messages used:</span>{' '}
        <strong>{quota ? `${quota.usedToday} of ${quota.effectiveDailyLimit}` : '—'}</strong>
        {quota && <> · <span>Remaining:</span> <strong>{quota.remainingToday}</strong> — resets tomorrow</>}
      </p>
      {quotaNote && <p className="privacy-note">{quotaNote}</p>}
      {limitReached && (
        <p className="notice notice-error" role="status">{CHAT_LIMIT_MESSAGE}</p>
      )}

      <ul className="transcript-list" aria-label="AI chat messages" aria-live="polite">
        {messages.length === 0 && backendState === 'ready' && (
          <li><small>No messages yet — type a question below.</small></li>
        )}
        {messages.map((m) => (
          <li key={m.id}>
            <strong>{m.role === 'user' ? 'You' : 'Ali AI'}:</strong> {m.text}{' '}
            <time>{new Date(m.at).toLocaleTimeString()}</time>
            {m.role === 'assistant' && m.answerLayer && (
              <small> — {ANSWER_LAYER_LABELS[m.answerLayer]}</small>
            )}
          </li>
        ))}
        {sending && (
          <li role="status" aria-label="AI is thinking">
            <strong>Ali AI:</strong> Thinking…
          </li>
        )}
      </ul>

      {error && <p className="notice notice-error" role="status">{error}</p>}

      <div className="add-phrase-row pf-actions">
        <input
          className="pf-input"
          style={{ flex: 1, minWidth: 160 }}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void send(); }}
          placeholder={backendState === 'ready' ? 'Type a message…' : 'Chat unavailable'}
          aria-label="Chat message"
          disabled={sending || backendState !== 'ready' || limitReached}
        />
        <button className="btn primary" onClick={() => void send()} disabled={sending || backendState !== 'ready' || limitReached || input.trim() === ''}>
          {sending ? 'Sending…' : 'Send'}
        </button>
      </div>
      {limitReached && <small>Send is disabled until the daily limit resets tomorrow.</small>}
    </div>
  );
}

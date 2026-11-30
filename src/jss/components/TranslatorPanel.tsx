// @ts-nocheck
/**
 * Translator panel — turn-by-turn in-app translation (Stream 4,
 * Master Final Build, §F8 #5).
 *
 * Speak (or type) in one language, hear/read it in the client's set
 * language, and speak it aloud. Server route: POST /api/v1/translate
 * (MyMemory free API first, AI-router fallback — the result says
 * which one translated it).
 *
 * PLATFORM HONESTY: translating live DURING a phone/video call is
 * APK-only. This panel does turn-by-turn translation INSIDE the app
 * and says so on screen — it never claims to translate an ongoing
 * call.
 */
import { useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { LOCAL_DEVICE_EMAIL } from '../modules/ai/http-client';

/** The six full-coverage languages only — the "Speak aloud" step needs
 *  a speech locale per language (SPEECH_LOCALES below) and the reply
 *  templates only exist for these six. The other 44 registry languages
 *  are core-strings-only and have no translator speech locale yet; the
 *  picker does not list a language it cannot speak aloud. Labels carry
 *  the native name (Phase 10, 22 Nov 2026) so the language is findable
 *  in its own script; native names are from the language registry. */
export const TRANSLATOR_LANGS = [
  { id: 'en', label: 'English' },
  { id: 'ur', label: 'Urdu (اردو)' },
  { id: 'pa', label: 'Punjabi (پنجابی / ਪੰਜਾਬੀ)' },
  { id: 'hi', label: 'Hindi (हिन्दी)' },
  { id: 'ar', label: 'Arabic (العربية)' },
  { id: 'it', label: 'Italian (Italiano)' },
] as const;

const SPEECH_LOCALES: Record<string, string> = {
  en: 'en-US', ur: 'ur-PK', pa: 'pa-IN', hi: 'hi-IN', ar: 'ar-SA', it: 'it-IT',
};

export interface TranslatorPanelProps {
  userEmail?: string | null;
  baseUrl?: string;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  /** Initial target language (the client's set language). */
  initialTarget?: string;
}

export function speakAloud(text: string, lang: string): boolean {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return false;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = SPEECH_LOCALES[lang] ?? 'en-US';
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export default function TranslatorPanel({
  userEmail = LOCAL_DEVICE_EMAIL,
  baseUrl = getApiBaseUrl(),
  fetchFn,
  initialTarget = 'ur',
}: TranslatorPanelProps) {
  const [text, setText] = useState('');
  const [from, setFrom] = useState('en');
  const [to, setTo] = useState(initialTarget);
  const [result, setResult] = useState<string | null>(null);
  const [via, setVia] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [spoken, setSpoken] = useState(false);

  async function translate() {
    const trimmed = text.trim();
    if (!trimmed) {
      setError('Pehle kuch likhain ya bolain — tarjuma karne ke liye text chahiye.');
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    setVia(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/translate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed, from, to, userEmail: userEmail ?? LOCAL_DEVICE_EMAIL }),
      });
      const body = (await res.json()) as {
        ok?: boolean; text?: string; via?: string; message?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(body?.error?.message ?? 'Tarjuma nahi ho saka.');
        return;
      }
      if (body.ok && typeof body.text === 'string') {
        setResult(body.text);
        setVia(body.via ?? null);
      } else {
        setError(body.message ?? 'Tarjuma nahi ho saka — translation service available nahi hai.');
      }
    } catch {
      setError('Chat backend unavailable — kuch der baad dobara koshish karain.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Translator" data-testid="translator-panel">
      <h2>Translator</h2>
      <p>
        Turn-by-turn tarjuma — is app ke andar. Live call ke doran tarjuma
        sirf APK mein hota hai; web par ye panel bol kar ya likh kar
        tarjuma karta hai.
      </p>
      <label>
        From
        <select value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Source language">
          {TRANSLATOR_LANGS.map((l) => (
            <option key={l.id} value={l.id}>{l.label}</option>
          ))}
        </select>
      </label>
      <label>
        To
        <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Target language">
          {TRANSLATOR_LANGS.map((l) => (
            <option key={l.id} value={l.id}>{l.label}</option>
          ))}
        </select>
      </label>
      <label>
        Text
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type or speak the text to translate…"
          rows={3}
          aria-label="Text to translate"
        />
      </label>
      <button type="button" onClick={translate} disabled={busy}>
        {busy ? 'Tarjuma ho raha hai…' : 'Translate'}
      </button>
      {error ? <p role="alert">{error}</p> : null}
      {result !== null ? (
        <div>
          <p data-testid="translation-result">{result}</p>
          {via === 'router' ? (
            <p>Router se tarjuma hua.</p>
          ) : via === 'mymemory' ? (
            <p>MyMemory (free) se tarjuma hua.</p>
          ) : null}
          <button
            type="button"
            onClick={() => { setSpoken(speakAloud(result, to)); }}
          >
            Speak aloud
          </button>
          {spoken ? null : <span />}
        </div>
      ) : null}
    </section>
  );
}

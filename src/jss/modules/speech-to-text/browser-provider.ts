// @ts-nocheck
/** Browser Web Speech API provider (free, built into Chrome/Edge/Safari).
 *  Urdu (ur-PK) support depends on the browser/OS speech service — see
 *  modules/speech-to-text/locales.ts. Chrome's implementation is cloud-backed,
 *  so it needs internet.
 *
 *  Improvements over Phase 1:
 *  - `start()` accepts an ordered locale list (via `locales` option): for
 *    mixed Urdu-English it tries ur-PK first, then en-US when the browser
 *    reports the language unsupported / the service unreachable. Each
 *    attempt is bounded — a locale is never retried, and a user-facing
 *    error (denied mic, no speech) is never masked by a retry.
 *  - Raw error strings are classified with `classifySttError` so the app
 *    always receives a typed SpeechToTextError, including
 *    'language-not-supported' and 'service-not-allowed' which Phase 1
 *    passed through untyped (the UI then showed a generic fallback).
 *  - `isActive` exposes whether a recognition is running, so callers can
 *    avoid double-starting it.
 */
import type { SpeechRecognitionResult, SpeechToTextError, SpeechToTextProvider } from './types';
import { classifySttError, isLocaleRetryable } from './locales';

type RecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<{ 0: { transcript: string; confidence: number }; isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

function getCtor(): RecognitionCtor | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as RecognitionCtor | null;
}

export interface SttStartOptions {
  /** Ordered locales to attempt; defaults to [lang]. */
  locales?: string[];
}

export class BrowserSpeechToText implements SpeechToTextProvider {
  readonly id = 'browser-web-speech';
  readonly label = 'Browser Web Speech API';
  readonly requiresInternet = true; // Chrome routes recognition through Google's cloud service
  private recognition: InstanceType<RecognitionCtor> | null = null;

  get isSupported(): boolean {
    return getCtor() !== null;
  }

  get isActive(): boolean {
    return this.recognition !== null;
  }

  start(lang: string, callbacks: {
    onResult: (r: SpeechRecognitionResult) => void;
    onError: (error: SpeechToTextError) => void;
    onEnd: () => void;
  }, options?: SttStartOptions): void {
    const Ctor = getCtor();
    if (!Ctor) { callbacks.onError('not-supported'); return; }
    const locales = (options?.locales?.length ? options.locales : [lang]).filter(Boolean);
    this.abort();
    this.startWithLocale(Ctor, locales, 0, callbacks);
  }

  private startWithLocale(
    Ctor: RecognitionCtor,
    locales: string[],
    index: number,
    callbacks: {
      onResult: (r: SpeechRecognitionResult) => void;
      onError: (error: SpeechToTextError) => void;
      onEnd: () => void;
    },
  ): void {
    const rec = new Ctor();
    rec.lang = locales[index];
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const last = e.results[e.results.length - 1];
      if (!last) return;
      callbacks.onResult({
        transcript: last[0].transcript,
        isFinal: last.isFinal,
        confidence: typeof last[0].confidence === 'number' ? last[0].confidence : 0,
        // The locale that produced this result — language detection
        // (modules/language/detect.ts) reads it first. When the chain
        // retries after a locale error, later results carry the new locale.
        locale: locales[index],
      });
    };
    rec.onerror = (e) => {
      const code = classifySttError(e.error || 'unknown');
      // Retry the next locale only for locale/service errors, and only once
      // per remaining locale. A denied mic or silence is reported, not retried.
      if (isLocaleRetryable(code) && index + 1 < locales.length) {
        this.recognition = null;
        this.startWithLocale(Ctor, locales, index + 1, callbacks);
        return;
      }
      callbacks.onError(code);
    };
    rec.onend = () => { this.recognition = null; callbacks.onEnd(); };
    this.recognition = rec;
    try { rec.start(); } catch { this.recognition = null; callbacks.onError('unknown'); }
  }

  stop(): void { try { this.recognition?.stop(); } catch { /* ignore */ } }
  abort(): void { try { this.recognition?.abort(); } catch { /* ignore */ } this.recognition = null; }
}

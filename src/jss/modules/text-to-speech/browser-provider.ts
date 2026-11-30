// @ts-nocheck
/** Browser SpeechSynthesis provider (free, built in). Voice quality and Urdu
 *  voices depend on the OS/browser installed voices — see
 *  modules/text-to-speech/voices.ts. No browser guarantees an Urdu voice,
 *  or the same voice across browsers.
 *
 *  Queued, chunked speaking (ULTIMATE MASTER, design §5.4 / C-51):
 *  a reply is split into sentence/clause chunks (see
 *  `modules/text-to-speech/chunker.ts`, max ~180 chars/chunk) and spoken
 *  sequentially through a small queue. `onEnd` fires only when the LAST
 *  chunk ends, so the Chrome long-utterance stall is worked around
 *  instead of merely documented. `cancel()` clears the whole queue AND
 *  cancels the current utterance — it is the interruption primitive, and
 *  `speechSynthesis.cancel()` + App's `speakTokenRef` invalidation keep
 *  working exactly as before.
 *
 *  Voice (§AM, 22 Nov 2026 — variety correction ~05:12 PKT): every
 *  chunk is spoken with the DEFAULT adult-man voice (slot 1) unless
 *  the user saved another voice — see `selectVariedVoice` in
 *  `modules/text-to-speech/voice-types.ts`. The saved voice wins
 *  when it still exists, any type (man, woman, child); otherwise
 *  the adult-man default for the reply language. When no adult-man
 *  voice matches, null means the browser default speaks and the UI
 *  says so honestly — never a wrong-language voice. The APK has no
 *  native Android TTS, so its WebView speaks through this same
 *  provider; one path serves web + APK.
 *
 *  Interruption (design §5.4, Decisions Q4/Q6): `interrupt(reason)`
 *  cancels the queue + current utterance and reports the interruption
 *  (reason + chunk index at interruption) via the `onInterruption`
 *  callback and `getStatus().lastInterruption`, so the App /
 *  integration stream can log a `tts-interrupted` event and transition
 *  state. Per-chunk `ttsStartedAt`/`ttsEndedAt` timestamps are exposed
 *  on `getStatus()` so diagnostics can flag echo suspects (a barge-in
 *  that overlapped TTS output vs one that followed it).
 *
 *  Clamps (C-19/C-21/C-22): rate and volume go through S1's validators
 *  (`validateSpeechRate` / `validateVolume` in
 *  `modules/settings/validation.ts`) — the single source of truth. No
 *  bounds are inlined here. Rate outside 0.5–2 is applied as chosen
 *  with a warning (the browser may clamp/ignore it); volume above 1 is
 *  capped at 1 with the warning "capped at 100% by the browser";
 *  non-finite rate/volume keeps the previous value (1) with a warning.
 *  Warnings/rejections are recorded in the validation notice queue
 *  (`recordOutcomeNotices`) for the UI / history — never silent.
 *
 *  Errors are never swallowed: a speech-synthesis failure surfaces via
 *  `onError` with the real error code, and a chunk that fails fails the
 *  whole reply (it never silently skips to the next chunk) — unless the
 *  failure is the interruption itself (`cancelled`/`interrupted` after
 *  an explicit `cancel()`/`interrupt()`), which is the expected path.
 */
import type { TextToSpeechProvider } from './types';
import { selectVariedVoice } from './voice-types';
import { chunkReply, type TtsChunk } from './chunker';
import {
  recordOutcomeNotices,
  validateSpeechRate,
  validateVolume,
} from '../settings/validation';

/** Why speaking stopped early. Mirrors the App-side `tts-interrupted` event reasons. */
export type TtsInterruptReason = 'mic-tap' | 'stop-phrase' | 'wake-phrase' | 'timeout';

export interface TtsInterruption {
  reason: TtsInterruptReason;
  /** Index of the chunk being spoken when the interruption landed (-1 if none was). */
  chunkIndex: number;
  /** Text of the chunk being spoken when the interruption landed ('' if none was). */
  chunkText: string;
  /** Total chunks in the interrupted reply. */
  totalChunks: number;
  at: number;
}

export interface TtsChunkTiming {
  index: number;
  /** Wall-clock ms when the provider started speaking this chunk. */
  startedAt: number;
  /** Wall-clock ms when this chunk ended, or null while it is still speaking. */
  endedAt: number | null;
}

export interface TtsStatus {
  speaking: boolean;
  paused: boolean;
  /** Index of the chunk currently being spoken (-1 when idle). */
  currentChunkIndex: number;
  totalChunks: number;
  /** Wall-clock ms when the reply started (first chunk), or null when idle. */
  ttsStartedAt: number | null;
  /** Wall-clock ms when the reply ended (last chunk), or null while speaking. */
  ttsEndedAt: number | null;
  chunkTimings: TtsChunkTiming[];
  lastInterruption: TtsInterruption | null;
}

export interface TtsSpeakOptions {
  rate: number;
  lang: string;
  voiceName: string | null;
  /** 0–1, default 1. */
  volume?: number;
  onEnd: () => void;
  onError: (error: string) => void;
  /** Fired when a chunk starts speaking (echo diagnostics + 7-state transitions). */
  onChunk?: (chunk: TtsChunk, index: number) => void;
  /** Fired when `interrupt()` stops a reply mid-flight. */
  onInterruption?: (interruption: TtsInterruption) => void;
}

export class BrowserTextToSpeech implements TextToSpeechProvider {
  readonly id = 'browser-speech-synthesis';
  readonly label = 'Browser SpeechSynthesis';
  readonly requiresInternet = false; // local voices work offline; some cloud voices need internet

  private chunks: TtsChunk[] = [];
  private currentIndex = -1;
  private currentOpts: TtsSpeakOptions | null = null;
  private paused = false;
  private timings: TtsChunkTiming[] = [];
  private replyStartedAt: number | null = null;
  private replyEndedAt: number | null = null;
  private lastInterruption: TtsInterruption | null = null;
  /** Generation guard: stale utterance callbacks (e.g. an `onend` fired
   *  after `cancel()`) are ignored when their generation is not current. */
  private generation = 0;

  get isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }
  get isSpeaking(): boolean {
    return this.isSupported && window.speechSynthesis.speaking;
  }

  /** Index of the chunk currently being spoken (-1 when idle). */
  currentChunkIndex(): number {
    return this.currentIndex;
  }

  /** Live status for diagnostics / the integration stream (echo suspects, state transitions). */
  getStatus(): TtsStatus {
    return {
      speaking: this.currentIndex >= 0,
      paused: this.paused,
      currentChunkIndex: this.currentIndex,
      totalChunks: this.chunks.length,
      ttsStartedAt: this.replyStartedAt,
      ttsEndedAt: this.replyEndedAt,
      chunkTimings: this.timings.map((t) => ({ ...t })),
      lastInterruption: this.lastInterruption ? { ...this.lastInterruption } : null,
    };
  }

  listVoices(): SpeechSynthesisVoice[] {
    if (!this.isSupported) return [];
    return window.speechSynthesis.getVoices();
  }

  speak(text: string, opts: TtsSpeakOptions): void {
    if (!this.isSupported) { opts.onError('not-supported'); return; }
    // A new reply supersedes any in-flight one (same as before: cancel
    // before speak). This is a supersede, not an interruption — no
    // interruption event is emitted for it.
    this.clearQueueOnly();
    window.speechSynthesis.cancel();

    const chunks = chunkReply(text);
    if (chunks.length === 0) {
      // Nothing to speak (empty / whitespace-only reply): the reply is
      // already finished. Not an error — App still needs its onEnd.
      opts.onEnd();
      return;
    }

    // Rate / volume through S1's validators (C-19/C-21/C-22) — the
    // single source of truth; no bounds inlined here.
    const rateOutcome = validateSpeechRate(opts.rate, 1);
    recordOutcomeNotices('speechRate', rateOutcome);
    const rate = rateOutcome.ok ? rateOutcome.value : rateOutcome.keptValue;
    const volumeOutcome = validateVolume(opts.volume ?? 1, 1);
    recordOutcomeNotices('volume', volumeOutcome);
    const volume = volumeOutcome.ok ? volumeOutcome.value : volumeOutcome.keptValue;

    this.generation++;
    this.chunks = chunks;
    this.currentOpts = opts;
    this.currentIndex = -1;
    this.paused = false;
    this.timings = [];
    this.replyStartedAt = Date.now();
    this.replyEndedAt = null;
    this.speakChunk(0, { rate, volume });
  }

  /** Speak chunk `index`, then advance on `onend`. */
  private speakChunk(index: number, applied: { rate: number; volume: number }): void {
    const opts = this.currentOpts;
    const chunk = this.chunks[index];
    if (!opts || !chunk) return;
    const generation = this.generation;
    this.currentIndex = index;
    this.timings.push({ index, startedAt: Date.now(), endedAt: null });
    opts.onChunk?.(chunk, index);

    const utter = new SpeechSynthesisUtterance(chunk.text);
    utter.lang = opts.lang;
    utter.rate = applied.rate;
    utter.volume = applied.volume;
    // §AM variety correction (22 Nov 2026 ~05:12 PKT) — spoken answers
    // use the DEFAULT adult-man voice (slot 1) end-to-end: the saved
    // voice wins only when it still exists (any type the user picked),
    // else the best adult-man voice for the reply language. When no
    // adult-man voice matches, null means the browser default speaks
    // and the UI says so honestly (see describeVariedVoiceChoice) —
    // never a wrong-language voice. The default's "20–30" age is a
    // proxy (a plain adult male voice with no child/elderly hints),
    // never a verified age — see selectVariedVoice.
    // This is also the APK path: the app has no native Android TTS, so
    // the Android WebView speaks through this same speechSynthesis.
    const voice = selectVariedVoice(this.listVoices(), opts.lang, opts.voiceName);
    // selectVariedVoice works on the VoiceLike (name/lang) view; at runtime
    // the voices here are real SpeechSynthesisVoice objects from listVoices().
    if (voice) utter.voice = voice as SpeechSynthesisVoice;
    utter.onend = () => {
      if (generation !== this.generation) return; // stale: superseded / cancelled
      this.finishTiming(index);
      if (index + 1 < this.chunks.length) {
        this.speakChunk(index + 1, applied);
      } else {
        this.finishReply();
        opts.onEnd();
      }
    };
    utter.onerror = (event) => {
      if (generation !== this.generation) return; // stale: superseded / cancelled
      // A failure caused by our own cancel()/interrupt() is the
      // interruption itself, not an error — never surface it as one.
      const code = (event as SpeechSynthesisErrorEvent | undefined)?.error;
      if (this.wasInterrupted(code)) {
        // The utterance was cancelled by the browser (not by our own
        // cancel(), whose stale callbacks the generation guard already
        // filtered). It is an interruption, not a failure: clear the
        // reply state silently instead of leaving it stuck mid-reply.
        this.finishTiming(index);
        this.failReply();
        return;
      }
      this.finishTiming(index);
      const detail = code ? `speech-error: ${code}` : 'speech-error';
      this.failReply();
      opts.onError(detail);
    };
    window.speechSynthesis.speak(utter);
  }

  private finishTiming(index: number): void {
    const timing = this.timings.find((t) => t.index === index);
    if (timing && timing.endedAt === null) timing.endedAt = Date.now();
  }

  /** Reply completed normally (last chunk ended). */
  private finishReply(): void {
    this.replyEndedAt = Date.now();
    this.currentIndex = -1;
    this.chunks = [];
    this.currentOpts = null;
  }

  /** Reply failed on a chunk: clear everything, never skip to the next chunk. */
  private failReply(): void {
    this.replyEndedAt = Date.now();
    this.currentIndex = -1;
    this.chunks = [];
    this.currentOpts = null;
  }

  /** Clear queue state without touching the speech synthesiser. */
  private clearQueueOnly(): void {
    this.generation++;
    this.currentIndex = -1;
    this.chunks = [];
    this.currentOpts = null;
    this.paused = false;
  }

  /** True when an utterance error is just our own cancel/interrupt echoing back. */
  private wasInterrupted(code: string | undefined): boolean {
    return code === 'canceled' || code === 'interrupted';
  }

  cancel(): void {
    // Clear the whole queue AND cancel the current utterance. The
    // generation bump makes any late onend/onerror from the cancelled
    // utterance a no-op, so no onEnd/onError fires for a cancelled reply.
    this.clearQueueOnly();
    if (this.isSupported) window.speechSynthesis.cancel();
  }

  /**
   * Interruption contract (design §5.4): cancel the queue + the current
   * utterance and emit the interruption with the reason and the chunk
   * index at interruption. When nothing is speaking this is a no-op
   * (there is nothing to interrupt, so no spurious event is emitted).
   * The caller (App / integration stream) logs the `tts-interrupted`
   * event and transitions state; it also bumps `speakTokenRef` so a
   * delayed speak can never resurrect the interrupted reply.
   * The reason defaults to `'mic-tap'` when the caller does not pass
   * one (the `TextToSpeechProvider` interface's no-arg `interrupt()`
   * stays callable); the integration stream should always pass the
   * real reason.
   */
  interrupt(reason: TtsInterruptReason = 'mic-tap'): void {
    if (this.currentIndex < 0 || !this.currentOpts) return;
    const interruption: TtsInterruption = {
      reason,
      chunkIndex: this.currentIndex,
      chunkText: this.chunks[this.currentIndex]?.text ?? '',
      totalChunks: this.chunks.length,
      at: Date.now(),
    };
    this.lastInterruption = interruption;
    const onInterruption = this.currentOpts.onInterruption;
    this.finishTiming(this.currentIndex);
    if (this.replyEndedAt === null) this.replyEndedAt = Date.now();
    this.cancel();
    onInterruption?.(interruption);
  }

  pause(): void {
    if (!this.isSupported || this.currentIndex < 0) return;
    this.paused = true;
    window.speechSynthesis.pause();
  }

  resume(): void {
    if (!this.isSupported || !this.paused) return;
    this.paused = false;
    window.speechSynthesis.resume();
    // Resuming continues the queue from the paused chunk: the paused
    // utterance itself resumes (its onend still advances the queue),
    // so the reply is never restarted.
  }
}

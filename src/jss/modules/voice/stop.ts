// @ts-nocheck
/**
 * Stop coordination (MASTER FINAL BUILD, Stream 3, §A5).
 *
 * "Stop" / "Ruk jao" / "Bas" in any supported language must stop the
 * assistant INSTANTLY — mid-sentence, mid-action. The pieces already
 * exist separately (the stop intent parses in the command engine, the
 * stop action cancels TTS, App's `stopAll()` aborts STT + cancels TTS
 * + invalidates the speak token so a late AI reply is never spoken,
 * and barge-in interrupts TTS on sustained speech). This module is the
 * ONE place that stops everything together, so a caller never has to
 * remember which pieces to call:
 *
 *   stopEverything({ tts, stt, abortInFlight, clearPending })
 *   - `tts.cancel()` — stops the spoken reply mid-sentence (the chunk
 *     queue is cleared AND the current utterance is cancelled).
 *   - `stt.abort()` — stops listening immediately.
 *   - `abortInFlight()` — aborts a pending send (the in-flight AI
 *     chat fetch). Without this the request runs to completion in the
 *     background and can still spend quota; with it the send dies at
 *     once. App wires this to the AbortController of its current
 *     chat send (see createStopController below).
 *   - `clearPending()` — drops any pending confirmation / pending
 *     call state so the stopped turn cannot resume on its own.
 *
 * Every step is best-effort and independent: a throwing TTS never
 * prevents the STT abort. The result reports exactly what stopped, so
 * tests (and diagnostics) can prove the stop happened instead of
 * assuming it. Calling it twice is safe — the second call is a no-op
 * report, not an error.
 */

export interface StopTargets {
  /** TTS handle — only `cancel()` is ever called. */
  tts?: { cancel(): void } | null;
  /** STT handle — only `abort()` is ever called. */
  stt?: { abort(): void } | null;
  /** Aborts the in-flight send (AI chat fetch), if one is running. */
  abortInFlight?: (() => void) | null;
  /** Drops pending confirmations / pending call state. */
  clearPending?: (() => void) | null;
}

export interface StopReport {
  ttsStopped: boolean;
  sttAborted: boolean;
  sendAborted: boolean;
  pendingCleared: boolean;
  /** True when every supplied target stopped without throwing. */
  ok: boolean;
  errors: string[];
}

function tryCall(fn: (() => void) | null | undefined, label: string, errors: string[]): boolean {
  if (typeof fn !== 'function') return false;
  try {
    fn();
    return true;
  } catch (e) {
    errors.push(`${label}: ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
}

/**
 * Stop TTS + STT + any pending send + pending state, all at once.
 * Never throws. Pure coordination over injected handles — safe to
 * call with mocks in tests (a mid-sentence TTS is a mock whose
 * `cancel()` records the call).
 */
export function stopEverything(targets: StopTargets = {}): StopReport {
  const errors: string[] = [];
  const ttsStopped = tryCall(targets.tts ? () => targets.tts!.cancel() : null, 'tts.cancel', errors);
  const sttAborted = tryCall(targets.stt ? () => targets.stt!.abort() : null, 'stt.abort', errors);
  const sendAborted = tryCall(targets.abortInFlight ?? null, 'abortInFlight', errors);
  const pendingCleared = tryCall(targets.clearPending ?? null, 'clearPending', errors);
  return { ttsStopped, sttAborted, sendAborted, pendingCleared, ok: errors.length === 0, errors };
}

/**
 * One pending send's abort handle. App creates one per chat send and
 * hands its `signal` to the fetch; `stopEverything` calls
 * `abortInFlight`. A fresh controller is created per send (`reset()`),
 * so aborting one send never kills the next one.
 */
export interface StopController {
  /** The signal to pass to the in-flight fetch (null before a send). */
  readonly signal: AbortSignal | null;
  /** Abort the current send, if any. Safe to call with no send. */
  abortInFlight(): void;
  /** Start tracking a new send (fresh controller). */
  reset(): void;
}

export function createStopController(): StopController {
  let controller: AbortController | null = null;
  return {
    get signal() {
      return controller ? controller.signal : null;
    },
    abortInFlight() {
      try {
        controller?.abort();
      } catch {
        /* abort() never throws in practice — ignore defensively */
      }
    },
    reset() {
      controller = new AbortController();
    },
  };
}

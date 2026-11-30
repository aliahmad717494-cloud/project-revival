// @ts-nocheck
/**
 * TTS voice pre-warm (§AM Stream S3 — SPEED, 22 Nov 2026).
 *
 * Problem: in Chrome, `speechSynthesis.getVoices()` returns an empty
 * list until the browser has loaded its voices asynchronously (via the
 * `voiceschanged` event). The first `speak()` of a session therefore
 * pays the voice-list load — either by waiting for voices or by
 * speaking with no voice selected (the provider then falls back to
 * the browser default, and the chosen voice only applies from the
 * next reply). Pre-warming removes that first-reply delay.
 *
 * Fix (ADD-ONLY, no behaviour change): call `prewarmTtsVoices()` as
 * early as the listening session starts — the Heed adapter calls it
 * at the top of `start()`, so voices load in the background during
 * the ~1 s model load, long before the user has spoken and a reply
 * exists to speak. App code may also call it earlier (e.g. on the
 * first user gesture) for an even earlier warmup.
 *
 * Safety:
 *   - No-op (returns false) wherever `speechSynthesis` is absent
 *     (Node, tests, unsupported browsers) — never throws.
 *   - Never speaks, never cancels, never selects a voice: voice
 *     selection stays entirely with `modules/text-to-speech/voices.ts`
 *     (Stream S2's area). This only triggers the browser's own async
 *     voice loading, exactly as a first `getVoices()` call would.
 *   - Idempotent: repeated calls re-read the (cached) voice list;
 *     the `voiceschanged` listener is registered at most once.
 *   - No audio is produced and no user-visible state changes.
 */

/** True once the one-shot `voiceschanged` listener has been registered. */
let voicesChangedListenerRegistered = false;

/** Is browser speech synthesis available in this environment? */
export function isTtsPrewarmSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.speechSynthesis?.getVoices === 'function'
  );
}

/**
 * Trigger the browser's async voice loading now, so the voice list is
 * ready by the time the first reply is spoken. Returns true when the
 * warmup was attempted, false when speech synthesis is unavailable
 * (safe no-op). Never throws.
 */
export function prewarmTtsVoices(): boolean {
  try {
    if (!isTtsPrewarmSupported()) return false;
    const synth = window.speechSynthesis;
    // The call itself triggers loading in Chrome; the returned list
    // may still be empty until `voiceschanged` fires — that is fine,
    // the point is to start the load now, not to read the list.
    void synth.getVoices();
    if (!voicesChangedListenerRegistered) {
      voicesChangedListenerRegistered = true;
      // One-shot: the list is cached by the browser afterwards, so
      // later getVoices() calls are synchronous. The listener exists
      // only to make sure the load is observed, never to act on it.
      const onVoicesChanged = (): void => {
        synth.removeEventListener('voiceschanged', onVoicesChanged);
      };
      synth.addEventListener('voiceschanged', onVoicesChanged);
    }
    return true;
  } catch {
    return false;
  }
}

/** Test-only reset for the module-level listener flag. */
export function __resetTtsPrewarmForTests(): void {
  voicesChangedListenerRegistered = false;
}

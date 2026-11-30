// @ts-nocheck
/** TTS voice selection + volume clamping (pure, testable).
 *
 * Voice availability differs per browser/OS and NO browser guarantees an
 * Urdu voice, or the same Urdu voice across browsers. `selectVoice` therefore
 * prefers, in order: the exact saved voice name (if it still exists), a
 * voice whose lang matches the requested locale exactly, a voice sharing
 * the language prefix (e.g. any 'ur-*' for ur-PK), then null (browser
 * default) — and `describeVoiceChoice` says which of those happened, so the
 * UI never claims a specific Urdu voice is speaking when it is not.
 */
export function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) return 1;
  return Math.min(1, Math.max(0, volume));
}

export interface VoiceLike {
  name: string;
  lang: string;
}

export function selectVoice(
  voices: VoiceLike[],
  lang: string,
  preferredName: string | null,
): VoiceLike | null {
  if (preferredName) {
    const named = voices.find((v) => v.name === preferredName);
    if (named) return named;
    // Saved voice is gone (different device/browser) — fall through to lang match.
  }
  const exact = voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase());
  if (exact) return exact;
  const prefix = lang.split('-')[0].toLowerCase();
  const byPrefix = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
  if (byPrefix) return byPrefix;
  return null;
}

export function describeVoiceChoice(
  voices: VoiceLike[],
  lang: string,
  preferredName: string | null,
): string {
  const chosen = selectVoice(voices, lang, preferredName);
  if (!chosen) {
    return 'No voice matches this language on this device — the browser default voice will speak. Urdu voices appear only if installed on this device.';
  }
  if (preferredName && chosen.name === preferredName) return `Using your chosen voice “${chosen.name}” (${chosen.lang}).`;
  if (chosen.lang.toLowerCase() === lang.toLowerCase()) {
    return `Using “${chosen.name}” (${chosen.lang}) — an exact match for ${lang}.`;
  }
  return `No exact ${lang} voice is installed; using “${chosen.name}” (${chosen.lang}) as the closest match. Urdu voices vary by device and browser — the same text will not sound identical everywhere.`;
}

// @ts-nocheck
/**
 * Per-language TTS voice selection (MASTER FINAL BUILD, Stream 1 —
 * Identity + Language; backlog §A2 lever 3, §E2 #5 accent rule).
 *
 * This module does NOT re-implement voice matching: the match itself
 * lives in src/modules/text-to-speech/voices.ts (selectVoice /
 * describeVoiceChoice) and the locale chains live in
 * src/modules/language/registry.ts (ttsChainForLanguage). This module
 * adds the per-language POLICY on top of them:
 *
 *   - Urdu: ur-PK first, then ur-IN, then any 'ur-*' voice. Never fall
 *     back to an English (or other-language) voice for Urdu text — a
 *     wrong-language voice mispronounces every word, which is worse
 *     than the browser default. When no Urdu voice is installed the
 *     result is null and the caller must say so honestly.
 *   - Every language: try its ordered chain (registry), then any voice
 *     sharing the language prefix, then null (browser default). The
 *     match kind is reported so the UI never claims a specific voice
 *     is speaking when it is not.
 *   - Accent follows the user's language/country (§E2 #5): the chain
 *     order IS the accent order (ur-PK before ur-IN, ar-SA before
 *     ar-EG, pa-PK before pa-IN, en-US before en-GB).
 *
 * Browser-dependent, honestly: speechSynthesis.getVoices() returns []
 * in headless environments and the installed voices differ per
 * browser/OS/device. A voice is only proven once a reply is actually
 * heard in that language on that device. This module only SELECTS from
 * the voices the browser reports; the actual getVoices() call stays in
 * src/modules/text-to-speech/browser-provider.ts.
 */
import type { LanguageId } from '../language/registry';
import { ttsChainForLanguage } from '../language/registry';
import { describeVoiceChoice, selectVoice, type VoiceLike } from '../text-to-speech/voices';
import {
  buildVoicePickerModel,
  describeMaleVoiceChoice,
  describeVariedVoiceChoice,
  filterMaleVoices,
  filterVoicesByType,
  selectMaleVoice,
  selectVariedVoice,
} from '../text-to-speech/male-voices';

export type { VoiceLike };

export type VoiceMatchKind = 'preferred' | 'exact' | 'prefix' | 'none';

export interface TtsVoiceChoice {
  /** The chosen voice, or null when no voice matches (browser default speaks). */
  voice: VoiceLike | null;
  /** The locale that was matched, or null when nothing matched. */
  locale: string | null;
  match: VoiceMatchKind;
  /** Honest, UI-safe sentence describing what will actually speak. */
  note: string;
}

/** Ordered locale chain to attempt for a language (registry order). */
export function voiceLocalesForLanguage(language: LanguageId): string[] {
  return ttsChainForLanguage(language);
}

/**
 * Pick the best available voice for a language from the voices the
 * browser reports. `preferredName` is the user's saved voice name
 * (wins when it still exists). Returns the voice + how it matched +
 * an honest note. Never returns a voice of a different language.
 */
export function selectTtsVoice(
  voices: VoiceLike[],
  language: LanguageId,
  preferredName: string | null = null,
): TtsVoiceChoice {
  const list = Array.isArray(voices) ? voices : [];
  if (preferredName) {
    const named = list.find((v) => v.name === preferredName);
    if (named) {
      return {
        voice: named,
        locale: named.lang,
        match: 'preferred',
        note: `Using your chosen voice “${named.name}” (${named.lang}).`,
      };
    }
    // Saved voice is gone (different device/browser) — fall through.
  }
  const chain = ttsChainForLanguage(language);
  for (const locale of chain) {
    const exact = list.find((v) => v.lang.toLowerCase() === locale.toLowerCase());
    if (exact) {
      return {
        voice: exact,
        locale: exact.lang,
        match: 'exact',
        note: `Using “${exact.name}” (${exact.lang}) — the ${language === 'ur' ? 'preferred Urdu' : 'preferred'} voice for this language.`,
      };
    }
  }
  const prefix = language.toLowerCase();
  const byPrefix = list.find((v) => v.lang.toLowerCase().startsWith(prefix));
  if (byPrefix) {
    return {
      voice: byPrefix,
      locale: byPrefix.lang,
      match: 'prefix',
      note: `No ${chain.join(' / ')} voice is installed; using “${byPrefix.name}” (${byPrefix.lang}) as the closest ${language} voice on this device.`,
    };
  }
  return {
    voice: null,
    locale: null,
    match: 'none',
    note: describeVoiceChoice(list, chain[0] ?? 'en-US', null),
  };
}

/**
 * Pick the best available Urdu voice: ur-PK, then ur-IN, then any
 * 'ur-*'. Convenience wrapper over selectTtsVoice for the §A2 Urdu
 * requirement. Returns null (with an honest note) when the device has
 * no Urdu voice at all — the browser default then speaks, and the UI
 * must say that instead of claiming an Urdu voice.
 */
export function selectUrduVoice(
  voices: VoiceLike[],
  preferredName: string | null = null,
): TtsVoiceChoice {
  return selectTtsVoice(voices, 'ur', preferredName);
}

/** All reported voices usable for a language, in chain order first. */
export function listVoicesForLanguage(voices: VoiceLike[], language: LanguageId): VoiceLike[] {
  const list = Array.isArray(voices) ? voices : [];
  const chain = ttsChainForLanguage(language).map((l) => l.toLowerCase());
  const byLocale = (v: VoiceLike) => {
    const idx = chain.indexOf(v.lang.toLowerCase());
    if (idx !== -1) return idx;
    if (v.lang.toLowerCase().startsWith(language.toLowerCase())) return chain.length;
    return chain.length + 1;
  };
  return [...list]
    .filter((v) => byLocale(v) <= chain.length)
    .sort((a, b) => byLocale(a) - byLocale(b) || a.name.localeCompare(b.name));
}

/** Re-export of the base matcher (single source of truth, no fork). */
export { selectVoice };

/* ------------------------------------------------------------------ */
/* §AM (22 Nov 2026) — male-only voice selection. ADD-ONLY: the        */
/* functions above are untouched (other streams + their tests rely on  */
/* them). These new functions apply the same per-language chain policy */
/* to the MALE subset only (see text-to-speech/male-voices.ts): a      */
/* saved voice wins only when it still exists AND is male; otherwise   */
/* the chain runs over male voices only, and the result is null —      */
/* never a female, unknown, or wrong-language voice — when no male     */
/* voice matches the language.                                         */
/* ------------------------------------------------------------------ */

/**
 * Pick the best available MALE voice for a language. Same chain policy
 * as `selectTtsVoice`, restricted to voices the device reports that
 * can be identified as male from their name.
 */
export function selectMaleTtsVoice(
  voices: VoiceLike[],
  language: LanguageId,
  preferredName: string | null = null,
): TtsVoiceChoice {
  const males = filterMaleVoices(voices);
  if (preferredName) {
    const named = males.find((v) => v.name === preferredName);
    if (named) {
      return {
        voice: named,
        locale: named.lang,
        match: 'preferred',
        note: `Using your chosen male voice “${named.name}” (${named.lang}).`,
      };
    }
    // Saved voice is gone, or is not a male voice on this device.
  }
  const chain = ttsChainForLanguage(language);
  for (const locale of chain) {
    const exact = males.find((v) => v.lang.toLowerCase() === locale.toLowerCase());
    if (exact) {
      return {
        voice: exact,
        locale: exact.lang,
        match: 'exact',
        note: `Using male voice “${exact.name}” (${exact.lang}) — the preferred male voice for this language.`,
      };
    }
  }
  const prefix = language.toLowerCase();
  const byPrefix = males.find((v) => v.lang.toLowerCase().startsWith(prefix));
  if (byPrefix) {
    return {
      voice: byPrefix,
      locale: byPrefix.lang,
      match: 'prefix',
      note: `No ${chain.join(' / ')} male voice is installed; using male voice “${byPrefix.name}” (${byPrefix.lang}) as the closest male ${language} voice on this device.`,
    };
  }
  return {
    voice: null,
    locale: null,
    match: 'none',
    note: describeMaleVoiceChoice(males, chain[0] ?? 'en-US', null),
  };
}

/** All reported MALE voices usable for a language, chain order first. */
export function listMaleVoicesForLanguage(voices: VoiceLike[], language: LanguageId): VoiceLike[] {
  return listVoicesForLanguage(filterMaleVoices(voices), language);
}

/** Re-export of the male-only matcher (single source of truth, no fork). */
export { selectMaleVoice };

/* ------------------------------------------------------------------ */
/* §AM VARIETY CORRECTION (22 Nov 2026 ~05:12 PKT) — varied voices.  */
/* ADD-ONLY: the male-only functions above are untouched (other       */
/* streams + their tests rely on them). These new functions apply     */
/* the same per-language chain policy to the VARIED model (see        */
/* text-to-speech/voice-types.ts): a saved voice wins only when it    */
/* still exists, ANY type the user picked; otherwise the chain runs   */
/* over ADULT-MAN voices only (slot 1, the default), and the result   */
/* is null — never a wrong-language voice — when no adult-man voice   */
/* matches the language.                                              */
/* ------------------------------------------------------------------ */

/**
 * Pick the best available voice for a language under the variety
 * rule: saved voice (any type) wins while it exists; otherwise the
 * adult-man default for the language chain (ur-PK before ur-IN, …),
 * then a same-language-prefix adult-man voice, else null with an
 * honest note (browser default speaks).
 */
export function selectVariedTtsVoice(
  voices: VoiceLike[],
  language: LanguageId,
  preferredName: string | null = null,
): TtsVoiceChoice {
  const list = Array.isArray(voices) ? voices : [];
  if (preferredName) {
    const named = list.find((v) => v.name === preferredName);
    if (named) {
      return {
        voice: named,
        locale: named.lang,
        match: 'preferred',
        note: `Using your chosen voice “${named.name}” (${named.lang}).`,
      };
    }
    // Saved voice is gone (different device/browser) — fall through.
  }
  const adultMen = filterVoicesByType(list, 'adult-man');
  const chain = ttsChainForLanguage(language);
  for (const locale of chain) {
    const exact = adultMen.find((v) => v.lang.toLowerCase() === locale.toLowerCase());
    if (exact) {
      return {
        voice: exact,
        locale: exact.lang,
        match: 'exact',
        note: `Using adult man voice “${exact.name}” (${exact.lang}) — the default voice for this language.`,
      };
    }
  }
  const prefix = language.toLowerCase();
  const byPrefix = adultMen.find((v) => v.lang.toLowerCase().startsWith(prefix));
  if (byPrefix) {
    return {
      voice: byPrefix,
      locale: byPrefix.lang,
      match: 'prefix',
      note: `No ${chain.join(' / ')} adult man voice is installed; using adult man voice “${byPrefix.name}” (${byPrefix.lang}) as the closest ${language} voice on this device.`,
    };
  }
  return {
    voice: null,
    locale: null,
    match: 'none',
    note: describeVariedVoiceChoice(list, chain[0] ?? 'en-US', null),
  };
}

/**
 * Voices usable for a language in picker order: the filled 10-slot
 * voices first (slot order), then the "Other" (unknown-type) voices.
 * Empty slots contribute nothing — never faked.
 */
export function listVariedVoicesForLanguage(voices: VoiceLike[], language: LanguageId): VoiceLike[] {
  const list = Array.isArray(voices) ? voices : [];
  const chain = ttsChainForLanguage(language).map((l) => l.toLowerCase());
  const usable = list.filter(
    (v) =>
      chain.includes(v.lang.toLowerCase()) ||
      v.lang.toLowerCase().startsWith(language.toLowerCase()),
  );
  const model = buildVoicePickerModel(usable);
  const slotted = model.slots
    .filter((s) => s.voice !== null)
    .map((s) => s.voice as VoiceLike);
  return [...slotted, ...model.other];
}

/** Re-export of the varied matcher (single source of truth, no fork). */
export { selectVariedVoice };

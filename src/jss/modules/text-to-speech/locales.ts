// @ts-nocheck
/** TTS locale chains + honest capability reporting (ULTIMATE MASTER, S6).
 *
 * The TTS locale mapping used to live in `speech-to-text/locales.ts`
 * as `ttsLocaleForLanguage`, with 'ur-en' hardcoded to `ur-PK`. It now
 * lives here, driven by the language registry, with an ORDERED chain
 * per language matching the STT chains. `describeTtsCapability()` is
 * honest per the probe: every language except EN is
 * `unknown-until-tried` — a locale string is configuration, not proof
 * that a voice exists on this device. EN is `broadly-available`
 * (en-US voices are broadly available on real devices) — still
 * unproven in the headless probe environment, where getVoices()
 * returned [] even for en-US.
 */
import type { ExtendedLanguageChoice, ExtendedLanguageId } from '../language/registry';
import { LANGUAGE_REGISTRY, ttsChainForLanguage } from '../language/registry';

/** Ordered TTS locales to attempt for a language. First = preferred. */
export function ttsLocalesForLanguage(language: ExtendedLanguageChoice): string[] {
  return ttsChainForLanguage(language);
}

/** The single (primary) TTS locale for a language — first of the chain. */
export function ttsLocaleForLanguage(language: ExtendedLanguageChoice): string {
  return ttsChainForLanguage(language)[0] ?? 'en-US';
}

export type TtsCapabilityStatus = 'broadly-available' | 'unknown-until-tried';

export interface TtsCapability {
  status: TtsCapabilityStatus;
  /** Ordered locales the app will attempt, first = preferred. */
  locales: string[];
  /** Whether replies in this language are read right-to-left. */
  rtl: boolean;
  note: string;
}

export function describeTtsCapability(language: ExtendedLanguageId): TtsCapability {
  const entry = LANGUAGE_REGISTRY[language];
  const locales = ttsChainForLanguage(language);
  const rtl = entry.rtl;
  if (language === 'en') {
    return {
      status: 'broadly-available',
      locales,
      rtl,
      note: 'English replies use en-US (fallback en-GB). English voices are broadly available on real devices, but this environment has none installed — a voice is only proven once a reply is actually heard in English on this device.',
    };
  }
  const name = entry.displayName;
  return {
    status: 'unknown-until-tried',
    locales,
    rtl,
    note: `${name} replies will try ${locales.join(', ')} in order. Whether a ${name} voice exists depends on this browser / device — it is only proven once a reply is actually heard in ${name} on this device; this app never claims a voice works before that.`,
  };
}

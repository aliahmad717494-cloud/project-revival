// @ts-nocheck
/** STT language support — locale chains and honest capability reporting.
 *
 * The Web Speech API takes ONE BCP-47 locale per recognition session, and
 * whether a locale actually works depends on the browser / OS speech service
 * (Chrome routes recognition through Google's cloud service; Safari/Firefox
 * support varies). This module therefore:
 *  - maps each language choice to an ORDERED list of locales to try
 *    (ur-en tries ur-PK first, then en-US — mixed speech is recognised in
 *    whichever pass hears it);
 *  - classifies raw recognition error strings into the typed
 *    SpeechToTextError union, including errors the old code dropped
 *    ('language-not-supported', 'service-not-allowed', 'bad-grammar');
 *  - describes capability HONESTLY: no browser API reports "Urdu is
 *    supported" in advance, so `describeSttCapability` says exactly that —
 *    support is only proven by a successful recognition, never claimed.
 *
 * ULTIMATE MASTER (Stream S6): chains are registry-driven (design §6.2):
 * EN en-US → en-GB, UR ur-PK → ur-IN, PA pa-PK → pa-IN, HI hi-IN,
 * AR ar-SA → ar-EG, IT it-IT. TTS locales moved to
 * `modules/text-to-speech/locales.ts`; `ttsLocaleForLanguage` below is a
 * backwards-compatible delegate to it.
 */
import type { LanguageChoice } from '../../lib/types';
import type { ExtendedLanguageId } from '../language/registry';
import { LANGUAGE_REGISTRY, isExtendedLanguageId, sttChainForLanguage } from '../language/registry';
import { ttsLocaleForLanguage as ttsLocale } from '../text-to-speech/locales';
import type { SpeechToTextError } from './types';

/** Ordered locales to attempt for a language choice. First = preferred. */
export function sttLocalesForLanguage(language: LanguageChoice): string[] {
  return sttChainForLanguage(language);
}

/** Locale actually used for TTS replies for a language choice.
 *  Delegates to the TTS locales module (moved out of this file in the
 *  ultimate build — the old hardcoded `ur-PK` for 'ur-en' is gone). */
export function ttsLocaleForLanguage(language: LanguageChoice): string {
  return ttsLocale(language);
}

/** Map a BCP-47 locale (e.g. 'ur-PK', 'en-GB', 'fr-FR') to its language,
 *  or null for an unknown prefix. Registry-driven (§AH: 50 languages):
 *  the language part of the locale is looked up in the registry, so any
 *  registered language resolves. Used by language detection to learn
 *  which locale actually produced a final transcript. */
export function localeLanguage(locale: string | null | undefined): ExtendedLanguageId | null {
  if (!locale) return null;
  const prefix = locale.trim().toLowerCase().split('-')[0];
  return isExtendedLanguageId(prefix) ? prefix : null;
}

export function classifySttError(raw: unknown): SpeechToTextError {
  const e = typeof raw === 'string' ? raw : '';
  switch (e) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'not-allowed';
    case 'no-speech': return 'no-speech';
    case 'audio-capture': return 'audio-capture';
    case 'network': return 'network';
    case 'aborted': return 'aborted';
    case 'language-not-supported':
    case 'not-supported':
      return 'not-supported';
    case 'bad-grammar':
    case 'no-speech-timeout':
      return 'no-speech';
    default: return 'unknown';
  }
}

/** Errors after which retrying with another locale can help. */
export function isLocaleRetryable(error: SpeechToTextError): boolean {
  return error === 'not-supported' || error === 'network';
}

export interface SttCapability {
  supported: boolean;
  /** Locales the app will attempt, in order. */
  locales: string[];
  /** Honest support statement: never 'supported' until a recognition succeeds. */
  support: 'unknown-until-tried' | 'not-applicable';
  /** Backwards-compatible alias of `support` (pre-existing field name). */
  urduSupport: 'unknown-until-tried' | 'not-applicable';
  note: string;
}

const LANGUAGE_NAMES: Record<ExtendedLanguageId, string> = Object.fromEntries(
  (Object.keys(LANGUAGE_REGISTRY) as ExtendedLanguageId[]).map((id) => [
    id,
    LANGUAGE_REGISTRY[id].displayName,
  ]),
) as Record<ExtendedLanguageId, string>;

export function describeSttCapability(isSupported: boolean, language: LanguageChoice): SttCapability {
  const locales = sttLocalesForLanguage(language);
  if (!isSupported) {
    return {
      supported: false,
      locales,
      support: language === 'en' ? 'not-applicable' : 'unknown-until-tried',
      urduSupport: language === 'en' ? 'not-applicable' : 'unknown-until-tried',
      note: 'Speech recognition is not available in this browser. Recognition in any language cannot be tested here.',
    };
  }
  if (language === 'en') {
    return {
      supported: true,
      locales,
      support: 'not-applicable',
      urduSupport: 'not-applicable',
      note: 'Listening in English (en-US, fallback en-GB).',
    };
  }
  if (language === 'ur-en') {
    return {
      supported: true,
      locales,
      support: 'unknown-until-tried',
      urduSupport: 'unknown-until-tried',
      note: `Listening will try ${locales.join(', ')} in order. Urdu recognition depends on this browser / device speech service — it is only proven once a recognition in Urdu actually succeeds; this app never claims Urdu works before that.`,
    };
  }
  const name = LANGUAGE_NAMES[language];
  return {
    supported: true,
    locales,
    support: 'unknown-until-tried',
    urduSupport: 'unknown-until-tried',
    note: `Listening will try ${locales.join(', ')} in order. ${name} recognition depends on this browser / device speech service — it is only proven once a recognition in ${name} actually succeeds; this app never claims ${name} works before that.`,
  };
}

// @ts-nocheck
/** Shared types for Ali AI Voice Agent. Phase 1 foundation.
 *
 * ULTIMATE MASTER (Stream S6): `LanguageId` now lives in the language
 * registry (`modules/language/registry.ts`) — this file re-exports it so
 * existing import sites keep working. Fresh-install default language is
 * 'en' (Decisions Q8); a stored 'ur-en' is NEVER migrated and stays a
 * valid stored value.
 */

import { DEFAULT_LANGUAGE, LANGUAGE_REGISTRY, primaryLocaleForLanguage } from '../modules/language/registry';

export type { LanguageId } from '../modules/language/registry';
export type { ExtendedLanguageId } from '../modules/language/registry';
/** Any selectable language (50) + the legacy mixed choice. §AH: the
 *  setting stores an extended id; the turn pipeline's *response*
 *  language stays a full-coverage LanguageId (see detect.ts). */
export type LanguageChoice = import('../modules/language/registry').ExtendedLanguageId | 'ur-en';

export type AssistantState = 'idle' | 'listening' | 'processing' | 'speaking';

export interface VoiceSettings {
  language: LanguageChoice;
  /** NOTE: the wake phrase is NOT a user setting. It lives in Admin settings
   *  (modules/settings/admin-settings.ts) and is read-only for regular users. */
  voiceResponseEnabled: boolean;
  speechRate: number; // 0.5 – 2.0
  /** Speech output volume, 0–1. Default 1. */
  volume: number;
  /** When true, the assistant starts listening again after it finishes speaking. Default false. */
  returnToListening: boolean;
  voiceName: string | null; // SpeechSynthesis voice name, or null = browser default
}

export const DEFAULT_SETTINGS: VoiceSettings = {
  language: DEFAULT_LANGUAGE,
  voiceResponseEnabled: true,
  speechRate: 1,
  volume: 1,
  returnToListening: false,
  voiceName: null,
};

/** Display labels for every language choice (§AH: 50 registry languages
 *  + the legacy 'ur-en' mixed choice), derived from the registry so the
 *  selector, the reply-language select and the labels can never drift
 *  apart. Phase 10 (22 Nov 2026): the label carries the native name too
 *  ("Urdu (اردو)") when it differs from the English display name, so a
 *  user who reads only their own script can still find their language.
 *  "English" stays plain — its native name is the same word. */
export const LANGUAGE_LABELS: Record<LanguageChoice, string> = {
  ...(Object.fromEntries(
    (Object.keys(LANGUAGE_REGISTRY) as (keyof typeof LANGUAGE_REGISTRY)[]).map((id) => [
      id,
      LANGUAGE_REGISTRY[id].nativeName !== LANGUAGE_REGISTRY[id].displayName
        ? `${LANGUAGE_REGISTRY[id].displayName} (${LANGUAGE_REGISTRY[id].nativeName})`
        : LANGUAGE_REGISTRY[id].displayName,
    ]),
  ) as Record<import('../modules/language/registry').ExtendedLanguageId, string>),
  'ur-en': 'Urdu-English mixed',
};

/** BCP-47 locale used for the Web Speech API per language choice.
 *  Registry-driven: the primary locale of the language's chain.
 *  Unknown values fall back to 'en-US' (never undefined — see the
 *  clamp audit C-36). */
export function speechLocale(language: LanguageChoice): string {
  try {
    return primaryLocaleForLanguage(language);
  } catch {
    return 'en-US';
  }
}

export interface TranscriptEntry {
  id: string;
  text: string;
  isFinal: boolean;
  at: number;
}

export interface AssistantMessage {
  id: string;
  text: string;
  at: number;
  /** 'parsed' = produced by the local command parser; 'info' = status/privacy text. */
  kind: 'parsed' | 'info' | 'error';
}

export type MicPermission = 'unknown' | 'granted' | 'denied' | 'prompt' | 'unsupported';

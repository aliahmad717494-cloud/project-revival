// @ts-nocheck
/**
 * Settings module — load/save with safe storage (memory fallback when storage is blocked).
 *
 * ULTIMATE MASTER (design §4.2): storage key is now
 * `ali-ai-voice-agent.settings.v2`. v1 → v2 is additive only: known v1
 * fields are carried forward verbatim (then validated through
 * `validation.ts` — warnings/rejections surface via the notice queue),
 * unknown fields are stripped (C-36), and the new v2 fields are added
 * with their documented defaults. A stored language is NEVER migrated
 * (Decisions Q8: fresh installs default to 'en'; a stored 'ur-en'
 * stays 'ur-en').
 *
 * Validation happens ONCE, at entry (load / update). `saveSettings`
 * persists exactly what was validated — it never re-clamps silently
 * (C-11/C-20). `clampRate` is kept as a numeric legacy wrapper that
 * delegates to `validateSpeechRate` and records its outcome's notices.
 */
import { DEFAULT_SETTINGS, speechLocale, type LanguageChoice, type VoiceSettings } from '../../lib/types';
import {
  outcomeValue,
  preserveNewerVersion,
  recordMigrationNotice,
  recordOutcomeNotices,
  recordValidationNotice,
  validateContinuousTimeoutSec,
  validateLanguage,
  validateMicGain,
  validateSpeechRate,
  validateVoiceName,
  validateVolume,
  type SupportedLanguage,
} from './validation';

export const SETTINGS_KEY_V2 = 'ali-ai-voice-agent.settings.v2';
export const SETTINGS_KEY_V1 = 'ali-ai-voice-agent.settings.v1';
export const SETTINGS_VERSION = 2;

export type ResponseLanguage = 'same-as-input' | LanguageChoice;

/**
 * Client-personal fields, v2 (design §4.3). The new fields are the
 * microphone chain (§5.1/§5.2), conversation (§5.5) and stop phrases
 * (§5.4). `language` fresh-install default is 'en' (Decisions Q8);
 * existing installs are never migrated.
 */
export interface VoiceSettingsV2 extends VoiceSettings {
  /** 0.5–4.0 linear gain, default 1.0; Tier A warn outside 0.5–2.0. */
  micGain: number;
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
  bargeIn: boolean;
  continuousConversation: boolean;
  /** Seconds of silence before returning to standby. Default 8; Tier A warn outside 3–30. */
  continuousTimeoutSec: number;
  responseLanguage: ResponseLanguage;
  stopPhrases: string[];
}

export const DEFAULT_SETTINGS_V2: VoiceSettingsV2 = {
  ...DEFAULT_SETTINGS,
  language: 'en',
  micGain: 1,
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
  bargeIn: true,
  continuousConversation: false,
  continuousTimeoutSec: 8,
  responseLanguage: 'same-as-input',
  stopPhrases: ['stop', 'bas', 'ruk jao'],
};

let memoryFallback: VoiceSettingsV2 | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function booleanField(parsed: Record<string, unknown>, key: string, fallback: boolean): boolean {
  if (typeof parsed[key] === 'boolean') return parsed[key] as boolean;
  if (parsed[key] !== undefined) {
    recordValidationNotice({
      kind: 'rejected',
      field: `settings.${key}`,
      message: `Setting ${key} ${JSON.stringify(parsed[key])} is not true/false — keeping ${fallback}.`,
      applied: String(fallback),
    });
  }
  return fallback;
}

function stringArrayField(parsed: Record<string, unknown>, key: string, fallback: string[]): string[] {
  const value = parsed[key];
  if (value === undefined) return [...fallback];
  if (Array.isArray(value) && value.every((v) => typeof v === 'string' && v.trim().length > 0)) {
    return [...(value as string[])];
  }
  recordValidationNotice({
    kind: 'rejected',
    field: `settings.${key}`,
    message: `Setting ${key} is not a list of phrases — keeping the previous list.`,
    applied: fallback.join(', '),
  });
  return [...fallback];
}

/**
 * Validate a parsed record (v1 or v2 shape) into v2 settings.
 * Missing fields take the documented default (initialisation, not
 * correction — no warning). Present-but-invalid fields go through
 * the §3 validators with the previous good value as `current`, and
 * their warnings/rejections are recorded in the notice queue.
 * Unknown keys are stripped (C-36 allow-list).
 */
function validateParsedSettings(parsed: Record<string, unknown>, previous: VoiceSettingsV2 | null): VoiceSettingsV2 {
  const prev = previous ?? DEFAULT_SETTINGS_V2;
  const out: VoiceSettingsV2 = { ...DEFAULT_SETTINGS_V2 };

  // language — allow-list; a corrupt value falls back to the
  // fresh-install default WITH a warning, never silently (C-36).
  if (parsed.language === undefined) {
    out.language = previous ? prev.language : DEFAULT_SETTINGS_V2.language;
  } else {
    const outcome = validateLanguage(parsed.language, prev.language as SupportedLanguage);
    recordOutcomeNotices('settings.language', outcome);
    out.language = outcome.ok ? outcome.value : outcome.keptValue;
  }

  out.voiceResponseEnabled = booleanField(parsed, 'voiceResponseEnabled', prev.voiceResponseEnabled);
  out.returnToListening = booleanField(parsed, 'returnToListening', prev.returnToListening);

  if (parsed.speechRate === undefined) out.speechRate = prev.speechRate;
  else {
    const outcome = validateSpeechRate(parsed.speechRate, prev.speechRate);
    recordOutcomeNotices('settings.speechRate', outcome);
    out.speechRate = outcome.ok ? outcome.value : outcome.keptValue;
  }

  if (parsed.volume === undefined) out.volume = prev.volume;
  else {
    const outcome = validateVolume(parsed.volume, prev.volume);
    recordOutcomeNotices('settings.volume', outcome);
    out.volume = outcome.ok ? outcome.value : outcome.keptValue;
  }

  if (parsed.voiceName === undefined) out.voiceName = prev.voiceName;
  else {
    const outcome = validateVoiceName(parsed.voiceName, prev.voiceName);
    recordOutcomeNotices('settings.voiceName', outcome);
    out.voiceName = outcome.ok ? outcome.value : outcome.keptValue;
  }

  if (parsed.micGain === undefined) out.micGain = prev.micGain;
  else {
    const outcome = validateMicGain(parsed.micGain, prev.micGain);
    recordOutcomeNotices('settings.micGain', outcome);
    out.micGain = outcome.ok ? outcome.value : outcome.keptValue;
  }

  out.noiseSuppression = booleanField(parsed, 'noiseSuppression', prev.noiseSuppression);
  out.echoCancellation = booleanField(parsed, 'echoCancellation', prev.echoCancellation);
  out.autoGainControl = booleanField(parsed, 'autoGainControl', prev.autoGainControl);
  out.bargeIn = booleanField(parsed, 'bargeIn', prev.bargeIn);
  out.continuousConversation = booleanField(parsed, 'continuousConversation', prev.continuousConversation);

  if (parsed.continuousTimeoutSec === undefined) out.continuousTimeoutSec = prev.continuousTimeoutSec;
  else {
    const outcome = validateContinuousTimeoutSec(parsed.continuousTimeoutSec, prev.continuousTimeoutSec);
    recordOutcomeNotices('settings.continuousTimeoutSec', outcome);
    out.continuousTimeoutSec = outcome.ok ? outcome.value : outcome.keptValue;
  }

  if (parsed.responseLanguage === undefined) {
    out.responseLanguage = prev.responseLanguage;
  } else if (parsed.responseLanguage === 'same-as-input') {
    out.responseLanguage = 'same-as-input';
  } else {
    const outcome = validateLanguage(parsed.responseLanguage, 'en');
    if (outcome.ok) out.responseLanguage = outcome.value;
    else {
      recordValidationNotice({
        kind: 'rejected',
        field: 'settings.responseLanguage',
        message: outcome.reason,
        applied: 'same-as-input',
      });
      out.responseLanguage = 'same-as-input';
    }
  }

  out.stopPhrases = stringArrayField(parsed, 'stopPhrases', prev.stopPhrases);
  return out;
}

function writeSettings(next: VoiceSettingsV2): void {
  try {
    localStorage.setItem(SETTINGS_KEY_V2, JSON.stringify({ v: SETTINGS_VERSION, ...next }));
  } catch {
    memoryFallback = { ...next };
  }
}

export function loadSettings(): VoiceSettingsV2 {
  try {
    const rawV2 = localStorage.getItem(SETTINGS_KEY_V2);
    if (rawV2) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawV2);
      } catch {
        recordValidationNotice({
          kind: 'rejected',
          field: SETTINGS_KEY_V2,
          message: 'Stored voice settings are corrupt JSON — keeping the previous in-memory value, or defaults.',
          applied: memoryFallback ? 'previous in-memory value' : 'defaults',
        });
        return memoryFallback ? { ...memoryFallback } : { ...DEFAULT_SETTINGS_V2 };
      }
      if (!isRecord(parsed)) {
        recordValidationNotice({
          kind: 'rejected',
          field: SETTINGS_KEY_V2,
          message: 'Stored voice settings are corrupt (not an object) — keeping the previous in-memory value, or defaults.',
          applied: memoryFallback ? 'previous in-memory value' : 'defaults',
        });
        return memoryFallback ? { ...memoryFallback } : { ...DEFAULT_SETTINGS_V2 };
      }
      if (typeof parsed.v === 'number' && parsed.v > SETTINGS_VERSION) {
        // Newer version: preserve the raw JSON, warn, load defaults (C-10).
        preserveNewerVersion(SETTINGS_KEY_V2, rawV2, parsed.v);
        return { ...DEFAULT_SETTINGS_V2 };
      }
      return validateParsedSettings(parsed, memoryFallback);
    }
    // No v2 key — migrate a v1 store if one exists (additive only).
    const rawV1 = localStorage.getItem(SETTINGS_KEY_V1);
    if (rawV1) {
      try {
        const parsedV1: unknown = JSON.parse(rawV1);
        if (isRecord(parsedV1)) {
          const migrated = validateParsedSettings(parsedV1, memoryFallback);
          recordMigrationNotice('settings', 1, 2, 'Language was carried forward unchanged (never migrated).');
          writeSettings(migrated);
          return migrated;
        }
      } catch {
        recordValidationNotice({
          kind: 'rejected',
          field: SETTINGS_KEY_V1,
          message: 'Stored v1 voice settings are corrupt JSON — keeping the previous in-memory value, or defaults.',
          applied: memoryFallback ? 'previous in-memory value' : 'defaults',
        });
        return memoryFallback ? { ...memoryFallback } : { ...DEFAULT_SETTINGS_V2 };
      }
    }
    return { ...DEFAULT_SETTINGS_V2 };
  } catch {
    return memoryFallback ? { ...memoryFallback } : { ...DEFAULT_SETTINGS_V2 };
  }
}

/**
 * Persist exactly what was validated — never re-clamp silently
 * (C-11/C-20). Missing (undefined) fields are filled from the
 * documented defaults (initialisation, not correction). Accepts the
 * v1 shape too (callers that have not grown the new fields yet);
 * the stored record is always the full v2 shape.
 */
export function saveSettings(next: VoiceSettings & Partial<VoiceSettingsV2>): void {
  const safe: VoiceSettingsV2 = {
    ...DEFAULT_SETTINGS_V2,
    ...next,
    micGain: next.micGain ?? DEFAULT_SETTINGS_V2.micGain,
    noiseSuppression: next.noiseSuppression ?? DEFAULT_SETTINGS_V2.noiseSuppression,
    echoCancellation: next.echoCancellation ?? DEFAULT_SETTINGS_V2.echoCancellation,
    autoGainControl: next.autoGainControl ?? DEFAULT_SETTINGS_V2.autoGainControl,
    bargeIn: next.bargeIn ?? DEFAULT_SETTINGS_V2.bargeIn,
    continuousConversation: next.continuousConversation ?? DEFAULT_SETTINGS_V2.continuousConversation,
    continuousTimeoutSec: next.continuousTimeoutSec ?? DEFAULT_SETTINGS_V2.continuousTimeoutSec,
    responseLanguage: next.responseLanguage ?? DEFAULT_SETTINGS_V2.responseLanguage,
    stopPhrases: next.stopPhrases ?? [...DEFAULT_SETTINGS_V2.stopPhrases],
    language: next.language ?? DEFAULT_SETTINGS_V2.language,
    voiceName: next.voiceName ?? null,
  };
  writeSettings(safe);
}

/**
 * Speech rate, numeric legacy wrapper (C-19): delegates to
 * `validateSpeechRate` and records the outcome's warnings/rejections.
 * Tier A — a rate outside 0.5–2.0 is applied as chosen with a warning;
 * Tier C — a non-finite rate keeps `current` (default 1), never a
 * silent reset. Prefer `validateSpeechRate` for new code.
 */
export function clampRate(rate: number, current = 1): number {
  return outcomeValue('settings.speechRate', validateSpeechRate(rate, current));
}

/**
 * `speechLocale()` with an explicit default (C-36). `lib/types.ts`
 * owns `speechLocale()` and is NOT edited by this stream, so this
 * wrapper is the safe entry point for new code: an unknown language
 * returns 'en-US' and records a warning instead of returning
 * undefined. The integration stream should route locale lookups
 * through here (or apply the same default in `lib/types.ts`).
 *
 * 16 Nov 2026 (Stream 9, C-36 asymmetry fix): delegates to the
 * registry-driven `speechLocale()` after validation, so all six
 * languages (not just ur/en/ur-en) map to a real locale. The old
 * switch fell through to `undefined` for pa/hi/ar/it.
 */
export function speechLocaleSafe(language: unknown): string {
  const outcome = validateLanguage(language, 'en');
  if (!outcome.ok) {
    recordOutcomeNotices('settings.language', outcome);
    return 'en-US';
  }
  return speechLocale(outcome.value);
}

export function resetSettings(): VoiceSettingsV2 {
  try {
    localStorage.removeItem(SETTINGS_KEY_V2);
    localStorage.removeItem(SETTINGS_KEY_V1);
  } catch { /* ignore */ }
  memoryFallback = null;
  return { ...DEFAULT_SETTINGS_V2, stopPhrases: [...DEFAULT_SETTINGS_V2.stopPhrases] };
}

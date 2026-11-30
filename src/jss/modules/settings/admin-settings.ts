// @ts-nocheck
/**
 * Admin voice settings — the SINGLE source of truth for the wake phrase.
 * The phrase is loaded from saved Admin settings at startup, never from a
 * hardcoded value in the UI (the only hardcoded string is the DEFAULT, used
 * when no Admin setting has ever been saved).
 *
 * SECURITY HONESTY: this build has NO real authentication. Settings are stored
 * on this device (localStorage, memory fallback) and the "Admin" gate is a
 * clearly-labelled development gate. Do NOT treat it as secure until real
 * auth + server-side authorization exist (see docs/ADMIN-WAKE-PHRASE.md).
 *
 * ULTIMATE MASTER (design §4.2/§4.4): storage key is now
 * `ali-ai-voice-agent.admin-settings.v2`. v1 → v2 is additive only: all
 * v1 fields are carried forward; `recommended` (Admin-suggested
 * defaults, applied only to fresh installs / on explicit restore),
 * `enforced` (Admin-required bounds, default `{}` — empty until Ali
 * names a bound and a reason) and `aiProvider` (default
 * `unconfigured` — no keys, no calls, no accounts; Decisions Q9/Q10)
 * are added. Validation happens ONCE, at entry (load); `saveAdminSettings`
 * persists exactly what was validated, never re-clamps silently (C-18).
 */
import type { LanguageChoice } from '../../lib/types';
import { DEFAULT_THEME_ID, isThemeId, type ThemeId } from './themes';
import {
  outcomeValue,
  preserveNewerVersion,
  recordMigrationNotice,
  recordOutcomeNotices,
  recordValidationNotice,
  validateCooldownMs,
  validateDetectionThreshold,
  validateLanguage,
  validateSlider,
  validateSpeechRate,
  validateMicGain,
} from './validation';

export const DEFAULT_WAKE_PHRASE = 'Hey Ali';

export type WakeWordProviderId = 'none' | 'openwakeword' | 'porcupine' | 'heed';

export const KNOWN_PROVIDER_IDS: readonly WakeWordProviderId[] = ['heed', 'openwakeword', 'porcupine', 'none'];

/** Admin-recommended values (design §4.4) — suggestions only, never overwriting existing client values. */
export interface AdminRecommended {
  sensitivity?: number;
  noiseFilter?: number;
  phraseTolerance?: number;
  language?: LanguageChoice; // any of the six languages + legacy 'ur-en' (Stream 9 C-36 fix)
  speechRate?: number;
  micGain?: number;
  updatedAt: number | null;
  updatedBy: string | null;
}

/** Admin-enforced bounds (design §4.4) — empty by default. Each bound is announced + logged when it bites. */
export interface AdminEnforced {
  maxVolume?: number;
  minSensitivity?: number;
  maxSensitivity?: number;
  requireBargeInOff?: boolean;
  updatedAt: number | null;
  updatedBy: string | null;
}

export type AiProviderId =
  | 'unconfigured'
  | 'sensenova' | 'kilo' | 'aihubmix' | 'routeway' | 'requesty'
  | 'groq' | 'cerebras' | 'zai' | 'gemini' | 'openrouter'
  | 'openai' | 'local' | 'custom';

/**
 * AI provider config (design §7). The client stores NO secret, ever:
 * only the provider, model, endpoint, configured flag and last check.
 * The server holds the key (server-side env only). `unconfigured` is
 * the only state in this build — there is no backend yet.
 */
export interface AiProviderConfig {
  provider: AiProviderId;
  model: string | null;
  endpoint: string | null;
  configured: boolean;
  lastCheckedAt: number | null;
}

export const DEFAULT_AI_PROVIDER_CONFIG: AiProviderConfig = {
  provider: 'unconfigured',
  model: null,
  endpoint: null,
  configured: false,
  lastCheckedAt: null,
};

export interface AdminVoiceSettings {
  /** Schema version — bump when the shape changes; see load(). */
  v: number;
  wakePhrase: string;
  wakeWordEnabled: boolean;
  /** Selected provider: 'heed' and 'openwakeword' are wired engines in this build. */
  providerId: WakeWordProviderId;
  /**
   * Detection threshold wired to the real detector. A frame counts as a
   * detection only when its score is ABOVE this value. Range 0.1–0.9.
   * Single source of truth — no other store holds it. The DEFAULT depends
   * on the provider: Heed's calibrated value is 0.75 (from wake.json),
   * openWakeWord's is 0.5. An explicitly saved value is always respected.
   */
  detectionThreshold: number;
  /**
   * Minimum time between two detections, in ms (adapter default 2000).
   * Range 500–10000. Single source of truth — no other store holds it.
   */
  cooldownMs: number;
  updatedAt: number | null;
  updatedBy: string | null;
  /** Admin-suggested defaults (fresh installs / explicit restore only). */
  recommended: AdminRecommended;
  /** Admin-required bounds (empty by default — see design §4.4 note). */
  enforced: AdminEnforced;
  /** AI provider boundary config — `unconfigured` in this build. */
  aiProvider: AiProviderConfig;
  /**
   * Stream 5 (MASTER FINAL BUILD, §E4/§E9): the theme a fresh install
   * starts with — the admin-set default. 'dark' unless the admin
   * changes it. A user's own stored theme choice always wins over
   * this (see themes.ts `resolveTheme`). Optional so older stored
   * records without the field still load; the loader fills 'dark'.
   * The AdminPanel UI control for this field is NOT wired in this
   * stream (AdminPanel.tsx is owned by another stream) — the store
   * already accepts, validates and persists it.
   */
  defaultTheme?: ThemeId;
}

export const DEFAULT_DETECTION_THRESHOLD = 0.5;
/** Heed's calibrated threshold, from public/models/hey_ali/wake.json. */
export const DEFAULT_HEED_DETECTION_THRESHOLD = 0.75;
export const DEFAULT_COOLDOWN_MS = 2000;

export const ADMIN_SETTINGS_KEY_V2 = 'ali-ai-voice-agent.admin-settings.v2';
export const ADMIN_SETTINGS_KEY_V1 = 'ali-ai-voice-agent.admin-settings.v1';
export const ADMIN_SETTINGS_VERSION = 2;

/** Provider-aware default threshold: Heed 0.75, everything else 0.5. */
export function defaultThresholdForProvider(providerId: WakeWordProviderId): number {
  return providerId === 'heed' ? DEFAULT_HEED_DETECTION_THRESHOLD : DEFAULT_DETECTION_THRESHOLD;
}

/**
 * Stream 5: the theme a fresh install starts with — the admin-set
 * default theme, or Dark when none is set. A user's own stored theme
 * always wins over this (themes.ts `resolveTheme`).
 */
export function adminDefaultTheme(settings: AdminVoiceSettings): ThemeId {
  return settings.defaultTheme ?? DEFAULT_THEME_ID;
}

export const DEFAULT_ADMIN_SETTINGS: AdminVoiceSettings = {
  v: ADMIN_SETTINGS_VERSION,
  wakePhrase: DEFAULT_WAKE_PHRASE,
  wakeWordEnabled: true,
  // Fresh installs default to Heed: it is the only provider with a bundled
  // model for the default phrase "Hey Ali". Existing saved preferences are
  // never migrated — loadAdminSettings() below keeps whatever provider a
  // device already saved.
  providerId: 'heed',
  detectionThreshold: DEFAULT_HEED_DETECTION_THRESHOLD,
  cooldownMs: DEFAULT_COOLDOWN_MS,
  updatedAt: null,
  updatedBy: null,
  recommended: { updatedAt: null, updatedBy: null },
  enforced: { updatedAt: null, updatedBy: null },
  aiProvider: { ...DEFAULT_AI_PROVIDER_CONFIG },
  defaultTheme: DEFAULT_THEME_ID,
};

let memoryFallback: AdminVoiceSettings | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneDefaults(): AdminVoiceSettings {
  return {
    ...DEFAULT_ADMIN_SETTINGS,
    recommended: { ...DEFAULT_ADMIN_SETTINGS.recommended },
    enforced: { ...DEFAULT_ADMIN_SETTINGS.enforced },
    aiProvider: { ...DEFAULT_ADMIN_SETTINGS.aiProvider },
  };
}

/** Allow-list validation for the `recommended` block; unknown keys stripped, bad values dropped with a notice. */
function validateRecommended(input: unknown, previous: AdminRecommended): AdminRecommended {
  const out: AdminRecommended = { updatedAt: null, updatedBy: null };
  if (!isRecord(input)) {
    if (input !== undefined) {
      recordValidationNotice({
        kind: 'rejected',
        field: 'admin.recommended',
        message: 'Admin recommended block is not an object — keeping the previous recommendations.',
        applied: 'previous recommendations',
      });
    }
    return { ...previous };
  }
  const slider = (key: 'sensitivity' | 'noiseFilter' | 'phraseTolerance'): void => {
    if (input[key] === undefined) return;
    const outcome = validateSlider(input[key], previous[key]);
    recordOutcomeNotices(`admin.recommended.${key}`, outcome);
    if (outcome.ok) out[key] = outcome.value;
    else if (previous[key] !== undefined) out[key] = previous[key];
  };
  slider('sensitivity');
  slider('noiseFilter');
  slider('phraseTolerance');
  if (input.language !== undefined) {
    const outcome = validateLanguage(input.language, 'en');
    if (outcome.ok) out.language = outcome.value;
    else recordOutcomeNotices('admin.recommended.language', outcome);
  } else if (previous.language !== undefined) out.language = previous.language;
  if (input.speechRate !== undefined) {
    const outcome = validateSpeechRate(input.speechRate, previous.speechRate ?? 1);
    recordOutcomeNotices('admin.recommended.speechRate', outcome);
    if (outcome.ok) out.speechRate = outcome.value;
    else if (previous.speechRate !== undefined) out.speechRate = previous.speechRate;
  } else if (previous.speechRate !== undefined) out.speechRate = previous.speechRate;
  if (input.micGain !== undefined) {
    const outcome = validateMicGain(input.micGain, previous.micGain ?? 1);
    recordOutcomeNotices('admin.recommended.micGain', outcome);
    if (outcome.ok) out.micGain = outcome.value;
    else if (previous.micGain !== undefined) out.micGain = previous.micGain;
  } else if (previous.micGain !== undefined) out.micGain = previous.micGain;
  out.updatedAt = typeof input.updatedAt === 'number' ? input.updatedAt : previous.updatedAt ?? null;
  out.updatedBy = typeof input.updatedBy === 'string' ? input.updatedBy : previous.updatedBy ?? null;
  return out;
}

/** Allow-list validation for the `enforced` block; unknown keys stripped, bad values dropped with a notice. */
function validateEnforced(input: unknown, previous: AdminEnforced): AdminEnforced {
  const out: AdminEnforced = { updatedAt: null, updatedBy: null };
  if (!isRecord(input)) {
    if (input !== undefined) {
      recordValidationNotice({
        kind: 'rejected',
        field: 'admin.enforced',
        message: 'Admin enforced block is not an object — keeping the previous enforced bounds.',
        applied: 'previous enforced bounds',
      });
    }
    return { ...previous };
  }
  const bounded01 = (key: 'maxVolume'): void => {
    if (input[key] === undefined) {
      if (previous[key] !== undefined) out[key] = previous[key];
      return;
    }
    if (typeof input[key] === 'number' && Number.isFinite(input[key]) && input[key] >= 0 && input[key] <= 1) out[key] = input[key];
    else {
      recordValidationNotice({
        kind: 'rejected',
        field: `admin.enforced.${key}`,
        message: `Enforced ${key} ${JSON.stringify(input[key])} must be a number in 0–1 — dropped.`,
        applied: previous[key] !== undefined ? String(previous[key]) : 'none',
      });
      if (previous[key] !== undefined) out[key] = previous[key];
    }
  };
  const sliderBound = (key: 'minSensitivity' | 'maxSensitivity'): void => {
    if (input[key] === undefined) {
      if (previous[key] !== undefined) out[key] = previous[key];
      return;
    }
    const outcome = validateSlider(input[key], previous[key]);
    recordOutcomeNotices(`admin.enforced.${key}`, outcome);
    if (outcome.ok) out[key] = outcome.value;
    else if (previous[key] !== undefined) out[key] = previous[key];
  };
  bounded01('maxVolume');
  sliderBound('minSensitivity');
  sliderBound('maxSensitivity');
  if (input.requireBargeInOff === undefined) {
    if (previous.requireBargeInOff !== undefined) out.requireBargeInOff = previous.requireBargeInOff;
  } else if (typeof input.requireBargeInOff === 'boolean') out.requireBargeInOff = input.requireBargeInOff;
  else {
    recordValidationNotice({
      kind: 'rejected',
      field: 'admin.enforced.requireBargeInOff',
      message: `Enforced requireBargeInOff ${JSON.stringify(input.requireBargeInOff)} is not true/false — dropped.`,
      applied: previous.requireBargeInOff !== undefined ? String(previous.requireBargeInOff) : 'none',
    });
    if (previous.requireBargeInOff !== undefined) out.requireBargeInOff = previous.requireBargeInOff;
  }
  out.updatedAt = typeof input.updatedAt === 'number' ? input.updatedAt : previous.updatedAt ?? null;
  out.updatedBy = typeof input.updatedBy === 'string' ? input.updatedBy : previous.updatedBy ?? null;
  return out;
}

/** Allow-list validation for the `aiProvider` block; unknown keys stripped. */
function validateAiProvider(input: unknown, previous: AiProviderConfig): AiProviderConfig {
  const out: AiProviderConfig = { ...DEFAULT_AI_PROVIDER_CONFIG };
  if (!isRecord(input)) {
    if (input !== undefined) {
      recordValidationNotice({
        kind: 'rejected',
        field: 'admin.aiProvider',
        message: 'AI provider block is not an object — keeping the previous provider config.',
        applied: 'previous provider config',
      });
    }
    return { ...previous };
  }
  const providers: AiProviderId[] = ['unconfigured', 'sensenova', 'kilo', 'aihubmix', 'routeway', 'requesty', 'groq', 'cerebras', 'zai', 'gemini', 'openrouter', 'openai', 'local', 'custom'];
  if (input.provider === undefined) out.provider = previous.provider;
  else if (typeof input.provider === 'string' && (providers as string[]).includes(input.provider)) out.provider = input.provider as AiProviderId;
  else {
    recordValidationNotice({
      kind: 'rejected',
      field: 'admin.aiProvider.provider',
      message: `AI provider ${JSON.stringify(input.provider)} is unknown — keeping ${previous.provider}.`,
      applied: previous.provider,
    });
    out.provider = previous.provider;
  }
  out.model = input.model === undefined ? previous.model : typeof input.model === 'string' ? input.model : null;
  out.endpoint = input.endpoint === undefined ? previous.endpoint : typeof input.endpoint === 'string' ? input.endpoint : null;
  out.configured = typeof input.configured === 'boolean' ? input.configured : previous.configured;
  out.lastCheckedAt = typeof input.lastCheckedAt === 'number' ? input.lastCheckedAt : previous.lastCheckedAt;
  return out;
}

/** Validate a parsed record (v1 or v2 shape) into v2 admin settings. Allow-list: unknown keys stripped (C-17). */
function validateParsedAdmin(parsed: Record<string, unknown>, previous: AdminVoiceSettings | null): AdminVoiceSettings {
  const prev = previous ?? cloneDefaults();
  const out = cloneDefaults();

  // Wake phrase — invalid ⇒ default + warn (C-17).
  const phrase = typeof parsed.wakePhrase === 'string' ? parsed.wakePhrase.trim() : '';
  if (phrase === '' && parsed.wakePhrase === undefined) {
    out.wakePhrase = prev.wakePhrase;
  } else {
    const validation = validateWakePhrase(phrase);
    if (validation.ok) out.wakePhrase = validation.phrase;
    else {
      recordValidationNotice({
        kind: 'rejected',
        field: 'admin.wakePhrase',
        message: `Saved wake phrase is invalid (${validation.reason}) — using the default “${DEFAULT_WAKE_PHRASE}”.`,
        applied: DEFAULT_WAKE_PHRASE,
      });
      out.wakePhrase = DEFAULT_WAKE_PHRASE;
    }
  }

  out.wakeWordEnabled = typeof parsed.wakeWordEnabled === 'boolean' ? parsed.wakeWordEnabled : prev.wakeWordEnabled;

  // Provider — unknown ⇒ 'none' + warn in Admin (C-17). Hands-free off, visibly.
  if (parsed.providerId === undefined) {
    out.providerId = prev.providerId;
  } else if (
    parsed.providerId === 'heed' ||
    parsed.providerId === 'openwakeword' ||
    parsed.providerId === 'porcupine' ||
    parsed.providerId === 'none'
  ) {
    out.providerId = parsed.providerId;
  } else {
    recordValidationNotice({
      kind: 'warning',
      field: 'admin.providerId',
      message: `Saved provider ${JSON.stringify(parsed.providerId)} is unknown in this build — hands-free is off. Choose a provider in Admin to re-enable it.`,
      applied: 'none',
    });
    out.providerId = 'none';
  }

  // Threshold — provider-aware default for a non-finite/missing value (C-15), never a hard 0.5.
  const providerDefault = defaultThresholdForProvider(out.providerId);
  if (parsed.detectionThreshold === undefined) {
    out.detectionThreshold = previous ? prev.detectionThreshold : providerDefault;
  } else {
    const outcome = validateDetectionThreshold(parsed.detectionThreshold, providerDefault);
    recordOutcomeNotices('admin.detectionThreshold', outcome);
    out.detectionThreshold = outcome.ok ? outcome.value : outcome.keptValue;
  }

  // Cooldown — Tier A apply-as-chosen + warn; non-finite keeps 2000 + warn.
  if (parsed.cooldownMs === undefined) {
    out.cooldownMs = prev.cooldownMs;
  } else {
    const outcome = validateCooldownMs(parsed.cooldownMs, prev.cooldownMs);
    recordOutcomeNotices('admin.cooldownMs', outcome);
    out.cooldownMs = outcome.ok ? outcome.value : outcome.keptValue;
  }

  out.updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : prev.updatedAt;
  out.updatedBy = typeof parsed.updatedBy === 'string' ? parsed.updatedBy : prev.updatedBy;
  // Stream 5: admin-set default theme for fresh installs. Unknown or
  // missing → the previous value, or Dark — never a blank theme.
  if (parsed.defaultTheme === undefined) {
    out.defaultTheme = prev.defaultTheme ?? DEFAULT_THEME_ID;
  } else if (isThemeId(parsed.defaultTheme)) {
    out.defaultTheme = parsed.defaultTheme;
  } else {
    recordValidationNotice({
      kind: 'rejected',
      field: 'admin.defaultTheme',
      message: `Saved default theme ${JSON.stringify(parsed.defaultTheme)} is not one of the seven themes — keeping ${prev.defaultTheme ?? DEFAULT_THEME_ID}.`,
      applied: prev.defaultTheme ?? DEFAULT_THEME_ID,
    });
    out.defaultTheme = prev.defaultTheme ?? DEFAULT_THEME_ID;
  }
  out.recommended = validateRecommended(parsed.recommended, prev.recommended);
  out.enforced = validateEnforced(parsed.enforced, prev.enforced);
  out.aiProvider = validateAiProvider(parsed.aiProvider, prev.aiProvider);
  return out;
}

function writeAdmin(next: AdminVoiceSettings): void {
  try {
    localStorage.setItem(ADMIN_SETTINGS_KEY_V2, JSON.stringify({ ...next, v: ADMIN_SETTINGS_VERSION }));
  } catch {
    memoryFallback = { ...next };
  }
}

export function loadAdminSettings(): AdminVoiceSettings {
  try {
    const rawV2 = localStorage.getItem(ADMIN_SETTINGS_KEY_V2);
    if (rawV2) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawV2);
      } catch {
        recordValidationNotice({
          kind: 'rejected',
          field: ADMIN_SETTINGS_KEY_V2,
          message: 'Stored Admin settings are corrupt JSON — keeping the previous in-memory value, or defaults.',
          applied: memoryFallback ? 'previous in-memory value' : 'defaults',
        });
        return memoryFallback ? { ...memoryFallback } : cloneDefaults();
      }
      if (!isRecord(parsed)) {
        recordValidationNotice({
          kind: 'rejected',
          field: ADMIN_SETTINGS_KEY_V2,
          message: 'Stored Admin settings are corrupt (not an object) — keeping the previous in-memory value, or defaults.',
          applied: memoryFallback ? 'previous in-memory value' : 'defaults',
        });
        return memoryFallback ? { ...memoryFallback } : cloneDefaults();
      }
      if (typeof parsed.v === 'number' && parsed.v > ADMIN_SETTINGS_VERSION) {
        preserveNewerVersion(ADMIN_SETTINGS_KEY_V2, rawV2, parsed.v);
        return cloneDefaults();
      }
      return validateParsedAdmin(parsed, memoryFallback);
    }
    const rawV1 = localStorage.getItem(ADMIN_SETTINGS_KEY_V1);
    if (rawV1) {
      try {
        const parsedV1: unknown = JSON.parse(rawV1);
        if (isRecord(parsedV1)) {
          const migrated = validateParsedAdmin(parsedV1, memoryFallback);
          recordMigrationNotice('admin', 1, 2, 'Recommended/enforced are empty and the AI provider is unconfigured in v2.');
          writeAdmin(migrated);
          return migrated;
        }
      } catch {
        recordValidationNotice({
          kind: 'rejected',
          field: ADMIN_SETTINGS_KEY_V1,
          message: 'Stored v1 Admin settings are corrupt JSON — keeping the previous in-memory value, or defaults.',
          applied: memoryFallback ? 'previous in-memory value' : 'defaults',
        });
        return memoryFallback ? { ...memoryFallback } : cloneDefaults();
      }
    }
    return cloneDefaults();
  } catch {
    return memoryFallback ? { ...memoryFallback } : cloneDefaults();
  }
}

/**
 * Persist exactly what was validated — never re-clamp silently (C-18).
 * The wake phrase is trimmed (not a clamp). Missing v2 blocks are
 * filled from the documented defaults (initialisation, not correction).
 */
export function saveAdminSettings(next: AdminVoiceSettings): void {
  const safe: AdminVoiceSettings = {
    ...cloneDefaults(),
    ...next,
    v: ADMIN_SETTINGS_VERSION,
    wakePhrase: next.wakePhrase.trim(),
    recommended: next.recommended ?? { updatedAt: null, updatedBy: null },
    enforced: next.enforced ?? { updatedAt: null, updatedBy: null },
    aiProvider: next.aiProvider ?? { ...DEFAULT_AI_PROVIDER_CONFIG },
  };
  writeAdmin(safe);
}

/**
 * Detection threshold, numeric legacy wrapper (C-15): delegates to
 * `validateDetectionThreshold` and records the outcome's notices.
 * Tier A — 0.05 / 0.95 are applied as chosen with a warning; Tier C —
 * a non-finite value keeps `current`. `current` defaults to Heed's
 * 0.75 (the fresh-install provider); load paths pass the
 * provider-aware default explicitly. Prefer `validateDetectionThreshold`
 * for new code.
 */
export function clampDetectionThreshold(value: unknown, current: number = DEFAULT_HEED_DETECTION_THRESHOLD): number {
  return outcomeValue('admin.detectionThreshold', validateDetectionThreshold(value, current));
}

/**
 * Cooldown, numeric legacy wrapper (C-16): delegates to
 * `validateCooldownMs` and records the outcome's notices. Tier A —
 * applied as chosen (rounded to whole ms) with warnings below 500 ms,
 * below the 700 ms refractory, and above 10000 ms; Tier C — a
 * non-finite value keeps `current` (default 2000). Prefer
 * `validateCooldownMs` for new code.
 */
export function clampCooldownMs(value: unknown, current: number = DEFAULT_COOLDOWN_MS): number {
  return outcomeValue('admin.cooldownMs', validateCooldownMs(value, current));
}

export function resetAdminSettings(): AdminVoiceSettings {
  try {
    localStorage.removeItem(ADMIN_SETTINGS_KEY_V2);
    localStorage.removeItem(ADMIN_SETTINGS_KEY_V1);
  } catch { /* ignore */ }
  memoryFallback = null;
  return cloneDefaults();
}

/** Phrase rules: 1–4 words, 3–40 characters, letters/spaces/apostrophes/hyphens only. */
export type PhraseValidation = { ok: true; phrase: string } | { ok: false; reason: string };

export function validateWakePhrase(input: unknown): PhraseValidation {
  if (typeof input !== 'string') return { ok: false, reason: 'Wake phrase must be text.' };
  const phrase = input.trim().replace(/\s+/g, ' ');
  if (!phrase) return { ok: false, reason: 'Wake phrase cannot be empty.' };
  if (phrase.length < 3) return { ok: false, reason: 'Wake phrase is too short — use at least 3 characters.' };
  if (phrase.length > 40) return { ok: false, reason: 'Wake phrase is too long — keep it to 40 characters or fewer.' };
  const words = phrase.split(' ');
  if (words.length > 4) return { ok: false, reason: 'Wake phrase must be 4 words or fewer — short phrases are detected more reliably.' };
  if (!/^[A-Za-z][A-Za-z'’\- ]*$/.test(phrase)) {
    return { ok: false, reason: 'Use letters, spaces, apostrophes and hyphens only — no numbers or symbols.' };
  }
  if (words.some((w) => w.length < 2)) return { ok: false, reason: 'Each word in the phrase must be at least 2 letters.' };
  return { ok: true, phrase };
}

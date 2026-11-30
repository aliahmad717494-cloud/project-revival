// @ts-nocheck
/**
 * Named profiles — saved, named bundles of client-personal values
 * (ULTIMATE MASTER, design §4.2/§4.3, Decisions Q11).
 *
 * A profile snapshots ALL client-personal fields, wake settings
 * included (mic/TTS/conversation + sensitivity/noise/tolerance + D2
 * + VAD + confirmation bar). Absent field = keep current on apply.
 * Profiles NEVER contain Admin settings (no wake phrase, provider,
 * threshold, cooldown, recommended, enforced, or AI provider).
 *
 * `activeProfileId: null` means "no profile — manual values".
 * Switching profile is an explicit, logged action (`profile-apply`
 * history source). Storage key: `ali-ai-voice-agent.profiles.v1`.
 */
import { logConfigChange } from './config-change-history';
import {
  DEFAULT_CLIENT_WAKE_SETTINGS,
  loadClientWakeSettings,
  saveClientWakeSettings,
  type ClientWakeSettings,
} from './client-wake-settings';
import {
  loadSettings,
  saveSettings,
  type VoiceSettingsV2,
} from './settings';
import {
  preserveNewerVersion,
  recordValidationNotice,
  SUPPORTED_LANGUAGES,
  validateConfirmationBar,
  validateD2GateConfig,
  validateSlider,
  type ValidationOutcome,
} from './validation';

export const PROFILES_KEY = 'ali-ai-voice-agent.profiles.v1';
export const PROFILES_VERSION = 1;

/**
 * Snapshot values: every client-personal field. Storage-only fields
 * (`v`, `lastChangedAt`) are excluded — they are never snapshotted.
 */
export type ProfileValues = Partial<
  VoiceSettingsV2 & Omit<ClientWakeSettings, 'v' | 'lastChangedAt'>
>;

export interface NamedProfile {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  values: ProfileValues;
}

export interface ProfilesStore {
  v: number;
  profiles: NamedProfile[];
  activeProfileId: string | null;
}

export const EMPTY_PROFILES_STORE: ProfilesStore = { v: PROFILES_VERSION, profiles: [], activeProfileId: null };

/** Keys that may appear in a profile snapshot. Anything else (notably Admin keys) is stripped on load. */
const PROFILE_VALUE_KEYS: readonly string[] = [
  // general voice (settings.v2)
  'language',
  'voiceResponseEnabled',
  'speechRate',
  'volume',
  'returnToListening',
  'voiceName',
  'micGain',
  'noiseSuppression',
  'echoCancellation',
  'autoGainControl',
  'bargeIn',
  'continuousConversation',
  'continuousTimeoutSec',
  'responseLanguage',
  'stopPhrases',
  // client wake (client-wake-settings.v2)
  'sensitivity',
  'noiseFilter',
  'phraseTolerance',
  'preset',
  'd2',
  'd2Detached',
  'vad',
  'confirmationBar',
] as const;

/** Admin keys that must NEVER appear in a profile (asserted in tests). */
export const FORBIDDEN_PROFILE_KEYS: readonly string[] = [
  'wakePhrase',
  'providerId',
  'detectionThreshold',
  'cooldownMs',
  'recommended',
  'enforced',
  'aiProvider',
  'updatedAt',
  'updatedBy',
] as const;

let memoryFallback: ProfilesStore | null = null;

function uid(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Sanitize snapshot values from storage: allow-list the keys, drop
 * non-finite numbers and wrongly-typed fields (with a notice), and
 * validate the D2 block and confirmation bar through the §3
 * validators. A bad field is dropped (= keep current on apply),
 * never silently defaulted.
 */
export function sanitizeProfileValues(input: unknown, current: ProfileValues = {}): ProfileValues {
  if (!isRecord(input)) return {};
  const out: ProfileValues = {};
  for (const key of PROFILE_VALUE_KEYS) {
    const value = input[key];
    if (value === undefined) continue;
    switch (key) {
      case 'sensitivity':
      case 'noiseFilter':
      case 'phraseTolerance': {
        const outcome = validateSlider(value, (current[key] as number | undefined) ?? 50);
        if (outcome.ok) (out as Record<string, unknown>)[key] = outcome.value;
        else {
          recordValidationNotice({ kind: 'rejected', field: `profile.${key}`, message: outcome.reason, applied: 'field dropped — current value kept on apply' });
        }
        break;
      }
      case 'd2': {
        if (!isRecord(value)) break;
        const outcome: ValidationOutcome<{ modThresholdDb: number; flatFftLo: number; flatFftHi: number }> = validateD2GateConfig(
          {
            modThresholdDb: value.modThreshold as number | undefined,
            flatFftLo: value.flatLo as number | undefined,
            flatFftHi: value.flatHi as number | undefined,
          },
          {
            modThresholdDb: DEFAULT_CLIENT_WAKE_SETTINGS.d2.modThreshold,
            flatFftLo: DEFAULT_CLIENT_WAKE_SETTINGS.d2.flatLo,
            flatFftHi: DEFAULT_CLIENT_WAKE_SETTINGS.d2.flatHi,
          },
          typeof value.enabled === 'boolean' ? value.enabled : true,
        );
        if (outcome.ok) {
          out.d2 = {
            enabled: typeof value.enabled === 'boolean' ? value.enabled : true,
            flatLo: outcome.value.flatFftLo,
            flatHi: outcome.value.flatFftHi,
            modThreshold: outcome.value.modThresholdDb,
          };
        } else {
          recordValidationNotice({ kind: 'rejected', field: 'profile.d2', message: outcome.reason, applied: 'field dropped — current D2 kept on apply' });
        }
        break;
      }
      case 'confirmationBar': {
        const outcome = validateConfirmationBar(value, null);
        if (outcome.ok) out.confirmationBar = outcome.value;
        break;
      }
      case 'preset': {
        if (value === 'strict' || value === 'balanced' || value === 'responsive' || value === 'custom') out.preset = value;
        break;
      }
      case 'language': {
        // Same allow-list as validateLanguage (C-36): every LanguageId +
        // legacy 'ur-en'. A profile saved with 'it' must apply, not
        // silently drop the language (Stream 9 asymmetry fix).
        if (typeof value === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(value)) {
          out.language = value as VoiceSettingsV2['language'];
        }
        break;
      }
      case 'voiceName': {
        if (value === null || typeof value === 'string') out.voiceName = value;
        break;
      }
      case 'responseLanguage': {
        if (
          value === 'same-as-input' ||
          (typeof value === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(value))
        ) {
          out.responseLanguage = value as VoiceSettingsV2['responseLanguage'];
        }
        break;
      }
      case 'stopPhrases': {
        if (Array.isArray(value) && value.every((v) => typeof v === 'string')) out.stopPhrases = [...(value as string[])];
        break;
      }
      case 'vad': {
        if (isRecord(value)) {
          const vad: Record<string, unknown> = {};
          for (const k of ['energyGateRmsDbfs', 'voiceBandMinFraction', 'd2ActiveRmsDbfs', 'bargeInRmsDbfs', 'owwHangoverFrames']) {
            if (typeof value[k] === 'number' && Number.isFinite(value[k])) vad[k] = value[k];
          }
          out.vad = vad as unknown as ProfileValues['vad'];
        }
        break;
      }
      default: {
        // Booleans and plain numbers: keep only correctly-typed values.
        if (
          key === 'voiceResponseEnabled' ||
          key === 'returnToListening' ||
          key === 'noiseSuppression' ||
          key === 'echoCancellation' ||
          key === 'autoGainControl' ||
          key === 'bargeIn' ||
          key === 'continuousConversation' ||
          key === 'd2Detached'
        ) {
          if (typeof value === 'boolean') (out as Record<string, unknown>)[key] = value;
        } else if (typeof value === 'number' && Number.isFinite(value)) {
          (out as Record<string, unknown>)[key] = value;
        }
        break;
      }
    }
  }
  return out;
}

/** Snapshot the live client-personal values (general + wake) right now. */
export function snapshotCurrentClientSettings(): ProfileValues {
  const general = loadSettings();
  const wake = loadClientWakeSettings();
  return {
    language: general.language,
    voiceResponseEnabled: general.voiceResponseEnabled,
    speechRate: general.speechRate,
    volume: general.volume,
    returnToListening: general.returnToListening,
    voiceName: general.voiceName,
    micGain: general.micGain,
    noiseSuppression: general.noiseSuppression,
    echoCancellation: general.echoCancellation,
    autoGainControl: general.autoGainControl,
    bargeIn: general.bargeIn,
    continuousConversation: general.continuousConversation,
    continuousTimeoutSec: general.continuousTimeoutSec,
    responseLanguage: general.responseLanguage,
    stopPhrases: [...general.stopPhrases],
    sensitivity: wake.sensitivity,
    noiseFilter: wake.noiseFilter,
    phraseTolerance: wake.phraseTolerance,
    preset: wake.preset,
    d2: { ...wake.d2 },
    d2Detached: wake.d2Detached,
    vad: { ...wake.vad },
    confirmationBar: wake.confirmationBar,
  };
}

function validateName(name: unknown): string {
  if (typeof name !== 'string') throw new Error('Profile name must be text.');
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Profile name cannot be empty.');
  if (trimmed.length > 40) throw new Error('Profile name must be 40 characters or fewer.');
  return trimmed;
}

function writeProfiles(next: ProfilesStore): void {
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify({ ...next, v: PROFILES_VERSION }));
  } catch {
    memoryFallback = next;
  }
}

export function loadProfiles(): ProfilesStore {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (!raw) return memoryFallback ? { ...memoryFallback, profiles: [...memoryFallback.profiles] } : { ...EMPTY_PROFILES_STORE, profiles: [] };
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      recordValidationNotice({
        kind: 'rejected',
        field: PROFILES_KEY,
        message: 'Stored profiles are corrupt JSON — keeping the previous in-memory value, or an empty profile list.',
        applied: memoryFallback ? 'previous in-memory value' : 'empty profile list',
      });
      return memoryFallback ? { ...memoryFallback, profiles: [...memoryFallback.profiles] } : { ...EMPTY_PROFILES_STORE, profiles: [] };
    }
    if (!isRecord(parsed)) {
      recordValidationNotice({
        kind: 'rejected',
        field: PROFILES_KEY,
        message: 'Stored profiles are corrupt (not an object) — keeping the previous in-memory value, or an empty profile list.',
        applied: memoryFallback ? 'previous in-memory value' : 'empty profile list',
      });
      return memoryFallback ? { ...memoryFallback, profiles: [...memoryFallback.profiles] } : { ...EMPTY_PROFILES_STORE, profiles: [] };
    }
    if (typeof parsed.v === 'number' && parsed.v > PROFILES_VERSION) {
      preserveNewerVersion(PROFILES_KEY, raw, parsed.v);
      return { ...EMPTY_PROFILES_STORE, profiles: [] };
    }
    const profiles = Array.isArray(parsed.profiles)
      ? (parsed.profiles as unknown[]).flatMap((p) => {
          if (!isRecord(p) || typeof p.id !== 'string' || typeof p.name !== 'string') return [];
          return [
            {
              id: p.id,
              name: p.name,
              createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
              updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : Date.now(),
              values: sanitizeProfileValues(p.values),
            } satisfies NamedProfile,
          ];
        })
      : [];
    const activeProfileId =
      typeof parsed.activeProfileId === 'string' && profiles.some((p) => p.id === parsed.activeProfileId)
        ? parsed.activeProfileId
        : null;
    return { v: PROFILES_VERSION, profiles, activeProfileId };
  } catch {
    return memoryFallback ? { ...memoryFallback, profiles: [...memoryFallback.profiles] } : { ...EMPTY_PROFILES_STORE, profiles: [] };
  }
}

export function listProfiles(): NamedProfile[] {
  return loadProfiles().profiles.map((p) => ({ ...p, values: { ...p.values, d2: p.values.d2 ? { ...p.values.d2 } : undefined, vad: p.values.vad ? { ...p.values.vad } : undefined, stopPhrases: p.values.stopPhrases ? [...p.values.stopPhrases] : undefined } }));
}

export function getProfile(id: string): NamedProfile | null {
  return loadProfiles().profiles.find((p) => p.id === id) ?? null;
}

export function getActiveProfile(): NamedProfile | null {
  const store = loadProfiles();
  if (!store.activeProfileId) return null;
  return store.profiles.find((p) => p.id === store.activeProfileId) ?? null;
}

/**
 * Create a profile. With no `values`, snapshots the live
 * client-personal settings right now. Returns the created profile.
 */
export function createProfile(name: string, values?: ProfileValues): NamedProfile {
  const cleanName = validateName(name);
  const store = loadProfiles();
  const profile: NamedProfile = {
    id: uid(),
    name: cleanName,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    values: sanitizeProfileValues(values ?? snapshotCurrentClientSettings()),
  };
  writeProfiles({ ...store, profiles: [...store.profiles, profile] });
  logConfigChange('profile', `profile:${profile.id}`, '(none)', profile.name);
  return { ...profile, values: { ...profile.values } };
}

export function renameProfile(id: string, name: string): boolean {
  const cleanName = validateName(name);
  const store = loadProfiles();
  const profile = store.profiles.find((p) => p.id === id);
  if (!profile) return false;
  const oldName = profile.name;
  writeProfiles({
    ...store,
    profiles: store.profiles.map((p) => (p.id === id ? { ...p, name: cleanName, updatedAt: Date.now() } : p)),
  });
  logConfigChange('profile', `profile:${id}`, oldName, cleanName);
  return true;
}

export function deleteProfile(id: string): boolean {
  const store = loadProfiles();
  const profile = store.profiles.find((p) => p.id === id);
  if (!profile) return false;
  writeProfiles({
    ...store,
    profiles: store.profiles.filter((p) => p.id !== id),
    activeProfileId: store.activeProfileId === id ? null : store.activeProfileId,
  });
  logConfigChange('profile', `profile:${id}`, profile.name, '(deleted)');
  return true;
}

/**
 * Apply a profile: merge its snapshot into the live stores (absent
 * field = keep current, Decisions Q11) and mark it active. Values
 * were validated at snapshot/load time; the merge itself saves
 * verbatim through the stores' save paths. Returns false when the
 * profile does not exist. Switching profile is an explicit, logged
 * action.
 */
export function applyProfile(id: string): boolean {
  const store = loadProfiles();
  const profile = store.profiles.find((p) => p.id === id);
  if (!profile) return false;
  const previousActive = getActiveProfile();
  const values = profile.values;

  const general = loadSettings();
  const mergedGeneral: VoiceSettingsV2 = {
    ...general,
    ...(values.language !== undefined ? { language: values.language } : {}),
    ...(values.voiceResponseEnabled !== undefined ? { voiceResponseEnabled: values.voiceResponseEnabled } : {}),
    ...(values.speechRate !== undefined ? { speechRate: values.speechRate } : {}),
    ...(values.volume !== undefined ? { volume: values.volume } : {}),
    ...(values.returnToListening !== undefined ? { returnToListening: values.returnToListening } : {}),
    ...(values.voiceName !== undefined ? { voiceName: values.voiceName } : {}),
    ...(values.micGain !== undefined ? { micGain: values.micGain } : {}),
    ...(values.noiseSuppression !== undefined ? { noiseSuppression: values.noiseSuppression } : {}),
    ...(values.echoCancellation !== undefined ? { echoCancellation: values.echoCancellation } : {}),
    ...(values.autoGainControl !== undefined ? { autoGainControl: values.autoGainControl } : {}),
    ...(values.bargeIn !== undefined ? { bargeIn: values.bargeIn } : {}),
    ...(values.continuousConversation !== undefined ? { continuousConversation: values.continuousConversation } : {}),
    ...(values.continuousTimeoutSec !== undefined ? { continuousTimeoutSec: values.continuousTimeoutSec } : {}),
    ...(values.responseLanguage !== undefined ? { responseLanguage: values.responseLanguage } : {}),
    ...(values.stopPhrases !== undefined ? { stopPhrases: [...values.stopPhrases] } : {}),
  };
  saveSettings(mergedGeneral);

  const wake = loadClientWakeSettings();
  const mergedWake: ClientWakeSettings = {
    ...wake,
    d2: { ...wake.d2 },
    vad: { ...wake.vad },
    ...(values.sensitivity !== undefined ? { sensitivity: values.sensitivity } : {}),
    ...(values.noiseFilter !== undefined ? { noiseFilter: values.noiseFilter } : {}),
    ...(values.phraseTolerance !== undefined ? { phraseTolerance: values.phraseTolerance } : {}),
    ...(values.preset !== undefined ? { preset: values.preset } : {}),
    ...(values.d2 !== undefined ? { d2: { ...values.d2 } } : {}),
    ...(values.d2Detached !== undefined ? { d2Detached: values.d2Detached } : {}),
    ...(values.vad !== undefined ? { vad: { ...wake.vad, ...values.vad } } : {}),
    ...(values.confirmationBar !== undefined ? { confirmationBar: values.confirmationBar } : {}),
    lastChangedAt: Date.now(),
  };
  saveClientWakeSettings(mergedWake);

  writeProfiles({ ...store, activeProfileId: id });
  logConfigChange('profile-apply', 'profile:active', previousActive ? previousActive.name : '(manual values)', profile.name);
  return true;
}

/**
 * Switch the active profile explicitly. Passing an id applies that
 * profile; passing null clears the marker — "no profile, manual
 * values" — without changing any live value.
 */
export function setActiveProfile(id: string | null): boolean {
  if (id === null) {
    const store = loadProfiles();
    const previous = getActiveProfile();
    writeProfiles({ ...store, activeProfileId: null });
    logConfigChange('profile-apply', 'profile:active', previous ? previous.name : '(manual values)', '(manual values)');
    return true;
  }
  return applyProfile(id);
}

/** Clear all profiles (tests / privacy deletion). */
export function resetProfiles(): ProfilesStore {
  try {
    localStorage.removeItem(PROFILES_KEY);
  } catch { /* ignore */ }
  memoryFallback = null;
  return { ...EMPTY_PROFILES_STORE, profiles: [] };
}

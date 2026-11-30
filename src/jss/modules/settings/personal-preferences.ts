// @ts-nocheck
/**
 * §AM Stream S4 (22 Nov 2026) — personal preferences: the user's own
 * name and greeting preferences, remembered across sessions (local
 * only, this device only — nothing here ever leaves the device).
 *
 * Relationship to the named-profile store
 * (`src/modules/settings/profiles.ts`): that store snapshots VOICE
 * settings only — its allow-list strips every non-voice key, so a
 * name or a city could never live in a profile snapshot. Personal
 * preferences are therefore a COMPANION store that layers on top of
 * it: the app reads the active profile for voice behaviour and reads
 * this store for who the user is and how they like to be greeted.
 * This module never edits profiles.ts (outside this stream's file
 * ownership) and never writes into the profile snapshot.
 *
 * What is actually USED (not just stored):
 * - `displayName` — the proactive greeting on open, the "start my
 *   day" briefing, and the voice replies' owner addressing (App
 *   passes it as the `ownerName` fallback in the turn context, so
 *   replies address the user by name exactly like the signed-in
 *   profile name does).
 * - `homeCity` — echoed in the day briefing ("in Lahore") so the
 *   briefing reads as the user's own; it is never sent anywhere and
 *   never used to invent a forecast (weather / prayer lookups stay
 *   honestly unconnected until a live source exists).
 * - `greetingStyle` / `greetingEnabled` — shape / switch off the
 *   first-open-of-the-day greeting.
 *
 * Storage key: `ali-ai-voice-agent.personal-preferences.v1`.
 * Corrupt or wrongly-typed stored values fall back to the default
 * for that field (never a crash, never a guessed name).
 */

export const PERSONAL_PREFERENCES_KEY = 'ali-ai-voice-agent.personal-preferences.v1';
export const PERSONAL_PREFERENCES_VERSION = 1;

export const MAX_DISPLAY_NAME_LENGTH = 40;
export const MAX_HOME_CITY_LENGTH = 60;

export type GreetingStyle = 'warm' | 'brief';

export interface PersonalPreferences {
  /** How the assistant should address the user. Null = not told yet. */
  displayName: string | null;
  /** The user's home city, for the day briefing only. Null = not told yet. */
  homeCity: string | null;
  /** 'warm' = greeting + date/time (+ reminders in the briefing); 'brief' = greeting only. */
  greetingStyle: GreetingStyle;
  /** False = no proactive greeting on open (the setting is honoured, not ignored). */
  greetingEnabled: boolean;
}

export const DEFAULT_PERSONAL_PREFERENCES: PersonalPreferences = {
  displayName: null,
  homeCity: null,
  greetingStyle: 'warm',
  greetingEnabled: true,
};

let memoryFallback: PersonalPreferences | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Clean a display name: trimmed, single spaces, 1–40 chars, at least
 *  one letter, no control characters. Returns null when unusable —
 *  a bad stored name is dropped, never spoken back. */
export function cleanDisplayName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim().replace(/\s+/g, ' ');
  if (!clean || clean.length > MAX_DISPLAY_NAME_LENGTH) return null;
  if (!/[\p{L}]/u.test(clean)) return null;
  if (/[\u0000-\u001F\u007F]/.test(clean)) return null;
  return clean;
}

/** Clean a home city the same way (1–60 chars, at least one letter). */
export function cleanHomeCity(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim().replace(/\s+/g, ' ');
  if (!clean || clean.length > MAX_HOME_CITY_LENGTH) return null;
  if (!/[\p{L}]/u.test(clean)) return null;
  if (/[\u0000-\u001F\u007F]/.test(clean)) return null;
  return clean;
}

export function sanitizePersonalPreferences(input: unknown): PersonalPreferences {
  const out: PersonalPreferences = { ...DEFAULT_PERSONAL_PREFERENCES };
  if (!isRecord(input)) return out;
  if (input.displayName !== undefined) {
    const name = cleanDisplayName(input.displayName);
    if (name !== null) out.displayName = name;
  }
  if (input.homeCity !== undefined) {
    const city = cleanHomeCity(input.homeCity);
    if (city !== null) out.homeCity = city;
  }
  if (input.greetingStyle === 'warm' || input.greetingStyle === 'brief') {
    out.greetingStyle = input.greetingStyle;
  }
  if (typeof input.greetingEnabled === 'boolean') {
    out.greetingEnabled = input.greetingEnabled;
  }
  return out;
}

function writePreferences(next: PersonalPreferences): void {
  try {
    localStorage.setItem(
      PERSONAL_PREFERENCES_KEY,
      JSON.stringify({ ...next, v: PERSONAL_PREFERENCES_VERSION }),
    );
  } catch {
    memoryFallback = next;
  }
}

export function loadPersonalPreferences(): PersonalPreferences {
  try {
    const raw = localStorage.getItem(PERSONAL_PREFERENCES_KEY);
    if (!raw) {
      return memoryFallback ? { ...memoryFallback } : { ...DEFAULT_PERSONAL_PREFERENCES };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return memoryFallback ? { ...memoryFallback } : { ...DEFAULT_PERSONAL_PREFERENCES };
    }
    return sanitizePersonalPreferences(parsed);
  } catch {
    return memoryFallback ? { ...memoryFallback } : { ...DEFAULT_PERSONAL_PREFERENCES };
  }
}

export function savePersonalPreferences(prefs: PersonalPreferences): PersonalPreferences {
  const clean = sanitizePersonalPreferences(prefs);
  writePreferences(clean);
  return { ...clean };
}

/** Merge a partial update into the stored preferences and persist it. */
export function updatePersonalPreferences(patch: Partial<PersonalPreferences>): PersonalPreferences {
  return savePersonalPreferences({ ...loadPersonalPreferences(), ...patch });
}

/** Set the display name (voice "my name is …" / the settings panel).
 *  Returns the stored name, or null when the value was unusable and
 *  nothing was saved. */
export function setDisplayName(name: string): string | null {
  const clean = cleanDisplayName(name);
  if (clean === null) return null;
  updatePersonalPreferences({ displayName: clean });
  return clean;
}

/** Forget the stored display name only — city and greeting settings stay. */
export function forgetDisplayName(): void {
  updatePersonalPreferences({ displayName: null });
}

/** Clear every personal preference (privacy deletion). */
export function resetPersonalPreferences(): PersonalPreferences {
  try {
    localStorage.removeItem(PERSONAL_PREFERENCES_KEY);
  } catch {
    /* ignore */
  }
  memoryFallback = null;
  return { ...DEFAULT_PERSONAL_PREFERENCES };
}

/**
 * The name the assistant should use, in precedence order: the
 * explicitly stored display name first (the user told the assistant
 * directly), then the signed-in account name, then none. A stored
 * name is never overridden by the account name.
 */
export function resolveDisplayName(
  prefs: PersonalPreferences,
  signedInName: string | null | undefined,
): string | null {
  if (prefs.displayName) return prefs.displayName;
  const account = cleanDisplayName(signedInName);
  return account;
}

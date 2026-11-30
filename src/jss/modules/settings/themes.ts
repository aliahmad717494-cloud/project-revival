// @ts-nocheck
/**
 * Stream 5 — Themes + text size (MASTER FINAL BUILD, 17 Nov 2026,
 * docs/NEXT-LEVEL-FEATURES-BACKLOG.md §A7 / §E4).
 *
 * SEVEN colour themes (names proposed in §E4 — Ali to confirm or
 * rename any of them; the ids are stable, the display names are the
 * §E4 wording):
 *   1. Light (White)  2. Dark  3. Midnight Blue  4. Emerald Green
 *   5. Royal Purple  6. Sunset Orange  7. Ocean Teal.
 *
 * How a theme is applied: `applyTheme(id)` sets `data-theme` on the
 * document root (`<html data-theme="emerald">`). The actual colours
 * live in the app stylesheet (`src/styles.css`, `:root` = Dark plus
 * one `html[data-theme="…"]` block per theme) — this module holds the
 * same variable maps so tests and the Admin Panel can read them
 * without parsing CSS. The two must be kept in step: if a colour
 * changes, change it in BOTH places.
 *
 * Persistence: the user's choice is saved BOTH ways —
 *   - server: PUT /api/v1/me/settings { theme } / { font_size }
 *     (Stream 2 owns the endpoint; until it answers, or when the user
 *     is not signed in, the call fails and the local copy below is
 *     the truth — the choice still survives refresh);
 *   - local: localStorage keys below, so the choice survives refresh
 *     even before login.
 * `saveUserAppearance()` NEVER throws and NEVER silently drops the
 * choice: local is written first, the server call is best-effort,
 * and the result says plainly where it was saved.
 *
 * Defaults (§AL, 21 Nov 2026): the default theme is Light (White) —
 * modern white with an animated background — for fresh installs and
 * for existing installs that never picked a theme (see the one-time
 * migration in `initAppearance`: a stored 'dark' from the old default
 * is moved to Light; a theme the user or admin explicitly picked is
 * kept). Text stays Medium. A fresh install starts on the admin-set
 * default theme when one is set (`admin-settings.ts` `defaultTheme`,
 * default 'light'); a stored user choice always wins over the admin
 * default. All seven themes stay available in the picker.
 *
 * No secrets, no network calls besides the settings PUT, no D2 or
 * wake-word code touched here.
 */

import { getApiBaseUrl } from '../config';
import { getUserCsrfToken } from '../ai/settings-api';

export const THEME_STORAGE_KEY = 'ali-ai-voice-agent.theme.v1';
export const FONT_SIZE_STORAGE_KEY = 'ali-ai-voice-agent.font-size.v1';
/** User-settings endpoint (Stream 2). Relative so the Vite dev proxy and the packaged server both work. */
export const ME_SETTINGS_URL = '/api/v1/me/settings';

export type ThemeId = 'light' | 'dark' | 'midnight' | 'emerald' | 'purple' | 'sunset' | 'teal';
export type FontSizeId = 'small' | 'medium' | 'large';

/** The CSS variables a theme must define (mirrored in src/styles.css). */
export const THEME_VARIABLES = [
  '--bg', '--bg-2', '--card', '--card-border', '--text',
  '--muted', '--accent', '--accent-2', '--danger', '--ok',
] as const;

export interface ThemeDefinition {
  id: ThemeId;
  /** Display name — the §E4 wording. */
  name: string;
  /** One plain-language line a normal user understands. */
  description: string;
  /** CSS-variable map — must define every THEME_VARIABLES key. */
  vars: Record<(typeof THEME_VARIABLES)[number], string>;
}

export interface FontSizeDefinition {
  id: FontSizeId;
  name: string;
  description: string;
}

/** §AL default — Light (White), the modern white theme. */
export const DEFAULT_THEME_ID: ThemeId = 'light';
export const DEFAULT_FONT_SIZE_ID: FontSizeId = 'medium';

/**
 * §AM Stream 8 — glassy hamburger drawer (22 Nov 2026).
 *
 * Canonical glass spec for the slide-in drawer. The values are
 * implemented in src/styles.css (.drawer, .drawer-overlay,
 * .drawer-glow); this object is the single spec the tests assert
 * the stylesheet against, so a value changed in one place and not
 * the other fails loudly instead of drifting silently. The glass
 * background itself is derived from the active theme's --bg-2 in
 * CSS (color-mix), so every theme gets matching glass without a
 * per-theme map here.
 */
export const DRAWER_GLASS_SPEC = {
  /** Backdrop blur of the drawer panel itself. */
  blurPx: 18,
  /** Colour-saturation boost behind the glass. */
  saturate: 1.5,
  /** Backdrop blur of the dimming overlay behind the drawer. */
  overlayBlurPx: 6,
  /** Diameter of the cursor-following glow spot (desktop, fine pointer only). */
  glowSizePx: 260,
  /** Drawer slide-in duration (ms) — transform-only, no layout. */
  slideMs: 250,
} as const;

/**
 * Glass panels (23 Nov 2026) — Admin, Client and auth panels share
 * the §AM Stream 8 drawer glass treatment. Mirrors
 * DRAWER_GLASS_SPEC exactly (blur 18, saturate 1.5, overlay blur 6)
 * so the panel stylesheet rules in `src/styles.css` (.glass-panel,
 * .glass-admin .admin-section, .glass-client .client-section) and
 * the auth card in `src/components/AuthPages.css` assert against
 * this spec the same way the drawer does. Durations mirror the
 * Phase 9 MOTION tokens — entranceMs = durationMs (500),
 * exitMs = fastMs (180), sheenMs = slowMs (800); no new durations
 * or easings are invented here.
 */
export const PANEL_GLASS_SPEC = {
  /** Backdrop blur of the glass panel itself. */
  blurPx: 18,
  /** Colour-saturation boost behind the glass. */
  saturate: 1.5,
  /** Backdrop blur of the dimming overlay behind a glass panel. */
  overlayBlurPx: 6,
  /** Panel entrance duration (ms) — MOTION.durationMs. */
  entranceMs: 500,
  /** Panel exit duration (ms) — MOTION.fastMs. */
  exitMs: 180,
  /** Glass sheen sweep duration (ms) — MOTION.slowMs. */
  sheenMs: 800,
} as const;

export const THEMES: readonly ThemeDefinition[] = [
  {
    id: 'light',
    name: 'Light (White)',
    description: 'Bright modern white — easy to read in daylight.',
    vars: {
      '--bg': '#f4f6fb',
      '--bg-2': '#ffffff',
      '--card': '#ffffff',
      '--card-border': 'rgba(15, 23, 42, 0.10)',
      '--text': '#0f172a',
      '--muted': '#475569',
      '--accent': '#0284c7',
      '--accent-2': '#0d9488',
      '--danger': '#dc2626',
      '--ok': '#059669',
    },
  },
  {
    id: 'dark',
    name: 'Dark',
    description: 'Dark — the usual look, easy on the eyes at night.',
    vars: {
      '--bg': '#0b1020',
      '--bg-2': '#111832',
      '--card': 'rgba(255, 255, 255, 0.06)',
      '--card-border': 'rgba(255, 255, 255, 0.12)',
      '--text': '#eef2ff',
      '--muted': '#9aa5c4',
      '--accent': '#7dd3fc',
      '--accent-2': '#2dd4bf',
      '--danger': '#f87171',
      '--ok': '#34d399',
    },
  },
  {
    id: 'midnight',
    name: 'Midnight Blue',
    description: 'Deep blue night — darker than Dark, with blue tones.',
    vars: {
      '--bg': '#050816',
      '--bg-2': '#0a1128',
      '--card': 'rgba(147, 197, 253, 0.07)',
      '--card-border': 'rgba(147, 197, 253, 0.16)',
      '--text': '#dbeafe',
      '--muted': '#93a4c8',
      '--accent': '#60a5fa',
      '--accent-2': '#5eead4',
      '--danger': '#f87171',
      '--ok': '#34d399',
    },
  },
  {
    id: 'emerald',
    name: 'Emerald Green',
    description: 'Calm green — leafy, relaxed tones.',
    vars: {
      '--bg': '#04120d',
      '--bg-2': '#06231a',
      '--card': 'rgba(167, 243, 208, 0.07)',
      '--card-border': 'rgba(167, 243, 208, 0.16)',
      '--text': '#d1fae5',
      '--muted': '#7fb89f',
      '--accent': '#34d399',
      '--accent-2': '#6ee7b7',
      '--danger': '#f87171',
      '--ok': '#4ade80',
    },
  },
  {
    id: 'purple',
    name: 'Royal Purple',
    description: 'Rich royal purple — bold and warm.',
    vars: {
      '--bg': '#150826',
      '--bg-2': '#221040',
      '--card': 'rgba(221, 214, 254, 0.08)',
      '--card-border': 'rgba(221, 214, 254, 0.18)',
      '--text': '#ede9fe',
      '--muted': '#b7a8d9',
      '--accent': '#c4b5fd',
      '--accent-2': '#f0abfc',
      '--danger': '#f87171',
      '--ok': '#34d399',
    },
  },
  {
    id: 'sunset',
    name: 'Sunset Orange',
    description: 'Warm orange — like an evening sky.',
    vars: {
      '--bg': '#1c0f08',
      '--bg-2': '#2a1a0e',
      '--card': 'rgba(254, 215, 170, 0.08)',
      '--card-border': 'rgba(254, 215, 170, 0.18)',
      '--text': '#ffedd5',
      '--muted': '#d6a97c',
      '--accent': '#fb923c',
      '--accent-2': '#f472b6',
      '--danger': '#f87171',
      '--ok': '#4ade80',
    },
  },
  {
    id: 'teal',
    name: 'Ocean Teal',
    description: 'Blue-green sea tones — fresh and calm.',
    vars: {
      '--bg': '#04202a',
      '--bg-2': '#07303d',
      '--card': 'rgba(153, 246, 228, 0.07)',
      '--card-border': 'rgba(153, 246, 228, 0.16)',
      '--text': '#ccfbf1',
      '--muted': '#7fb3ad',
      '--accent': '#2dd4bf',
      '--accent-2': '#38bdf8',
      '--danger': '#f87171',
      '--ok': '#34d399',
    },
  },
];

export const FONT_SIZES: readonly FontSizeDefinition[] = [
  { id: 'small', name: 'Small', description: 'Small text — fits more on the screen.' },
  { id: 'medium', name: 'Medium', description: 'Medium text — the normal size.' },
  { id: 'large', name: 'Large', description: 'Large text — bigger and easier to read.' },
];

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEMES as readonly ThemeDefinition[]).some((t) => t.id === value);
}

export function isFontSizeId(value: unknown): value is FontSizeId {
  return value === 'small' || value === 'medium' || value === 'large';
}

export function themeById(id: ThemeId): ThemeDefinition {
  return THEMES.find((t) => t.id === id) ?? THEMES[0]!;
}

export function fontSizeById(id: FontSizeId): FontSizeDefinition {
  return FONT_SIZES.find((f) => f.id === id) ?? FONT_SIZES[1]!;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function safeStorage(): StorageLike | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

/** The stored theme choice, or null when the user has never chosen one. */
export function readStoredTheme(storage: StorageLike | null = safeStorage()): ThemeId | null {
  try {
    const raw = storage?.getItem(THEME_STORAGE_KEY) ?? null;
    return isThemeId(raw) ? raw : null;
  } catch {
    return null;
  }
}

/** The stored text-size choice, or null when the user has never chosen one. */
export function readStoredFontSize(storage: StorageLike | null = safeStorage()): FontSizeId | null {
  try {
    const raw = storage?.getItem(FONT_SIZE_STORAGE_KEY) ?? null;
    return isFontSizeId(raw) ? raw : null;
  } catch {
    return null;
  }
}

/** Effective theme: the stored choice, or the §AL default (Light). */
export function loadTheme(storage: StorageLike | null = safeStorage()): ThemeId {
  return readStoredTheme(storage) ?? DEFAULT_THEME_ID;
}

/** Effective text size: the stored choice, or the existing default (Medium). */
export function loadFontSize(storage: StorageLike | null = safeStorage()): FontSizeId {
  return readStoredFontSize(storage) ?? DEFAULT_FONT_SIZE_ID;
}

/**
 * Which theme a fresh install starts with. Precedence: the user's own
 * stored choice first, then the admin-set default, then Light. An
 * unknown admin value is ignored (never a crash, never a blank theme).
 */
export function resolveTheme(stored: ThemeId | null, adminDefault?: ThemeId | null): ThemeId {
  if (stored !== null && isThemeId(stored)) return stored;
  if (adminDefault !== undefined && adminDefault !== null && isThemeId(adminDefault)) return adminDefault;
  return DEFAULT_THEME_ID;
}

/**
 * Apply a theme: validates the id (unknown → Light, never blank),
 * sets `data-theme` on the document root, and stores the choice
 * locally so it survives refresh. Returns the theme actually applied.
 */
export function applyTheme(themeId: unknown, doc: Document = document, storage: StorageLike | null = safeStorage()): ThemeId {
  const id = isThemeId(themeId) ? themeId : DEFAULT_THEME_ID;
  try {
    doc.documentElement.setAttribute('data-theme', id);
  } catch {
    /* no DOM (SSR/tests without jsdom) — the stored value is still the truth */
  }
  try {
    storage?.setItem(THEME_STORAGE_KEY, id);
  } catch {
    /* storage unavailable — the attribute above still applies for this page */
  }
  return id;
}

/**
 * Apply a text size: validates (unknown → Medium), sets
 * `data-font-size` on the document root, and stores the choice.
 * Returns the size actually applied.
 */
export function applyFontSize(size: unknown, doc: Document = document, storage: StorageLike | null = safeStorage()): FontSizeId {
  const id = isFontSizeId(size) ? size : DEFAULT_FONT_SIZE_ID;
  try {
    doc.documentElement.setAttribute('data-font-size', id);
  } catch {
    /* no DOM — the stored value is still the truth */
  }
  try {
    storage?.setItem(FONT_SIZE_STORAGE_KEY, id);
  } catch {
    /* storage unavailable — the attribute above still applies for this page */
  }
  return id;
}

/**
 * Cross-device appearance sync (23 Nov 2026): apply the theme /
 * text size the server holds for the signed-in account, after login
 * or session restore.
 *
 * Only values that pass `isThemeId` / `isFontSizeId` are applied,
 * through the same `applyTheme` / `applyFontSize` (DOM attribute +
 * localStorage) a manual pick uses. A value the server holds exactly
 * as 'dark' is a real explicit choice and IS applied — the §AL Light
 * default only governs what the server stores for users who never
 * picked a theme (see the server defaults in server/lib/users.js).
 *
 * Missing, invalid, or null settings apply NOTHING and keep the local
 * appearance untouched — no defaults are filled in for missing
 * values, nothing is sent to the server, and this never throws.
 * Returns what was actually applied (null = not applied, local kept).
 */
export function applyServerAppearance(
  settings: { theme?: unknown; font_size?: unknown } | null | undefined,
  doc: Document = document,
  storage: StorageLike | null = safeStorage(),
): { theme: ThemeId | null; fontSize: FontSizeId | null } {
  let theme: ThemeId | null = null;
  let fontSize: FontSizeId | null = null;
  try {
    if (settings && typeof settings === 'object') {
      if (isThemeId(settings.theme)) theme = applyTheme(settings.theme, doc, storage);
      if (isFontSizeId(settings.font_size)) fontSize = applyFontSize(settings.font_size, doc, storage);
    }
  } catch {
    /* never throw — the local appearance stays as it was */
  }
  return { theme, fontSize };
}

export interface SaveAppearanceResult {
  /** 'server' = the account copy saved; 'local' = saved on this device only. */
  saved: 'server' | 'local';
  status?: number;
  /** Plain-language reason when the server copy did not save. */
  error?: string;
}

/**
 * Save a theme / text-size choice. Local storage is written FIRST
 * (so the choice survives refresh even before login or when the
 * server is down), then the account copy is attempted with
 * PUT /api/v1/me/settings. Never throws: a failed server call returns
 * `{ saved: 'local', … }` with the reason, and the local choice stands.
 * `fetchFn` is injectable so tests can mock the server.
 */
export async function saveUserAppearance(
  patch: { theme?: ThemeId; font_size?: FontSizeId },
  fetchFn: typeof fetch | undefined = undefined,
): Promise<SaveAppearanceResult> {
  const body: { theme?: ThemeId; font_size?: FontSizeId } = {};
  const storage = safeStorage();
  if (patch.theme !== undefined && isThemeId(patch.theme)) {
    body.theme = patch.theme;
    try {
      storage?.setItem(THEME_STORAGE_KEY, patch.theme);
    } catch {
      /* storage unavailable — the server copy below is still attempted */
    }
  }
  if (patch.font_size !== undefined && isFontSizeId(patch.font_size)) {
    body.font_size = patch.font_size;
    try {
      storage?.setItem(FONT_SIZE_STORAGE_KEY, patch.font_size);
    } catch {
      /* storage unavailable — the server copy below is still attempted */
    }
  }
  if (Object.keys(body).length === 0) {
    return { saved: 'local', error: 'Nothing valid to save.' };
  }
  const doFetch = fetchFn ?? globalThis.fetch;
  if (typeof doFetch !== 'function') {
    return { saved: 'local', error: 'No network available — saved on this device only.' };
  }
  try {
    // §AK Stream 3: the settings PUT goes through the configured backend
    // (Settings → Backend URL). ME_SETTINGS_URL stays exported as the
    // same-origin default spelling (tests assert against it).
    //
    // CSRF fix (23 Nov 2026): the server requires the session's CSRF
    // token on this mutation or it answers 403 csrf_failed. Send the
    // token settings-api.ts already owns (set by getMe() after login
    // or session restore) — the same token UserApi.request() sends;
    // no new token is created and none is stored here. Without a
    // token (signed out) the call is still attempted and the existing
    // local fallback below applies.
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const csrfToken = getUserCsrfToken();
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
    const res = await doFetch(`${getApiBaseUrl()}/me/settings`, {
      method: 'PUT',
      headers,
      credentials: 'include',
      body: JSON.stringify(body),
    });
    if (res.ok) return { saved: 'server', status: res.status };
    return {
      saved: 'local',
      status: res.status,
      error: `Server answered ${res.status} — saved on this device only.`,
    };
  } catch {
    return { saved: 'local', error: 'Server not reached — saved on this device only.' };
  }
}

/**
 * One-time §AL migration marker: set after the first `initAppearance`
 * run that applies the §AL default-theme rule, so the migration below
 * never runs twice and never overrides a choice made after §AL.
 */
export const THEME_AL_MIGRATION_KEY = 'ali-ai-voice-agent.theme.al-migration.v1';

/**
 * Apply the stored appearance on load: the user's stored theme (or
 * the admin default for a fresh install, or Light), plus the stored
 * text size (or Medium). Call once at app start (integration) and
 * when the Client Panel opens. Returns what was applied.
 *
 * §AL migration (21 Nov 2026): the old default was Dark, and
 * `initAppearance` always wrote the resolved default into storage —
 * so a stored 'dark' on an existing install almost certainly means
 * "never picked a theme", not "chose Dark". On the first run after
 * §AL, a stored 'dark' (user or admin default) is treated as no
 * choice, so the install moves to the Light default. Any other stored
 * theme is a real pick and is kept untouched.
 */
export function initAppearance(
  adminDefaultTheme?: ThemeId | null,
  doc: Document = document,
  storage: StorageLike | null = safeStorage(),
): { theme: ThemeId; fontSize: FontSizeId } {
  let stored = readStoredTheme(storage);
  let adminDefault = adminDefaultTheme ?? null;
  let migrated = false;
  try {
    migrated = storage?.getItem(THEME_AL_MIGRATION_KEY) === '1';
  } catch {
    migrated = true; // storage unavailable — never migrate blindly
  }
  if (!migrated) {
    if (stored === 'dark') stored = null;
    if (adminDefault === 'dark') adminDefault = null;
    try {
      storage?.setItem(THEME_AL_MIGRATION_KEY, '1');
    } catch {
      /* storage unavailable — the theme above still applies for this page */
    }
  }
  const theme = applyTheme(resolveTheme(stored, adminDefault), doc, storage);
  const fontSize = applyFontSize(loadFontSize(storage), doc, storage);
  return { theme, fontSize };
}

/** Clear the stored appearance choices (fresh-install defaults on next load). */
export function resetAppearance(storage: StorageLike | null = safeStorage()): void {
  try {
    storage?.removeItem(THEME_STORAGE_KEY);
    storage?.removeItem(FONT_SIZE_STORAGE_KEY);
  } catch {
    /* ignore */
  }
  try {
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-font-size');
  } catch {
    /* no DOM */
  }
}

// @ts-nocheck
/**
 * Shared design system — DESIGN TOKENS (Phase 6 Shared Consistency,
 * 22 Nov 2026).
 *
 * ONE source of truth for design tokens and shared-component values
 * used by the website (main project), the Android app (same Vite
 * bundle), and the Lovable package. This file is CANONICAL in the main
 * project (`~/workspace/ali-ai-voice-agent/`); the Lovable package
 * carries a byte-identical copy kept in step by
 * `scripts/sync-shared.mjs` (run `npm run sync:shared` in the main
 * project). Never edit the package copy by hand — edit here and sync.
 * `tests/phase6-shared-consistency.test.ts` fails if the two copies
 * drift, and fails if these tokens drift from `themes.ts` /
 * `styles.css`.
 *
 * What lives here: brand colours, the 7 theme accent pairs, type
 * scale, spacing, radii, shadows, drawer (glassy, §AM), one-line rows
 * (§AM text cleanup), and the 44 px touch target (Phase 5 Android).
 * What does NOT live here: the gold `website/` marketing site — its
 * gold theme vs the sky/teal app is an OPEN DECISION for Ali (Phase 5
 * §8 item 4). Do NOT re-skin or retire `website/`; it is deliberately
 * left out of this system until Ali decides.
 *
 * No secrets, no network, no side effects — pure constants.
 */

export const DESIGN_TOKENS_VERSION = 'phase6-shared-1';

/** Brand — sky/teal (§AL white default, Phase 6 teal fix). */
export const BRAND = {
  /** Sky — primary accent (light theme `--accent`). */
  sky: '#0284c7',
  /** Teal — secondary accent (light theme `--accent-2`). */
  teal: '#0d9488',
  /** Light sky used for dark-theme accents. */
  skyLight: '#7dd3fc',
  /** Light teal used for dark-theme accents. */
  tealLight: '#2dd4bf',
  /** Default page background (light theme `--bg`). */
  bgLight: '#f4f6fb',
} as const;

/**
 * The 7 themes' accent pairs — MUST match `src/modules/settings/themes.ts`
 * (`THEMES` var maps) and `src/styles.css` (`html[data-theme="…"]`
 * blocks) exactly. The Royal Purple theme keeps its own purple accents
 * (Ali's theme choice); only the default dark themes were de-purpled
 * in Phase 6 (dark/midnight `accent-2` → teal).
 */
export const THEME_ACCENTS = {
  light: { accent: '#0284c7', accent2: '#0d9488' },
  dark: { accent: '#7dd3fc', accent2: '#2dd4bf' },
  midnight: { accent: '#60a5fa', accent2: '#5eead4' },
  emerald: { accent: '#34d399', accent2: '#6ee7b7' },
  purple: { accent: '#c4b5fd', accent2: '#f0abfc' },
  sunset: { accent: '#fb923c', accent2: '#f472b6' },
  teal: { accent: '#2dd4bf', accent2: '#38bdf8' },
} as const;

export type ThemeAccentId = keyof typeof THEME_ACCENTS;

/** Default theme for fresh installs (§AL): Light (White). */
export const DEFAULT_THEME_ID = 'light' as const;

/** Typography — system stack + Roboto (no new web-font dependency). */
export const TYPOGRAPHY = {
  fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  /** Base / small / large text sizes (themes.ts FontSizeId). */
  sizes: { small: 14, medium: 16, large: 18 },
  /** Brand mark (dashboard header). */
  brandMark: 34,
  /** Section / card title. */
  cardTitle: 17,
  /** Body / hint text. */
  hint: 13.5,
} as const;

/** Spacing scale (px). */
export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

/** Corner radii (px). */
export const RADII = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

/** Shadows (CSS values). */
export const SHADOWS = {
  card: '0 1px 3px rgba(15, 23, 42, 0.08)',
  drawer: '0 8px 32px rgba(2, 6, 23, 0.25)',
  pop: '0 4px 16px rgba(2, 6, 23, 0.18)',
} as const;

/**
 * Hamburger drawer (§AM glassy, Phase 6 grouped) — frosted glass,
 * cursor glow, sheen sweep, scroll lock. Values are the canonical
 * ones in `styles.css` (`.drawer`, `.drawer-group-label`).
 */
export const DRAWER = {
  /** Frosted-glass background. */
  background: 'rgba(255, 255, 255, 0.72)',
  backgroundDark: 'rgba(11, 16, 32, 0.78)',
  blur: 'blur(18px) saturate(1.4)',
  width: 320,
  /** Group heading (Assistant / Categories / Shortcuts / Account). */
  groupLabelSize: 12,
  groupLabelTracking: '0.08em',
} as const;

/**
 * Glass panels (23 Nov 2026) — Admin / Client / auth surfaces.
 * Mirrors DRAWER above and PANEL_GLASS_SPEC in
 * `src/modules/settings/themes.ts` (blur 18px, saturate 1.5,
 * entrance 500ms / exit 180ms / sheen 800ms — the Phase 9 MOTION
 * tokens durationMs / fastMs / slowMs). Values are the canonical
 * ones in `src/styles.css` (.glass-panel) and
 * `src/components/AuthPages.css` (.auth-page).
 */
export const PANEL_GLASS = {
  /** Frosted-glass background. */
  background: 'rgba(255, 255, 255, 0.72)',
  backgroundDark: 'rgba(11, 16, 32, 0.78)',
  blur: 'blur(18px) saturate(1.5)',
  /** Panel entrance duration (ms) — MOTION.durationMs. */
  entranceMs: 500,
  /** Panel exit duration (ms) — MOTION.fastMs. */
  exitMs: 180,
  /** Glass sheen sweep duration (ms) — MOTION.slowMs. */
  sheenMs: 800,
} as const;

/**
 * One-line rows (§AM text cleanup) — every option is one line:
 * name + live state ("Already allowed" / "Denied"), tap to allow.
 * No filler text anywhere.
 */
export const ONE_LINE_ROW = {
  /** Live-state labels — the ONLY state words a row shows. */
  allowedLabel: 'Already allowed',
  deniedLabel: 'Denied',
  /** Row height keeps the row to a single line. */
  minHeight: 44,
} as const;

/** Touch targets (Phase 5 Android, `@media (pointer: coarse)`). */
export const TOUCH_TARGET_MIN_PX = 44;

/** Pressed / focus interaction states (Phase 6). */
export const INTERACTION = {
  pressedScale: 0.97,
  focusOutlineWidth: 2,
} as const;

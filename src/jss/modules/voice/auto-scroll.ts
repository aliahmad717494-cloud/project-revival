// @ts-nocheck
/**
 * S3 — N7 Slow page scroll (in-app auto-scroll).
 * Voice: "scroll this page slowly" / "stop scrolling". Adjustable
 * speed (slow/medium). Smooth, respects prefers-reduced-motion
 * (when reduced motion is on, scrolling does not auto-start — the
 * user is told why). Works on the app's own pages only; scrolling
 * OTHER apps (Facebook, a document in another app) is APK-native
 * and is labelled as such.
 */
export type ScrollSpeed = 'slow' | 'medium';

export const SCROLL_SPEED_PX_PER_SEC: Record<ScrollSpeed, number> = {
  slow: 24,
  medium: 60,
};

export function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch { return false; }
}

export interface AutoScrollState {
  active: boolean;
  speed: ScrollSpeed;
}

export function parseScrollCommand(text: string): { action: 'start'; speed: ScrollSpeed } | { action: 'stop' } | null {
  const t = text.trim().toLowerCase();
  if (/stop\s+scrolling|scrolling\s+(band|stop|ruk)/.test(t)) return { action: 'stop' };
  if (/scroll\s+(this\s+)?page\s+slowly|aahista\s+scroll|scroll\s+slow/.test(t)) return { action: 'start', speed: 'slow' };
  if (/scroll\s+(this\s+)?page/.test(t)) return { action: 'start', speed: 'medium' };
  return null;
}

/** One animation-frame step: pixels to scroll for `dtMs` at `speed`. Pure — testable without a DOM. */
export function scrollStepPx(speed: ScrollSpeed, dtMs: number): number {
  return (SCROLL_SPEED_PX_PER_SEC[speed] * dtMs) / 1000;
}

export const AUTO_SCROLL_NOTE =
  'Scrolls this app’s own pages only. Scrolling other apps (Facebook, documents elsewhere) needs the JSS phone app — the web page cannot scroll another app.';

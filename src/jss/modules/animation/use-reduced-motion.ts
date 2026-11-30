// @ts-nocheck
/**
 * Phase 9 — Animations (22 Nov 2026).
 *
 * `prefers-reduced-motion` helpers. Every Phase 9 animation consults
 * these first: under reduced motion the UI renders in its final,
 * static state — no scroll coupling, no tilt, no magnetic pull, no
 * reveal animation. Mirrored verbatim into the Lovable package.
 */
import { useEffect, useState } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';

/** True when the user asked for reduced motion (safe on the server). */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(QUERY).matches;
}

/** Live hook: follows the media query if the user changes it mid-session. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => prefersReducedMotion());
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(QUERY);
    const onChange = () => setReduced(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    // Older browsers: addListener / removeListener.
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);
  return reduced;
}

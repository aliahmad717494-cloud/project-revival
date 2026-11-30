// @ts-nocheck
/**
 * Phase 9 — Animations (22 Nov 2026).
 *
 * Scroll progress for one section, 0 → 1 as the section travels
 * through the viewport (0 = just entering at the bottom, 1 = just
 * leaving at the top). Drives the LayeredShowcase parallax/zoom.
 *
 * - rAF-throttled scroll/resize listeners (passive), so scrolling
 *   itself is never blocked and no layout is forced per frame.
 * - Returns 0 under `prefers-reduced-motion` (static layout) and
 *   when the element is absent — the section never disappears and
 *   never shifts layout because of this hook.
 * Mirrored verbatim into the Lovable package.
 */
import { useEffect, useState, type RefObject } from 'react';
import { prefersReducedMotion } from './use-reduced-motion';

function progressFor(el: HTMLElement): number {
  const rect = el.getBoundingClientRect();
  const vh = typeof window !== 'undefined' ? window.innerHeight || 1 : 1;
  // Travel distance: viewport height + element height.
  const raw = (vh - rect.top) / (vh + rect.height);
  if (!Number.isFinite(raw)) return 0;
  return Math.min(1, Math.max(0, raw));
}

export function useScrollProgress(ref: RefObject<HTMLElement | null>): number {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (prefersReducedMotion()) {
      setProgress(0);
      return;
    }
    let raf = 0;
    let scheduled = false;
    const update = () => {
      scheduled = false;
      setProgress(progressFor(el));
    };
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(raf);
    };
  }, [ref]);

  return progress;
}

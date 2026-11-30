// @ts-nocheck
/**
 * W3 — Scroll effects (23 Nov 2026, visual-effects round).
 *
 * ScrollProgress — a thin scroll-progress bar pinned to the top of
 * the SPA. Page-level progress (0 → 1 as the document scrolls),
 * rAF-throttled passive scroll/resize listeners following the
 * use-scroll-progress.ts pattern, so scrolling is never blocked.
 *
 * - Transform/opacity only: the bar fills via scaleX, never width —
 *   zero layout shift.
 * - Under `prefers-reduced-motion` no listener is attached and the
 *   bar renders as an honest static full-width bar — never a fake
 *   animated one, and never hidden content.
 * - Decorative (aria-hidden): it duplicates information already
 *   available from the scrollbar.
 * Mirrored verbatim into the Lovable package.
 */
import { useEffect, useState } from 'react';
import { useReducedMotion } from '../modules/animation/use-reduced-motion';
import './ScrollProgress.css';

/** Page scroll progress 0 → 1 (0 when the page does not scroll). */
function pageProgress(): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 0;
  const max = document.documentElement.scrollHeight - document.documentElement.clientHeight;
  if (!max || max <= 0 || !Number.isFinite(max)) return 0;
  return Math.min(1, Math.max(0, window.scrollY / max));
}

export default function ScrollProgress() {
  const reducedMotion = useReducedMotion();
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (reducedMotion) return;
    let raf = 0;
    let scheduled = false;
    const update = () => {
      scheduled = false;
      setProgress(pageProgress());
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
  }, [reducedMotion]);

  // Reduced motion: static full-width bar (scaleX 1), no animation.
  const scale = reducedMotion ? 1 : progress;
  return (
    <div className="scroll-progress" aria-hidden="true">
      <div className="scroll-progress-bar" style={{ transform: `scaleX(${scale})` }} />
    </div>
  );
}

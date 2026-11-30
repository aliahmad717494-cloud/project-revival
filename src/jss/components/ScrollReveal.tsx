// @ts-nocheck
/**
 * Phase 9 — Animations (22 Nov 2026).
 *
 * ScrollReveal — a restrained scroll reveal. The wrapped content
 * fades/slides in once when it enters the viewport (IntersectionObserver,
 * fires once, then unobserves — no re-triggering on scroll up/down).
 *
 * - Content is NEVER hidden without a fallback: if IntersectionObserver
 *   is unavailable, or the user prefers reduced motion, the content
 *   renders visible immediately (no opacity-0 trap).
 * - Transform/opacity only — no layout shift while revealing.
 * - `delayMs` staggers siblings (e.g. dashboard cards, 60 ms apart).
 * - Agent D fix (23 Nov 2026): the observer used `threshold: 0.12`,
 *   which can NEVER fire for a wrapper taller than
 *   viewportHeight / 0.12 — at an 800px viewport that is any wrapper
 *   taller than 6,667px. The dashboard category wrappers for Social
 *   (6,999px), Life (10,582px) and Tools (21,248px) stayed at
 *   opacity 0 forever, so the whole category — including the Dialer,
 *   Daily Post, YouTube search, Humanize, Language panels and all 100
 *   tools — was invisible in a real browser even though it was in the
 *   DOM. `threshold: 0` fires when the element enters the viewport,
 *   which is the documented intent above; the fade/slide still plays
 *   once and the observer still disconnects after firing.
 * Mirrored verbatim into the Lovable package.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { prefersReducedMotion } from '../modules/animation/use-reduced-motion';

export interface ScrollRevealProps {
  children: ReactNode;
  className?: string;
  /** Stagger delay in ms (0 = no delay). */
  delayMs?: number;
  /** Inline style for the wrapper — e.g. `display: none` so a
   *  category-filtered dashboard section stays hidden (W3 scroll
   *  effects, 23 Nov 2026). The reveal never overrides it. */
  style?: CSSProperties;
}

export default function ScrollReveal({ children, className = '', delayMs = 0, style: styleProp }: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState<boolean>(() =>
    prefersReducedMotion() || typeof IntersectionObserver === 'undefined',
  );

  useEffect(() => {
    if (visible) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0, rootMargin: '0px 0px -6% 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  const style: CSSProperties = {
    ...styleProp,
    ...(delayMs > 0 ? { transitionDelay: `${delayMs}ms` } : {}),
  };
  return (
    <div ref={ref} className={`scroll-reveal${visible ? ' is-visible' : ''}${className ? ` ${className}` : ''}`} style={style}>
      {children}
    </div>
  );
}

// @ts-nocheck
/**
 * Visual effects, category 1 — global custom cursor (23 Nov 2026).
 *
 * A trailing ring + dot that follows the pointer with rAF lerp
 * smoothing. It is a SUPPLEMENT to the native cursor, never a
 * replacement: the native pointer is never hidden and keyboard
 * focus stays fully visible.
 *
 * Hover states (via document-level mouseover/mouseout delegation):
 * interactive elements (button / link / [role=button] / form
 * controls / [data-cursor]) grow the ring, text fields shrink the
 * dot, cards get a wider ring.
 *
 * Magnetism: the ring is gently attracted toward the centre of the
 * hovered interactive element, capped at MOTION.magneticMaxPx —
 * the SAME token MagneticButton uses. The element-side magnetism
 * (translating the wrapped element toward the cursor) stays owned
 * by MagneticButton; this file does not duplicate that logic, it
 * only moves the ring toward the element.
 *
 * Gating: renders nothing on touch / coarse-pointer devices and
 * nothing under `prefers-reduced-motion` (existing
 * use-reduced-motion helper). Mirrored verbatim into the Lovable
 * package.
 */
import { useEffect, useRef, useState } from 'react';
import { MOTION } from '../modules/animation/motion-tokens';
import { useReducedMotion } from '../modules/animation/use-reduced-motion';
import './CustomCursor.css';

const FINE_POINTER_QUERY = '(hover: hover) and (pointer: fine)';

/** Elements that grow the ring. */
export const CURSOR_INTERACTIVE_SELECTOR =
  'button, a, [role="button"], input, select, textarea, label, summary, [data-cursor]';
/** Text-entry elements: the dot hides, the ring narrows. */
const CURSOR_TEXT_SELECTOR = 'input, textarea, select';
/** Cards: a wider, softer ring. */
const CURSOR_CARD_SELECTOR = '.card, [data-cursor="card"]';

export type CursorHoverState = 'default' | 'interactive' | 'text' | 'card';

/** True only on devices with a fine pointer that supports hover. */
export function hasFinePointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(FINE_POINTER_QUERY).matches;
}

/** Resolve the hover state for the element under the pointer (null = none). */
export function cursorStateFor(target: Element | null): CursorHoverState {
  if (!target || typeof target.closest !== 'function') return 'default';
  if (target.closest(CURSOR_TEXT_SELECTOR)) return 'text';
  if (target.closest(CURSOR_CARD_SELECTOR)) return 'card';
  if (target.closest(CURSOR_INTERACTIVE_SELECTOR)) return 'interactive';
  return 'default';
}

function clamp(value: number, max: number): number {
  return Math.max(-max, Math.min(max, value));
}

export default function CustomCursor() {
  const reducedMotion = useReducedMotion();
  const [enabled, setEnabled] = useState<boolean>(() => hasFinePointer());
  const [hoverState, setHoverState] = useState<CursorHoverState>('default');
  const [pressed, setPressed] = useState(false);
  const [visible, setVisible] = useState(false);
  const dotRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  // Mutable per-frame values live in refs — no React re-render per frame.
  const targetRef = useRef({ x: -100, y: -100 });
  const dotPosRef = useRef({ x: -100, y: -100 });
  const ringPosRef = useRef({ x: -100, y: -100 });
  const attractRef = useRef<{ x: number; y: number } | null>(null);

  // Follow the fine-pointer media query if it changes mid-session.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(FINE_POINTER_QUERY);
    const onChange = () => setEnabled(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  useEffect(() => {
    if (!enabled || reducedMotion) return;

    const onPointerMove = (e: PointerEvent) => {
      targetRef.current = { x: e.clientX, y: e.clientY };
      setVisible((v) => (v ? v : true));
    };
    const onPointerDown = () => setPressed(true);
    const onPointerUp = () => setPressed(false);
    const onLeaveWindow = () => setVisible(false);
    const onMouseOver = (e: MouseEvent) => {
      const el = e.target as Element | null;
      const state = cursorStateFor(el);
      setHoverState((prev) => (prev === state ? prev : state));
      // Attraction target: centre of the hovered interactive element.
      const interactive = el && typeof el.closest === 'function'
        ? el.closest(CURSOR_INTERACTIVE_SELECTOR) as Element | null
        : null;
      if (interactive && state !== 'text') {
        const rect = interactive.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          attractRef.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
          return;
        }
      }
      attractRef.current = null;
    };
    const onMouseOut = (e: MouseEvent) => {
      // Only reset when the pointer truly leaves for a non-interactive
      // target (moving between children of one button must not flicker).
      const next = cursorStateFor(e.relatedTarget as Element | null);
      setHoverState((prev) => (prev === next ? prev : next));
      if (next === 'default') attractRef.current = null;
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    document.addEventListener('mouseover', onMouseOver);
    document.addEventListener('mouseout', onMouseOut);
    document.documentElement.addEventListener('mouseleave', onLeaveWindow);

    let raf = 0;
    const tick = () => {
      const target = targetRef.current;
      const dot = dotPosRef.current;
      const ring = ringPosRef.current;
      dot.x += (target.x - dot.x) * MOTION.cursorDotLerp;
      dot.y += (target.y - dot.y) * MOTION.cursorDotLerp;
      // Ring trails slower, with a subtle pull toward the hovered
      // element's centre, capped at the shared magnetic token.
      let ringTargetX = target.x;
      let ringTargetY = target.y;
      const attract = attractRef.current;
      if (attract) {
        ringTargetX += clamp(attract.x - target.x, MOTION.magneticMaxPx);
        ringTargetY += clamp(attract.y - target.y, MOTION.magneticMaxPx);
      }
      ring.x += (ringTargetX - ring.x) * MOTION.cursorRingLerp;
      ring.y += (ringTargetY - ring.y) * MOTION.cursorRingLerp;
      const dotEl = dotRef.current;
      const ringEl = ringRef.current;
      if (dotEl) dotEl.style.transform = `translate3d(${dot.x.toFixed(1)}px, ${dot.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      if (ringEl) ringEl.style.transform = `translate3d(${ring.x.toFixed(1)}px, ${ring.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('mouseover', onMouseOver);
      document.removeEventListener('mouseout', onMouseOut);
      document.documentElement.removeEventListener('mouseleave', onLeaveWindow);
    };
  }, [enabled, reducedMotion]);

  if (!enabled || reducedMotion) return null;

  const ringClass = [
    'custom-cursor-ring',
    hoverState !== 'default' ? `is-${hoverState}` : '',
    pressed ? 'is-pressed' : '',
    visible ? 'is-visible' : '',
  ].filter(Boolean).join(' ');
  const dotClass = [
    'custom-cursor-dot',
    hoverState === 'text' ? 'is-text' : '',
    pressed ? 'is-pressed' : '',
    visible ? 'is-visible' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className="custom-cursor" aria-hidden="true">
      <div ref={ringRef} className={ringClass} />
      <div ref={dotRef} className={dotClass} />
    </div>
  );
}

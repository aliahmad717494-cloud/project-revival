// @ts-nocheck
/**
 * Phase 9 — Animations, item 3 (22 Nov 2026).
 *
 * MagneticButton — a restrained magnetic wrapper for a single
 * button/link. On fine-pointer devices the wrapped element drifts
 * a few pixels toward the cursor and springs smoothly back to its
 * normal state on mouse leave. It never moves form inputs, never
 * interferes with text selection (it only translates the wrapper),
 * and is fully inert on touch devices (no mouse events fire) and
 * under `prefers-reduced-motion`.
 *
 * Usage: wrap exactly one interactive child (button or link).
 * Mirrored verbatim into the Lovable package.
 */
import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { MOTION } from '../modules/animation/motion-tokens';
import { useReducedMotion } from '../modules/animation/use-reduced-motion';

export interface MagneticButtonProps {
  children: ReactNode;
  className?: string;
  /** Maximum pull toward the cursor in px (default MOTION.magneticMaxPx). */
  strength?: number;
}

export default function MagneticButton({ children, className = '', strength = MOTION.magneticMaxPx }: MagneticButtonProps) {
  const ref = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const [transform, setTransform] = useState('');

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (reducedMotion) return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTransform(`translate3d(${(x * strength * 2).toFixed(1)}px, ${(y * strength * 2).toFixed(1)}px, 0)`);
  };

  const handleMouseLeave = () => setTransform('');

  return (
    <div
      ref={ref}
      className={`magnetic-wrap${className ? ` ${className}` : ''}`}
      style={{ transform: transform || undefined }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      {children}
    </div>
  );
}

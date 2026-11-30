// @ts-nocheck
/**
 * Phase 9 — Animations, item 1 (22 Nov 2026).
 *
 * LayeredShowcase — the scroll-based layered image animation
 * (prompt Phase 7 spec), built from the behaviour spec + the ORA SWISS
 * master reference (§3 parallax/depth, §6F: background 0.3×, product
 * 1×, foreground 1.4× scroll speed). The supplied Phase 7 HTML
 * scroll-effect reference file was NOT FOUND anywhere in the
 * workspace, so this is an original implementation of the spec —
 * no supplied file was copied or invented.
 *
 * Behaviour:
 * - Layers move at different rates as the section scrolls (parallax):
 *   `depth` 0 = static background, 1 = full travel, >1 = foreground.
 * - The centre element zooms smoothly (scale 1 → 1.12 by default)
 *   as the section travels through the viewport, and eases back on
 *   reverse scroll — scroll drives it both ways, like the ORA SWISS
 *   hero rotation.
 * - Scrolling is never blocked, content never disappears, and there
 *   is no layout shift: layers are absolutely positioned inside a
 *   fixed-size section; only transforms change.
 * - Under `prefers-reduced-motion` everything renders static at
 *   rest scale (progress forced to 0).
 * - Images are lazy-loaded and async-decoded; a layer may also be
 *   any React node (CSS gradient orbs, glass shapes), so a showcase
 *   never needs a heavy image to work. The ~2 MB logo PNGs in
 *   `public/logos/` are deliberately NOT used as showcase layers.
 * - Pointer parallax (W2 visual effects, 23 Nov 2026): on fine-pointer
 *   devices the layers and the centre shift subtly with the pointer,
 *   ADDED to the scroll transform — scroll behaviour is unchanged.
 *   Static under `prefers-reduced-motion` and on coarse pointers.
 * - Image layers fade in on load over a neutral placeholder gradient;
 *   a failed image leaves the placeholder, never a broken-image icon.
 * Mirrored verbatim into the Lovable package.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { MOTION } from '../modules/animation/motion-tokens';
import { useReducedMotion } from '../modules/animation/use-reduced-motion';
import { useScrollProgress } from '../modules/animation/use-scroll-progress';

/** Maximum pointer-parallax shift (px) for a layer at depth 1 when the
 *  pointer crosses the section edge to edge. The centre uses half. */
const POINTER_PARALLAX_MAX_PX = 12;

/** Neutral placeholder shown behind a loading (or failed) image layer —
 *  theme-agnostic so a missing image never leaves a hole. */
const IMAGE_PLACEHOLDER =
  'linear-gradient(135deg, rgba(148, 163, 184, 0.28), rgba(148, 163, 184, 0.08))';

/**
 * Pointer offset over the section, normalised to [-0.5, 0.5] on each
 * axis (0 = centre). rAF-throttled; resets to centre on pointerleave.
 * Inactive unless `enabled` and the device reports a fine pointer.
 */
function usePointerOffset(ref: RefObject<HTMLElement | null>, enabled: boolean): { x: number; y: number } {
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    if (!window.matchMedia('(pointer: fine)').matches) return;
    let raf = 0;
    let scheduled = false;
    let latest = { x: 0, y: 0 };
    const apply = () => {
      scheduled = false;
      setOffset(latest);
    };
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      raf = requestAnimationFrame(apply);
    };
    const onMove = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      latest = {
        x: Math.min(0.5, Math.max(-0.5, (e.clientX - rect.left) / rect.width - 0.5)),
        y: Math.min(0.5, Math.max(-0.5, (e.clientY - rect.top) / rect.height - 0.5)),
      };
      schedule();
    };
    const onLeave = () => {
      latest = { x: 0, y: 0 };
      schedule();
    };
    el.addEventListener('pointermove', onMove, { passive: true });
    el.addEventListener('pointerleave', onLeave);
    return () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      cancelAnimationFrame(raf);
    };
  }, [ref, enabled]);

  return offset;
}

/**
 * One image layer: fades in over a neutral placeholder once loaded;
 * on error the image is dropped entirely and the placeholder stays,
 * so a missing asset never shows a broken-image icon or a hole.
 */
function LayerImage({ src, alt }: { src: string; alt?: string }) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    // A new src restarts the cycle; a cached image may already be
    // complete before onLoad fires.
    setStatus('loading');
    const img = imgRef.current;
    if (img && img.complete) setStatus(img.naturalWidth > 0 ? 'loaded' : 'error');
  }, [src]);

  if (status === 'error') {
    return <div aria-hidden style={{ position: 'absolute', inset: 0, background: IMAGE_PLACEHOLDER }} />;
  }
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        inset: 0,
        background: status === 'loaded' ? 'transparent' : IMAGE_PLACEHOLDER,
      }}
    >
      <img
        ref={imgRef}
        src={src}
        alt={alt ?? ''}
        loading="lazy"
        decoding="async"
        onLoad={() => setStatus('loaded')}
        onError={() => setStatus('error')}
        style={{
          opacity: status === 'loaded' ? 1 : 0,
          transition: `opacity ${MOTION.durationMs}ms ${MOTION.easeOut}`,
        }}
      />
    </div>
  );
}

export interface LayeredShowcaseLayer {
  /** Image layer (lazy-loaded). Omit for a node-only layer. */
  src?: string;
  alt?: string;
  /** Any node (gradient orb, glass shape, caption). */
  node?: ReactNode;
  /** Parallax depth: 0 = background, 1 = full travel, >1 = foreground. */
  depth?: number;
  className?: string;
}

export interface LayeredShowcaseProps {
  layers: LayeredShowcaseLayer[];
  /** The centre element — zooms with scroll. */
  center?: ReactNode;
  /** Zoom range [rest, fully scrolled]. Defaults to MOTION.showcaseZoom. */
  centerZoom?: readonly [number, number];
  /** The section's own content (copy, buttons) — renders above layers. */
  children?: ReactNode;
  className?: string;
  /** Accessible label for the section. */
  label?: string;
  /** Pointer parallax on/off. Default true; still inert under
   *  reduced motion and on coarse-pointer (touch) devices. */
  pointerParallax?: boolean;
}

export default function LayeredShowcase({
  layers,
  center,
  centerZoom = MOTION.showcaseZoom,
  children,
  className = '',
  label,
  pointerParallax = true,
}: LayeredShowcaseProps) {
  const ref = useRef<HTMLElement>(null);
  const reducedMotion = useReducedMotion();
  const rawProgress = useScrollProgress(ref);
  // Static under reduced motion: layers at rest (y = 0) and the
  // centre at rest scale — never a mid-travel offset.
  const progress = reducedMotion ? 0.5 : rawProgress;
  const centerScale = reducedMotion
    ? centerZoom[0]
    : centerZoom[0] + (centerZoom[1] - centerZoom[0]) * progress;
  // Pointer parallax, added to the scroll transform. Zero under
  // reduced motion (hook disabled) and on coarse pointers.
  const pointer = usePointerOffset(ref, !reducedMotion && pointerParallax);

  return (
    <section
      ref={ref}
      className={`layered-showcase${className ? ` ${className}` : ''}`}
      aria-label={label}
    >
      {layers.map((layer, i) => {
        const depth = layer.depth ?? 0.5;
        // Parallax: layers travel at different rates around the centre
        // of the section's travel, so background lags and foreground leads.
        // The pointer term is ADDED to the scroll term — scrolling
        // behaves exactly as before; the pointer only nudges it.
        const y =
          (progress - 0.5) * depth * MOTION.parallaxTravelPx +
          pointer.y * 2 * depth * POINTER_PARALLAX_MAX_PX;
        const x = pointer.x * 2 * depth * POINTER_PARALLAX_MAX_PX;
        const style: CSSProperties = { transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)` };
        return (
          <div key={i} className={`layered-layer${layer.className ? ` ${layer.className}` : ''}`} style={style} aria-hidden>
            {layer.src ? (
              <LayerImage src={layer.src} alt={layer.alt} />
            ) : null}
            {layer.node}
          </div>
        );
      })}
      {center ? (
        <div
          className="layered-center"
          aria-hidden
          style={{
            transform: `translate(calc(-50% + ${(pointer.x * POINTER_PARALLAX_MAX_PX).toFixed(1)}px), calc(-50% + ${(pointer.y * POINTER_PARALLAX_MAX_PX).toFixed(1)}px)) scale(${centerScale.toFixed(3)})`,
          }}
        >
          {center}
        </div>
      ) : null}
      <div className="layered-content">{children}</div>
    </section>
  );
}

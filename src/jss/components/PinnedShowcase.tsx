// @ts-nocheck
/**
 * W3 — Scroll effects (23 Nov 2026, visual-effects round).
 *
 * PinnedShowcase — the SPA's one pinned/cinematic scroll treatment.
 * The dashboard hero (LayeredShowcase) already parallax-zooms on
 * entry, so the pin lives here instead: a closing showcase moment
 * at the bottom of DashboardHome, below the category grid.
 *
 * - A 200vh outer section; the inner panel is `position: sticky`
 *   (top 0, 100svh), so it stays pinned while the page scrolls
 *   through the extra viewport of travel.
 * - The pin is genuinely scroll-driven: `useScrollProgress` measures
 *   the OUTER section's travel (0 → 1), so the orbs parallax and
 *   the mic disc zooms continuously while pinned — not frozen.
 * - Reuses the existing visual language, no new assets: the
 *   `.layered-orb` / `.layered-disc` classes from styles.css and the
 *   MOTION zoom/parallax tokens.
 * - Transform/opacity only — no layout shift. Under
 *   `prefers-reduced-motion` the hook returns progress 0 (static
 *   rest state) and the CSS unpins the panel (static, auto height),
 *   so there is no tall empty scroll.
 * Mirrored verbatim into the Lovable package.
 */
import { useRef, type CSSProperties } from 'react';
import { MOTION } from '../modules/animation/motion-tokens';
import { useScrollProgress } from '../modules/animation/use-scroll-progress';
import './PinnedShowcase.css';

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

export default function PinnedShowcase() {
  const ref = useRef<HTMLDivElement>(null);
  // 0 under prefers-reduced-motion (hook contract) — static rest state.
  const progress = useScrollProgress(ref);
  const [zoomRest, zoomFull] = MOTION.showcaseZoom;

  const orbA: CSSProperties = {
    transform: `translate3d(0, ${((progress - 0.5) * 0.35 * MOTION.parallaxTravelPx).toFixed(1)}px, 0)`,
  };
  const orbB: CSSProperties = {
    transform: `translate3d(0, ${((progress - 0.5) * 0.7 * MOTION.parallaxTravelPx).toFixed(1)}px, 0)`,
  };
  const discScale = zoomRest + (zoomFull - zoomRest) * progress;
  const disc: CSSProperties = { transform: `scale(${discScale.toFixed(3)})` };
  // The second line fades in over the second half of the pin.
  const stepOpacity = clamp01((progress - 0.5) / 0.5);

  return (
    <div ref={ref} className="pinned-showcase" aria-label="How Hey Ali works">
      <div className="pinned-showcase-sticky">
        <span className="layered-orb layered-orb-a" style={orbA} aria-hidden />
        <span className="layered-orb layered-orb-b" style={orbB} aria-hidden />
        <div className="pinned-showcase-center" style={disc} aria-hidden>
          <span className="layered-disc">🎙️</span>
        </div>
        <div className="pinned-showcase-copy">
          <h2>Say &ldquo;Hey Ali&rdquo; — and keep scrolling</h2>
          <p>Your assistant listens, understands, and answers — hands-free.</p>
          <p className="pinned-showcase-step" style={{ opacity: stepOpacity }}>
            Wake it, speak naturally, and get on with your day.
          </p>
        </div>
      </div>
    </div>
  );
}

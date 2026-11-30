// @ts-nocheck
/**
 * Phase 9 — Animations (22 Nov 2026).
 *
 * Motion tokens: the single source for durations, easings, tilt and
 * parallax magnitudes used by the Phase 9 animation components
 * (ScrollReveal, LayeredShowcase, ThreeDCard, MagneticButton) and the
 * Phase 9 stylesheet block. No secrets, no network, no side effects —
 * pure constants. Mirrored verbatim into the Lovable package.
 *
 * NOTE (Phase 7/8 reference files): the supplied Phase 7 HTML
 * scroll-effect file and the Phase 8 Aceternity 3D Card file were NOT
 * FOUND anywhere in the workspace (Phase 1 finding). Everything in
 * this module is implemented from the behaviour specs in the Phase 9
 * task + the ORA SWISS premium cinematic master reference — no
 * supplied file was copied or invented.
 */

export const MOTION = {
  /** Standard reveal / entrance duration (ms). */
  durationMs: 500,
  /** Fast micro-interaction duration (ms). */
  fastMs: 180,
  /** Slow cinematic duration (ms) — panel wipes, section transitions. */
  slowMs: 800,
  /** Entrance easing (ORA SWISS master reference §4: power3.out feel). */
  easeOut: 'cubic-bezier(0.22, 1, 0.36, 1)',
  /** Firm wipe easing (ORA SWISS master reference §4: power4.inOut feel). */
  easeInOut: 'cubic-bezier(0.76, 0, 0.24, 1)',
  /** Maximum 3D-card tilt (degrees) on any axis. */
  tiltMaxDeg: 12,
  /** Default per-item 3D depth (px) for CardItem translateZ. */
  cardDepthPx: 18,
  /** Maximum magnetic pull (px) toward the cursor. */
  magneticMaxPx: 6,
  /** Centre-image zoom range for the layered showcase: [rest, scrolled]. */
  showcaseZoom: [1, 1.12] as const,
  /** Parallax travel (px) for a layer at depth 1 across the section. */
  parallaxTravelPx: 120,
  /** Custom cursor dot diameter (px) — CustomCursor.css mirrors it. */
  cursorDotPx: 8,
  /** Custom cursor ring diameter (px) — CustomCursor.css mirrors it. */
  cursorRingPx: 36,
  /** Dot lerp per rAF frame toward the pointer (0..1). */
  cursorDotLerp: 0.35,
  /** Ring lerp per rAF frame toward the pointer (0..1, slower = trail). */
  cursorRingLerp: 0.16,
  /** Ring scale while hovering an interactive element. */
  cursorHoverScale: 1.6,
} as const;

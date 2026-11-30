// @ts-nocheck
/**
 * Phase 9 — Animations, item 2 (22 Nov 2026).
 *
 * Aceternity-style 3D Card, adapted faithfully to this project
 * (prompt Phase 8 spec). The supplied Aceternity 3D Card reference
 * file was NOT FOUND anywhere in the workspace, so this is an
 * original implementation of the spec's behaviour — no supplied file
 * was copied or invented.
 *
 * Export names are EXACT (other components may import them — do not
 * rename): `CardContainer`, `CardBody`, `CardItem`, `useMouseEnter`.
 *
 * Behaviour preserved from the spec:
 * - CSS perspective on the container; mouse position tracking;
 *   RotateX/RotateY from the cursor position; `transform-style:
 *   preserve-3d` on body and items; TranslateX/Y/Z per item;
 *   smooth transitions; reset to the original position on mouse
 *   leave; independent 3D depth per card item (each CardItem takes
 *   its own translateX/Y/Z).
 *
 * Adaptations to this project (no Tailwind here — do not force it
 * in): plain React state + CSS transitions instead of framer-motion
 * springs (same visible behaviour, no new dependency), classes from
 * `styles.css` (Phase 9 block), design-token tilt/depth values.
 * No `clsx` / `tailwind-merge` was needed — plain string concat
 * covers the class merging here, so no new dependency was added.
 *
 * Touch devices: mouse events never fire, so the card simply stays
 * in its attractive static state — fully usable, no tilt, no cost.
 * Under `prefers-reduced-motion` the tilt is disabled the same way.
 * Mirrored verbatim into the Lovable package.
 *
 * W4 visual-effects round (23 Nov 2026) — perspective + lighting
 * response: a subtle radial highlight follows the pointer across the
 * card (CSS vars --mx/--my, updated on pointermove, driving a
 * radial-gradient sheen in ThreeDCard.css). Transform/opacity only —
 * zero layout shift. Fine-pointer only: under reduced motion the
 * highlight stays hidden, and on touch devices no mouse events fire
 * so it never appears. The tilt behaviour above is unchanged.
 */
import {
  createContext,
  useContext,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { MOTION } from '../modules/animation/motion-tokens';
import { useReducedMotion } from '../modules/animation/use-reduced-motion';
import './ThreeDCard.css';

const MouseEnterContext = createContext<boolean>(false);

/** True while the pointer is inside the nearest CardContainer. */
export function useMouseEnter(): boolean {
  return useContext(MouseEnterContext);
}

export interface CardContainerProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** Maximum tilt in degrees on any axis (default MOTION.tiltMaxDeg). */
  tiltMax?: number;
}

export function CardContainer({ children, className = '', style, tiltMax = MOTION.tiltMaxDeg }: CardContainerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const [isMouseEntered, setIsMouseEntered] = useState(false);
  const [transform, setTransform] = useState('');
  // Pointer position as percentages across the card (50/50 = centre).
  // Drives the --mx/--my vars for the highlight sheen in ThreeDCard.css.
  const [highlight, setHighlight] = useState({ mx: 50, my: 50 });

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (reducedMotion) return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    // Cursor right → rotateY positive; cursor down → rotateX negative
    // (top edge tilts away), the Aceternity direction.
    setTransform(`rotateY(${(x * tiltMax).toFixed(2)}deg) rotateX(${(-y * tiltMax).toFixed(2)}deg)`);
    // Same pointer position, as percentages, for the lighting response.
    setHighlight({ mx: (x + 0.5) * 100, my: (y + 0.5) * 100 });
  };

  const handleMouseLeave = () => {
    // Reset to the original position on mouse leave.
    setTransform('');
    setIsMouseEntered(false);
  };

  return (
    <MouseEnterContext.Provider value={isMouseEntered}>
      <div
        ref={ref}
        className={`card-3d-container${className ? ` ${className}` : ''}`}
        style={{
          ...style,
          transform: transform || undefined,
          '--mx': `${highlight.mx.toFixed(1)}%`,
          '--my': `${highlight.my.toFixed(1)}%`,
        } as CSSProperties}
        onMouseEnter={() => setIsMouseEntered(true)}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
      >
        {children}
        {/* Pointer-following highlight: absolutely positioned, pointer-
            events none, opacity only — no layout shift, no click
            interference. Hidden under reduced motion (and on touch,
            where no mouse events fire at all). */}
        <span
          className="card-3d-highlight"
          aria-hidden="true"
          style={{ opacity: !reducedMotion && isMouseEntered ? 1 : 0 }}
        />
      </div>
    </MouseEnterContext.Provider>
  );
}

export interface CardBodyProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/** Preserve-3d wrapper: the direct child of CardContainer. */
export function CardBody({ children, className = '', style }: CardBodyProps) {
  return (
    <div className={`card-3d-body${className ? ` ${className}` : ''}`} style={style}>
      {children}
    </div>
  );
}

export interface CardItemProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  translateX?: number;
  translateY?: number;
  /** Independent 3D depth for this item (px). */
  translateZ?: number;
  rotateX?: number;
  rotateY?: number;
  rotateZ?: number;
}

/**
 * One depth layer of the card. When the pointer is inside the card
 * it sits at its own translate/rotate; on leave it returns to
 * translate(0, 0, 0) with a smooth transition.
 */
export function CardItem({
  children,
  className = '',
  style,
  translateX = 0,
  translateY = 0,
  translateZ = 0,
  rotateX = 0,
  rotateY = 0,
  rotateZ = 0,
}: CardItemProps) {
  const isMouseEntered = useMouseEnter();
  const transform = isMouseEntered
    ? `translate3d(${translateX}px, ${translateY}px, ${translateZ}px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) rotateZ(${rotateZ}deg)`
    : 'translate3d(0px, 0px, 0px) rotateX(0deg) rotateY(0deg) rotateZ(0deg)';
  return (
    <div className={`card-3d-item${className ? ` ${className}` : ''}`} style={{ ...style, transform }}>
      {children}
    </div>
  );
}

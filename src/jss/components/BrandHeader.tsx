// @ts-nocheck
/**
 * Brand header — Stream 6 (MASTER FINAL BUILD).
 *
 * Small presentational header for the JSS website. It reads the site name
 * from src/modules/brand.ts (single source of truth) and renders nothing
 * else. Integration into src/App.tsx is done by the parent/integration
 * step — this file only provides the component.
 */
import { SITE_DISPLAY_NAME, SITE_NAME, SITE_TAGLINE } from '../modules/brand';

export default function BrandHeader() {
  return (
    <header aria-label="Site header">
      <span style={{ display: 'inline-block', background: '#0a1128', borderRadius: 10, padding: 4, lineHeight: 0 }}>
        <img src="/logos/jss-main-logo.png" alt="JSS" width={40} height={40} style={{ display: 'block', borderRadius: 6 }} />
      </span>
      <div>{SITE_NAME}</div>
      <div>{SITE_DISPLAY_NAME}</div>
      <p>{SITE_TAGLINE}</p>
    </header>
  );
}

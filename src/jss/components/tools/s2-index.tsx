// @ts-nocheck
/**
 * Tools §AG Stream 2 — category index.
 *
 * The COORDINATOR mounts these panels in the Tools area of the app
 * (App.tsx is shared — the coordinator adds the mount in one pass):
 *   import { TimeToolsPanel, TravelToolsPanel } from './components/tools/s2-index';
 */
export { TimeToolsPanel } from './TimeToolsPanel';
export { TravelToolsPanel } from './TravelToolsPanel';

/**
 * Tool-number key maps (Stage C5 — pins the #1–#18 inventory so a
 * panel removal fails loudly in tests/tool-inventory-count.test.ts).
 * Time & clock #1–#8, GPS & travel #9–#18. The single 'Running /
 * Distance / Trip Meter' card counts as THREE tools (#13/#14/#15,
 * Part F F2) — one card, three numbers.
 */
export const TOOLS_S2_PANEL_KEYS: Record<string, number[]> = {
  time: [1, 2, 3, 4, 5, 6, 7, 8],
  travel: [9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
};

// @ts-nocheck
/**
 * Tools §AG Stream 2 — action registration bundle.
 *
 * The COORDINATOR wires this into src/modules/actions/registry.ts:
 *   import { TOOLS_S2_ACTIONS } from './tools-s2-registry';
 *   for (const action of TOOLS_S2_ACTIONS) registerAction(action);
 *
 * (This file is NOT imported by registry.ts yet — the coordinator adds
 * the import in one pass so the other five parallel streams do not
 * clobber each other in the shared file.)
 *
 * NOTE: `set_alarm` (real ringing alarm) and `start_focus` (local
 * fallback) are edited IN PLACE in their own modules — they are
 * already registered by registry.ts, so they are NOT in this array.
 * This array holds only the genuinely NEW actions (#1–3, #5-local,
 * #6–8, #9–18).
 */
import { TOOLS_S2_TIME_ACTIONS } from './tools-s2-time';
import { TOOLS_S2_TRAVEL_ACTIONS } from './tools-s2-travel';
import type { ActionDefinition } from './types';

export const TOOLS_S2_ACTIONS: ActionDefinition[] = [
  ...TOOLS_S2_TIME_ACTIONS,
  ...TOOLS_S2_TRAVEL_ACTIONS,
];

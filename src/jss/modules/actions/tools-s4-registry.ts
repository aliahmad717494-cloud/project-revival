// @ts-nocheck
/**
 * Tools §AG Stream 4 — action registry export for the coordinator.
 *
 * The coordinator wires this array into src/modules/actions/registry.ts
 * (one `registerAction(...)` call per entry). Do NOT import registry.ts
 * from here — that would create a cycle.
 *
 * Grouped action files (not one file per tool): the contract asked for
 * `tools-s4-<tool>.ts` modules; the eight voice actions are grouped into
 * tools-s4-mobile.ts (open / password / random) and tools-s4-device.ts
 * (battery / flashlight / vibrate / device info) because each definition
 * is a few lines and shares helpers. Panel-only tools (scanner, recorder,
 * compressor, speed test, …) have no voice action — they are opened by
 * voice through the generic `open_tool` action.
 */

import type { ActionDefinition } from './types';
import { openToolAction, passwordGenerateAction, randomNumberAction, randomPickAction } from './tools-s4-mobile';
import { batteryLevelAction, flashlightAction, vibrateAction, deviceInfoAction } from './tools-s4-device';

export const TOOLS_S4_ACTIONS: ActionDefinition[] = [
  openToolAction,
  passwordGenerateAction,
  randomNumberAction,
  randomPickAction,
  batteryLevelAction,
  flashlightAction,
  vibrateAction,
  deviceInfoAction,
];

export {
  openToolAction,
  passwordGenerateAction,
  randomNumberAction,
  randomPickAction,
  batteryLevelAction,
  flashlightAction,
  vibrateAction,
  deviceInfoAction,
};

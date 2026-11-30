// @ts-nocheck
/**
 * Tools §AG Stream 4 — voice actions, device tools (#61–#70).
 *
 * NOTE (coordinator): the kinds used here ('tool_battery_level',
 * 'tool_flashlight', 'tool_vibrate', 'tool_device_info') must be added to
 * the ParsedCommand union in parser.ts. The casts exist only until then.
 * Battery + flashlight are async (Battery API / APK plugin) and must run
 * through executeCommandAsync; the sync path reports that honestly.
 */

import type { ParsedCommand } from '../command-engine/parser';
import type { ActionDefinition, ActionOutcome } from './types';
import { readBattery } from '../voice/battery';
import { snapshotDevice, setTorch, vibrate } from '../tools-s4/device';
import { toolReply } from './tools-s4-strings';
import {
  reserveToolUseLocal,
  TOOL_FREE_LIMIT_DEFAULT,
  type GateStore,
} from '../tools-s4/free-gate-client';

/**
 * Voice-path Free-plan gate (Phase 5 repair, 22 Nov 2026) — same
 * repair as tools-s4-mobile.ts: these voice actions reserved nothing
 * while the panels reserve every use (server route, keys `tool_*`).
 * Gate first with the SAME keys the panels use (`tool_battery_percent`
 * for the level read, `tool_flashlight`, `tool_vibration`,
 * `tool_device_info`), via the local counter so voice + panel share
 * one counter per tool per day. Same known limit as mobile: the local
 * counter cannot see the signed-in plan (see mobile file header).
 */

/** Test seam: inject an in-memory gate store; null restores the localStorage-backed default. */
let voiceGateStore: GateStore | null = null;
export function setS4VoiceGateStore(store: GateStore | null): void {
  voiceGateStore = store;
}

function gateStore(): GateStore {
  if (voiceGateStore) return voiceGateStore;
  return typeof localStorage !== 'undefined'
    ? { getItem: (k) => localStorage.getItem(k), setItem: (k, v) => localStorage.setItem(k, v) }
    : { getItem: () => null, setItem: () => undefined };
}

/** Gate first; on refusal return `unavailable` and do nothing. */
function gate(gateKey: string): ActionOutcome | null {
  const verdict = reserveToolUseLocal(gateStore(), gateKey, TOOL_FREE_LIMIT_DEFAULT);
  if (!verdict.allowed) return { status: 'unavailable', message: verdict.message };
  return null;
}

interface ToolsS4DeviceCmd {
  on?: boolean;
}

function slots(cmd: ParsedCommand): ToolsS4DeviceCmd {
  return cmd as unknown as ToolsS4DeviceCmd;
}

export const batteryLevelAction: ActionDefinition = {
  name: 'tool_battery_level',
  intents: ['tool_battery_level' as ParsedCommand['kind']],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: async (_cmd, ctx): Promise<ActionOutcome> => {
    const refused = gate('tool_battery_percent');
    if (refused) return refused;
    const b = await readBattery();
    if (!b) {
      return { status: 'unavailable', message: toolReply('tool_battery_level_unavailable', ctx.language, ctx.variant) };
    }
    const pct = Math.round(b.level * 100);
    const charging = b.charging
      ? toolReply('tool_battery_level_charging', ctx.language, ctx.variant)
      : '';
    return {
      status: 'done_locally',
      message: toolReply('tool_battery_level', ctx.language, ctx.variant, { value: pct, charging }),
      value: String(pct),
    };
  },
};

export const flashlightAction: ActionDefinition = {
  name: 'tool_flashlight',
  intents: ['tool_flashlight' as ParsedCommand['kind']],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    const refused = gate('tool_flashlight');
    if (refused) return refused;
    const on = slots(cmd).on !== false;
    const res = await setTorch(on);
    if (!res.available) {
      return { status: 'unavailable', message: res.reason ?? toolReply('tool_flashlight_unavailable', ctx.language, ctx.variant) };
    }
    return {
      status: 'done_locally',
      message: toolReply(on ? 'tool_flashlight_on' : 'tool_flashlight_off', ctx.language, ctx.variant),
    };
  },
};

export const vibrateAction: ActionDefinition = {
  name: 'tool_vibrate',
  intents: ['tool_vibrate' as ParsedCommand['kind']],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (_cmd, ctx): ActionOutcome => {
    const refused = gate('tool_vibration');
    if (refused) return refused;
    const res = vibrate(200);
    if (!res.supported) {
      return { status: 'unavailable', message: res.reason ?? toolReply('tool_vibrate_unavailable', ctx.language, ctx.variant) };
    }
    return { status: 'done_locally', message: toolReply('tool_vibrate', ctx.language, ctx.variant) };
  },
};

export const deviceInfoAction: ActionDefinition = {
  name: 'tool_device_info',
  intents: ['tool_device_info' as ParsedCommand['kind']],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (_cmd, ctx): ActionOutcome => {
    const refused = gate('tool_device_info');
    if (refused) return refused;
    const snap = snapshotDevice();
    const summary = `${snap.screenWidth}×${snap.screenHeight} screen, ${snap.language || 'unknown language'}`;
    return { status: 'done_locally', message: toolReply('tool_device_info', ctx.language, ctx.variant, { summary }) };
  },
};

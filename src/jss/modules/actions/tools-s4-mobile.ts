// @ts-nocheck
/**
 * Tools §AG Stream 4 — voice actions, mobile & daily tools (#44–#55).
 *
 * NOTE (coordinator): the kinds used here ('open_tool',
 * 'tool_password_generate', 'tool_random_number', 'tool_random_pick') must
 * be added to the ParsedCommand union in parser.ts and matched by the
 * patterns in tools-s4-intents.ts. The `as ParsedCommand['kind']` casts
 * below exist only until that wiring lands — they change no behaviour.
 */

import type { ParsedCommand } from '../command-engine/parser';
import type { ActionDefinition, ActionOutcome } from './types';
import { toolByKey, generatePassword, randomInt, randomPick } from '../tools-s4/logic';
import { toolReply } from './tools-s4-strings';
import {
  reserveToolUseLocal,
  TOOL_FREE_LIMIT_DEFAULT,
  type GateStore,
} from '../tools-s4/free-gate-client';

/**
 * Voice-path Free-plan gate (Phase 5 repair, 22 Nov 2026).
 *
 * The panel path reserves each use through the server route
 * (POST /api/v1/tools/s4/use, keys `tool_*` in
 * server/lib/free-plan-limits.js), but these voice actions reserved
 * NOTHING — a Free client could use them without limit by voice,
 * bypassing Ali's binding 10 uses/day/feature. The voice action
 * `name`s were never the gate keys either (`tool_random_pick` vs the
 * gate key `tool_random_picker`, `tool_password_generate` vs
 * `tool_password_generator`), so even a naive gate-by-name would
 * have counted the wrong key.
 *
 * Repair: gate first with the SAME keys the panels use, via the
 * local counter (`reserveToolUseLocal`, same localStorage key format
 * as the panels' fallback, so voice + panel share one counter per
 * tool per day). This is the voice-path local mirror — the same
 * fail-closed approach the S6 voice actions already use
 * (tools-s6/gate.ts). Known limit, stated not hidden: the local
 * counter cannot see the signed-in plan, so a paid user is also
 * counted locally on the voice path (the panel path is
 * server-authoritative and does not limit paid users). Wiring the
 * plan into ActionContext so voice gates skip paid users is a
 * follow-up (same gap as S2's unwired setToolsS2Plan).
 * A blocked use burns no count; an invalid input is refused BEFORE
 * the gate so it never burns a count either.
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

/** Slots the coordinator's parser fills for these kinds. */
interface ToolsS4Cmd {
  tool?: string;
  length?: number;
  min?: number;
  max?: number;
  options?: string[];
}

function slots(cmd: ParsedCommand): ToolsS4Cmd {
  return cmd as unknown as ToolsS4Cmd;
}

function reply(key: string, ctxLang: string, variant: 'script' | 'roman', values: Record<string, string | number> = {}): string {
  return toolReply(key, ctxLang, variant, values);
}

export const openToolAction: ActionDefinition = {
  name: 'open_tool',
  intents: ['open_tool' as ParsedCommand['kind']],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    const toolKey = slots(cmd).tool ?? '';
    const tool = toolByKey(toolKey);
    if (!tool) {
      return { status: 'invalid', message: reply('open_tool_unknown', ctx.language, ctx.variant, { tool: toolKey }) };
    }
    return { status: 'done_locally', message: reply('open_tool', ctx.language, ctx.variant, { tool: tool.name }) };
  },
};

export const passwordGenerateAction: ActionDefinition = {
  name: 'tool_password_generate',
  intents: ['tool_password_generate' as ParsedCommand['kind']],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    const length = slots(cmd).length ?? 16;
    // Invalid input first — never burns a gate count.
    if (!Number.isFinite(length) || Math.floor(length) < 4 || Math.floor(length) > 128) {
      return { status: 'invalid', message: 'Password length must be a whole number from 4 to 128.' };
    }
    const refused = gate('tool_password_generator');
    if (refused) return refused;
    try {
      const password = generatePassword({ length, lower: true, upper: true, digits: true, symbols: true });
      return { status: 'done_locally', message: reply('tool_password_generate', ctx.language, ctx.variant, { password }), value: password };
    } catch (err) {
      return { status: 'invalid', message: err instanceof Error ? err.message : 'Could not generate a password.' };
    }
  },
};

export const randomNumberAction: ActionDefinition = {
  name: 'tool_random_number',
  intents: ['tool_random_number' as ParsedCommand['kind']],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    const min = slots(cmd).min ?? 1;
    const max = slots(cmd).max ?? 100;
    // Invalid range first — never burns a gate count.
    if (!Number.isFinite(min) || !Number.isFinite(max) || Math.ceil(min) > Math.floor(max)) {
      return { status: 'invalid', message: 'Random range needs min <= max, both finite numbers.' };
    }
    const refused = gate('tool_random_number');
    if (refused) return refused;
    try {
      const value = randomInt(min, max);
      return { status: 'done_locally', message: reply('tool_random_number', ctx.language, ctx.variant, { min, max, value }), value: String(value) };
    } catch (err) {
      return { status: 'invalid', message: err instanceof Error ? err.message : 'Could not pick a random number.' };
    }
  },
};

export const randomPickAction: ActionDefinition = {
  name: 'tool_random_pick',
  intents: ['tool_random_pick' as ParsedCommand['kind']],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    const options = (slots(cmd).options ?? []).map((o) => String(o).trim()).filter(Boolean);
    if (options.length < 2) {
      return { status: 'done_locally', message: reply('tool_random_pick_needs_options', ctx.language, ctx.variant) };
    }
    const refused = gate('tool_random_picker');
    if (refused) return refused;
    const picked = randomPick(options);
    if (picked === null) {
      return { status: 'done_locally', message: reply('tool_random_pick_needs_options', ctx.language, ctx.variant) };
    }
    return { status: 'done_locally', message: reply('tool_random_pick', ctx.language, ctx.variant, { value: picked }), value: picked };
  },
};

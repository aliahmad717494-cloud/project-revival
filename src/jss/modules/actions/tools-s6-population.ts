// @ts-nocheck
/**
 * Tools §AG Stream 6 — #99 World Population Counter voice action.
 * Reports the UN's PUBLISHED ESTIMATE (8.2 billion, mid-2024) —
 * never a live number, never a ticking counter. Each ask is counted
 * against the client-side Free gate (tool_population, 10/day).
 *
 * NOTE (coordinator): the ParsedCommand union in parser.ts gains
 * get_population; until then the intent below is cast.
 */
import type { ActionDefinition, ActionOutcome } from './types';
import type { ParsedCommand } from '../command-engine/parser';
import { reserveToolUse } from '../tools-s6/gate';
import { s6, fill } from './tools-s6-strings';

const asKinds = (kinds: string[]) => kinds as unknown as ParsedCommand['kind'][];

export const getPopulationAction: ActionDefinition = {
  name: 'tools_s6_get_population',
  intents: asKinds(['get_population']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    if ((cmd as unknown as { kind: string }).kind !== 'get_population') {
      return { status: 'invalid', message: 'Not a get_population command.' };
    }
    const lang = ctx?.language === 'ur' ? 'ur' : 'en';
    const variant = ctx?.variant === 'roman' ? 'roman' : 'script';
    const gate = reserveToolUse('tool_population', ctx?.now);
    if (!gate.allowed) {
      return { status: 'unavailable', message: fill(s6('gate_limit', lang, variant), { feature: 'World Population Counter', limit: gate.limit }) };
    }
    return { status: 'done_locally', message: s6('population', lang, variant) };
  },
};

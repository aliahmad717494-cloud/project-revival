// @ts-nocheck
/**
 * Tools §AG Stream 6 — #100 Decision Maker voice action. A REAL
 * uniform random pick (crypto.getRandomValues, rejection sampling —
 * see src/modules/tools-s6/decision.ts). No weighting, no memory:
 * every option has the same chance and the reply says so. Each
 * decision is counted against the client-side Free gate
 * (tool_decision, 10/day).
 *
 * NOTE (coordinator): the ParsedCommand union in parser.ts gains
 * decide { optionsText }; until then the intent below is cast.
 */
import type { ActionDefinition, ActionOutcome } from './types';
import type { ParsedCommand } from '../command-engine/parser';
import { pickRandomOption, parseDecisionOptions } from '../tools-s6/decision';
import { reserveToolUse } from '../tools-s6/gate';
import { s6, fill } from './tools-s6-strings';

type S6Cmd = { kind: string; optionsText?: string };
const asKinds = (kinds: string[]) => kinds as unknown as ParsedCommand['kind'][];

export const decideAction: ActionDefinition = {
  name: 'tools_s6_decide',
  intents: asKinds(['decide']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    const c = cmd as unknown as S6Cmd;
    if (c.kind !== 'decide') return { status: 'invalid', message: 'Not a decide command.' };
    const lang = ctx?.language === 'ur' ? 'ur' : 'en';
    const variant = ctx?.variant === 'roman' ? 'roman' : 'script';
    const options = parseDecisionOptions(c.optionsText ?? '');
    if (options.length < 2) return { status: 'invalid', message: s6('decision_need_options', lang, variant) };
    const gate = reserveToolUse('tool_decision', ctx?.now);
    if (!gate.allowed) {
      return { status: 'unavailable', message: fill(s6('gate_limit', lang, variant), { feature: 'Decision Maker', limit: gate.limit }) };
    }
    const choice = pickRandomOption(options);
    if (!choice) return { status: 'invalid', message: s6('decision_need_options', lang, variant) };
    return {
      status: 'done_locally',
      message: fill(s6('decision_picked', lang, variant), { choice, options: options.join(', ') }),
    };
  },
};

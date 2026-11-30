// @ts-nocheck
/**
 * Tools §AG Stream 5 — voice action: tool_link_checker.
 *
 * With a spoken target this does a REAL server lookup through
 * POST /api/v1/tools-s5/link (server/lib/tools-s5-routes.js) and
 * reports the real result. Without a target it honestly directs the
 * user to the Tools panel. The Free-plan gate is enforced server-side
 * in the route. The coordinator wires the `tool_*` kind into parser.ts
 * (with a `target` slot) and this definition into registry.ts via
 * TOOLS_S5_ACTIONS (tools-s5-registry.ts).
 */
import { runNetworkTool, s5Target } from './tools-s5-network-action';
import { toolsS5Reply } from './tools-s5-strings';
import type { ActionDefinition, ActionOutcome } from './types';

export const linkCheckerToolAction: ActionDefinition = {
  name: 'tool_link_checker',
  intents: ['tool_link_checker' as never],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: (cmd, ctx): Promise<ActionOutcome> => {
    if ((cmd as { kind: string }).kind !== 'tool_link_checker') return Promise.resolve({ status: 'invalid', message: 'Not a tool_link_checker command.' });
    const lang = ctx.variant === 'roman' ? 'roman' : ctx.language === 'ur' ? 'ur' : 'en';
    const target = s5Target(cmd as never);
    if (!target) return Promise.resolve({ status: 'done_locally', message: toolsS5Reply('tool_link_checker', lang) });
    return runNetworkTool({
      cmd: cmd as never,
      ctx,
      route: 'link',
      replyKey: 'tool_link_checker',
      body: { url: target },
      format: (b) => `Link ${String(b.url ?? target)} returned HTTP ${String(b.status ?? 'unknown')} — ${b.ok === true ? 'it works.' : 'it does not respond normally.'}`,
    });
  },
};

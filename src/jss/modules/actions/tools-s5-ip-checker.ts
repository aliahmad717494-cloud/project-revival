// @ts-nocheck
/**
 * Tools §AG Stream 5 — voice action: tool_ip_checker.
 *
 * With a spoken target this does a REAL server lookup through
 * POST /api/v1/tools-s5/ip (server/lib/tools-s5-routes.js) and
 * reports the real result. Without a target it honestly directs the
 * user to the Tools panel. The Free-plan gate is enforced server-side
 * in the route. The coordinator wires the `tool_*` kind into parser.ts
 * (with a `target` slot) and this definition into registry.ts via
 * TOOLS_S5_ACTIONS (tools-s5-registry.ts).
 */
import { runNetworkTool } from './tools-s5-network-action';
import type { ActionDefinition, ActionOutcome } from './types';

export const ipCheckerToolAction: ActionDefinition = {
  name: 'tool_ip_checker',
  intents: ['tool_ip_checker' as never],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: (cmd, ctx): Promise<ActionOutcome> => {
    if ((cmd as { kind: string }).kind !== 'tool_ip_checker') return Promise.resolve({ status: 'invalid', message: 'Not a tool_ip_checker command.' });
    return runNetworkTool({
      cmd: cmd as never,
      ctx,
      route: 'ip',
      replyKey: 'tool_ip_checker',
      body: {},
      format: (b) => { const ip = typeof b.ip === 'string' ? b.ip : 'unknown'; const scope = typeof b.scope === 'string' ? b.scope : ''; return `Your IP address is ${ip}${scope ? ` (${scope})` : ''}.`; },
    });
  },
};

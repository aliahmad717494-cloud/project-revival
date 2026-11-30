// @ts-nocheck
/**
 * Tools §AG Stream 5 — voice action: tool_http_headers.
 *
 * With a spoken target this does a REAL server lookup through
 * POST /api/v1/tools-s5/headers (server/lib/tools-s5-routes.js) and
 * reports the real result. Without a target it honestly directs the
 * user to the Tools panel. The Free-plan gate is enforced server-side
 * in the route. The coordinator wires the `tool_*` kind into parser.ts
 * (with a `target` slot) and this definition into registry.ts via
 * TOOLS_S5_ACTIONS (tools-s5-registry.ts).
 */
import { runNetworkTool, s5Target } from './tools-s5-network-action';
import { toolsS5Reply } from './tools-s5-strings';
import type { ActionDefinition, ActionOutcome } from './types';

export const httpHeadersToolAction: ActionDefinition = {
  name: 'tool_http_headers',
  intents: ['tool_http_headers' as never],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: (cmd, ctx): Promise<ActionOutcome> => {
    if ((cmd as { kind: string }).kind !== 'tool_http_headers') return Promise.resolve({ status: 'invalid', message: 'Not a tool_http_headers command.' });
    const lang = ctx.variant === 'roman' ? 'roman' : ctx.language === 'ur' ? 'ur' : 'en';
    const target = s5Target(cmd as never);
    if (!target) return Promise.resolve({ status: 'done_locally', message: toolsS5Reply('tool_http_headers', lang) });
    return runNetworkTool({
      cmd: cmd as never,
      ctx,
      route: 'headers',
      replyKey: 'tool_http_headers',
      body: { url: target },
      format: (b) => { const n = Array.isArray(b.headers) ? b.headers.length : 0; return `Fetched headers for ${String(b.url ?? target)}: HTTP ${String(b.status ?? 'unknown')}, ${n} headers. See the Tools panel for the full list.`; },
    });
  },
};

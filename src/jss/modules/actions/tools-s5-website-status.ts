// @ts-nocheck
/**
 * Tools §AG Stream 5 — voice action: tool_website_status.
 *
 * With a spoken target this does a REAL server lookup through
 * POST /api/v1/tools-s5/website-status (server/lib/tools-s5-routes.js) and
 * reports the real result. Without a target it honestly directs the
 * user to the Tools panel. The Free-plan gate is enforced server-side
 * in the route. The coordinator wires the `tool_*` kind into parser.ts
 * (with a `target` slot) and this definition into registry.ts via
 * TOOLS_S5_ACTIONS (tools-s5-registry.ts).
 */
import { runNetworkTool, s5Target } from './tools-s5-network-action';
import { toolsS5Reply } from './tools-s5-strings';
import type { ActionDefinition, ActionOutcome } from './types';

export const websiteStatusToolAction: ActionDefinition = {
  name: 'tool_website_status',
  intents: ['tool_website_status' as never],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: (cmd, ctx): Promise<ActionOutcome> => {
    if ((cmd as { kind: string }).kind !== 'tool_website_status') return Promise.resolve({ status: 'invalid', message: 'Not a tool_website_status command.' });
    const lang = ctx.variant === 'roman' ? 'roman' : ctx.language === 'ur' ? 'ur' : 'en';
    const target = s5Target(cmd as never);
    if (!target) return Promise.resolve({ status: 'done_locally', message: toolsS5Reply('tool_website_status', lang) });
    return runNetworkTool({
      cmd: cmd as never,
      ctx,
      route: 'website-status',
      replyKey: 'tool_website_status',
      body: { url: target },
      format: (b) => `Website ${String(b.url ?? target)} returned HTTP ${String(b.status ?? 'unknown')}${b.ms != null ? ` in ${String(b.ms)} ms` : ''} — ${b.ok === true ? 'it is up.' : 'it is not responding normally.'}`,
    });
  },
};

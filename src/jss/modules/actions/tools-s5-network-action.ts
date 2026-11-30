// @ts-nocheck
/**
 * Tools §AG Stream 5 — shared runner for the network voice actions.
 *
 * Network tools (#81–85, #87–89) do a REAL server lookup when the user
 * speaks a hostname/URL: the action POSTs to the matching
 * /api/v1/tools-s5/* route (server/lib/tools-s5-routes.js) with the
 * caller's injected fetch (ctx.infoFetch) and reports the real result
 * — never an invented one. Without a spoken target the action honestly
 * directs the user to the Tools panel. The Free-plan gate is enforced
 * server-side inside the route (reserveFreeFeatureUse, key
 * tool_<name>); a 429 from the route is reported as the limit message.
 */
import { toolsS5Reply } from './tools-s5-strings';
import { getApiBaseUrl } from '../config';
import type { ActionOutcome } from './types';
import type { ParsedCommand } from '../command-engine/parser';

export interface NetworkToolRunOpts {
  cmd: ParsedCommand;
  ctx: { infoFetch?: typeof fetch; infoBaseUrl?: string; language: string };
  /** e.g. 'dns', 'ping', 'headers' — appended to /api/v1/tools-s5/ */
  route: string;
  /** Voice reply key, e.g. 'tool_dns_lookup'. */
  replyKey: string;
  /** Body sent to the route (already validated by the caller). */
  body: Record<string, unknown>;
  /** Turn a successful route body into the spoken sentence. */
  format: (body: Record<string, unknown>) => string;
}

/** Target slot the coordinator's parser fills: (cmd as any).target */
export function s5Target(cmd: ParsedCommand): string | null {
  const t = (cmd as unknown as { target?: unknown }).target;
  return typeof t === 'string' && t.trim() ? t.trim() : null;
}

export async function runNetworkTool(opts: NetworkToolRunOpts): Promise<ActionOutcome> {
  const fetchFn = opts.ctx.infoFetch ?? globalThis.fetch;
  const base = opts.ctx.infoBaseUrl ?? getApiBaseUrl();
  const lang = opts.ctx.language ?? 'en';
  try {
    const res = await fetchFn(`${base}/tools-s5/${opts.route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts.body),
    });
    let body: Record<string, unknown> = {};
    try {
      body = (await res.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }
    if (!res.ok) {
      const msg =
        typeof body?.error === 'object' && body.error !== null && 'message' in (body.error as Record<string, unknown>)
          ? String((body.error as Record<string, unknown>).message)
          : typeof body?.message === 'string'
            ? body.message
            : `The ${opts.route} check failed (HTTP ${res.status}).`;
      return { status: 'unavailable', message: msg };
    }
    return { status: 'done_locally', message: opts.format(body) };
  } catch (e) {
    return {
      status: 'unavailable',
      message: `Could not reach the tools server for the ${opts.route} check — ${e instanceof Error ? e.message : 'network error'}. ${toolsS5Reply(opts.replyKey, lang)}`,
    };
  }
}

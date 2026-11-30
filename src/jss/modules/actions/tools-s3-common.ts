// @ts-nocheck
/**
 * Tools §AG Stream 3 — shared helpers for the voice actions.
 *
 * Slot reading: the coordinator's parser fills the slot shapes
 * documented in tools-s3-intents.ts. Until then, actions read slots
 * defensively (missing slot → `invalid` with the `need` prompt, never
 * a guessed value).
 *
 * Free-plan gate (voice): the client-side mirror — see client-gate.ts.
 * Voice actions read the Free flag the Tools panel wrote after
 * GET /api/v1/me/free-plan. When the flag says Free, one local use is
 * counted (10/day default, admin-set limit when known); otherwise the
 * action is not counted. Server-backed tools (currency) are gated
 * server-side in their own route as well.
 */

import type { ActionContext, ActionOutcome } from './types';
import { getApiBaseUrl } from '../config';
import type { ToolS3Kind } from './tools-s3-intents';
import { TOOLS_S3_STRINGS, fill, toolLang, type ToolLang } from './tools-s3-strings';
import {
  checkClientToolGate,
  recordClientToolUse,
  readClientFreeFlag,
  FREE_TOOL_DEFAULT_LIMIT,
} from '../tools-s3/client-gate';

/** Slots the parser fills, read defensively (unknown shape → undefined). */
export function slotsOf(cmd: unknown): Record<string, unknown> {
  if (!cmd || typeof cmd !== 'object') return {};
  return cmd as Record<string, unknown>;
}

export function numSlot(cmd: unknown, name: string): number | undefined {
  const v = slotsOf(cmd)[name];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

export function strSlot(cmd: unknown, name: string): string | undefined {
  const v = slotsOf(cmd)[name];
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

export function langOf(ctx: ActionContext): ToolLang {
  return toolLang(ctx.language, ctx.variant);
}

/** The `need` prompt for a tool, in the turn's language. */
export function needMessage(kind: ToolS3Kind, ctx: ActionContext): string {
  return TOOLS_S3_STRINGS[kind].need[langOf(ctx)];
}

export function invalidNeed(kind: ToolS3Kind, ctx: ActionContext): ActionOutcome {
  return { status: 'invalid', message: needMessage(kind, ctx) };
}

export function doneMessage(kind: ToolS3Kind, ctx: ActionContext, values: Array<string | number>): ActionOutcome {
  return { status: 'done_locally', message: fill(TOOLS_S3_STRINGS[kind].result[langOf(ctx)], values) };
}

/**
 * Client-side mirror gate for one voice use. Returns null when the use
 * may proceed (and records it), or the limit-reached outcome.
 */
export function gateVoiceUse(
  featureKey: string,
  featureLabel: string,
  ctx: ActionContext,
): ActionOutcome | null {
  void ctx;
  const flag = readClientFreeFlag();
  if (!flag.isFree) return null;
  const limit = flag.limits[featureKey] ?? FREE_TOOL_DEFAULT_LIMIT;
  const gate = checkClientToolGate(featureKey, featureLabel, { enforce: true, limit });
  if (!gate.allowed) return { status: 'unavailable', message: gate.message ?? 'Daily limit reached.' };
  recordClientToolUse(featureKey);
  return null;
}

export const INFO_BASE_DEFAULT = '/api/v1';

// §AK Stream 3: the live default is getApiBaseUrl() (saved Backend URL
// > VITE_API_BASE_URL > '/api/v1'). INFO_BASE_DEFAULT stays as the
// same-origin default spelling for existing importers.

/** Base URL for info/health server calls (ActionContext.infoBaseUrl). */
export function infoBase(ctx: ActionContext): string {
  return ctx.infoBaseUrl ?? getApiBaseUrl();
}

export function infoFetchFn(ctx: ActionContext): typeof fetch {
  return ctx.infoFetch ?? globalThis.fetch;
}

export async function fetchJson(
  ctx: ActionContext,
  url: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; body: unknown }> {
  const fetchFn = infoFetchFn(ctx);
  const res = await fetchFn(url, init);
  let body: unknown = null;
  try {
    body = await (res as Response).json();
  } catch {
    body = null;
  }
  return { ok: (res as Response).ok === true, status: (res as Response).status ?? 0, body };
}

/** Format a number for speech: trim trailing zeros, max 2 decimals. */
export function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  return String(Math.round(n * 100) / 100);
}

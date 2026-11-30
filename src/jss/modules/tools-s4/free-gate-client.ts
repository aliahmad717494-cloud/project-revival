// @ts-nocheck
/**
 * Tools §AG Stream 4 — client-side Free-plan gate for the 100-tools surface.
 *
 * The server-side gate is the authority (server/lib/free-plan-limits.js,
 * keys `tool_*` — the coordinator registers them; the server route in
 * server/lib/tools-s4-routes.ts reserves a use). This client module is the
 * OFFLINE / UNSIGNED fallback with the SAME semantics so a Free client
 * cannot exceed the per-feature daily limit from the panel either:
 *   - Default limit 10 uses / feature / UTC day (same default as the server — Ali, 20 Nov 2026 ~14:32 PKT).
 *   - Admins and paid users are never limited client-side (the server
 *     decides for signed-in users; this fallback only binds when the
 *     server cannot be reached, i.e. local/unsigned use).
 *   - A blocked use burns NO count.
 *
 * `reserveToolUse` tries the server route first when a fetch is available;
 * when the server is unreachable it falls back to a localStorage counter
 * (per feature, per UTC day). The fallback is labelled in the result so
 * the UI never claims a server enforcement it did not get.
 */

import { TOOLS_S4 } from './logic';
import { getApiBaseUrl } from '../config';

export const TOOL_FREE_LIMIT_DEFAULT = 10;

export type GateVerdict =
  | { allowed: true; remaining: number | null; source: 'server' | 'local'; counted: boolean }
  | { allowed: false; limit: number; used: number; source: 'server' | 'local'; message: string };

export interface GateStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function utcDayString(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function localKey(gateKey: string, day: string): string {
  return `ali-ai-voice-agent.tool-use.${gateKey}.${day}`;
}

export function localToolUseCount(store: GateStore, gateKey: string, day = utcDayString()): number {
  const raw = store.getItem(localKey(gateKey, day));
  const n = raw === null ? 0 : Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

/** Local fallback reservation. Pure over the store — testable. */
export function reserveToolUseLocal(
  store: GateStore,
  gateKey: string,
  limit: number = TOOL_FREE_LIMIT_DEFAULT,
  day = utcDayString(),
): GateVerdict {
  const used = localToolUseCount(store, gateKey, day);
  if (used >= limit) {
    return {
      allowed: false,
      limit,
      used,
      source: 'local',
      message: `Aaj ki ${gateKey} limit khatam ho gayi hai — ${limit} uses/day (Free plan). Your daily limit of ${limit} uses for this tool on the Free plan is reached.`,
    };
  }
  store.setItem(localKey(gateKey, day), String(used + 1));
  return { allowed: true, remaining: limit - used - 1, source: 'local', counted: true };
}

export function isKnownToolGateKey(gateKey: string): boolean {
  return TOOLS_S4.some((t) => t.gateKey === gateKey);
}

export interface ReserveToolUseDeps {
  fetchFn?: typeof fetch;
  store?: GateStore;
  baseUrl?: string;
  csrfToken?: string | null;
  /** Signed-in user email; when absent the server route cannot bind the user, so the local fallback is used. */
  userEmail?: string | null;
  /** True when the signed-in user is on the Free plan. Hint only — the server is authoritative and no-ops for non-Free users, so the client asks the server whenever signed in. */
  isFreePlanUser?: boolean;
  now?: Date;
}

/**
 * Reserve one use of a tool. Server first (authoritative), local fallback
 * when the server cannot be reached or the user is unsigned. Returns the
 * verdict the panel must obey; a blocked verdict must stop the tool.
 */
export async function reserveToolUse(gateKey: string, deps: ReserveToolUseDeps = {}): Promise<GateVerdict> {
  const day = utcDayString(deps.now ?? new Date());
  const store: GateStore =
    deps.store ??
    (typeof localStorage !== 'undefined'
      ? { getItem: (k) => localStorage.getItem(k), setItem: (k, v) => localStorage.setItem(k, v) }
      : { getItem: () => null, setItem: () => undefined });
  const fetchFn = deps.fetchFn ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  // Server first whenever signed in: it is authoritative and returns
  // allowed:true (uncounted) for admins / paid / unassigned users.
  if (fetchFn && deps.userEmail) {
    try {
      const res = await fetchFn(`${deps.baseUrl ?? getApiBaseUrl()}/tools/s4/use`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(deps.csrfToken ? { 'X-CSRF-Token': deps.csrfToken } : {}),
        },
        body: JSON.stringify({ feature: gateKey }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; allowed?: boolean; remaining?: number; limit?: number; used?: number; message?: string; error?: { code?: string; message?: string; limit?: number; used?: number } } | null;
      if (res.ok && body && body.allowed) {
        return { allowed: true, remaining: body.remaining ?? null, source: 'server', counted: true };
      }
      if (body && body.allowed === false) {
        return {
          allowed: false,
          limit: body.limit ?? TOOL_FREE_LIMIT_DEFAULT,
          used: body.used ?? TOOL_FREE_LIMIT_DEFAULT,
          source: 'server',
          message: body.message ?? 'Daily limit reached for this tool on the Free plan.',
        };
      }
      if (res.status === 429) {
        // Real server shape (tools-s4-routes.js err()): the 429 body is
        // { ok: false, error: { code: 'free_plan_feature_limit',
        // message, limit, used, ... } } — there is NO top-level
        // `allowed` field. A 429 must block here, never fall through
        // to the local counter (that would let the tool run past its
        // server limit). Fixed in Stage C5 — the browser run caught
        // the S2 twin of this code falling through on exactly this body.
        const e = body?.error;
        return {
          allowed: false,
          limit: typeof e?.limit === 'number' ? e.limit : TOOL_FREE_LIMIT_DEFAULT,
          used: typeof e?.used === 'number' ? e.used : TOOL_FREE_LIMIT_DEFAULT,
          source: 'server',
          message: typeof e?.message === 'string' ? e.message : 'Daily limit reached for this tool on the Free plan.',
        };
      }
      // Server answered unexpectedly — fall through to the local counter rather than failing the tool.
    } catch {
      // Server unreachable — local fallback below.
    }
  }
  return reserveToolUseLocal(store, gateKey, TOOL_FREE_LIMIT_DEFAULT, day);
}

// @ts-nocheck
/**
 * Tools §AG Stream 2 — client-side Free-plan gate for the time & travel
 * tools (#1–#18). Stage C5.
 *
 * The server side already existed (POST /api/v1/tools-s2/use in
 * server/lib/tools-s2-routes.js, keys registered in
 * server/lib/free-plan-limits.js), but NO panel ever called it — the
 * S2 panels ran with no gate at all. This module closes that gap with
 * the same shape as the Stream 4 gate (src/modules/tools-s4/
 * free-gate-client.ts): server first (authoritative, POST
 * /api/v1/tools-s2/use), localStorage fallback when the server cannot
 * be reached or the user is signed out. A blocked verdict stops the
 * tool; a blocked use burns no count.
 *
 * Metering rule (documented, same as S4): one user action that uses a
 * tool counts ONE use against that tool's 10/day. An action that uses
 * two tools at once (one GPS fix serves the Speedometer #9 and the
 * Coordinates #10; one tracking session is the Running #13, Distance
 * #14 and Trip #15 meter) counts one use against EACH tool it uses.
 * Display-only tools (#3 World Clock, #6 Date, #7 Age, #8 Time Zone,
 * #16 Fuel Efficiency) compute live from typed input with no submit
 * action, so the panels reserve ONE use the first time the user
 * changes that tool's inputs in a visit — a visit where the tool is
 * never touched costs nothing, and the value shown is computed
 * on-device, so a blocked state shows the limit message alongside
 * the last value instead of blanking it.
 */
import { getApiBaseUrl } from '../config';

export const TOOL_FREE_LIMIT_DEFAULT = 10;

export type S2GateVerdict =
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
): S2GateVerdict {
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

/** Gate keys for tools #1–#18, in tool-number order. */
export const S2_TOOL_GATE_KEYS = [
  'tool_stopwatch',
  'tool_countdown',
  'tool_world_clock',
  'tool_alarm',
  'tool_focus',
  'tool_date_calculator',
  'tool_age_calculator',
  'tool_timezone_converter',
  'tool_speedometer',
  'tool_gps_coordinates',
  'tool_altimeter',
  'tool_compass',
  'tool_running_tracker',
  'tool_distance_tracker',
  'tool_trip_meter',
  'tool_fuel_efficiency',
  'tool_step_counter',
  'tool_route_tracker',
] as const;

export function isKnownS2ToolGateKey(gateKey: string): boolean {
  return (S2_TOOL_GATE_KEYS as readonly string[]).includes(gateKey);
}

export interface ReserveS2ToolUseDeps {
  fetchFn?: typeof fetch;
  store?: GateStore;
  baseUrl?: string;
  csrfToken?: string | null;
  /** Signed-in user email; when absent the server route cannot bind the user, so the local fallback is used. */
  userEmail?: string | null;
  now?: Date;
}

/**
 * Reserve one use of an S2 tool. Server first (authoritative), local
 * fallback when the server cannot be reached or the user is unsigned.
 */
export async function reserveS2ToolUse(gateKey: string, deps: ReserveS2ToolUseDeps = {}): Promise<S2GateVerdict> {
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
      const res = await fetchFn(`${deps.baseUrl ?? getApiBaseUrl()}/tools-s2/use`, {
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
        // Real server shape (tools-s2-routes.js err()): the 429 body is
        // { error: { code: 'free_plan_feature_limit', message, limit,
        // used, ... } } — there is NO top-level `allowed` field. A
        // 429 must block here, never fall through to the local counter
        // (that would let the tool run past its server limit).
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

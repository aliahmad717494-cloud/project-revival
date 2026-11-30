// @ts-nocheck
/**
 * Tools §AG Stream 2 — client-side Free-plan gate (offline fallback).
 *
 * The SERVER gate (server/lib/tools-s2-routes.js → reserveFreeFeatureUse)
 * is authoritative for signed-in Free clients. These tools are mostly
 * client-side (stopwatch, converters, GPS), so when there is no server
 * call the same rule is enforced locally: at most
 * TOOL_S2_DEFAULT_DAILY_LIMIT (10, admin-settable server-side) uses of
 * ONE feature per UTC day, counted in localStorage.
 *
 * Honest limits (documented, not hidden):
 * - The local counter cannot see the admin's per-feature override or
 *   the server count; a signed-in Free client is ALSO gated by the
 *   server route whenever a tool touches the server (alarms / routes /
 *   trips persistence). The local gate is the offline fallback, and it
 *   errs on the strict side (10/day) — it never lets a Free client
 *   exceed the default.
 * - Paid-plan and unassigned users are NOT limited by the local gate:
 *   the panels only apply it when the client reports plan 'free'
 *   (GET /api/v1/me/free-plan); voice actions apply it only when the
 *   app has told the gate the current plan is free (see
 *   setToolsS2Plan). With no plan info at all the gate stays OPEN and
 *   says so — it never blocks a user it cannot identify as Free.
 * - localStorage can be cleared by the user; that is a client-side
 *   fallback, not a security boundary — the server gate is the real
 *   enforcement for anything stored server-side.
 */
import { TOOL_S2_DEFAULT_DAILY_LIMIT, type ToolS2GateKey } from './tools-s2-core';

export type ToolsS2Plan = 'free' | 'paid' | 'unassigned' | 'unknown';

let currentPlan: ToolsS2Plan = 'unknown';

/** The app calls this once it knows the signed-in user's plan. */
export function setToolsS2Plan(plan: ToolsS2Plan): void {
  currentPlan = plan;
}

export function getToolsS2Plan(): ToolsS2Plan {
  return currentPlan;
}

export function toolsS2GateStorageKey(feature: ToolS2GateKey, day: string): string {
  return `jss.tools-s2.use.${feature}.${day}`;
}

/** UTC calendar day (YYYY-MM-DD) — same day rule as the server gate. */
export function toolsS2UtcDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export interface ToolGateCheck {
  allowed: boolean;
  gated: boolean;
  used: number;
  limit: number;
  remaining: number;
  reason: string | null;
}

function readCount(key: string): number {
  try {
    const raw = localStorage.getItem(key);
    const n = raw === null ? 0 : parseInt(raw, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

/**
 * Check the local Free gate WITHOUT consuming a use. `gated` is false
 * (allowed, no counting) unless the plan is known to be 'free'.
 */
export function checkToolGateClient(feature: ToolS2GateKey, now: Date = new Date()): ToolGateCheck {
  const limit = TOOL_S2_DEFAULT_DAILY_LIMIT;
  if (currentPlan !== 'free') {
    return { allowed: true, gated: false, used: 0, limit, remaining: limit, reason: null };
  }
  const used = readCount(toolsS2GateStorageKey(feature, toolsS2UtcDay(now)));
  const allowed = used < limit;
  return {
    allowed,
    gated: true,
    used,
    limit,
    remaining: Math.max(0, limit - used),
    reason: allowed
      ? null
      : `Aap ki aaj ki ${feature} limit khatam ho gayi hai — ${limit} uses/day (Free plan). Your ${feature} daily limit of ${limit} on the Free plan is reached. Upgrade or wait until tomorrow.`,
  };
}

/** Consume one local use. Returns the check AFTER consuming (allowed=false when the use was refused). */
export function reserveToolUseClient(feature: ToolS2GateKey, now: Date = new Date()): ToolGateCheck {
  const check = checkToolGateClient(feature, now);
  if (!check.allowed || !check.gated) return check;
  try {
    localStorage.setItem(toolsS2GateStorageKey(feature, toolsS2UtcDay(now)), String(check.used + 1));
  } catch {
    // Storage unavailable (private mode): the use is not counted
    // locally — the server gate still enforces for server-backed tools.
  }
  return { ...check, used: check.used + 1, remaining: Math.max(0, check.limit - check.used - 1) };
}

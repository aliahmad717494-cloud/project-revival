// @ts-nocheck
/**
 * Tools §AG Stream 6 — client-side Free-plan gate for the purely
 * local tools (#91–100).
 *
 * The server gate (server/lib/free-plan-limits.js) cannot see these
 * tools: they never call the server, so there is no server row to
 * count. This module applies the SAME semantics on-device instead:
 * 10 uses of one feature per UTC day (Ali's binding limit change,
 * 20 Nov 2026 ~14:32 PKT — was 5; the shared server default
 * FREE_PLAN_DEFAULT_PER_FEATURE_LIMIT is updated by the coordinator
 * in finalization), counted in localStorage under one key per
 * feature.
 *
 * HONEST LIMITS (documented, not hidden):
 * - Per-device only: a Free client on a second device gets a fresh
 *   counter. Only the server gate is authoritative; this is a
 *   good-faith on-device enforcement for tools with no server call.
 * - Stage D — plan alignment: this module now reads the Free-plan
 *   flag (`jss_tool_free_plan_v1`) that `useToolGate` writes from
 *   the server's GET /api/v1/me/free-plan verdict (see
 *   src/modules/tools-s3/client-gate.ts). A recorded not-Free
 *   verdict (paid / admin / no plan) skips counting entirely, and a
 *   recorded Free verdict honours the admin-set per-feature limit
 *   from the flag when present. No verdict yet (flag absent — the
 *   user never opened a Tools panel since sign-in, or offline)
 *   still enforces the default 10/day, exactly as before: failing
 *   open would let a Free client use a tool without limit. The flag
 *   is cleared on sign-out, so a different account never inherits
 *   it. Known best-effort window: a plan change mid-session is
 *   picked up when a Tools panel next mounts and re-fetches
 *   /me/free-plan (every dashboard mount / sign-in re-fetches), not
 *   instantly — same staleness class as the S3 voice-action flag
 *   this reuses, and it can only ever un-gate a user the server
 *   has already said is not Free.
 * - A determined user can clear localStorage and reset the counter.
 *   That is not a bypass of anything billed — these tools store
 *   data only on the device and cost the server nothing.
 * - Reads (listing your own list) are NOT counted; a counted use is
 *   a mutation or a fresh answer (add / complete / decide / ask the
 *   population figure).
 */
import { readClientFreeFlag } from '../tools-s3/client-gate';
import {
  featureVisibilityMessage, readVisibleFeatures, resolveFeatureVisibility,
} from '../tools-s3/client-gate';

export const TOOL_GATE_DEFAULT_LIMIT = 10;

const GATE_KEY = 'jss.tools.free-gate.v1';

interface GateState { [featureDay: string]: number }

function utcDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function readState(): GateState {
  try {
    const raw = localStorage.getItem(GATE_KEY);
    return raw ? (JSON.parse(raw) as GateState) : {};
  } catch { return {}; }
}

function writeState(state: GateState): void {
  try { localStorage.setItem(GATE_KEY, JSON.stringify(state)); } catch { /* counter lost — fail open for reads, counts restart */ }
}

export interface ToolGateResult {
  allowed: boolean;
  /** Uses already counted today (before this call for check, after it for reserve). */
  used: number;
  limit: number;
  remaining: number;
  /** True when this call actually counted a use. */
  counted: boolean;
  /** D2 (item 1): true when the admin switched this tool off / it is not on the user's plan. */
  visibilityBlocked?: boolean;
  /** Honest "disabled by admin" message when visibilityBlocked. */
  visibilityMessage?: string | null;
}

// ---------------------------------------------------------------------------
// D2 (item 1) — visibility: S6 tools never call the server, so this
// synchronous gate cannot fetch GET /api/v1/features/visible itself.
// It honours the snapshot the S3 panels write to localStorage when
// they fetch the visible list on dashboard mount (see
// src/components/tools/s3-shared.tsx). Rules:
// - No snapshot, or a snapshot older than 5 minutes → fail open
//   (the pre-existing behaviour; the server still gates
//   server-backed tools).
// - Snapshot present and fresh, key known AND absent → blocked with
//   the honest "disabled by admin" message; a blocked use burns no
//   daily-limit count.
// - The snapshot is per-device, not per-user (the app clears only
//   the free-plan flag on logout, not this key) — the 5-minute
//   freshness window bounds any cross-user staleness to one short
//   window, and the next dashboard mount overwrites it.
// ---------------------------------------------------------------------------

const VISIBILITY_SNAPSHOT_MAX_AGE_MS = 5 * 60_000;

function labelForFeatureKey(feature: string): string {
  const words = feature.replace(/^tool_/, '').split('_').filter(Boolean);
  if (words.length === 0) return feature;
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

function visibilityBlockFor(feature: string): { blocked: boolean; message: string | null } {
  const snapshot = readVisibleFeatures();
  if (!snapshot) return { blocked: false, message: null };
  if (Date.now() - snapshot.fetchedAt > VISIBILITY_SNAPSHOT_MAX_AGE_MS) return { blocked: false, message: null };
  const check = resolveFeatureVisibility(feature, snapshot);
  if (!check.blocked) return { blocked: false, message: null };
  return { blocked: true, message: featureVisibilityMessage(labelForFeatureKey(feature)) };
}

/** Message for a blocked use: the visibility message when the tool is hidden, else the daily-limit message. */
export function gateBlockedMessage(result: ToolGateResult, featureLabel: string): string {
  if (result.visibilityBlocked && result.visibilityMessage) return result.visibilityMessage;
  return toolGateLimitMessage(featureLabel, result.limit);
}

/** Stage D — plan alignment (see module doc). Reads the server
 * verdict flag written by `useToolGate` from GET /me/free-plan.
 * - Recorded not-Free verdict → do not enforce at all.
 * - Recorded Free verdict → enforce, honouring the admin-set
 *   per-feature limit from the flag when it carries one.
 * - No verdict yet (flag absent / unreadable) → enforce the
 *   default 10/day, exactly as before (fail closed for Free). */
function planGateLimit(feature: string): { enforce: boolean; limit: number } {
  const flag = readClientFreeFlag();
  if (flag.present && !flag.isFree) return { enforce: false, limit: TOOL_GATE_DEFAULT_LIMIT };
  if (flag.present && flag.isFree) {
    const adminLimit = flag.limits[feature];
    const limit =
      typeof adminLimit === 'number' && Number.isFinite(adminLimit) && adminLimit > 0
        ? adminLimit
        : TOOL_GATE_DEFAULT_LIMIT;
    return { enforce: true, limit };
  }
  return { enforce: true, limit: TOOL_GATE_DEFAULT_LIMIT };
}

/** Pure check (no write): is one more use of `feature` left today? */
export function checkToolGate(feature: string, now: Date = new Date()): ToolGateResult {
  const vis = visibilityBlockFor(feature);
  if (vis.blocked) {
    return { allowed: false, used: 0, limit: TOOL_GATE_DEFAULT_LIMIT, remaining: 0, counted: false, visibilityBlocked: true, visibilityMessage: vis.message };
  }
  const { enforce, limit } = planGateLimit(feature);
  if (!enforce) return { allowed: true, used: 0, limit, remaining: limit, counted: false };
  const key = `${feature}:${utcDay(now)}`;
  const used = readState()[key] ?? 0;
  return { allowed: used < limit, used, limit, remaining: Math.max(0, limit - used), counted: false };
}

/**
 * Atomic-enough reservation for one counted use: increments only
 * when a use is left. A blocked use burns no count.
 */
export function reserveToolUse(feature: string, now: Date = new Date()): ToolGateResult {
  const vis = visibilityBlockFor(feature);
  if (vis.blocked) {
    return { allowed: false, used: 0, limit: TOOL_GATE_DEFAULT_LIMIT, remaining: 0, counted: false, visibilityBlocked: true, visibilityMessage: vis.message };
  }
  const { enforce, limit } = planGateLimit(feature);
  if (!enforce) return { allowed: true, used: 0, limit, remaining: limit, counted: false };
  const key = `${feature}:${utcDay(now)}`;
  const state = readState();
  const used = state[key] ?? 0;
  if (used >= limit) {
    return { allowed: false, used, limit, remaining: 0, counted: false };
  }
  state[key] = used + 1;
  writeState(state);
  return { allowed: true, used: used + 1, limit, remaining: Math.max(0, limit - (used + 1)), counted: true };
}

/** The spoken/shown message when a Free client hits the daily limit. */
export function toolGateLimitMessage(featureLabel: string, limit: number = TOOL_GATE_DEFAULT_LIMIT): string {
  return (
    `Your ${featureLabel} daily limit of ${limit} on the Free plan is reached — each feature can be used ${limit} times per day on Free. ` +
    `Upgrade to a paid plan or ask the admin to raise your limit, and try again tomorrow. ` +
    `Aap ki aaj ki ${featureLabel} limit khatam ho chuki hai, kal phir koshish karein.`
  );
}

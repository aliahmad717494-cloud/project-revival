// @ts-nocheck
/**
 * Tools §AG Stream 3 — shared panel kit (s3-shared).
 *
 * Every Stream-3 panel is a ToolForm: labelled fields, one submit, a
 * result box, and the client-side Free-plan mirror gate (see
 * client-gate.ts). Panels that call the server use the SectionKit
 * SectionProps (userEmail, baseUrl, csrfToken, fetchFn,
 * skipInitialLoad) — the same contract as the other S4 sections.
 *
 * Gate flow (panels): on mount, GET /api/v1/me/free-plan (best
 * effort; a 401 / failure means "not enforced"). On submit: check the
 * local daily count (10/day default, admin-set limit when known). On a
 * successful use: record locally AND POST /api/v1/tools-s3/use
 * (fire-and-forget, signed-in only) so the server has a record too.
 * Currency is the exception: its route already reserves server-side,
 * so the panel must NOT also POST /use for it.
 *
 * Visibility gate (Stage C1, §1): on mount the panel also fetches
 * GET /api/v1/features/visible (best effort). When the fetch succeeds
 * and the tool's key is a known registry key that the server does NOT
 * list as visible for this user (admin switched it off, or it is not
 * on the user's plan), the panel blocks with an honest message. A
 * failed fetch, or a key the registry never had, never blocks — the
 * server remains the enforcement point for server-backed tools.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import type { SectionProps } from '../_shared/SectionKit';
import { authHeaders, readBody } from '../_shared/SectionKit';
import {
  checkClientToolGate,
  recordClientToolUse,
  freePlanStatusForFeature,
  writeClientFreeFlag,
  resolveFeatureVisibility,
  featureVisibilityMessage,
  writeVisibleFeatures,
  FREE_TOOL_DEFAULT_LIMIT,
  type VisibleFeaturesSnapshot,
} from '../../modules/tools-s3/client-gate';

// Re-exported for the other panel kits (S4/S5), which share this
// module's visibility fetch instead of re-implementing it.
export { featureVisibilityMessage, resolveFeatureVisibility } from '../../modules/tools-s3/client-gate';

export type { SectionProps };

// Shared /me/free-plan fetch (Item 4, final audit): the response is
// identical for every tool (same user, same endpoint — per-feature
// limits are derived client-side by freePlanStatusForFeature), but all
// 26 mounted S3 panels fetch it independently on dashboard mount.
// One in-flight promise per base URL, cached only on SUCCESS: a
// 401 / failure is never cached, so a later sign-in still fetches.
// Same pattern as the in-flight GET /me dedup in
// src/modules/ai/settings-api.ts (meInflight). The per-instance
// attempted-identity guard in useToolGate stays as-is (StrictMode
// safety): it only skips a fetch already attempted for the current
// identity that did not fail.
//
// One correction to the audit's literal diff: readBody() parses the
// body regardless of HTTP status, and the server answers a signed-out
// /me/free-plan with a 401 JSON error object — so caching "any object
// body" would cache that 401. The res.ok check below makes the code
// match the stated invariant: only a 2xx body is cached; a non-2xx
// rejects, and the caller's .catch already treats that as "gate not
// enforced", exactly as before.
const freePlanInflight = new Map<string, Promise<unknown>>();
const freePlanCache = new Map<string, unknown>();

// Visible-features fetch (Stage C1): same one-in-flight + cache-on-
// success pattern as the free-plan fetch above. A 401 / failure is
// never cached, so a later sign-in still fetches.
//
// D2 (Final Website Completion, item 1): the cache now has a 60 s TTL
// so an admin toggle takes effect on the next dashboard mount (or
// probe reload) instead of being pinned for the whole session, and
// the fetch is shared through fetchVisibleFeaturesSnapshot so every
// panel kit (S2, S4, S5, Phase 21) consults the same list instead of
// each re-implementing it. The snapshot is still written to
// localStorage by callers that need a synchronous read (S6 gate);
// the live fetch below is the decision for every async panel.
const VISIBLE_FEATURES_TTL_MS = 60_000;
const visibleFeaturesInflight = new Map<string, Promise<unknown>>();
const visibleFeaturesCache = new Map<string, { body: unknown; at: number }>();

/** Parse a GET /api/v1/features/visible body into a snapshot (null when unusable). */
export function parseVisibleFeaturesBody(body: unknown): VisibleFeaturesSnapshot | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const features = Array.isArray(b.features) ? b.features : [];
  const keys = features
    .map((f) => (f as Record<string, unknown>).key)
    .filter((k): k is string => typeof k === 'string');
  const registryKeys = (Array.isArray(b.registryKeys) ? b.registryKeys : [])
    .filter((k): k is string => typeof k === 'string');
  return {
    keys, registryKeys, fetchedAt: Date.now(),
    plan: typeof b.plan === 'string' ? b.plan : null,
  };
}

/** Drop the cached visible-features body (tests, and after an admin toggle). */
export function invalidateVisibleFeaturesCache(): void {
  visibleFeaturesCache.clear();
}

function fetchVisibleFeatures(fetchFn: typeof fetch, base: string): Promise<unknown> {
  const cached = visibleFeaturesCache.get(base);
  if (cached !== undefined && Date.now() - cached.at < VISIBLE_FEATURES_TTL_MS) {
    return Promise.resolve(cached.body);
  }
  const existing = visibleFeaturesInflight.get(base);
  if (existing) return existing;
  const p = fetchFn(`${base}/features/visible`)
    .then((res) =>
      readBody(res as Response).then((body) => {
        if (!res.ok) throw new Error('visible-features fetch failed');
        return body;
      }),
    )
    .then((body) => {
      if (body && typeof body === 'object') visibleFeaturesCache.set(base, { body, at: Date.now() });
      return body;
    })
    .finally(() => {
      if (visibleFeaturesInflight.get(base) === p) visibleFeaturesInflight.delete(base);
    });
  visibleFeaturesInflight.set(base, p);
  return p;
}

/**
 * Shared visible-features fetch for every panel kit. Resolves to the
 * parsed snapshot on success, or null when the fetch fails / the body
 * is unusable (fail open — the server remains the enforcement point
 * for server-backed tools). Also writes the localStorage snapshot so
 * the synchronous S6 gate can honour a fresh verdict.
 */
export async function fetchVisibleFeaturesSnapshot(
  fetchFn: typeof fetch,
  base: string,
): Promise<VisibleFeaturesSnapshot | null> {
  try {
    const snapshot = parseVisibleFeaturesBody(await fetchVisibleFeatures(fetchFn, base));
    if (snapshot) writeVisibleFeatures(snapshot);
    return snapshot;
  } catch {
    return null;
  }
}

function fetchFreePlanStatus(fetchFn: typeof fetch, base: string): Promise<unknown> {
  const cached = freePlanCache.get(base);
  if (cached !== undefined) return Promise.resolve(cached);
  const existing = freePlanInflight.get(base);
  if (existing) return existing;
  const p = fetchFn(`${base}/me/free-plan`)
    .then((res) =>
      readBody(res as Response).then((body) => {
        if (!res.ok) throw new Error('free-plan fetch failed');
        return body;
      }),
    )
    .then((body) => {
      if (body && typeof body === 'object') freePlanCache.set(base, body);
      return body;
    })
    .finally(() => {
      if (freePlanInflight.get(base) === p) freePlanInflight.delete(base);
    });
  freePlanInflight.set(base, p);
  return p;
}

export interface ToolGate {
  /** Remaining local uses today (null when the gate is not enforced). */
  remaining: number | null;
  /** True when the panel may not run the tool again today. */
  blocked: boolean;
  blockedMessage: string | null;
  /** True when the block is a visibility block (admin off / wrong plan), not a daily-limit block. */
  visibilityBlocked: boolean;
  /** Run before the tool: returns false + shows the message when blocked. */
  check: () => boolean;
  /** Call after a successful use (records locally + POSTs /use). */
  recordUse: () => void;
  /** True when the signed-in user is on the Free plan. */
  isFree: boolean;
}

export function useToolGate(
  featureKey: string,
  featureLabel: string,
  props: SectionProps & { countServerUse?: boolean },
): ToolGate {
  const [isFree, setIsFree] = useState(false);
  const [limit, setLimit] = useState<number | null>(null);
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  // Stage C1 visibility: the honest message when the server says this
  // feature is not visible to this user (admin off / wrong plan).
  // Null = not blocked by visibility (including "fetch failed", which
  // fails open — the server still gates server-backed tools).
  const [visibilityMessage, setVisibilityMessage] = useState<string | null>(null);
  // Mount-timing retry (P2-gate fix, 25 Nov 2026): the first attempt
  // can fire BEFORE sign-in — Lovable mounts the dashboard (and all
  // 26 panels) while signed out, while main mounts it only after
  // sign-in, which is why main never hit this. A 401 is never cached
  // (P2), so a retry after sign-in succeeds — but the old fetchedRef
  // latched the failed attempt forever and the effect never re-ran,
  // so the gate never enforced until a reload. Track the identity
  // the last attempt ran for and whether it failed: a failed attempt
  // retries when the identity changes (sign-in), a successful one
  // still runs once per identity (the shared cache serves re-runs
  // with no extra request), and steady state stays at 0/sec.
  const attemptedEmailRef = useRef<string | null | undefined>(undefined);
  const failedRef = useRef(false);

  useEffect(() => {
    if (props.skipInitialLoad) return;
    const userEmail = props.userEmail ?? null;
    if (attemptedEmailRef.current === userEmail && !failedRef.current) return;
    attemptedEmailRef.current = userEmail;
    failedRef.current = false;
    const fetchFn = props.fetchFn ?? globalThis.fetch;
    const base = props.baseUrl ?? getApiBaseUrl();
    fetchFreePlanStatus(fetchFn, base)
      .then((body) => {
        if (!body || typeof body !== 'object') return;
        const status = freePlanStatusForFeature(body, featureKey);
        const b = body as Record<string, unknown>;
        if (status.isFreePlanUser) {
          setIsFree(true);
          setLimit(status.effectiveLimit ?? FREE_TOOL_DEFAULT_LIMIT);
          const limits: Record<string, number> = {};
          const features = Array.isArray(b.features) ? b.features : [];
          for (const f of features) {
            if (f && typeof f === 'object') {
              const row = f as Record<string, unknown>;
              if (typeof row.feature === 'string' && typeof row.effectiveLimit === 'number') {
                limits[row.feature] = row.effectiveLimit;
              }
            }
          }
          writeClientFreeFlag({ isFree: true, limits });
        } else {
          // Stage D: record the not-Free verdict too, so the S6
          // local gate (which has no server call of its own) can
          // skip counting for paid / admin / unassigned users.
          // Absent flag still means "no verdict yet" and the S6
          // gate enforces as before. A failed fetch writes
          // nothing (catch below) — never a stale verdict.
          writeClientFreeFlag({ isFree: false, limits: {} });
        }
      })
      .catch(() => {
        // Signed out / server down → gate not enforced. Do NOT latch
        // the failure: a later sign-in (new userEmail) retries it.
        failedRef.current = true;
      })
      .finally(() => {
        // Stage C1 visibility fetch (best effort, independent of the
        // free-plan result): a failure never blocks the tool.
        void fetchVisibleFeaturesSnapshot(fetchFn, base).then((snapshot) => {
          if (!snapshot) return;
          const check = resolveFeatureVisibility(featureKey, snapshot);
          setVisibilityMessage(check.blocked ? featureVisibilityMessage(featureLabel) : null);
        });
      });
  }, [featureKey, featureLabel, props.skipInitialLoad, props.baseUrl, props.fetchFn, props.userEmail]);

  const check = useCallback((): boolean => {
    // Visibility blocks first: the admin switched this feature off
    // (or it is not on this user's plan) — no daily-limit counting.
    if (visibilityMessage) {
      setBlockedMessage(visibilityMessage);
      return false;
    }
    if (!isFree) {
      setBlockedMessage(null);
      setRemaining(null);
      return true;
    }
    const gate = checkClientToolGate(featureKey, featureLabel, {
      enforce: true,
      limit: limit ?? FREE_TOOL_DEFAULT_LIMIT,
    });
    setRemaining(gate.remaining);
    if (!gate.allowed) {
      setBlockedMessage(gate.message);
      return false;
    }
    setBlockedMessage(null);
    return true;
  }, [featureKey, featureLabel, isFree, limit, visibilityMessage]);

  const recordUse = useCallback((): void => {
    if (!isFree) return;
    const { used } = recordClientToolUse(featureKey);
    setRemaining(Math.max(0, (limit ?? FREE_TOOL_DEFAULT_LIMIT) - used));
    if (props.countServerUse === false) return;
    const fetchFn = props.fetchFn ?? globalThis.fetch;
    const base = props.baseUrl ?? getApiBaseUrl();
    fetchFn(`${base}/tools-s3/use`, {
      method: 'POST',
      headers: authHeaders(props.csrfToken, 'POST'),
      body: JSON.stringify({ feature: featureKey }),
    }).catch(() => {
      /* Best effort — the local count is the mirror that blocks. */
    });
  }, [featureKey, isFree, limit, props.baseUrl, props.csrfToken, props.fetchFn, props.countServerUse]);

  return {
    remaining,
    blocked: blockedMessage !== null,
    blockedMessage,
    visibilityBlocked: visibilityMessage !== null,
    check,
    recordUse,
    isFree,
  };
}

// ---------------------------------------------------------------------------
// D2 (Final Website Completion, item 1) — visibility hook for panels
// that do NOT use the S3 ToolForm gate (S2 time/travel panels, Phase 21,
// and any other dashboard panel that renders a tool).
//
// Consults GET /api/v1/features/visible BEFORE the tool can run: when
// the server's list was fetched successfully and the tool's key is a
// KNOWN registry key absent from the list, the panel must render the
// honest "disabled by admin" state instead of runnable controls.
// A failed fetch, or a key the registry never had, never blocks —
// the server remains the enforcement point for server-backed tools.
// The fetch re-runs when the signed-in identity changes (sign-in
// after a signed-out mount), mirroring useToolGate's retry rule.
// ---------------------------------------------------------------------------

export interface FeatureVisibility {
  /** True when the server says this tool is not visible to this user. */
  blocked: boolean;
  /** Honest message to show when blocked (null otherwise). */
  message: string | null;
  /** True once a live verdict has arrived (before that, fail open). */
  loaded: boolean;
}

export function useFeatureVisibility(
  featureKey: string,
  featureLabel: string,
  props: Pick<SectionProps, 'fetchFn' | 'baseUrl' | 'userEmail' | 'skipInitialLoad'>,
): FeatureVisibility {
  const [blocked, setBlocked] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const attemptedEmailRef = useRef<string | null | undefined>(undefined);
  const failedRef = useRef(false);

  useEffect(() => {
    if (props.skipInitialLoad) return;
    const userEmail = props.userEmail ?? null;
    if (attemptedEmailRef.current === userEmail && !failedRef.current) return;
    attemptedEmailRef.current = userEmail;
    failedRef.current = false;
    const fetchFn = props.fetchFn ?? globalThis.fetch;
    const base = props.baseUrl ?? getApiBaseUrl();
    let cancelled = false;
    void fetchVisibleFeaturesSnapshot(fetchFn, base).then((snapshot) => {
      if (cancelled) return;
      if (!snapshot) {
        // Fetch failed → fail open (never block on a failed fetch).
        failedRef.current = true;
        setLoaded(true);
        return;
      }
      const check = resolveFeatureVisibility(featureKey, snapshot);
      setBlocked(check.blocked);
      setMessage(check.blocked ? featureVisibilityMessage(featureLabel) : null);
      setLoaded(true);
    });
    return () => { cancelled = true; };
  }, [featureKey, featureLabel, props.skipInitialLoad, props.baseUrl, props.fetchFn, props.userEmail]);

  return { blocked, message, loaded };
}

/** Honest "disabled by admin" state for a hidden tool — no runnable controls. */
export function FeatureDisabledNotice({ message }: { message: string }): React.ReactElement {
  return (
    <p data-testid="feature-disabled-notice" role="alert" style={{ color: '#a00', fontSize: 13 }}>
      {message}
    </p>
  );
}

/**
 * Map variant of useFeatureVisibility for panels that render several
 * tools (S2 time/travel panels): one live fetch, one verdict per key.
 * `featureKeys` should be a module-level constant (stable identity);
 * the effect keys off its joined form so an inline array does not
 * refetch every render.
 */
export function useFeatureVisibilityMap(
  featureKeys: readonly string[],
  featureLabels: Record<string, string>,
  props: Pick<SectionProps, 'fetchFn' | 'baseUrl' | 'userEmail' | 'skipInitialLoad'>,
): Record<string, FeatureVisibility> {
  const keysJoined = featureKeys.join(',');
  const [verdicts, setVerdicts] = useState<Record<string, FeatureVisibility>>({});
  const attemptedEmailRef = useRef<string | null | undefined>(undefined);
  const failedRef = useRef(false);

  useEffect(() => {
    if (props.skipInitialLoad) return;
    const userEmail = props.userEmail ?? null;
    if (attemptedEmailRef.current === userEmail && !failedRef.current) return;
    attemptedEmailRef.current = userEmail;
    failedRef.current = false;
    const fetchFn = props.fetchFn ?? globalThis.fetch;
    const base = props.baseUrl ?? getApiBaseUrl();
    let cancelled = false;
    void fetchVisibleFeaturesSnapshot(fetchFn, base).then((snapshot) => {
      if (cancelled) return;
      if (!snapshot) {
        failedRef.current = true;
        return;
      }
      const next: Record<string, FeatureVisibility> = {};
      for (const key of keysJoined.split(',')) {
        const check = resolveFeatureVisibility(key, snapshot);
        next[key] = {
          blocked: check.blocked,
          message: check.blocked ? featureVisibilityMessage(featureLabels[key] ?? key) : null,
          loaded: true,
        };
      }
      setVerdicts(next);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keysJoined, props.skipInitialLoad, props.baseUrl, props.fetchFn, props.userEmail]);

  return verdicts;
}

export function ToolCard({
  title,
  testId,
  note,
  children,
}: {
  title: string;
  testId: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section data-testid={testId} style={{ border: '1px solid #ddd', borderRadius: 8, padding: 12, marginBottom: 12 }}>
      <h3 style={{ margin: '0 0 4px' }}>{title}</h3>
      {note ? <p style={{ margin: '0 0 8px', fontSize: 13, opacity: 0.85 }}>{note}</p> : null}
      {children}
    </section>
  );
}

export interface ToolField {
  key: string;
  label: string;
  type?: 'number' | 'text' | 'select';
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
  step?: string;
  min?: string;
}

export function ToolForm({
  fields,
  submitLabel,
  gate,
  testId,
  onCompute,
  resultLines,
  error,
  setError,
}: {
  fields: ToolField[];
  submitLabel: string;
  gate: ToolGate;
  testId: string;
  onCompute: (values: Record<string, string>) => string[];
  resultLines: string[] | null;
  error: string | null;
  setError: (e: string | null) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [lines, setLines] = useState<string[] | null>(resultLines);

  useEffect(() => {
    setLines(resultLines);
  }, [resultLines]);

  // D2: a visibility-blocked tool never renders runnable controls —
  // no fields, no submit button, only the honest disabled notice.
  if (gate.visibilityBlocked && gate.blockedMessage) {
    return <FeatureDisabledNotice message={gate.blockedMessage} />;
  }

  const submit = () => {
    setError(null);
    if (!gate.check()) return;
    try {
      const out = onCompute(values);
      setLines(out);
      gate.recordUse();
    } catch (e) {
      setLines(null);
      setError(e instanceof Error ? e.message : 'Could not calculate that.');
    }
  };

  return (
    <div>
      {fields.map((f) => (
        <label key={f.key} style={{ display: 'block', marginBottom: 8 }}>
          <span style={{ display: 'block', fontSize: 13, marginBottom: 2 }}>{f.label}</span>
          {f.type === 'select' ? (
            <select
              data-testid={`${testId}-${f.key}`}
              value={values[f.key] ?? ''}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              style={{ width: '100%', padding: 6 }}
            >
              <option value="">— choose —</option>
              {(f.options ?? []).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : (
            <input
              data-testid={`${testId}-${f.key}`}
              type={f.type ?? 'number'}
              step={f.step ?? 'any'}
              min={f.min}
              placeholder={f.placeholder}
              value={values[f.key] ?? ''}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              style={{ width: '100%', padding: 6 }}
            />
          )}
        </label>
      ))}
      <button type="button" data-testid={`${testId}-submit`} onClick={submit} style={{ padding: '8px 14px' }}>
        {submitLabel}
      </button>
      {gate.isFree && gate.remaining !== null ? (
        <p data-testid={`${testId}-remaining`} style={{ fontSize: 12, margin: '6px 0 0' }}>
          Free plan: {gate.remaining} uses left today for this tool.
        </p>
      ) : null}
      {gate.blockedMessage ? (
        <p data-testid={`${testId}-blocked`} role="alert" style={{ color: '#a00', fontSize: 13 }}>
          {gate.blockedMessage}
        </p>
      ) : null}
      {error ? (
        <p data-testid={`${testId}-error`} role="alert" style={{ color: '#a00', fontSize: 13 }}>
          {error}
        </p>
      ) : null}
      {lines && lines.length > 0 ? (
        <div data-testid={`${testId}-result`} style={{ marginTop: 8, background: '#f4f4f4', padding: 8, borderRadius: 6 }}>
          {lines.map((l, i) => (
            <p key={i} style={{ margin: '2px 0' }}>
              {l}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Parse a number field; throws a friendly error when missing/invalid. */
export function reqNum(values: Record<string, string>, key: string, label: string): number {
  const raw = (values[key] ?? '').trim();
  if (!raw) throw new Error(`${label} is required.`);
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${label} must be a number.`);
  return n;
}

export function optNum(values: Record<string, string>, key: string, fallback: number): number {
  const raw = (values[key] ?? '').trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${key} must be a number.`);
  return n;
}

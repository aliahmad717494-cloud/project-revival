// @ts-nocheck
/**
 * Supabase Auth readiness gate — F-LOGIN-1 (27 Nov 2026).
 *
 * The 27 Nov Supabase configuration broke browser sign-in: the
 * LoginPage and the App session restore chose Supabase Auth from
 * `isSupabaseConfigured()` alone (both VITE_SUPABASE_* env vars
 * present), but the live project (bbbcxbndsnouyrqdfzgi) is EMPTY —
 * 0/16 migrations applied, no users — so every Supabase sign-in
 * failed with "Failed to fetch" + CSP errors while the working Node
 * API login (200 + CSRF) sat unused. Presence of env vars is NOT
 * proof that Supabase Auth works.
 *
 * This module is the gate. Supabase Auth is selected ONLY when ALL
 * of these hold:
 *   1. The operator switch allows it — VITE_SUPABASE_AUTH_ENABLED
 *      is unset (default) or 'true'/'1'/'yes'/'on'. Setting it to
 *      'false'/'0'/'no'/'off' disables Supabase Auth outright, even
 *      on a fully working project. This is the config switch that
 *      preserves the option to turn Supabase Auth off (or back on)
 *      without a code change.
 *   2. Supabase is configured — both VITE_SUPABASE_URL (https://)
 *      and VITE_SUPABASE_ANON_KEY are present.
 *   3. The Auth service answers — GET <project>/auth/v1/health
 *      returns 2xx. GoTrue REQUIRES the publishable anon key on
 *      this endpoint: with no `apikey` header it answers 401 ("No
 *      API key found in request"), so the health probe sends
 *      `apikey` + `Authorization: Bearer <anon key>` exactly like
 *      the profiles probe (verified by curl 28 Nov 2026: no
 *      headers → 401, Bearer alone → 401, apikey → 200 GoTrue
 *      v2.199.0). A health probe without the key can never pass,
 *      even on a fully working project.
 *   4. The migrations are applied — GET
 *      <project>/rest/v1/profiles?select=id&limit=1 (anon key)
 *      returns 2xx. `profiles` is created by migration 0001; on the
 *      empty project PostgREST answers 404 (PGRST205, table not
 *      found), so this probe CANNOT pass while the project is empty.
 *      RLS on profiles returns 200 with zero rows for anon, never an
 *      error, so a 2xx here means "table exists", not "rows visible".
 *
 * What the gate does NOT prove: that any user exists. No anonymous
 * client can list auth.users, and no auth-bridge Edge Function is
 * deployed yet, so user existence is verified per attempt by
 * Supabase Auth itself (unknown user / wrong password fails honestly
 * with "Invalid login credentials"). The gate's job is the part that
 * CAN be verified up front — config + Auth health + migrations —
 * and it fails CLOSED to Node auth on any error, timeout (5 s),
 * non-2xx probe, or CSP block of the probe request.
 *
 * The result is cached per page load (one probe per load, shared by
 * LoginPage and the App restore). There is no persisted cache:
 * a later load re-probes, so applying the migrations (or breaking
 * the project) takes effect on the next visit with no stale state.
 *
 * CSP note: the probe is a browser fetch to the Supabase origin, so
 * it needs that exact origin in the server's connect-src (see
 * server/lib/app.js — the origin was added for the probe and for
 * Supabase Auth calls IF the gate ever passes; no wildcard).
 *
 * This module reads its env vars itself (process.env first, then
 * import.meta.env — the same precedence Main's config.ts documents
 * in its Phase 9c note) instead of importing getSupabaseConfig(),
 * so that this file is byte-identical in the Main and Lovable trees
 * (whose config modules read env differently) and testable in both
 * via process.env stubs. The config parsing below intentionally
 * mirrors getSupabaseConfig() semantics (both vars, https:// URL).
 */

/** Probe timeout: a hung Supabase endpoint must not hang sign-in. */
export const SUPABASE_READINESS_PROBE_TIMEOUT_MS = 5000;

/** Migration-0001 table used as the "migrations applied" signal. */
export const SUPABASE_READINESS_TABLE = 'profiles';

/**
 * Read one Vite env var. Precedence: the live Node `process.env`
 * wins when it carries the var; otherwise the value baked into
 * `import.meta.env` is used. An explicitly empty `process.env` value
 * ('') counts as "unset" and does NOT fall through to the baked
 * value. In the browser bundle `globalThis.process` is undefined,
 * so only the `import.meta.env` path runs there.
 */
function readViteEnv(name: string): string | null {
  try {
    const nodeEnv = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env;
    if (nodeEnv && typeof nodeEnv[name] === 'string') {
      const trimmed = (nodeEnv[name] as string).trim();
      return trimmed.length > 0 ? trimmed : null;
    }
  } catch {
    // No process env available — fall through to import.meta.env.
  }
  let raw: string | undefined;
  try {
    raw = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[name];
  } catch {
    raw = undefined;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export interface SupabaseReadinessConfig {
  url: string;
  anonKey: string;
}

/**
 * Supabase configuration for the readiness probe, or null when it
 * is not connected. Mirrors getSupabaseConfig() in
 * src/modules/config.ts (both trees): BOTH vars are required and
 * the URL must be https://.
 */
export function getSupabaseReadinessConfig(): SupabaseReadinessConfig | null {
  const url = readViteEnv('VITE_SUPABASE_URL');
  const anonKey = (readViteEnv('VITE_SUPABASE_ANON_KEY') ?? readViteEnv('VITE_SUPABASE_PUBLISHABLE_KEY'));
  if (url === null || anonKey === null) return null;
  if (!url.startsWith('https://')) return null;
  return { url, anonKey };
}

/**
 * True when the operator switch explicitly disables Supabase Auth.
 * VITE_SUPABASE_AUTH_ENABLED unset (or 'true'/'1'/'yes'/'on') means
 * "let the gate decide"; 'false'/'0'/'no'/'off' means Node auth
 * always, even on a fully working project.
 */
export function isSupabaseAuthSwitchOff(): boolean {
  const raw = readViteEnv('VITE_SUPABASE_AUTH_ENABLED');
  if (raw === null) return false;
  return ['false', '0', 'no', 'off'].includes(raw.toLowerCase());
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

let cachedPromise: Promise<boolean> | null = null;
let cachedValue: boolean | null = null;

/**
 * Verify Supabase Auth is actually usable (config + switch + Auth
 * health + migrations probe). Cached per page load: concurrent and
 * later callers share the one probe. Any failure returns false —
 * the caller falls back to Node auth. Pass a fetch implementation
 * to test without network; defaults to the global fetch.
 */
export function checkSupabaseAuthReady(fetchImpl: typeof fetch = globalThis.fetch): Promise<boolean> {
  if (cachedPromise !== null) return cachedPromise;
  cachedPromise = (async (): Promise<boolean> => {
    if (isSupabaseAuthSwitchOff()) return false;
    const config = getSupabaseReadinessConfig();
    if (config === null) return false;
    const base = config.url.replace(/\/+$/, '');
    try {
      const health = await fetchWithTimeout(
        fetchImpl,
        `${base}/auth/v1/health`,
        {
          method: 'GET',
          headers: {
            apikey: config.anonKey,
            Authorization: `Bearer ${config.anonKey}`,
          },
        },
        SUPABASE_READINESS_PROBE_TIMEOUT_MS,
      );
      if (!health.ok) return false;
      const probe = await fetchWithTimeout(
        fetchImpl,
        `${base}/rest/v1/${SUPABASE_READINESS_TABLE}?select=id&limit=1`,
        {
          method: 'GET',
          headers: {
            apikey: config.anonKey,
            Authorization: `Bearer ${config.anonKey}`,
          },
        },
        SUPABASE_READINESS_PROBE_TIMEOUT_MS,
      );
      return probe.ok;
    } catch {
      // Network error, timeout, abort, or a CSP block of the probe
      // request: Supabase is not verifiably usable — Node auth.
      return false;
    }
  })();
  void cachedPromise.then((value) => {
    cachedValue = value;
  });
  return cachedPromise;
}

/**
 * The last verified readiness result on this page load, or null
 * when no probe has resolved yet. Lets a component render the safe
 * (Node) form first and switch only once a probe has passed —
 * never render Supabase UI on an unverified guess.
 */
export function getCachedSupabaseAuthReady(): boolean | null {
  return cachedValue;
}

/** Clear the per-load cache. Tests only — never called by the app. */
export function resetSupabaseAuthReadinessForTests(): void {
  cachedPromise = null;
  cachedValue = null;
}

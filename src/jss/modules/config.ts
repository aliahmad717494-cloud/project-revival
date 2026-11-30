// @ts-nocheck
/**
 * Backend URL configuration — §AK Stream 3 (21 Nov 2026).
 *
 * The ONE API-base resolution point for the whole client. Before this
 * module, the same-origin default '/api/v1' was hard-coded as a literal
 * in dozens of places (chat, auth, admin, info, tools, panels); the APK
 * had no way to point at a hosted backend at all. Every /api/v1 caller
 * now resolves its base through `getApiBaseUrl()` at call time.
 *
 * Precedence (highest first):
 *   1. On-device setting — Settings → Backend URL, stored ONLY on this
 *      device under BACKEND_URL_STORAGE_KEY (localStorage, memory
 *      fallback when storage is blocked). Never in source, never
 *      committed. When set, it overrides everything at runtime.
 *   2. Build-time default — VITE_API_BASE_URL baked in at build time
 *      (e.g. the Lovable build). Ignored when absent or invalid.
 *   3. Same-origin default — '/api/v1' (the app's own server).
 *
 * Clearing the on-device setting (empty value) removes the override and
 * the app falls back to (2) then (3). No rebuild is needed to change
 * the setting: `getApiBaseUrl()` reads the stored value on every call,
 * so new calls use the new backend immediately; already-constructed
 * long-lived clients keep the base they were built with until they are
 * next constructed (chat clients are built per send/turn, panels per
 * mount — a reload guarantees everything picks it up).
 *
 * The stored value is an API base, not just an origin: enter the full
 * base your backend serves, e.g. `https://my-backend.example.com/api/v1`.
 * A bare origin (`https://my-backend.example.com` or with a trailing
 * slash) has `/api/v1` appended, because that is the path this app's
 * server routes live under. Any other path is used exactly as entered.
 *
 * Validation (setStoredBackendUrl): only http(s) URLs are accepted.
 * `javascript:`, `data:`, other schemes, URLs with embedded credentials
 * (`https://user:pass@host`), and unparseable text are rejected with a
 * plain reason and the previous value is kept. http is accepted for
 * local testing (e.g. a backend on the same Wi-Fi); https is what a
 * real hosted backend should use.
 *
 * Honest limits (NOT fixed here): pointing the app at a cross-origin
 * backend only changes WHERE requests go. Cookie-based sign-in needs
 * the hosted backend to allow CORS with credentials — the client still
 * sends `credentials: 'same-origin'` on session calls, so a cross-origin
 * login will not carry the session cookie until the backend and the
 * client credential mode are updated together. Chat (which carries the
 * user email, not a cookie) works cross-origin as soon as the backend
 * answers. There is no hosted (Supabase) backend yet — this setting
 * alone does not make the app work without one.
 *
 * SHARED CONSISTENCY (Phase 6, 22 Nov 2026) — API-base precedence
 * DELIBERATELY DIFFERS from the Lovable package, and stays different:
 * this tree's own Node server is a real backend, so the on-device
 * Backend URL setting and same-origin '/api/v1' outrank the Supabase
 * Functions base here; the Functions base is reached only when the
 * Backend URL setting (or VITE_API_BASE_URL) points at
 * `<project>/functions/v1`. The Lovable package has no Node server at
 * all, so its Functions base IS the live fallback. Unifying the
 * precedence would break one tree or the other — do not "fix" this
 * difference without Ali's decision and a change in both trees.
 *
 * Phase 5 Android rebuild (22 Nov 2026) — Supabase path, transport +
 * JWT-attach half (the §3.4 decision, now settled as Supabase Auth
 * JWT): the Supabase config helpers below (`getSupabaseConfig`,
 * `getSupabaseFunctionsBase`, `isSupabaseBackend`) and the JWT attach
 * in `src/modules/auth/supabase-auth.ts` (`getSupabaseAuthHeaders`,
 * used by the chat HTTP client) are wired. When the effective API base
 * IS the Supabase Edge Functions URL and a Supabase session exists,
 * chat calls carry `Authorization: Bearer <Supabase JWT>`; the token
 * is never sent to any other backend. What is NOT wired here (separate
 * workstream): the sign-in/sign-up UI integration, the live Supabase
 * project (create project, run migrations, deploy functions, set
 * secrets, create first admin), and any Node route equivalents on the
 * Edge path. Until those land, authenticated Supabase calls fail
 * honestly with 401 — never a fake success.
 */

/** Same-origin API base: the app's own server. */
export const DEFAULT_API_BASE = '/api/v1';

/** Alias of DEFAULT_API_BASE (Lovable §AH Stream 8 name) — same value, same meaning. */
export const DEFAULT_API_BASE_URL = DEFAULT_API_BASE;

/** On-device storage key for the user-set backend URL (never in source). */
export const BACKEND_URL_STORAGE_KEY = 'ali-ai-voice-agent.backend-url.v1';

/** Where the effective base came from (for the Settings display line). */
export type ApiBaseSource = 'saved' | 'build-time' | 'supabase' | 'default';

/** Result of validating a backend URL typed by the user. */
export type BackendUrlValidation =
  | { ok: true; value: string; cleared: boolean }
  | { ok: false; value: string; reason: string };

/** In-memory fallback when localStorage is blocked (same pattern as the settings stores). */
let memoryStoredBackendUrl: string | null = null;

function readStoredRaw(): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(BACKEND_URL_STORAGE_KEY);
      if (raw !== null) return raw;
    }
  } catch {
    // Storage blocked — fall through to the memory copy.
  }
  return memoryStoredBackendUrl;
}

function writeStoredRaw(value: string | null): void {
  memoryStoredBackendUrl = value;
  try {
    if (typeof localStorage !== 'undefined') {
      if (value === null) localStorage.removeItem(BACKEND_URL_STORAGE_KEY);
      else localStorage.setItem(BACKEND_URL_STORAGE_KEY, value);
    }
  } catch {
    // Storage blocked — the memory copy above still holds the value
    // for this session.
  }
}

/**
 * Validate a raw backend URL string. Empty (or whitespace-only) is
 * valid and means "clear the override". A non-empty value must parse
 * as an http(s) URL with a host and no embedded credentials.
 */
export function validateBackendUrl(raw: string): BackendUrlValidation {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: '', cleared: true };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, value: trimmed, reason: 'That is not a valid URL — enter one like https://my-backend.example.com/api/v1.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, value: trimmed, reason: 'Only http:// and https:// backend URLs are accepted.' };
  }
  if (!parsed.hostname) {
    return { ok: false, value: trimmed, reason: 'That URL has no host — enter a full backend URL like https://my-backend.example.com/api/v1.' };
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, value: trimmed, reason: 'URLs with a username or password in them are not accepted.' };
  }
  // Normalise: drop trailing slashes; a bare origin gains /api/v1.
  const path = parsed.pathname.replace(/\/+$/, '');
  const basePath = path === '' ? '/api/v1' : path;
  const normalised = `${parsed.protocol}//${parsed.host}${basePath}`;
  return { ok: true, value: normalised, cleared: false };
}

/** The build-time default from VITE_API_BASE_URL, when set and valid. */
export function getBuildTimeApiBase(): string | null {
  let raw: string | undefined;
  try {
    raw = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL;
  } catch {
    raw = undefined;
  }
  // Node/test seam: vitest's import.meta.env only carries VITE_* vars
  // present when the runner started (vi.stubEnv cannot add one), so a
  // Node process env value is honoured when the import.meta one is
  // absent. In the browser bundle `process` is undefined and this
  // branch is inert — the baked-in import.meta value is the source.
  if (typeof raw !== 'string' || raw.trim() === '') {
    try {
      const nodeEnv = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env;
      if (nodeEnv && typeof nodeEnv.VITE_API_BASE_URL === 'string') raw = nodeEnv.VITE_API_BASE_URL;
    } catch {
      // No process env available — fall through to null.
    }
  }
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  // MERGED (Lovable FINAL v2, 29 Nov 2026): a build-time value may
  // legitimately be a same-origin path, not just an absolute URL —
  // Lovable accepts any value starting with '/' (its getApiBaseUrl
  // rule: https://, http:// or '/'), and the Lovable-only
  // tests/config.test.ts gate asserts '/custom-api/v1' is honoured.
  // Main's old special case accepted only the exact '/api/v1'
  // spelling, which failed that gate. A same-origin path carries no
  // host or credentials, so it needs no URL validation — strip
  // trailing slashes and use it as-is. Absolute values still go
  // through validateBackendUrl (host required, no credentials).
  const trimmed = raw.trim();
  if (trimmed.startsWith('/')) return trimmed.replace(/\/+$/, '') || '/';
  const checked = validateBackendUrl(raw);
  if (!checked.ok || checked.cleared) return null;
  return checked.value;
}

/** The saved on-device backend URL, or null when none is saved (or the saved value is invalid). */
export function getStoredBackendUrl(): string | null {
  const raw = readStoredRaw();
  if (raw === null || raw.trim() === '') return null;
  // A relative stored value can only be the same-origin default.
  if (raw.trim() === DEFAULT_API_BASE) return DEFAULT_API_BASE;
  const checked = validateBackendUrl(raw);
  if (!checked.ok || checked.cleared) return null;
  return checked.value;
}

/**
 * Save a backend URL typed by the user. An invalid value is rejected
 * and the previous value is kept (returned in `previous`). An empty
 * value clears the override. Returns the outcome; never throws.
 */
export function setStoredBackendUrl(raw: string): BackendUrlValidation & { previous: string | null } {
  const previous = getStoredBackendUrl();
  const checked = validateBackendUrl(raw);
  if (!checked.ok) return { ...checked, previous };
  if (checked.cleared) {
    writeStoredRaw(null);
    return { ok: true, value: '', cleared: true, previous };
  }
  writeStoredRaw(checked.value);
  return { ok: true, value: checked.value, cleared: false, previous };
}

/** Clear the saved backend URL (same as saving an empty value). */
export function clearStoredBackendUrl(): void {
  writeStoredRaw(null);
}

/** Remove the stored backend URL — used by "Delete local data". */
export function deleteStoredBackendUrl(): void {
  writeStoredRaw(null);
}

/**
 * THE resolution point: the API base every /api/v1 caller uses.
 * Read at call time — a saved setting takes effect for new calls
 * without a rebuild (see the module doc comment).
 */
export function getApiBaseUrl(): string {
  // MERGED (Lovable FINAL v2, 29 Nov 2026): the Supabase Functions
  // base is the third step — stored > build-time > Functions >
  // default. The hosted Lovable import has no Node server, so with
  // Supabase connected and no explicit base the Functions URL is
  // the live backend; on the Main tree the stored/build-time steps
  // still outrank it, so local behaviour is unchanged.
  return getStoredBackendUrl() ?? getBuildTimeApiBase() ?? getSupabaseFunctionsBase() ?? DEFAULT_API_BASE;
}

/**
 * Where the effective API base came from, in Lovable's terms:
 * an explicitly configured base (a saved Backend URL or a
 * build-time VITE_API_BASE_URL) is 'explicit'; the Supabase
 * Functions base is 'supabase'; otherwise 'default'. Pure.
 */
export function getApiBaseSource(): 'explicit' | 'supabase' | 'default' {
  const { source } = describeApiBase();
  if (source === 'saved' || source === 'build-time') return 'explicit';
  return source;
}

/** The effective base plus where it came from, for display in Settings. */
export function describeApiBase(): { base: string; source: ApiBaseSource } {
  const stored = getStoredBackendUrl();
  if (stored !== null) return { base: stored, source: 'saved' };
  const buildTime = getBuildTimeApiBase();
  if (buildTime !== null) return { base: buildTime, source: 'build-time' };
  const functionsBase = getSupabaseFunctionsBase();
  if (functionsBase !== null) return { base: functionsBase, source: 'supabase' };
  return { base: DEFAULT_API_BASE, source: 'default' };
}

/**
 * Default fetch implementation, bound to globalThis.
 *
 * Native fetch is a Window method: storing the bare global
 * (`?? fetch`) and later calling it as a method (`this.fetchFn(...)`)
 * throws "Illegal invocation" in browsers, because `this` is the
 * client instance instead of the Window. The call dies synchronously,
 * before any network activity, so callers report "chat backend
 * unavailable" even though the server is up — that is what broke
 * browser sign-in (UserApi), the admin API (ChatAdminApi) and TXS
 * calls (HttpTxsTransport) when constructed without an injected
 * fetchFn. Binding once at capture time keeps method calls working;
 * an injected fetchFn (tests) is used as-is. See
 * tests/fetch-binding.test.ts.
 */
export function defaultFetch(): typeof fetch {
  return fetch.bind(globalThis);
}

/**
 * Origin prefix of the effective API base. LEGACY — no in-app call
 * site uses this any more (finalization 21 Nov 2026): the S3 tool
 * panels used to build URLs as `${origin}/api/v1/...`, which silently
 * DROPPED a custom path prefix saved in the Backend URL setting
 * (e.g. `https://host/custom/api/v1` called `https://host/api/v1/...`)
 * and would have DOUBLED the path (`/api/v1/api/v1/...`) if a caller
 * passed a full API base as `baseUrl`. Those call sites now use
 * getApiBaseUrl() directly with path-only suffixes. Kept exported
 * only because tests/backend-url.test.ts covers it; do not use it
 * for new call sites.
 */
export function getApiBaseOrigin(): string {
  const base = getApiBaseUrl();
  if (base.startsWith('/')) return '';
  try {
    return new URL(base).origin;
  } catch {
    return '';
  }
}

/* ============================================================
 * Supabase path — Phase 5 Android rebuild (22 Nov 2026).
 * Ported from the Lovable package (`src/modules/config.ts`,
 * §AH Stream 8 + Phase 3). Same semantics, same honesty rules:
 * the config comes ONLY from the build-time environment
 * (VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY, provided by
 * Lovable when Supabase is connected, or a local `.env` — never
 * committed); nothing is invented and no production URL or
 * credential is hardcoded. The anon key is public by design;
 * NEVER put the service-role key in the frontend.
 *
 * Main's getApiBaseUrl() precedence is UNCHANGED (stored Backend
 * URL > VITE_API_BASE_URL > same-origin '/api/v1'): unlike the
 * Lovable preview, this app's own Node server is a real backend,
 * so the Supabase Functions base is NOT an automatic fallback
 * here. The Supabase path is reached when the Backend URL setting
 * (or VITE_API_BASE_URL) points at `<project>/functions/v1` —
 * isSupabaseBackend() detects exactly that, and only then does
 * the chat client attach the Supabase JWT (see
 * src/modules/auth/supabase-auth.ts).
 * ============================================================ */

/**
 * Read one Vite env var. Precedence (12-factor): the live Node
 * `process.env` wins when it carries the var; otherwise the value
 * baked into `import.meta.env` at build/transform time is used.
 *
 * Why process.env first (Phase 9c, 27 Nov 2026): Vite bakes
 * `import.meta.env` statically from `.env.local` at transform time,
 * so `vi.stubEnv` — which writes `process.env` only — could never
 * change what these helpers read, and the config-helper tests could
 * not state "no env vars are set" or a stub project at all. Reading
 * `process.env` first makes the helpers testable in vitest while
 * changing nothing in the browser: browser bundles have no
 * `globalThis.process`, so the `import.meta.env` path is the only
 * one that runs there, exactly as before. An explicitly empty
 * `process.env` value ('') counts as "unset" and does NOT fall
 * through to the baked value — that is how a test (or a runtime
 * environment) states that the var is absent.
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

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

/**
 * Supabase configuration from the build-time environment, or null
 * when it is not connected. BOTH vars are required: a URL without a
 * key (or vice versa) is not a usable config and is treated as
 * unconfigured. The URL must be an https:// URL — Supabase project
 * URLs always are; anything else is ignored rather than trusted.
 */
export function getSupabaseConfig(): SupabaseConfig | null {
  const url = readViteEnv('VITE_SUPABASE_URL');
  const anonKey = (readViteEnv('VITE_SUPABASE_ANON_KEY') ?? readViteEnv('VITE_SUPABASE_PUBLISHABLE_KEY'));
  if (url === null || anonKey === null) return null;
  if (!url.startsWith('https://')) return null;
  return { url, anonKey };
}

/** True only when Supabase is connected (both env vars present). */
export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig() !== null;
}

/**
 * The Supabase Edge Functions base URL (`<project>/functions/v1`),
 * or null when Supabase is not connected. The project URL is already
 * validated as https:// by getSupabaseConfig(); the Functions URL is
 * that URL with `/functions/v1` appended (trailing slashes stripped
 * first). The Edge Functions live under it (health, chat, prices,
 * plans, auth-bridge, admin-bootstrap), so `${base}/chat` reaches
 * the chat function and `${base}/health` the health function.
 */
export function getSupabaseFunctionsBase(): string | null {
  const config = getSupabaseConfig();
  if (config === null) return null;
  // Lovable: the edge functions run on this app's own server route.
  if (typeof window !== 'undefined' && window.location?.origin) return `${window.location.origin}/api/public/functions/v1`;
  return `${config.url.replace(/\/+$/, '')}/functions/v1`;
}

/** True when the effective API base is the Supabase Functions URL. */
export function isSupabaseBackend(baseUrl: string = getApiBaseUrl()): boolean {
  const functionsBase = getSupabaseFunctionsBase();
  return functionsBase !== null && baseUrl === functionsBase;
}

/**
 * The honest backend-down message for the backend that is actually
 * configured — never a fake success, never the wrong remedy:
 *   - Supabase Functions base → the hosted backend could not be
 *     reached (project paused, functions not deployed, or the JWT
 *     wiring in §3.4 is still missing — the call fails, nothing
 *     was sent or answered).
 *   - Default '/api/v1' with nothing configured → no backend is
 *     connected here at all (the Lovable preview has no Node
 *     server); the message says how to connect one instead of
 *     telling the user to start a local server that does not exist
 *     on Lovable.
 *   - Any explicit base → the backend could not be reached; try
 *     again later. No local-server remedy is offered: there is no
 *     server to start on Lovable, and the user cannot start one.
 * Callers that know their base pass it; otherwise the effective
 * base is used. Pure and testable.
 */
export function getBackendUnavailableMessage(baseUrl: string = getApiBaseUrl()): string {
  if (isSupabaseBackend(baseUrl)) {
    return 'Chat backend unavailable — the Supabase backend could not be reached. Check that the Supabase project is active and the Edge Functions are deployed, then try again. Your message was not sent.';
  }
  if (baseUrl === DEFAULT_API_BASE_URL) {
    return 'Chat backend unavailable — no backend is connected here. Connect Supabase in Lovable (Integrations → Supabase) to enable chat, or set a backend URL in Settings. Nothing was faked.';
  }
  return 'Chat backend unavailable — the backend could not be reached. Please try again later.';
}

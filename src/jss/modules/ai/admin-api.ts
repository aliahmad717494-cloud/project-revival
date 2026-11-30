// @ts-nocheck
/**
 * Chat-server Admin API client (Stream 6) — typed fetch wrappers over the
 * REAL backend endpoints in server/lib/handlers.js (design §4.2).
 *
 * No endpoint is invented here: every path, method and field below matches
 * a handler. Where the server does NOT report a value (per-provider quota
 * remaining, per-model request counts, last successful request), this
 * module returns nothing for it — the UI then shows "unknown" instead of
 * inventing a number.
 *
 * Security: keys are sent only in the body of POST/PUT credential-slot
 * calls (loopback only) and are NEVER returned by the server (masked
 * `maskedKey` only) and NEVER logged here. No function in this module
 * writes a key to console, diagnostics, or localStorage.
 */

import type { AnswerLayer } from './answer-layers';
import { defaultFetch, getApiBaseUrl } from '../config';

export interface AdminProvider {
  id: string;
  label: string;
  enabled: boolean;
  priority: number;
  status: 'ok' | 'degraded' | 'unconfigured' | 'disabled' | 'error' | string;
  defaultModel: string | null;
  slots: number;
  slotsHealthy: number;
  lastTestAt: number | null;
  costNote: string;
  /** True for one of the ten managed providers counted in the 50 (server field). */
  managed?: boolean;
  /** True when the provider needs no key ever (server field — `local`, `pollinations`, `blockrun`, `ovhcloud`). */
  keyless?: boolean;
  /** True when the provider routes only as a fallback (server field — `ovhcloud`, migration v8). */
  fallbackOnly?: boolean;
  /** Per-provider slot cap reported by the server (5). */
  slotLimit?: number;
}

export interface CredentialSlot {
  id: string;
  providerId: string;
  label: string;
  /** Masked only — `••••…` + last 4 chars. The full key is never returned. */
  maskedKey: string;
  model: string | null;
  endpoint: string | null;
  /**
   * Console URL where this key was created (provenance only — never
   * fetched, never used as an API endpoint). NULL when not provided.
   * Required on every key-setting save except a keyless slot
   * (`local` / `pollinations` / `blockrun` / `ovhcloud` — migrations v7+v8).
   */
  sourceUrl?: string | null;
  /** True when the slot holds a key but has no stored source URL (server flag). */
  sourceUrlMissing?: boolean;
  /** Optional scope identity for the slot (e.g. project / organisation id). Never invented. */
  projectId?: string | null;
  organizationId?: string | null;
  quotaScope: string;
  enabled: boolean;
  status: string;
  lastTestAt: number | null;
  lastErrorCode: string | null;
  /** Provider-reported remaining quota for this slot's bucket, when reported; null = unknown. */
  quotaRemaining?: number | null;
  /** True only when the server/provider reported a quota value. */
  quotaKnown?: boolean;
  createdAt: number;
  updatedAt: number;
}

/** Server-reported free-capacity picture (GET /providers `capacity` block, Stream 11).
 * All numbers are computed server-side from server/lib/provider-capacity.js.
 * `requestsPerDay` is null when the provider publishes no numeric daily
 * request cap (unknown — never a guess); `alternateCapacity` records a
 * non-request unit (Neurons / tokens / credits / USD) instead. */
export interface CapacityProvider {
  providerId: string;
  label: string;
  requestsPerDay: number | null;
  verification: 'verified' | 'partially_verified' | 'unverified';
  refresh: string;
  scope: string;
  rpm: number | string | null;
  dailyEquivalentNote: string | null;
  alternateCapacity: { value: number; unit: string; period: string; note: string } | null;
  derivedDailyCeiling: { value: number; basis: string } | null;
  evidence: string;
}

export interface CapacityBlock {
  goalPerDay: number;
  usersTarget: number;
  creditsPerUserPerDay: number;
  totalVerifiedRequestsPerDay: number;
  totalPartiallyVerifiedRequestsPerDay: number;
  gapToGoal: number;
  gapIfPartialConfirms: number;
  percentOfGoalVerified: number;
  keysConfigured: number;
  /** Keyless providers with a routable slot right now (server field, migrations v7+v8 — Pollinations, BlockRun, OVHcloud by default). */
  keylessActiveProviders?: string[];
  usableVerifiedRequestsPerDay: number;
  usablePartiallyVerifiedRequestsPerDay: number;
  /**
   * Derived (NOT verified) keyless ceiling (server field, migration v8).
   * Arithmetic from the three keyless lanes' stated per-minute/hour
   * limits — never a verified daily cap, never summed into any
   * verified total. `combinedPerDay` is 12,960/day conservative;
   * `combinedOptimisticPerDay` is 24,480/day (OVHcloud at 5 models).
   */
  keylessDerived?: {
    label: string;
    providers: { providerId: string; label: string; derivedPerDay: number; basis: string }[];
    combinedPerDay: number;
    combinedOptimisticPerDay: number;
    optimisticBasis: string;
    gapToGoal: number;
    combinedWithVerifiedPerDay: number;
    combinedWithVerifiedPercentOfGoal: number;
    gapAfterCombined: number;
  };
  providers: CapacityProvider[];
}

/** Server-reported 50-slot key-management totals (GET /providers `keyManagement` block).
 * Free-provider expansion (migration v6, 2026-11-16): the block also reports
 * the additive split — the 50 for the selected ten never changes; the nine
 * new free providers add 45 slots, for 95 managed slots in total. The
 * `newFree*` / `managed*Total` fields are absent on older servers. */
export interface KeyManagementInfo {
  managedProviders: number;
  managedSlots: number;
  managedSlotsKeyed: number;
  slotsPerProvider: number;
  newFreeProviders?: number;
  newFreeSlots?: number;
  newFreeSlotsKeyed?: number;
  managedProvidersTotal?: number;
  managedSlotsTotal?: number;
  unmanagedProviders: string[];
  unmanagedSlots: number;
  overLimit?: string[];
}

/** Admin session (HttpOnly cookie + in-memory CSRF token, design §4). */
export interface AdminSession {
  authenticated: boolean;
  admin: { email: string };
  /** CSRF token from the server body — kept in memory only, never stored. */
  csrfToken?: string;
}

export interface AdminModel {
  id: string;
  providerId: string;
  label: string;
  contextLimit: number | null;
  outputLimit: number | null;
  free: boolean;
  paid: boolean;
  availability: string;
  rateLimit: string | null;
  health: string;
  enabled: boolean;
  source: string | null;
}

export interface ProviderDetail extends Omit<AdminProvider, 'slots'> {
  slots: CredentialSlot[];
  models: AdminModel[];
}

export interface GlobalLimits {
  day: string;
  maxRequestsPerDay: number;
  maxRequestsPerUserPerDay: number;
  maxRequestsPerMinutePerUser: number;
  maxInputTokensPerDay: number | null;
  paidDefaultDailyLimit: number;
  updatedAt: number;
  updatedBy: string;
}

export interface UserLimitRow {
  email: string;
  plan: 'free' | 'paid';
  dailyLimit: number | null;
  overrideDailyLimit: number | null;
  effectiveDailyLimit: number;
  effectiveFrom: string;
  usedToday: number;
  remainingToday: number;
}

export interface UsageByProvider {
  providerId: string;
  requests: number;
  attempts: number;
  inputTokens: number;
  outputTokens: number;
  errors: number;
  avgLatencyMs: number | null;
  /** Persisted per-provider health (Stream 5, surfaced by Stream 7) — all optional: older fixtures omit them. */
  latencyEmaMs?: number | null;
  successes?: number;
  failures?: number;
  rateLimited?: number;
  timeouts?: number;
  errorRate24h?: number;
  lastError?: string | null;
  lastSuccessAt?: number | null;
  cooldownUntil?: number | null;
  quotaRemaining?: number | null;
  quotaKnown?: boolean;
  unhealthy?: boolean;
}

/** One persisted health row (provider or model scope) from GET /api/v1/usage `health`. */
export interface ProviderHealthRow {
  scope: string;
  providerId: string;
  modelId: string | null;
  successes: number;
  failures: number;
  rateLimited: number;
  timeouts: number;
  latencySamples: number;
  latencyAvgMs: number | null;
  latencyEmaMs: number | null;
  errorRate24h: number | null;
  attempts24h: number | null;
  lastError: string | null;
  lastErrorAt: number | null;
  lastSuccessAt: number | null;
  consecutiveSuccesses: number;
  consecutiveFailures: number;
  unhealthy: boolean;
  unhealthySince: number | null;
  cooldownUntil: number | null;
  quotaRemaining: number | null;
  quotaKnown: boolean;
  quotaResetAt: number | null;
  updatedAt: number;
}

export interface UsageByUser {
  email: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  policyBlocked: number;
}

export interface UsageReport {
  day: string;
  global: {
    requests: number;
    attempts: number;
    inputTokens: number;
    outputTokens: number;
    policyBlocked: number;
    quotaExceeded: number;
    limit: number;
    remaining: number;
  };
  byProvider: UsageByProvider[];
  byUser: UsageByUser[];
  /** Persisted health block (Stream 5 server field, read by Stream 7 UI). Optional: older fixtures omit it. */
  health?: { providers: ProviderHealthRow[]; models: ProviderHealthRow[] };
}

export interface UsageDayPoint {
  day: string;
  requests: number;
  attempts: number;
  inputTokens: number;
  outputTokens: number;
  policyBlocked: number;
  quotaExceeded: number;
}

export interface ServerDiagnostics {
  server: { uptimeMs: number; dbSizeBytes: number | null; nodeVersion: string; sqlite: string };
  providers: Array<{
    id: string;
    status: string;
    lastTestAt: number | null;
    errorRate24h: number;
    avgLatencyMs: number | null;
    lastErrorCode: string | null;
    /** Persisted health (Stream 5, surfaced by Stream 7) — optional in older fixtures. */
    latencyEmaMs?: number | null;
    successes?: number;
    failures?: number;
    rateLimited?: number;
    timeouts?: number;
    lastError?: string | null;
    lastSuccessAt?: number | null;
    unhealthy?: boolean;
    cooldownUntil?: number | null;
    quotaRemaining?: number | null;
    quotaKnown?: boolean;
  }>;
  /** Per-model health rows (Stream 5). Optional in older fixtures. */
  models?: ProviderHealthRow[];
  today: { day: string; requests: number; policyBlocked: number; quotaExceeded: number; providerErrors: number; answerLayers?: Partial<Record<AnswerLayer, number>> };
  lastErrors: Array<{ at: number; category: string; requestId: string }>;
  catalogueLastReviewed: string;
}

export interface SlotTestResult {
  slotId: string;
  ok: boolean;
  httpStatus: number | null;
  errorCode?: string;
  message?: string;
  latencyMs: number;
  model?: string;
  testedAt: number;
}

// ---- Knowledge base / training (Stream 5 — LOCAL-FIRST) ------------
/** One knowledge fact as the server returns it (wire shape, snake_case). */
export interface KnowledgeFact {
  id: string;
  category: string;
  language: string;
  question: string;
  patterns: string[];
  answer: string;
  source_file: string;
  source_line: number | null;
  created_by: string | null;
  created_at: number;
  updated_at: number;
}

/** Input for adding / editing a fact. `source` is an alias for `source_file`. */
export interface KnowledgeFactInput {
  category: string;
  language: string;
  question: string;
  answer: string;
  patterns?: string[];
  source?: string;
  source_file?: string;
  source_line?: number | null;
}

/** What the KB would answer for a test question — read-only preview. */
export interface KnowledgeTestPreview {
  found: boolean;
  answer: string | null;
  score: number;
  matchedPattern: string | null;
  matchedFactId: string | null;
  matchedLanguage: string | null;
  layer: 'kb';
}

export interface KnowledgeImportError {
  index: number;
  message: string;
}

export interface KnowledgeImportResult {
  ok: boolean;
  added: number;
  updated: number;
  skipped: number;
  errors: KnowledgeImportError[];
}

/** One knowledge_audit row (Stream 2 actions: create / update / delete / import). */
export interface KnowledgeAuditEntry {
  id: number;
  at: number;
  actor: string;
  action: string;
  factId: string | null;
  before: unknown;
  after: unknown;
  result: string;
}

/** Phase 4 (22 Nov 2026) — one intrusion alert from the admin surface:
 * an audit-log intrusion action, or a tamper event. Live lockouts are
 * listed separately in SecurityAlertsResponse.lockedAccounts. */
export interface SecurityAlert {
  id: string;
  at: number;
  kind: 'audit' | 'tamper';
  action: string;
  actor: string | null;
  target: string | null;
  result: string;
  detail: unknown;
}

export interface LockedAccount {
  email: string;
  failures: number;
  lockedUntil: number;
  retryAfterMs: number;
}

export interface SecurityAlertsResponse {
  alerts: SecurityAlert[];
  lockedAccounts: LockedAccount[];
}

/** Phase 4 — one live session of either kind. No token material. */
export interface ActiveSession {
  id: string;
  kind: 'admin' | 'user';
  email: string;
  role: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
}

/** Fixed category allowlist (Stream 2, server/lib/knowledge.js). */
export const KNOWLEDGE_CATEGORIES = [
  'app-howto',
  'providers-limits',
  'setup-troubleshooting',
  'voice-wakeword',
  'admin',
  'faq',
] as const;

/** The six supported KB languages. */
export const KNOWLEDGE_LANGUAGES = ['en', 'ur', 'pa', 'hi', 'ar', 'it'] as const;

/** Error thrown when the server answers with the design §4.1 error shape. */
export class ChatAdminError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryAfterMs?: number;
  constructor(status: number, code: string, message: string, retryAfterMs?: number) {
    super(message);
    this.name = 'ChatAdminError';
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

/** True for 401/403 — the panel treats these as "locked / session expired", never as data. */
export function isAuthError(e: unknown): boolean {
  return e instanceof ChatAdminError && (e.status === 401 || e.status === 403);
}

/**
 * CSRF token — module-level, IN MEMORY ONLY. Never localStorage, never a
 * cookie, never a URL. Set from the login / session response body, sent as
 * `X-CSRF-Token` on every mutating admin call, cleared on logout and on
 * any 401. The session cookie itself is HttpOnly and is never read here.
 */
let csrfToken: string | null = null;

export function getAdminCsrfToken(): string | null {
  return csrfToken;
}

export function setAdminCsrfToken(token: string | null): void {
  csrfToken = token && token.length > 0 ? token : null;
}

export function clearAdminCsrfToken(): void {
  csrfToken = null;
}

/**
 * Client-side mirror of the server source-URL rules (design §3.3) for
 * immediate feedback. Returns an error message, or null when the value is
 * acceptable. The server's 400 is authoritative and is shown verbatim on
 * failure — this check never replaces it.
 * No source URL is ever pre-filled or invented here: the caller passes
 * exactly what the Admin typed (empty string = not entered).
 */
export function validateSourceUrlClient(rawValue: string): string | null {
  const value = rawValue.trim();
  if (value === '') {
    return 'Source URL is required — enter the URL of the provider page where this key was created.';
  }
  if (/[\u0000-\u0020\u007f]/.test(value)) {
    return 'Source URL must not contain spaces or control characters.';
  }
  if (value.length > 2048) {
    return 'Source URL is too long (maximum 2048 characters).';
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'Source URL must be a valid URL, e.g. https://console.example.com/keys';
  }
  if (url.protocol !== 'https:') {
    return 'Source URL must use https:';
  }
  if (url.username !== '' || url.password !== '') {
    return 'Source URL must not contain embedded credentials.';
  }
  const host = url.hostname.toLowerCase();
  if (host === '' || host === 'localhost') {
    return 'Source URL must not be localhost — a key console is a public page.';
  }
  const isIpv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  const isIpv6 = host.includes(':');
  if (!isIpv4 && !isIpv6) {
    // DNS name: labels of [a-z0-9-], not starting/ending with '-', at
    // least one dot, TLD of >= 2 letters.
    const labels = host.split('.');
    const labelOk = (label: string) => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(label);
    if (labels.length < 2 || !labels.every(labelOk) || !/^[a-z]{2,}$/.test(labels[labels.length - 1])) {
      return 'Source URL must be a valid https URL with a real host name, e.g. https://console.example.com/keys';
    }
  }
  return null;
}

export interface ChatAdminApiOptions {
  baseUrl?: string;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
}

export class ChatAdminApi {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: ChatAdminApiOptions = {}) {
    this.baseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/$/, '');
    // defaultFetch() binds the global to globalThis: calling the bare
    // native fetch as this.fetchFn(...) throws "Illegal invocation"
    // in browsers (see config.ts).
    this.fetchFn = options.fetchFn ?? defaultFetch();
  }

  /**
   * Single-request core with retry-once-on-403-csrf_failed (final pass,
   * S3, 22 Nov 2026). Same multi-tab race as UserApi: GET
   * /admin/session rotates the CSRF token (server stores only its
   * hash — handlers.js handleAdminSession / auth.js rotateSessionCsrf),
   * so if another tab/panel calls getSession(), this tab's in-memory
   * token is dead and its next admin mutation fails 403 csrf_failed
   * permanently (request() used to clear the token and throw, and
   * callers treat 401/403 as "locked"). On exactly that failure —
   * mutation only, status 403, code csrf_failed, first attempt only —
   * refresh via getSession() and retry the SAME request once.
   *
   * Clear/store ordering (same reasoning as UserApi.request):
   * stale token cleared BEFORE getSession() (a refresh failure leaves
   * no dead token, and nothing can wipe the fresh token getSession()
   * stores); getSession() is a GET so it cannot re-enter this branch
   * (no recursion); a successful retry returns without touching the
   * token; a retry that also fails 403 csrf_failed means the server
   * rejected the fresh token too, so clearing it is correct and the
   * error is surfaced, never retried again. A 401 never retries.
   * NOTE: unlike UserApi.getMe(), getSession() has no in-flight
   * dedup — two tabs retrying at the same instant can rotate twice
   * and the loser's retry still fails once; the next call recovers.
   * Adding dedup is out of scope for this fix.
   *
   * Package note (Lovable FINAL v2, 29 Nov 2026): credentials stay
   * 'include' here — the Lovable-hosted build calls a cross-origin
   * backend (Decision 4: same-origin can never send the HttpOnly
   * session cookie cross-origin).
   */
  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const method = (init.method ?? 'GET').toUpperCase();
    const isMutation = method !== 'GET' && method !== 'HEAD';
    // At most two attempts: the first try plus ONE retry after a CSRF
    // refresh. A second csrf_failed is surfaced, never looped.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      // Headers are rebuilt on every attempt so the retry picks up
      // the refreshed token instead of re-sending the stale one.
      const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init.headers as Record<string, string> | undefined ?? {}) };
      // Mutations carry the in-memory CSRF token; the session cookie is
      // HttpOnly and is sent by the browser via credentials: 'include'.
      if (isMutation && csrfToken) {
        headers['X-CSRF-Token'] = csrfToken;
      }
      let res: Response;
      try {
        res = await this.fetchFn(`${this.baseUrl}${path}`, {
          ...init,
          credentials: 'include',
          headers,
        });
      } catch {
        // Network failure / server down — the caller shows the honest
        // "chat backend unavailable" state; never a fake payload.
        throw new ChatAdminError(0, 'chat-backend-unavailable', 'Chat backend unavailable — the backend could not be reached. Please try again later.');
      }
      let body: unknown = null;
      try { body = await res.json(); } catch { /* empty / non-JSON body */ }
      if (res.ok) return body as T;
      const err = (body as { error?: { code?: string; message?: string; retryAfterMs?: number } } | null)?.error;
      const code = err?.code ?? 'service_unavailable';
      if (isMutation && res.status === 403 && code === 'csrf_failed' && attempt === 0) {
        clearAdminCsrfToken();
        await this.getSession();
        continue;
      }
      if (res.status === 401 || res.status === 403) clearAdminCsrfToken();
      throw new ChatAdminError(
        res.status,
        code,
        err?.message ?? `Chat server answered ${res.status}.`,
        err?.retryAfterMs,
      );
    }
    // Unreachable: the loop always returns or throws.
    throw new ChatAdminError(0, 'service_unavailable', 'Chat server answered with an unknown error.');
  }

  // ---- Admin auth (HttpOnly cookie session + in-memory CSRF) --------
  /**
   * Sign in via the LEGACY separate admin endpoint (POST /admin/login).
   * @deprecated 24 Nov 2026 ~16:21 PKT (Ali): the ONE unified sign-in
   * is POST /api/v1/auth/login, which mints the admin session too — no
   * UI calls this method any more. KEPT because the test suite and ops
   * tooling sign the admin in through it; do not delete without
   * migrating those callers first.
   */
  async login(email: string, password: string): Promise<AdminSession> {
    const session = await this.request<AdminSession>('/admin/login', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
    });
    setAdminCsrfToken(session.csrfToken ?? null);
    return session;
  }

  /** Sign out: revokes the server session and clears the in-memory CSRF token. */
  async logout(): Promise<{ ok: boolean }> {
    try {
      return await this.request<{ ok: boolean }>('/admin/logout', { method: 'POST', body: JSON.stringify({}) });
    } finally {
      clearAdminCsrfToken();
    }
  }

  /**
   * Current session. A 401 means locked (no / expired / revoked session) —
   * the caller treats it as locked, not as an error. Stores a returned
   * CSRF token in memory.
   */
  async getSession(): Promise<AdminSession> {
    const session = await this.request<AdminSession>('/admin/session');
    setAdminCsrfToken(session.csrfToken ?? null);
    return session;
  }

  /** One-time first setup (only while no admin exists). Does NOT sign in. */
  setupAdmin(setupCode: string, email: string, password: string): Promise<{ ok: boolean }> {
    return this.request('/admin/setup', {
      method: 'POST',
      body: JSON.stringify({ setupCode, email: email.trim().toLowerCase(), password }),
    });
  }

  /** Change the admin password (current session stays valid; others are revoked server-side). */
  changePassword(currentPassword: string, newPassword: string): Promise<{ ok: boolean }> {
    return this.request('/admin/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  }

  // ---- Security alerts + sessions (Phase 4, 22 Nov 2026) -----------
  // Admin-visible intrusion surface: failed-login / lockout / tamper
  // events + live lockout state, and the live sessions of both kinds
  // (no token material is ever returned — only ids). Revoke is a
  // DELETE with the in-memory CSRF token; the server audits it as
  // admin.session_revoke.
  listSecurityAlerts(limit = 100): Promise<SecurityAlertsResponse> {
    return this.request(`/admin/security-alerts?limit=${encodeURIComponent(String(limit))}`);
  }

  listSessions(): Promise<{ sessions: ActiveSession[] }> {
    return this.request('/admin/sessions');
  }

  revokeSession(id: string): Promise<{ ok: boolean; revoked: string; email: string }> {
    return this.request(`/admin/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ---- Health ------------------------------------------------------
  getHealth(): Promise<{ ok: boolean; configured: boolean; activeProviders: string[]; timeUtc: string }> {
    return this.request('/health');
  }

  // ---- Providers ---------------------------------------------------
  async listProviders(): Promise<{ providers: AdminProvider[]; catalogueLastReviewed: string; keyManagement?: KeyManagementInfo; capacity?: CapacityBlock }> {
    return this.request('/providers');
  }

  getProvider(id: string): Promise<ProviderDetail> {
    return this.request(`/providers/${encodeURIComponent(id)}`);
  }

  updateProvider(id: string, patch: { enabled?: boolean; priority?: number; defaultModel?: string | null }): Promise<AdminProvider> {
    return this.request(`/providers/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(patch) });
  }

  // ---- Credential slots (5 per provider, all start empty) ---------
  listSlots(providerId: string): Promise<{ slots: CredentialSlot[] }> {
    return this.request(`/providers/${encodeURIComponent(providerId)}/credentials`);
  }

  createSlot(providerId: string, slot: { label: string; key: string; model?: string | null; endpoint?: string | null; sourceUrl?: string | null; projectId?: string | null; organizationId?: string | null; quotaScope?: string; enabled?: boolean }): Promise<CredentialSlot> {
    return this.request(`/providers/${encodeURIComponent(providerId)}/credentials`, { method: 'POST', body: JSON.stringify(slot) });
  }

  updateSlot(providerId: string, slotId: string, patch: { label?: string; key?: string; model?: string | null; endpoint?: string | null; sourceUrl?: string | null; projectId?: string | null; organizationId?: string | null; quotaScope?: string; enabled?: boolean }): Promise<CredentialSlot> {
    return this.request(`/providers/${encodeURIComponent(providerId)}/credentials/${encodeURIComponent(slotId)}`, { method: 'PUT', body: JSON.stringify(patch) });
  }

  deleteSlot(providerId: string, slotId: string): Promise<{ ok: boolean; deleted: string }> {
    return this.request(`/providers/${encodeURIComponent(providerId)}/credentials/${encodeURIComponent(slotId)}`, { method: 'DELETE' });
  }

  testSlot(providerId: string, slotId: string): Promise<SlotTestResult> {
    return this.request(`/providers/${encodeURIComponent(providerId)}/credentials/${encodeURIComponent(slotId)}/test`, { method: 'POST', body: JSON.stringify({}) });
  }

  // ---- Models ------------------------------------------------------
  async listModels(): Promise<{ models: AdminModel[]; catalogueLastReviewed: string }> {
    return this.request('/models');
  }

  updateModel(id: string, patch: { enabled?: boolean; availability?: string; health?: string }): Promise<AdminModel> {
    return this.request(`/models/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(patch) });
  }

  // ---- Limits ------------------------------------------------------
  getGlobalLimits(): Promise<GlobalLimits> {
    return this.request('/limits/global');
  }

  updateGlobalLimits(patch: Partial<Pick<GlobalLimits, 'maxRequestsPerDay' | 'maxRequestsPerUserPerDay' | 'maxRequestsPerMinutePerUser' | 'maxInputTokensPerDay' | 'paidDefaultDailyLimit'>>): Promise<GlobalLimits> {
    return this.request('/limits/global', { method: 'PUT', body: JSON.stringify(patch) });
  }

  listUserLimits(): Promise<{ users: UserLimitRow[] }> {
    return this.request('/limits/users');
  }

  getUserLimit(email: string): Promise<UserLimitRow> {
    return this.request(`/limits/users/${encodeURIComponent(email.toLowerCase())}`);
  }

  updateUserLimit(email: string, patch: { plan?: 'free' | 'paid'; overrideDailyLimit?: number | null }): Promise<UserLimitRow> {
    return this.request(`/limits/users/${encodeURIComponent(email.toLowerCase())}`, { method: 'PUT', body: JSON.stringify(patch) });
  }

  // ---- Usage + diagnostics -----------------------------------------
  getUsage(day?: string): Promise<UsageReport> {
    return this.request(day ? `/usage?day=${encodeURIComponent(day)}` : '/usage');
  }

  getUsageSeries(day: string, days: number): Promise<{ day: string; days: UsageDayPoint[] }> {
    return this.request(`/usage?day=${encodeURIComponent(day)}&days=${days}`);
  }

  getDiagnostics(): Promise<ServerDiagnostics> {
    return this.request('/diagnostics');
  }

  // ---- Knowledge base / training (Stream 5 — LOCAL-FIRST) --------
  // All calls go through the same session + in-memory CSRF token as the
  // provider calls above. Counts (total, reindex facts) are server
  // numbers — the UI never counts client-side.
  listKnowledgeFacts(params: { category?: string; language?: string; q?: string; limit?: number; offset?: number } = {}): Promise<{ facts: KnowledgeFact[]; total: number; limit: number; offset: number; categories: string[] }> {
    const query = new URLSearchParams();
    if (params.category) query.set('category', params.category);
    if (params.language) query.set('language', params.language);
    if (params.q) query.set('q', params.q);
    if (params.limit !== undefined) query.set('limit', String(params.limit));
    if (params.offset !== undefined) query.set('offset', String(params.offset));
    const suffix = query.toString();
    return this.request(`/knowledge${suffix ? `?${suffix}` : ''}`);
  }

  addKnowledgeFact(input: KnowledgeFactInput): Promise<{ fact: KnowledgeFact }> {
    return this.request('/knowledge', { method: 'POST', body: JSON.stringify(input) });
  }

  updateKnowledgeFact(id: string, patch: Partial<KnowledgeFactInput>): Promise<{ fact: KnowledgeFact }> {
    return this.request(`/knowledge/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(patch) });
  }

  deleteKnowledgeFact(id: string): Promise<{ ok: boolean; deleted: string }> {
    return this.request(`/knowledge/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  reindexKnowledge(): Promise<{ ok: boolean; facts: number; tokens: number | null; durationMs: number }> {
    return this.request('/knowledge/reindex', { method: 'POST', body: JSON.stringify({}) });
  }

  /** Read-only preview: never counts as a chat send, never calls a provider. */
  testKnowledge(text: string, lang: string): Promise<KnowledgeTestPreview> {
    return this.request('/knowledge/test', { method: 'POST', body: JSON.stringify({ text, lang }) });
  }

  /** Whole-store export as parsed JSON (the component triggers the file download). */
  exportKnowledge(): Promise<{ version: number; exportedAt: number; count: number; facts: KnowledgeFact[] }> {
    return this.request('/knowledge/export');
  }

  importKnowledge(facts: KnowledgeFactInput[]): Promise<KnowledgeImportResult> {
    return this.request('/knowledge/import', { method: 'POST', body: JSON.stringify({ facts }) });
  }

  listKnowledgeAudit(limit = 50, offset = 0): Promise<{ entries: KnowledgeAuditEntry[]; total: number; limit: number; offset: number }> {
    return this.request(`/knowledge/audit?limit=${limit}&offset=${offset}`);
  }
}

/** The provider APIs never report a remaining quota through this server — the UI must say "unknown", never invent one. */
export const PROVIDER_QUOTA_UNKNOWN = 'unknown';

/** Application daily limits are ours; provider limits are theirs. Never present one as the other. */
export const GLOBAL_LIMIT_PRESETS = [1000, 2000, 5000, 10000] as const;

/** Per-user daily message presets (plus Custom). */
export const PER_USER_LIMIT_PRESETS = [1, 2, 3, 5, 10, 15, 20] as const;

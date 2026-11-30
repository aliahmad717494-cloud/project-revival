// @ts-nocheck
import { getApiBaseUrl } from './config';
import { UserApi } from './ai/settings-api';
/**
 * License client — Client Delivery Model v2 (§AC, Stream E, 19 Nov 2026).
 *
 * Runs inside the app (the client-side locked build). Checks the
 * license against the light license server at start + periodically,
 * and enforces the grace period + lock when the server cannot be
 * reached or refuses the license.
 *
 * BEHAVIOUR (approved defaults — Ali, 19 Nov 2026):
 * - Check at start, then every CHECK_INTERVAL_MS (1 hour).
 * - Successful verify → lastVerifiedAt = now; the grace clock
 *   restarts from every successful check.
 * - Server unreachable → the agent keeps working while inside the
 *   grace period (default 72h, admin-changeable; the server reports
 *   the license's graceHours on every verify). Grace ends + still
 *   no successful check → LOCKED (the agent refuses to work).
 * - Server REFUSES (paused / blocked / subscription_inactive /
 *   device_mismatch) → locked/refused immediately, no grace.
 * - Daily limit reached → refused with the limit message (not a
 *   lock — it clears at the next UTC day).
 *
 * All time math is Unix-ms epoch arithmetic — no calendar dates, no
 * timezone dependence, so tests and behaviour are identical in every
 * timezone. `now` is injectable for tests.
 *
 * STORAGE: the client's own license key + device fingerprint + the
 * last successful check live in localStorage (injected storage seam
 * for tests). The license key is the client's own key — it must be
 * stored on the device, because the device has to present it to
 * verify. No other client data, no API keys, no secrets are stored
 * here. BYOC keys are handled elsewhere and never sent to the
 * license server.
 *
 * This module never talks to the main chat backend — only to the
 * license endpoints (POST /api/v1/license/verify, /usage). It is NOT
 * wired into App.tsx here (shared file — see docs/ac-integration-e.md
 * for the exact patch the coordinator applies).
 *
 * §AL (Stream 4, 21 Nov 2026) — OWNER / ADMIN EXEMPTION. Root cause
 * of Ali's block: the turn gate in App.tsx (handleFinalTranscript)
 * calls getStatus() for EVERY turn, and this client returned
 * 'unlicensed' whenever no license key was stored on the device —
 * including on the OWNER's own device, which never had a client
 * license key. The fix is HERE, in evaluate(): when the signed-in
 * session is the admin/owner (setAdminExempt(true), or verified via
 * refreshAdminExemption() against GET /me — the SERVER session is
 * the only authority, never the local role switch in roles.ts), the
 * client reports kind 'ok' / allowed with code 'admin_exempt', no
 * license key is needed, checkNow() makes no license-server call and
 * recordUsage() is a no-op. Clients are unaffected: exemption
 * defaults to false and a non-admin session keeps the full v2 flow
 * (72h grace, lock, daily limits, kill switch). App.tsx (Stream 1)
 * must call setAdminExempt(user?.role === 'admin') whenever the
 * user session changes, and setAdminExempt(false) on sign-out.
 */

/** Approved default grace period (hours) — matches the server default. */
export const DEFAULT_GRACE_HOURS = 72;
/** How often the app re-checks the license while running (1 hour). */
export const LICENSE_CHECK_INTERVAL_MS = 60 * 60 * 1000;
/** Storage key for the license state on this device. */
export const LICENSE_STORAGE_KEY = 'ali-ai-voice-agent.license.v1';
/** Storage key for the stable device fingerprint on this device. */
export const LICENSE_FINGERPRINT_KEY = 'ali-ai-voice-agent.device-fingerprint.v1';

export const SUBSCRIPTION_INACTIVE_MESSAGE =
  'Aap ki subscription active nahi hai — license expire ya deactivate ho gayi hai. Admin se rabta karein. Your subscription is not active — the license expired or was deactivated. Please contact the admin.';

export const LICENSE_LOCKED_MESSAGE =
  'License verify nahi ho saki aur grace period khatam ho gaya hai — agent locked hai. Internet check karein ya admin se rabta karein. The license could not be verified and the grace period has ended — the agent is locked. Check your connection or contact the admin.';

export const LICENSE_LIMIT_MESSAGE =
  'Aap ki aaj ki limit khatam ho chuki hai, barah-e-meharbani kal message kijiye ga, kal hamara rabta hoga InshaAllah.';

export type LicenseStatusKind = 'ok' | 'grace' | 'locked' | 'refused' | 'unlicensed';

export type LicenseRefusalCode =
  | 'license_not_found'
  | 'device_mismatch'
  | 'license_paused'
  | 'license_blocked'
  | 'subscription_inactive'
  | 'daily_limit_reached';

export interface LicenseVerifyPayload {
  allowed: boolean;
  code: string;
  license?: {
    id: string;
    clientEmail: string;
    planId: string;
    status: string;
    agents: string[];
  } | null;
  dailyLimit?: number | null;
  used?: number | null;
  remaining?: number | null;
  graceHours?: number | null;
  error?: { code: string; message: string };
}

export interface LicenseStatus {
  kind: LicenseStatusKind;
  /** True when the agent may serve a message right now. */
  allowed: boolean;
  /** Refusal code when kind is 'refused' (or 'locked' after grace). */
  code: string | null;
  /** Human-readable reason (Roman Urdu + English where the server gave one). */
  message: string | null;
  /** ms of grace left while kind is 'grace' (0 when not in grace). */
  graceRemainingMs: number;
  /** ms since the last successful license check (null when never checked). */
  lastVerifiedAt: number | null;
  /** Effective grace window in hours (server value when known, else default). */
  graceHours: number;
  /** Remaining messages today (null = unlimited / unknown). */
  remaining: number | null;
  dailyLimit: number | null;
  planId: string | null;
  /** §AL: true when the signed-in admin/owner session is exempt from the license gate. */
  adminExempt: boolean;
}

export interface LicenseStoredState {
  licenseKey: string | null;
  deviceFingerprint: string | null;
  lastVerifiedAt: number | null;
  lastAllowedAt: number | null;
  graceHours: number;
  planId: string | null;
}

export interface LicenseClientOptions {
  baseUrl?: string;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  /** Test seam: storage (localStorage shape). Defaults to localStorage when available. */
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  /** Test seam: clock. Defaults to Date.now. */
  now?: () => number;
  /** Test seam: timer functions (setInterval/clearInterval). */
  setIntervalFn?: typeof setInterval;
  clearIntervalFn?: typeof clearInterval;
  /** Grace hours to use before the server has ever reported one. */
  graceHours?: number;
  /**
   * §AL: start exempt (owner/admin session already known). Defaults
   * to false — a client device is never exempt unless the app sets
   * it from the server-verified session (setAdminExempt /
   * refreshAdminExemption). Never set from the local role switch.
   */
  adminExempt?: boolean;
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    return null;
  }
  return null;
}

/**
 * A stable per-device fingerprint, derived from traits that do not
 * change when the app restarts (user agent, language, timezone,
 * screen size, hardware concurrency). It is hashed (SHA-256) before
 * it ever leaves the device, and the server stores only that hash —
 * the fingerprint itself is never sent in the clear beyond the
 * verify call, and never stored server-side. Cached in storage so
 * the value is identical across restarts.
 */
export async function computeDeviceFingerprint(storage?: Pick<Storage, 'getItem' | 'setItem'> | null): Promise<string> {
  const store = storage ?? defaultStorage();
  try {
    const cached = store?.getItem(LICENSE_FINGERPRINT_KEY);
    if (cached) return cached;
  } catch {
    // Storage unavailable — compute fresh below.
  }
  const parts: string[] = [];
  try {
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    if (nav) {
      parts.push(nav.userAgent ?? '');
      parts.push(nav.language ?? '');
      parts.push(String((nav as Navigator).hardwareConcurrency ?? ''));
      parts.push(String((nav as Navigator).maxTouchPoints ?? ''));
    }
    if (typeof screen !== 'undefined') parts.push(`${screen.width}x${screen.height}x${screen.colorDepth ?? ''}`);
    parts.push(new Date().getTimezoneOffset().toString());
    parts.push(typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone ?? '' : '');
  } catch {
    // Any missing trait is simply skipped.
  }
  const raw = parts.join('|') || 'unknown-device';
  let fingerprint: string;
  try {
    const subtle = typeof crypto !== 'undefined' ? crypto.subtle : null;
    if (subtle) {
      const digest = await subtle.digest('SHA-256', new TextEncoder().encode(raw));
      fingerprint = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
    } else {
      fingerprint = fnvHash(raw);
    }
  } catch {
    fingerprint = fnvHash(raw);
  }
  try {
    store?.setItem(LICENSE_FINGERPRINT_KEY, fingerprint);
  } catch {
    // Storage unavailable — the in-memory value is still returned.
  }
  return fingerprint;
}

/** Tiny non-crypto fallback hash (only when WebCrypto is unavailable). */
export function fnvHash(value: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `fnv1a-${(h >>> 0).toString(16)}`;
}

function readStoredState(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null): LicenseStoredState {
  const empty: LicenseStoredState = {
    licenseKey: null, deviceFingerprint: null, lastVerifiedAt: null,
    lastAllowedAt: null, graceHours: DEFAULT_GRACE_HOURS, planId: null,
  };
  if (!storage) return empty;
  try {
    const raw = storage.getItem(LICENSE_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<LicenseStoredState>;
    return { ...empty, ...parsed };
  } catch {
    return empty;
  }
}

function writeStoredState(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null, state: LicenseStoredState): void {
  if (!storage) return;
  try {
    storage.setItem(LICENSE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full/unavailable — the in-memory state still applies.
  }
}

/**
 * Create a license client. Pure state machine + fetch; no React, no
 * DOM. `onStatusChange` fires whenever the evaluated status changes.
 */
export function createLicenseClient(options: LicenseClientOptions = {}) {
  const baseUrl = options.baseUrl ?? getApiBaseUrl();
  const fetchFn: typeof fetch = options.fetchFn ?? fetch;
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const nowFn = options.now ?? Date.now;
  const setIntervalFn = options.setIntervalFn ?? setInterval;
  const clearIntervalFn = options.clearIntervalFn ?? clearInterval;

  let state: LicenseStoredState = readStoredState(storage);
  if (options.graceHours !== undefined) state.graceHours = options.graceHours;
  /** §AL: owner/admin exemption — false unless the app sets it from the server-verified session. */
  let adminExempt = options.adminExempt === true;
  let lastRefusal: { code: string; message: string } | null = null;
  let lastDailyLimit: { dailyLimit: number | null; remaining: number | null } = { dailyLimit: null, remaining: null };
  let timer: ReturnType<typeof setInterval> | null = null;
  let listeners: Array<(status: LicenseStatus) => void> = [];
  let lastEmittedKind: LicenseStatusKind | null = null;

  function graceMs(): number {
    return state.graceHours * 60 * 60 * 1000;
  }

  function evaluate(): LicenseStatus {
    const now = nowFn();
    if (adminExempt) {
      // §AL: the owner/admin device is auto-licensed — the license
      // system itself is untouched (clients still go through it),
      // but the admin session is never blocked by a missing key.
      // kind 'ok' keeps the App banner + turn gate behaviour
      // unchanged; code 'admin_exempt' tells the two apart.
      return {
        kind: 'ok', allowed: true, code: 'admin_exempt', message: null,
        graceRemainingMs: 0, lastVerifiedAt: state.lastVerifiedAt,
        graceHours: state.graceHours, remaining: null, dailyLimit: null,
        planId: state.planId, adminExempt: true,
      };
    }
    if (!state.licenseKey) {
      return {
        kind: 'unlicensed', allowed: false, code: 'license_not_found',
        message: 'Koi license key nahi mili — admin se license lein. No license key found — ask the admin for a license.',
        graceRemainingMs: 0, lastVerifiedAt: state.lastVerifiedAt,
        graceHours: state.graceHours, remaining: null, dailyLimit: null, planId: null, adminExempt: false,
      };
    }
    if (lastRefusal) {
      const isLimit = lastRefusal.code === 'daily_limit_reached';
      return {
        kind: 'refused', allowed: false, code: lastRefusal.code, message: lastRefusal.message,
        graceRemainingMs: 0, lastVerifiedAt: state.lastVerifiedAt,
        graceHours: state.graceHours,
        remaining: isLimit ? 0 : lastDailyLimit.remaining,
        dailyLimit: lastDailyLimit.dailyLimit, planId: state.planId, adminExempt: false,
      };
    }
    if (state.lastVerifiedAt === null) {
      // Never verified and the server cannot be reached (checkNow
      // failed before any success): the grace clock starts at the
      // moment the key was first stored — unknown here, so the agent
      // is locked until one successful check happens. This is the
      // honest fail-closed default: a key that has never verified
      // cannot run the agent.
      return {
        kind: 'locked', allowed: false, code: 'license_not_verified',
        message: LICENSE_LOCKED_MESSAGE, graceRemainingMs: 0,
        lastVerifiedAt: null, graceHours: state.graceHours,
        remaining: lastDailyLimit.remaining, dailyLimit: lastDailyLimit.dailyLimit, planId: state.planId, adminExempt: false,
      };
    }
    const elapsed = now - state.lastVerifiedAt;
    if (elapsed <= graceMs()) {
      const inGrace = elapsed > 0;
      return {
        kind: inGrace ? 'grace' : 'ok', allowed: true, code: inGrace ? 'grace_period' : 'ok',
        message: inGrace
          ? `License server se rabta nahi ho raha — grace period chal raha hai. The license server is unreachable — running on grace period.`
          : null,
        graceRemainingMs: Math.max(0, graceMs() - elapsed),
        lastVerifiedAt: state.lastVerifiedAt, graceHours: state.graceHours,
        remaining: lastDailyLimit.remaining, dailyLimit: lastDailyLimit.dailyLimit, planId: state.planId, adminExempt: false,
      };
    }
    return {
      kind: 'locked', allowed: false, code: 'grace_expired',
      message: LICENSE_LOCKED_MESSAGE, graceRemainingMs: 0,
      lastVerifiedAt: state.lastVerifiedAt, graceHours: state.graceHours,
      remaining: lastDailyLimit.remaining, dailyLimit: lastDailyLimit.dailyLimit, planId: state.planId, adminExempt: false,
    };
  }

  function emitIfChanged(): LicenseStatus {
    const status = evaluate();
    if (status.kind !== lastEmittedKind) {
      lastEmittedKind = status.kind;
      for (const fn of listeners) {
        try { fn(status); } catch { /* a listener must never break the client */ }
      }
    }
    return status;
  }

  async function checkNow(): Promise<LicenseStatus> {
    const now = nowFn();
    // §AL: an exempt owner/admin device needs no license key and no
    // license-server call — never block the admin on license checks.
    if (adminExempt) return emitIfChanged();
    if (!state.licenseKey) return emitIfChanged();
    let fingerprint = state.deviceFingerprint;
    if (!fingerprint) {
      fingerprint = await computeDeviceFingerprint(storage);
      state = { ...state, deviceFingerprint: fingerprint };
      writeStoredState(storage, state);
    }
    let payload: LicenseVerifyPayload | null = null;
    try {
      const res = await fetchFn(`${baseUrl}/license/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey: state.licenseKey, deviceFingerprint: fingerprint }),
      });
      try {
        payload = (await res.json()) as LicenseVerifyPayload;
      } catch {
        payload = null;
      }
      if (!res.ok || !payload) {
        // HTTP failure (5xx / bad body): treat as UNREACHABLE, not a
        // refusal — the grace period covers server trouble. A 4xx
        // with a refusal code IS a refusal (handled below via payload).
        if (!payload || !payload.code) throw new Error(`License server answered ${res.status}`);
      }
    } catch {
      // Network down / server down: no state change except the
      // grace clock, which evaluate() derives from lastVerifiedAt.
      return emitIfChanged();
    }
    if (payload && payload.allowed) {
      lastRefusal = null;
      state = {
        ...state,
        lastVerifiedAt: now,
        lastAllowedAt: now,
        graceHours: typeof payload.graceHours === 'number' && payload.graceHours > 0 ? payload.graceHours : state.graceHours,
        planId: payload.license?.planId ?? state.planId,
      };
      lastDailyLimit = { dailyLimit: payload.dailyLimit ?? null, remaining: payload.remaining ?? null };
      writeStoredState(storage, state);
      return emitIfChanged();
    }
    if (payload && !payload.allowed && payload.code) {
      // A real refusal from the server: immediate, no grace.
      const code = payload.code as LicenseRefusalCode;
      const message = payload.error?.message
        ?? (code === 'subscription_inactive' ? SUBSCRIPTION_INACTIVE_MESSAGE
          : code === 'daily_limit_reached' ? LICENSE_LIMIT_MESSAGE
            : `License refuse ho gayi (${code}). License refused (${code}).`);
      lastRefusal = { code, message };
      lastDailyLimit = { dailyLimit: payload.dailyLimit ?? null, remaining: payload.remaining ?? null };
      return emitIfChanged();
    }
    return emitIfChanged();
  }

  return {
    /** Current evaluated status (pure — no network). */
    getStatus(): LicenseStatus {
      return evaluate();
    },
    /** One check against the license server (start + periodic). */
    checkNow,
    /** Start the periodic check (hourly). Safe to call twice. */
    startPeriodicCheck(): void {
      if (timer !== null) return;
      timer = setIntervalFn(() => { void checkNow(); }, LICENSE_CHECK_INTERVAL_MS);
    },
    stopPeriodicCheck(): void {
      if (timer !== null) {
        clearIntervalFn(timer);
        timer = null;
      }
    },
    /** Store (or replace) the license key on this device — first-run setup. */
    setLicenseKey(licenseKey: string): LicenseStatus {
      const key = licenseKey.trim();
      state = {
        ...state, licenseKey: key || null,
        lastVerifiedAt: null, lastAllowedAt: null, planId: null,
      };
      lastRefusal = null;
      writeStoredState(storage, state);
      return emitIfChanged();
    },
    /** The stored key (for the setup screen to show a hint, never the full key in logs). */
    getLicenseKeyHint(): string | null {
      if (!state.licenseKey) return null;
      return `…${state.licenseKey.slice(-4)}`;
    },
    /** The stable device fingerprint (computed + cached on first use). */
    async getDeviceFingerprint(): Promise<string> {
      if (state.deviceFingerprint) return state.deviceFingerprint;
      const fp = await computeDeviceFingerprint(storage);
      state = { ...state, deviceFingerprint: fp };
      writeStoredState(storage, state);
      return fp;
    },
    /** Count one served message against the license's daily limit. Best-effort. */
    async recordUsage(): Promise<void> {
      // §AL: exempt owner/admin turns are never counted against a license.
      if (adminExempt) return;
      if (!state.licenseKey || !state.deviceFingerprint) return;
      try {
        const res = await fetchFn(`${baseUrl}/license/usage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ licenseKey: state.licenseKey, deviceFingerprint: state.deviceFingerprint }),
        });
        try {
          const payload = (await res.json()) as { remaining?: number; dailyLimit?: number };
          if (res.ok && typeof payload.remaining === 'number') {
            lastDailyLimit = { dailyLimit: payload.dailyLimit ?? lastDailyLimit.dailyLimit, remaining: payload.remaining };
          }
        } catch { /* usage counting must never break chat */ }
      } catch { /* unreachable — the next verify reconciles the count */ }
    },
    onStatusChange(fn: (status: LicenseStatus) => void): () => void {
      listeners = [...listeners, fn];
      return () => { listeners = listeners.filter((l) => l !== fn); };
    },
    /**
     * §AL — OWNER / ADMIN EXEMPTION.
     * Set from the SERVER-verified user session only
     * (App: setAdminExempt(user?.role === 'admin') on every session
     * change, setAdminExempt(false) on sign-out). Never from the
     * local role switch — that switch is a device-local test control
     * and must never bypass licensing. When true, evaluate() reports
     * allowed with code 'admin_exempt' even with no license key, and
     * checkNow()/recordUsage() become no-ops. Defaults to false.
     */
    setAdminExempt(exempt: boolean): LicenseStatus {
      adminExempt = exempt === true;
      return emitIfChanged();
    },
    /** Whether this device is currently exempt as the owner/admin session. */
    isAdminExempt(): boolean {
      return adminExempt;
    },
    /**
     * §AL — verify the exemption against the live session instead of
     * trusting a caller: GET {base}/me with the session cookie and
     * exempt only when the server says role === 'admin'. On any
     * failure (no session, server down, bad body) the current flag
     * is left unchanged — fail closed to the previous value, never
     * to exempt. Returns the flag after the check.
     */
    async refreshAdminExemption(): Promise<boolean> {
      try {
        // Load through the shared UserApi.getMe(): GET /me re-issues the
        // CSRF token (rotation), and a raw fetch here would rotate it
        // without storing it — breaking the next mutation (logout /
        // settings) with 403 csrf_failed. getMe() stores the fresh
        // token and shares one in-flight request with concurrent callers.
        const me = await new UserApi({ baseUrl, fetchFn }).getMe();
        const role = me?.user?.role;
        adminExempt = role === 'admin';
        emitIfChanged();
        return adminExempt;
      } catch {
        return adminExempt;
      }
    },
    /** Test seam: the raw stored state. */
    _getStoredState(): LicenseStoredState {
      return { ...state };
    },
  };
}

export type LicenseClient = ReturnType<typeof createLicenseClient>;

// @ts-nocheck
/**
 * TXS transport (Stream 8 — TXS/TEMPO CONNECTION, completion item 13).
 *
 * The missing piece the audit named: TXS actions are Hatch-space actions
 * over TXS's own `./actions` RPC — there is NO public REST API the voice
 * agent can call directly. This module is the voice-agent side of the
 * bridge:
 *
 *   voice action ──► TxsTransport.call(action, args, { accessToken })
 *       │  HttpTxsTransport: POST { action, args, accessToken } to the
 *       │  voice agent's OWN loopback chat server (same origin,
 *       │  /api/v1/txs/call), which proxies to the TXS actions endpoint
 *       │  configured by env TXS_ACTIONS_URL (server/lib/txs-proxy.js).
 *       └─► TXS answers; the proxy returns its JSON verbatim as `result`.
 *
 * Honest states — a call NEVER reports success it did not get:
 * - `not_configured` — no TXS endpoint is configured on the server
 *   (TXS_ACTIONS_URL unset). Nothing was attempted.
 * - `needs_sign_in` — no TXS access token was supplied for this call.
 * - `unauthorized` — TXS (or the proxy's Admin gate) rejected the call:
 *   expired/revoked token, or no voice-agent Admin session. The token
 *   is NOT retried, and the message says which sign-in is missing.
 * - `unavailable` — the server or TXS could not be reached.
 * - `timeout` — the call exceeded its deadline (default 15 s; TXS
 *   itself fetches Open-Meteo/OGRA upstream for the read actions).
 * - `txs_error` — TXS answered with an error (e.g. MIGRATION_NOT_APPLIED
 *   for createCalendarEvent until migration 0011 exists).
 *
 * The access token is accepted per call, never stored here, never
 * logged, and never sent anywhere except the same-origin proxy. The
 * default transport is `NullTxsTransport` (every call refuses with
 * `not_configured`): App.tsx wires the HTTP transport at startup, and
 * tests inject mocks via `setTxsTransport`. No network call is ever
 * made by importing this module.
 */
import { getAdminCsrfToken } from '../ai/admin-api';
import { defaultFetch, getApiBaseUrl } from '../config';

/** Where the transport can honestly say it is. */
export type TxsTransportState =
  | 'not_configured'
  | 'needs_sign_in'
  | 'connected'
  | 'unauthorized'
  | 'unavailable';

export type TxsCallErrorCode =
  | 'not_configured'
  | 'needs_sign_in'
  | 'unauthorized'
  | 'unavailable'
  | 'timeout'
  | 'txs_error'
  | 'invalid_response';

export class TxsCallError extends Error {
  readonly code: TxsCallErrorCode;
  readonly retryable: boolean;
  readonly status: number | null;
  constructor(
    code: TxsCallErrorCode,
    message: string,
    opts: { retryable?: boolean; status?: number | null } = {},
  ) {
    super(message);
    this.name = 'TxsCallError';
    this.code = code;
    this.retryable = opts.retryable ?? false;
    this.status = opts.status ?? null;
  }
}

export interface TxsCallOptions {
  /** The signed-in user's own TXS Supabase access token (JWT). Required. */
  accessToken?: string | null;
  /** Per-call deadline in ms. Defaults to the transport's timeoutMs. */
  timeoutMs?: number;
}

export interface TxsTransport {
  readonly kind: string;
  /**
   * Call one TXS action by name with its args. Resolves with the TXS
   * action's JSON response on HTTP success; rejects with TxsCallError
   * otherwise. Never resolves with invented data.
   */
  call(action: string, args: Record<string, unknown>, opts?: TxsCallOptions): Promise<unknown>;
  /** The transport's current honest state (for UI + diagnostics). */
  describe(): { state: TxsTransportState; detail: string };
}

/**
 * Proxy path RELATIVE TO THE API BASE (getApiBaseUrl()). The server
 * route is POST /api/v1/txs/call; the transport reaches it as
 * `${getApiBaseUrl()}${TXS_PROXY_PATH}`. It was '/api/v1/txs/call'
 * until finalization (21 Nov 2026) — that DOUBLED the path
 * ('/api/v1/api/v1/txs/call' → server 404), the same family as the
 * CryptoPricesPanel doubling. Same fix applies to TXS_STATUS_PATH.
 */
export const TXS_PROXY_PATH = '/txs/call';
export const TXS_DEFAULT_TIMEOUT_MS = 15_000;

/** The default: no endpoint, no calls. Every call refuses honestly. */
export class NullTxsTransport implements TxsTransport {
  readonly kind = 'null';
  async call(
    _action: string,
    _args: Record<string, unknown>,
    _opts?: TxsCallOptions,
  ): Promise<unknown> {
    throw new TxsCallError(
      'not_configured',
      'TXS / Tempo is not connected: no TXS endpoint is configured on the voice-agent server (TXS_ACTIONS_URL is unset). Nothing was sent to TXS.',
    );
  }
  describe(): { state: TxsTransportState; detail: string } {
    return {
      state: 'not_configured',
      detail: 'No TXS endpoint is configured on the voice-agent server (TXS_ACTIONS_URL is unset).',
    };
  }
}

export interface HttpTxsTransportOptions {
  /** Full proxy URL (API base + TXS_PROXY_PATH). Defaults to `${getApiBaseUrl()}${TXS_PROXY_PATH}`. */
  baseUrl?: string;
  /** Per-call deadline in ms. Defaults to TXS_DEFAULT_TIMEOUT_MS. */
  timeoutMs?: number;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
}

function errorMessageOf(value: unknown): string {
  if (typeof value === 'object' && value !== null) {
    const err = (value as { error?: { message?: unknown; code?: unknown } }).error;
    if (err && typeof err.message === 'string' && err.message.length > 0) return err.message;
    const msg = (value as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.length > 0) return msg;
  }
  return '';
}

/**
 * Real transport: POSTs { action, args, accessToken } to the voice
 * agent's own loopback server, which proxies to TXS. Same-origin, so
 * the Admin session cookie travels with the call and the in-memory
 * CSRF token is attached for the mutation — exactly the pattern the
 * admin API uses (src/modules/ai/admin-api.ts).
 */
export class HttpTxsTransport implements TxsTransport {
  readonly kind = 'http';
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(options: HttpTxsTransportOptions = {}) {
    this.baseUrl = (options.baseUrl ?? `${getApiBaseUrl()}${TXS_PROXY_PATH}`).replace(/\/$/, '');
    this.timeoutMs = options.timeoutMs ?? TXS_DEFAULT_TIMEOUT_MS;
    // defaultFetch() binds the global to globalThis: calling the bare
    // native fetch as this.fetchFn(...) throws "Illegal invocation"
    // in browsers (see config.ts).
    this.fetchFn = options.fetchFn ?? defaultFetch();
  }

  describe(): { state: TxsTransportState; detail: string } {
    return {
      state: 'connected',
      detail:
        'TXS calls go through the voice-agent server proxy (same origin, /api/v1/txs/call) to the configured TXS actions endpoint. A call still needs the user\u2019s own TXS access token.',
    };
  }

  async call(action: string, args: Record<string, unknown>, opts: TxsCallOptions = {}): Promise<unknown> {
    const accessToken = opts.accessToken ?? null;
    if (!accessToken) {
      throw new TxsCallError(
        'needs_sign_in',
        'No TXS access token was supplied. Sign in to TXS / Tempo with your own account and paste your access token in Settings → Commands & Integrations → TXS / Tempo connection.',
      );
    }
    const timeoutMs = opts.timeoutMs ?? this.timeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const csrf = getAdminCsrfToken();
      if (csrf) headers['X-CSRF-Token'] = csrf;
      res = await this.fetchFn(`${this.baseUrl}`, {
        method: 'POST',
        credentials: 'include',
        headers,
        signal: controller.signal,
        body: JSON.stringify({ action, args, accessToken }),
      });
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') {
        throw new TxsCallError(
          'timeout',
          `The TXS call (${action}) timed out after ${timeoutMs} ms — TXS did not answer in time. Nothing was saved or read.`,
          { retryable: true },
        );
      }
      throw new TxsCallError(
        'unavailable',
        'The voice-agent server could not be reached — please try again later. Nothing was sent to TXS.',
        { retryable: true },
      );
    } finally {
      clearTimeout(timer);
    }
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* Non-JSON body: handled below as invalid_response. */
    }
    if (res.status === 401 || res.status === 403) {
      const detail = errorMessageOf(body);
      throw new TxsCallError(
        'unauthorized',
        detail ||
          'TXS sign-in was rejected. If the message names the voice-agent Admin session, sign in to the Admin panel first; if it names TXS, your TXS access token has expired or was revoked — sign in to TXS again and paste the new token.',
        { status: res.status },
      );
    }
    if (res.status === 503) {
      throw new TxsCallError(
        'not_configured',
        errorMessageOf(body) ||
          'TXS is not configured on the voice-agent server (TXS_ACTIONS_URL is unset). Nothing was sent to TXS.',
        { status: res.status },
      );
    }
    if (!res.ok) {
      throw new TxsCallError(
        'txs_error',
        errorMessageOf(body) || `The TXS proxy answered ${res.status}. Nothing was treated as saved or read.`,
        { status: res.status, retryable: res.status >= 500 },
      );
    }
    if (typeof body !== 'object' || body === null || (body as { ok?: unknown }).ok !== true) {
      throw new TxsCallError(
        'invalid_response',
        'The TXS proxy answered, but the reply was not in the expected shape — nothing was treated as saved or read.',
        { status: res.status },
      );
    }
    return (body as { result?: unknown }).result ?? null;
  }
}

/* ------------------------------------------------------------------ */
/* Module-level current transport. Default Null (no calls) until App   */
/* wires the HTTP transport at startup or a test injects a mock.       */
/* ------------------------------------------------------------------ */

let currentTransport: TxsTransport = new NullTxsTransport();

export function getTxsTransport(): TxsTransport {
  return currentTransport;
}

export function setTxsTransport(transport: TxsTransport): void {
  if (!transport || typeof transport.call !== 'function') {
    throw new Error('setTxsTransport requires a TxsTransport with a call() method.');
  }
  currentTransport = transport;
}

/** Tests only: back to the refusing Null transport. */
export function resetTxsTransport(): void {
  currentTransport = new NullTxsTransport();
}

/* ------------------------------------------------------------------ */
/* Server endpoint status — what the BROWSER knows about the server's   */
/* TXS_ACTIONS_URL configuration. The browser cannot know it without    */
/* asking: `probeTxsServerStatus` GETs /api/v1/txs/status (Admin-gated; */
/* 401 when no Admin session → unknown). Until a probe succeeds the     */
/* value is null (unconfirmed), and availability verdicts treat         */
/* unconfirmed as not-connected rather than claiming "available".       */
/* ------------------------------------------------------------------ */

export const TXS_STATUS_PATH = '/txs/status';

let serverConfigured: boolean | null = null;

export function getTxsServerConfigured(): boolean | null {
  return serverConfigured;
}

export function setTxsServerConfigured(value: boolean | null): void {
  serverConfigured = value;
}

/**
 * Ask the local server whether a TXS endpoint is configured. Returns
 * the boolean on HTTP 200, null otherwise (server down, or no Admin
 * session). Never throws. A failed probe leaves the previous value
 * untouched — stale-but-labelled beats a flipped verdict.
 */
export async function probeTxsServerStatus(fetchFn: typeof fetch = fetch): Promise<boolean | null> {
  try {
    const res = await fetchFn(`${getApiBaseUrl()}${TXS_STATUS_PATH}`, { method: 'GET', credentials: 'include' });
    if (!res.ok) return null;
    const body = (await res.json()) as { configured?: unknown };
    if (typeof body.configured !== 'boolean') return null;
    serverConfigured = body.configured;
    return serverConfigured;
  } catch {
    return null;
  }
}

// @ts-nocheck
/**
 * Admin CSRF helper (D4, Final Website Completion round, 26 Nov 2026).
 *
 * The admin CSRF problem (Stage 1C F1/F2): unified POST /auth/login
 * returns only the USER session's CSRF token, but the central admin
 * gate verifies mutations against the ADMIN session's token — so an
 * admin mutation sent with the login token 403s with `csrf_failed`,
 * while the identical call with a fresh admin token from
 * GET /api/v1/admin/session answers 201. On top of that,
 * GET /admin/session ROTATES the token on every call (server-side;
 * D1 is fixing the rotation), so a token fetched at panel mount is
 * often already stale by the time the admin clicks.
 *
 * Lovable note: this copy uses credentials 'include' (this tree
 * talks to the backend cross-origin in preview); the Main tree
 * copy uses 'same-origin'. Keep the two in sync otherwise.
 *
 * Rule implemented here (and used by every raw-fetch admin mutation
 * in the panel): use the ADMIN token — taken from the login response
 * when present (see `rememberAdminCsrfToken`, fed by the login path),
 * else fetched fresh via GET /admin/session immediately before the
 * mutation — and on a 403 with `csrf_failed`, refresh once from
 * GET /admin/session and retry once. A second failure is returned
 * as-is, never retried again. This mirrors the refresh+retry pattern
 * already in src/modules/admin/control-center-api.ts and
 * src/modules/ai/admin-api.ts (ChatAdminApi).
 *
 * Nothing here changes server CSRF rules (D1 owns the server).
 */
import { getApiBaseUrl } from '../config';

/** In-memory only, never persisted: the admin token from the login response. */
let rememberedAdminCsrfToken: string | null = null;

/**
 * Remember the `adminCsrfToken` from the POST /auth/login response
 * (D1 adds it to the response). Called by the login path; the Admin
 * Panel consumes it once via `takeRememberedAdminCsrfToken()`.
 * When the login response carries no admin token this is never
 * called and the panel falls back to GET /admin/session.
 */
export function rememberAdminCsrfToken(token: string | null | undefined): void {
  rememberedAdminCsrfToken = typeof token === 'string' && token.length > 0 ? token : null;
}

/** Take the remembered login-response admin token (single use). */
export function takeRememberedAdminCsrfToken(): string | null {
  const token = rememberedAdminCsrfToken;
  rememberedAdminCsrfToken = null;
  return token;
}

/** Fetch a fresh ADMIN CSRF token via GET /api/v1/admin/session. Null when locked/down. */
export async function fetchFreshAdminCsrfToken(
  doFetch: typeof fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<string | null> {
  try {
    const res = await doFetch(`${baseUrl.replace(/\/$/, '')}/admin/session`, { credentials: 'include' });
    if (!res.ok) return null;
    const body = (await res.json()) as { csrfToken?: string };
    return typeof body?.csrfToken === 'string' && body.csrfToken.length > 0 ? body.csrfToken : null;
  } catch {
    return null;
  }
}

export interface AdminFetchResult {
  /** The response of the (possibly retried) request. Its body is unconsumed. */
  res: Response;
  /** The token the successful (or last) attempt used. */
  csrfToken: string;
}

/**
 * Perform one admin request with the ADMIN CSRF token, refreshing
 * once and retrying once on a 403 `csrf_failed`.
 *
 * The caller builds `init` exactly as before (including the
 * `X-CSRF-Token` header from its current token); on retry the helper
 * re-issues the same request with the fresh token substituted into
 * that header. The response body is never consumed here (the error
 * code is read from a `clone()`), so the caller reads it as usual.
 * Only `csrf_failed` is retried; any other 403/401 is returned as-is.
 */
export async function adminFetchWithCsrfRetry(
  doFetch: typeof fetch,
  baseUrl: string,
  url: string,
  init: RequestInit | undefined,
  csrfToken: string,
): Promise<AdminFetchResult> {
  const attempt = (token: string): Promise<Response> => {
    const headers: Record<string, string> = { ...(init?.headers as Record<string, string> | undefined) };
    if (token) headers['X-CSRF-Token'] = token;
    else delete headers['X-CSRF-Token'];
    return doFetch(url, { ...init, headers, credentials: 'include' });
  };
  let res = await attempt(csrfToken);
  if (res.status === 403) {
    let code: string | undefined;
    try {
      const body = (await res.clone().json()) as { error?: { code?: string } };
      code = body?.error?.code;
    } catch {
      code = undefined;
    }
    if (code === 'csrf_failed') {
      const fresh = await fetchFreshAdminCsrfToken(doFetch, baseUrl);
      if (fresh && fresh !== csrfToken) {
        res = await attempt(fresh);
        return { res, csrfToken: fresh };
      }
    }
  }
  return { res, csrfToken };
}

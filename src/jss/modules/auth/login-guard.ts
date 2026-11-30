// @ts-nocheck
// Login-attempt guard client (24 Nov 2026) — the browser half of the
// server-side lockout. The counter itself lives in the `login_attempts`
// table (migration 0010) behind the `auth-guard` Edge Function; this
// module only asks it "may this sign-in proceed?" and reports the
// outcome afterwards. Keying is (account, IP), hashed server-side, so
// a refresh / browser change / cleared storage cannot reset the count.
//
// FAIL-OPEN BY DESIGN: when Supabase is not configured, or the guard
// is unreachable / errors, sign-in proceeds and Supabase's own
// platform rate limit (30 sign-ins per 5 min per IP) is the backstop.
// Failing closed here would lock every user out whenever the function
// is undeployed — the guard must never be a single point of failure
// for login. Never throws; never logs an email or password.
//
// REMAINING COUNT (Ali, 24 Nov 2026 ~16:21 PKT): the guard returns
// attemptsRemaining (5 − failures) ONLY when the account exists; for
// an unknown email it returns null, so the client can show "N attempts
// remaining" to a real account holder without ever revealing whether
// an email exists. When the guard is unreachable the count is null
// too — the client shows the generic message and never fabricates a
// number. reportSignInError returns the post-failure guard state so
// the login page can render the fresh count after a failed sign-in.
import { getSupabaseFunctionsBase } from '../config';
import {
  LOGIN_MAX_FAILURES,
  formatLockoutMessage,
  isInvalidCredentialsError,
  normalizeLoginEmail,
} from './login-policy';

export interface LoginGuardCheck {
  /** True when the sign-in may proceed. */
  allowed: boolean;
  /** Professional message to show when blocked, or null. */
  message: string | null;
  /** Epoch ms until the lock lifts, or null when not locked. */
  lockedUntilMs: number | null;
  /**
   * Sign-in attempts left before the 15-minute lock — ONLY when the
   * account exists (the server returns null for unknown emails, and
   * null when the guard could not be reached). Never guessed here.
   */
  attemptsRemaining: number | null;
}

interface GuardResponse {
  allowed?: boolean;
  failures?: number;
  /** Attempts left — number when the account exists, null for unknown emails. */
  attemptsRemaining?: number | null;
  lockedUntil?: string | null;
  retryAfterMs?: number;
  message?: string | null;
}

/**
 * One guard response → one LoginGuardCheck. A count is used ONLY when
 * the server sent it (attemptsRemaining, or failures to derive it
 * from); anything else yields null — never a fabricated number.
 */
function toGuardCheck(body: GuardResponse): LoginGuardCheck {
  // When the server sends attemptsRemaining explicitly — including
  // null for an unknown email — that value WINS: deriving a count
  // from `failures` in that case would disclose that the account
  // exists. Only when the field is absent entirely (an older server)
  // is it derived from failures; with neither, it stays null.
  const attemptsRemaining =
    'attemptsRemaining' in body
      ? (typeof body.attemptsRemaining === 'number' ? body.attemptsRemaining : null)
      : typeof body.failures === 'number'
        ? Math.max(0, LOGIN_MAX_FAILURES - body.failures)
        : null;
  if (body.allowed === false) {
    const lockedUntilMs =
      typeof body.lockedUntil === 'string' ? Date.parse(body.lockedUntil) : NaN;
    return {
      allowed: false,
      message:
        typeof body.message === 'string' && body.message.length > 0
          ? body.message
          : formatLockoutMessage(
              typeof body.retryAfterMs === 'number' ? body.retryAfterMs : 0,
            ),
      lockedUntilMs: Number.isNaN(lockedUntilMs) ? null : lockedUntilMs,
      attemptsRemaining,
    };
  }
  return { allowed: true, message: null, lockedUntilMs: null, attemptsRemaining };
}

async function callGuard(
  action: 'check' | 'record',
  email: string,
  success: boolean | undefined,
  fetchFn: typeof fetch,
): Promise<GuardResponse | null> {
  const base = getSupabaseFunctionsBase();
  if (base === null) return null;
  try {
    const res = await fetchFn(`${base}/auth-guard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, email: normalizeLoginEmail(email), ...(success !== undefined ? { success } : {}) }),
    });
    if (!res.ok) return null;
    return (await res.json()) as GuardResponse;
  } catch {
    return null;
  }
}

/**
 * Ask the server whether this sign-in may proceed. Returns
 * allowed:true (with message null) whenever the guard cannot be
 * reached — see the fail-open note above.
 */
export async function checkLoginAllowed(
  email: string,
  fetchFn: typeof fetch = fetch,
): Promise<LoginGuardCheck> {
  const body = await callGuard('check', email, undefined, fetchFn);
  if (body === null) {
    return { allowed: true, message: null, lockedUntilMs: null, attemptsRemaining: null };
  }
  return toGuardCheck(body);
}

/**
 * Report a Supabase sign-in outcome to the server. Call with
 * success=true after a successful sign-in (resets the counter), or
 * success=false after an invalid-credentials failure. Best-effort and
 * fire-and-forget: the caller must not await this on the login path.
 * Other failures (unconfirmed email, network, rate limit) must NOT be
 * reported — use `reportSignInError` for those, which reports only
 * invalid-credentials failures.
 */
export async function recordLoginAttempt(
  email: string,
  success: boolean,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  await callGuard('record', email, success, fetchFn);
}

/**
 * Report a failed sign-in from its error message: counts toward the
 * lockout ONLY for invalid-credentials failures. Unknown emails get
 * the same Supabase message as wrong passwords, so this never leaks
 * whether the account exists.
 *
 * Returns the guard's post-failure state (with the fresh
 * attemptsRemaining, or null when the account is unknown / the guard
 * could not be reached) so the caller can render the remaining count;
 * returns null when the error is not an invalid-credentials failure.
 * Callers must handle null as "show the generic message, no count".
 */
export async function reportSignInError(
  email: string,
  errorMessage: string,
  fetchFn: typeof fetch = fetch,
): Promise<LoginGuardCheck | null> {
  if (!isInvalidCredentialsError(errorMessage)) return null;
  const body = await callGuard('record', email, false, fetchFn);
  if (body === null) return null;
  return toGuardCheck(body);
}

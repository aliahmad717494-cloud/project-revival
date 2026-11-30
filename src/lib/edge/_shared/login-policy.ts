// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// JSS login + password policy — SINGLE SOURCE OF TRUTH (24 Nov 2026).
//
// Shared by BOTH runtimes, so the rule can never drift between them:
//   - browser: src/modules/auth/login-policy.ts re-exports this file
//     (SignupPage, LoginPage, supabase-auth.ts, login-guard.ts).
//   - Deno: supabase/functions/_shared/types.ts (validateAdminPassword)
//     and supabase/functions/auth-guard/index.ts import it directly.
//
// This file MUST stay dependency-free (no imports, no Deno/Node/browser
// APIs) so both runtimes can load it verbatim. Keep it in sync by
// editing HERE only — never copy the numbers into another file.
//
// PASSWORD RULE (Ali, 24 Nov 2026 ~16:21 PKT — binding): new passwords
// are MIN 8 / MAX 15 characters. This SUPERSEDES the 8–20 rule from
// the same day (~03:00 PKT) and the earlier N13 9–15 rule (22 Nov 2026)
// for website auth flows. Existing stored passwords
// keep working for login even if outside 8–15: LOGIN NEVER validates
// password length — only signup / password-change / bootstrap do.
//
// SUPABASE'S OWN ENFORCEMENT (verified 24 Nov 2026 against Supabase
// Auth / GoTrue docs): GoTrue's default minimum password length is 6
// (GOTRUE_PASSWORD_MIN_LENGTH, default 6; configurable in Dashboard →
// Authentication → Sign In / Providers → Email → "Minimum password
// length", or [auth] minimum_password_length in config.toml). Our 8 is
// STRICTER than Supabase's default 6, so nothing is weakened: a
// 6- or 7-character password is refused by the app before Supabase is
// ever asked. The 15-character MAX is app-only — GoTrue sets no maximum
// (bcrypt truncates past 72 bytes, far above 15) — so the max is
// enforced by the app + admin-bootstrap, not by Supabase. Ali must set
// the dashboard minimum to 8 as well (see supabase/config.toml);
// until then the app-side check is the gate for the app's own flows,
// and a direct Auth-API caller could still create a 6–7 char password
// — document, don't pretend otherwise.
//
// LOGIN-ATTEMPT PROTECTION (Ali, 24 Nov 2026 ~03:00 PKT — binding):
// max 5 consecutive failed sign-in attempts per (account, IP) pair,
// then a 15-minute temporary lock. The counter lives server-side in
// the `login_attempts` table (migration 0010) behind the `auth-guard`
// Edge Function — keyed by a SHA-256 hash of (normalized email + client
// IP) computed IN the function, so the raw email never lands in the
// table and a refresh / browser change / cleared storage cannot reset
// the count. Keying by (account, IP) — not account alone — means an
// attacker can only lock their OWN IP's access to an account, never
// the real user's: locking an account from another IP is not possible
// through this guard. The guard's record endpoint trusts the app's
// report of a failed Supabase sign-in; it is NOT a block on the direct
// GoTrue endpoint — Supabase's own platform rate limit is the backstop
// there (docs: sign-ups/sign-ins 30 per 5 min per IP, burst 30;
// /auth/v1/token 150 per 5 min per IP). No permanent lockout: the
// counter resets on successful auth or when the 15-minute lock expires.
// Unknown emails are COUNTED exactly like known ones (Supabase answers
// "Invalid login credentials" for both), so counting never reveals
// whether an account exists — but the REMAINING count is disclosed
// only when the account exists: the guard returns attemptsRemaining
// null for unknown emails (Ali, 24 Nov 2026 ~16:21 PKT), so the
// response never reveals existence either way.

/** New passwords: minimum length (Ali, 24 Nov 2026; supersedes N13 9). */
export const PASSWORD_MIN_LENGTH = 8;
/** New passwords: maximum length (Ali, 24 Nov 2026 ~16:21 PKT; supersedes the 8–20 rule from the same day and N13 15). */
export const PASSWORD_MAX_LENGTH = 15;

/** Short professional message shown wherever a new password is refused. */
export const PASSWORD_POLICY_MESSAGE = `Password must be ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} characters.`;

/**
 * Validate a NEW password (signup / change / bootstrap). Returns the
 * refusal message, or null when the password is acceptable. Login
 * must NEVER call this — existing passwords keep working.
 */
export function validatePassword(password: unknown): string | null {
  if (
    typeof password !== 'string' ||
    password.length < PASSWORD_MIN_LENGTH ||
    password.length > PASSWORD_MAX_LENGTH
  ) {
    return PASSWORD_POLICY_MESSAGE;
  }
  return null;
}

/** Max consecutive failed sign-in attempts before a temporary lock. */
export const LOGIN_MAX_FAILURES = 5;
/** Temporary lockout after the 5th consecutive failure (15 minutes). */
export const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

/** Server-side lockout state for one (account, IP) key. */
export interface LoginAttemptState {
  /** Consecutive failures since the last success / lock expiry. */
  failures: number;
  /** Epoch ms until which sign-in is blocked, or null when not locked. */
  lockedUntilMs: number | null;
}

export const EMPTY_LOGIN_ATTEMPT_STATE: LoginAttemptState = { failures: 0, lockedUntilMs: null };

/**
 * Evaluate the stored state at `now` (epoch ms). A lock that has
 * expired no longer blocks, and its failure count is spent — the next
 * failure starts a fresh run of 5.
 */
export function evaluateLoginLock(
  state: LoginAttemptState,
  now: number = Date.now(),
): { allowed: boolean; lockedUntilMs: number | null; retryAfterMs: number; failures: number } {
  if (state.lockedUntilMs !== null && state.lockedUntilMs > now) {
    return {
      allowed: false,
      lockedUntilMs: state.lockedUntilMs,
      retryAfterMs: state.lockedUntilMs - now,
      failures: state.failures,
    };
  }
  const expired = state.lockedUntilMs !== null && state.lockedUntilMs <= now;
  return {
    allowed: true,
    lockedUntilMs: null,
    retryAfterMs: 0,
    failures: expired ? 0 : state.failures,
  };
}

/**
 * Next stored state after one more failed sign-in. The 5th consecutive
 * failure starts the 15-minute lock.
 */
export function nextStateAfterLoginFailure(
  state: LoginAttemptState,
  now: number = Date.now(),
): LoginAttemptState {
  const current = evaluateLoginLock(state, now);
  const failures = current.failures + 1;
  if (failures >= LOGIN_MAX_FAILURES) {
    return { failures, lockedUntilMs: now + LOGIN_LOCKOUT_MS };
  }
  return { failures, lockedUntilMs: null };
}

/** Ali's exact lockout message (24 Nov 2026 ~16:21 PKT, binding): a fixed
 * string with no retry time — the user is never told when the lock lifts. */
export const LOGIN_LOCKOUT_MESSAGE = 'Too many failed sign-in attempts. Please try again later.';

/** Sign-in attempts left before the 15-minute lock, for a stored state. */
export function remainingLoginAttempts(
  state: LoginAttemptState,
  now: number = Date.now(),
): number {
  return Math.max(0, LOGIN_MAX_FAILURES - evaluateLoginLock(state, now).failures);
}

/** Next stored state after a successful sign-in: the counter resets. */
export function nextStateAfterLoginSuccess(): LoginAttemptState {
  return { failures: 0, lockedUntilMs: null };
}

/**
 * Lockout message (Ali, 24 Nov 2026 ~16:21 PKT, binding): ALWAYS the
 * fixed string LOGIN_LOCKOUT_MESSAGE — no retry time is disclosed.
 * The retryAfterMs argument is kept so existing callers need no change;
 * it is deliberately ignored.
 */
export function formatLockoutMessage(_retryAfterMs?: number): string {
  void _retryAfterMs;
  return LOGIN_LOCKOUT_MESSAGE;
}

/** Normalize an email the same way everywhere (trim + lowercase). */
export function normalizeLoginEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * True when a Supabase sign-in error is an invalid-credentials failure
 * (wrong password OR unknown email — Supabase answers identically for
 * both, so counting it never leaks account existence). Only these
 * failures count toward the lockout; "email not confirmed", network
 * and rate-limit errors must NOT count.
 */
export function isInvalidCredentialsError(message: string): boolean {
  return /invalid login credentials/i.test(message);
}

/** True when an error is Supabase's platform rate limit (429). */
export function isRateLimitError(message: string): boolean {
  return /rate limit/i.test(message);
}

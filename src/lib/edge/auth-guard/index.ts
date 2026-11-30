// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 extension — auth-guard Edge Function (24 Nov 2026).
// POST, NO JWT (it must work BEFORE sign-in — that is the point).
// Server-side login-attempt protection for the app's sign-in flow:
//
//   { "action": "check",  "email": "user@example.com" }
//     → { ok, allowed, failures, attemptsRemaining, lockedUntil, retryAfterMs, message }
//   { "action": "record", "email": "user@example.com", "success": false }
//     → { ok, allowed, failures, attemptsRemaining, lockedUntil, retryAfterMs }
//
// RULE (Ali, 24 Nov 2026 ~03:00 PKT, binding): max 5 consecutive
// failed sign-ins per (account, IP) pair, then a 15-minute temporary
// lock. No permanent lockout; the counter resets on success or when
// the lock expires. Counts live in `login_attempts` (migration 0010),
// via atomic RPCs — never in browser storage, so a refresh, browser
// change or cleared storage cannot reset them.
//
// KEYING: the key is SHA-256(normalized email + "|" + client IP),
// computed HERE — the raw email never lands in the table. Keying by
// (account, IP) means an attacker can only lock their OWN IP's access
// to an account, never the real user's from another IP. Unknown emails
// are counted exactly like known ones (Supabase answers "Invalid login
// credentials" for both), so counting never reveals whether an
// account exists.
//
// REMAINING COUNT (Ali, 24 Nov 2026 ~16:21 PKT, binding): the
// response carries attemptsRemaining (5 − failures) ONLY when the
// account exists — checked server-side via profiles (service role).
// For an unknown email attemptsRemaining is null, so the response
// never reveals whether the account exists. The lockout message is
// Ali's exact fixed string: "Too many failed sign-in attempts.
// Please try again later." — no retry time is disclosed.
// If the existence lookup itself fails, the count is null (fail
// closed on disclosure, fail open on sign-in: `allowed` is unaffected).
//
// HONEST LIMITS (do not oversell this guard):
//   * It guards the APP's sign-in flow (LoginPage calls check before
//     signInWithPassword and records the outcome after). It does NOT
//     block the direct GoTrue endpoint — a script calling
//     /auth/v1/token directly bypasses it. Supabase's own platform
//     rate limit is the backstop there (sign-ups/sign-ins 30 per 5 min
//     per IP; /auth/v1/token 150 per 5 min per IP).
//   * The client IP comes from x-forwarded-for / cf-connecting-ip /
//     x-real-ip. If the platform ever stops forwarding it, the key
//     degrades to per-account ('unknown' IP) — the lock still works,
//     but a lock from one IP would then affect all IPs for that
//     account for 15 minutes. The response never includes the IP.
//   * The client must call this function; a caller that skips it
//     gets Supabase's own rate limit only. The guard is
//     defense-in-depth on top of GoTrue, not a replacement.
import { err, errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { serve, type Clients } from "../_shared/entry.ts";
import {
  evaluateLoginLock,
  formatLockoutMessage,
  normalizeLoginEmail,
  remainingLoginAttempts,
} from "../_shared/login-policy.ts";

function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || "unknown";
  return (
    req.headers.get("cf-connecting-ip")?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

async function sha256Hex(input: string): Promise<string> {
  const data = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(data)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function handleAuthGuard(req: Request, clients: Clients): Promise<Response> {
  try {
    if (req.method !== "POST") return methodNotAllowed("POST");
    const body = await readJson(req);
    const action = body.action;
    if (action !== "check" && action !== "record") {
      throw err(400, "validation_failed", "action must be 'check' or 'record'.");
    }
    const email = typeof body.email === "string" ? normalizeLoginEmail(body.email) : "";
    if (!email || !email.includes("@")) {
      throw err(400, "validation_failed", "A valid email is required.");
    }
    // The key binds the account to the caller's IP; the raw email is
    // hashed here and never stored, logged, or returned.
    const keyHash = await sha256Hex(`${email}|${clientIp(req)}`);
    // Existence is checked server-side (profiles, service role) ONLY
    // to decide whether the remaining count may be disclosed. The
    // failure is still counted for unknown emails exactly like known
    // ones; only the count is withheld (null). A lookup failure also
    // yields null — never an exception, never a guessed count.
    // S-5 (28 Nov 2026): the same lookup also carries profiles.status,
    // so a suspended account is short-circuited here — allowed:false
    // with code 'account_suspended', WITHOUT recording a failure (no
    // lockout-budget burn on an account that is already suspended).
    // STATED LIMIT: naming the suspension reveals that the account
    // exists and is suspended — the same disclosure the Node login
    // makes after a correct password (403 account_suspended). The
    // actual password check still happens in Supabase Auth, and a
    // caller that skips auth-guard is still stopped by the S-2 Auth
    // ban, so this is a UX/correctness improvement, not a boundary.
    let accountProfile: { status?: "active" | "suspended" | null } | null = null;
    try {
      accountProfile = await clients.db.getProfileByEmail(email);
    } catch {
      accountProfile = null;
    }
    const accountExists: boolean | null = accountProfile !== null;
    const attemptsRemainingFor = (state: { failures: number; lockedUntilMs: number | null }): number | null =>
      accountExists === true ? remainingLoginAttempts(state) : null;

    if (accountProfile?.status === "suspended") {
      return json(200, {
        ok: true,
        allowed: false,
        failures: 0,
        attemptsRemaining: null,
        lockedUntil: null,
        retryAfterMs: null,
        code: "account_suspended",
        message: "This account has been suspended. Please contact the admin.",
      });
    }

    if (action === "check") {
      const state = await clients.db.getLoginAttempt(keyHash);
      const result = evaluateLoginLock(state);
      return json(200, {
        ok: true,
        allowed: result.allowed,
        failures: result.failures,
        attemptsRemaining: attemptsRemainingFor(state),
        lockedUntil: result.lockedUntilMs !== null ? new Date(result.lockedUntilMs).toISOString() : null,
        retryAfterMs: result.retryAfterMs,
        message: result.allowed ? null : formatLockoutMessage(result.retryAfterMs),
      });
    }

    const success = body.success === true;
    const state = await clients.db.recordLoginAttempt(keyHash, success);
    const result = evaluateLoginLock(state);
    return json(200, {
      ok: true,
      allowed: result.allowed,
      failures: result.failures,
      attemptsRemaining: attemptsRemainingFor(state),
      lockedUntil: result.lockedUntilMs !== null ? new Date(result.lockedUntilMs).toISOString() : null,
      retryAfterMs: result.retryAfterMs,
      message: result.allowed ? null : formatLockoutMessage(result.retryAfterMs),
    });
  } catch (e) {
    return errorResponse(e);
  }
}


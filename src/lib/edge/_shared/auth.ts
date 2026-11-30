// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — auth helpers.
//
// Supabase Auth is the ONE identity (audit §3.3). The acting user is
// derived ONLY from the validated JWT — never from a body/query `email`
// field (that was the audit §3.2 gap; RLS enforces it in Postgres too).
// Passwords are owned entirely by Supabase Auth: no password handling
// exists in any function except admin-bootstrap, which passes the
// Ali-supplied password straight to supabase.auth.admin.createUser
// and never stores, logs, or returns it.
import { err } from "./http.ts";
import type { Db } from "./types.ts";

export interface AuthedUser {
  userId: string;
  email: string;
  isAdmin: boolean;
}

export interface SupabaseAuthLike {
  getUser(token: string): Promise<{ user: { id: string; email?: string | null } | null; error: unknown }>;
}

/** Validate the Bearer JWT and return the acting user. 401 without a
 * valid token. `db.isAdmin` is the role check (app_admins table).
 *
 * S-1 (28 Nov 2026): a suspended account is refused here with 403
 * `account_suspended` — this is the choke point for auth-bridge, chat,
 * prices, plans and briefing in one change. The check is a service-role
 * read of `profiles.status` (no profile row yet = 'active'); admins are
 * NOT exempt — a suspended admin is suspended. The unsuspend action
 * itself must NOT go through requireAuth (see admin-accounts). This
 * does not close direct PostgREST access (S-4, still open) or kill
 * existing sessions (S-2 Auth ban, in admin-accounts). */
export async function requireAuth(req: Request, auth: SupabaseAuthLike, db: Db): Promise<AuthedUser> {
  const header = req.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) throw err(401, "unauthenticated", "Sign in to continue.");
  const { user, error } = await auth.getUser(token);
  if (error || !user) throw err(401, "unauthenticated", "Sign in to continue.");
  const email = typeof user.email === "string" ? user.email.toLowerCase() : "";
  const isAdmin = await db.isAdmin(user.id);
  const status = await db.getAccountStatus(user.id);
  if (status === "suspended") {
    throw err(403, "account_suspended", "This account has been suspended. Please contact the admin.");
  }
  return { userId: user.id, email, isAdmin };
}

export function requireAdminUser(user: AuthedUser): AuthedUser {
  if (!user.isAdmin) throw err(403, "forbidden", "Only an admin can do that.");
  return user;
}

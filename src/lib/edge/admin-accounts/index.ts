// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 follow-up — admin-accounts Edge Function (P0-1 + S-2,
// 28 Nov 2026, Product-gaps worker). SOURCE ONLY — NOT deployed, and it
// must NOT be deployed without Ali's explicit authorization (same hold
// as the other Edge Functions and migrations 0013-0022).
//
// Closes the P0-1 admin-function gap: before this function, NO Edge
// Function wrote the admin tables (admin_audit_log had no writer of
// any kind; profiles.status had no writer; user_subscriptions had no
// writer — the admin panel's Supabase path could not suspend anyone,
// assign any plan, or list any user). This function is the admin
// writer for the Supabase path.
//
// Routes (path suffix after /functions/v1/admin-accounts):
//   GET  /users?limit&offset   — admin user list (profile + plan + status)
//   GET  /users/:id            — one user (profile + plan + status)
//   POST /suspend   { userId, reason? }
//   POST /unsuspend { userId }
//   POST /assign-plan { userId, planId }  — planId: free | basic |
//          standard | premium, or null to remove the assignment.
//
// AUTHORISATION (deliberate, per the writers/suspension plan §2.2 S-2):
// the JWT is validated and membership in `app_admins` is checked
// directly via the service-role client — NOT via requireAuth's status
// gate. A suspended admin must still be able to be unsuspended BY
// ANOTHER admin, so the acting admin's own profiles.status is NOT
// re-checked here. Consequence, stated plainly: a suspended admin
// keeps admin-function access until their app_admins row is removed
// (there is no endpoint for that here — removal is a dashboard step).
//
// SUSPEND = TWO WRITES (S-2): (1) profiles.status = 'suspended'
// (service role) + (2) Supabase Auth ban (ban_duration 87600h). The
// ban is the ONLY mechanism that stops fresh password sign-ins and
// invalidates the session at the Auth layer; profiles.status alone
// never reaches Auth. Unsuspend reverses both. Every action writes an
// admin_audit_log row (actor, action, target, after, result).
//
// GUARDS: refusing to suspend the last remaining admin (count
// app_admins first); refusing self-suspension by the sole admin (the
// same check — with one admin left, the target IS an admin); an
// already-suspended user / already-active user returns 200 with
// alreadySuspended / alreadyActive and no writes. Admin accounts on
// the NODE path cannot be suspended (admin_cannot_suspend there);
// here the last-admin guard is the equivalent protection.
//
// FREE-PLAN ASSIGNMENT (binding rule): assigning 'free' to a user with
// NO plan moves them from the no-plan default (50 chats/day) to Free
// (10 chats/day, 10 uses/feature/day) — a DOWNGRADE. The response
// carries previousPlanId + a `downgradeWarning` in exactly that case
// so the admin UI can show it and the assignment stays an explicit
// admin decision, never a silent side effect. This function never
// mass-assigns: one user per call, admin-only.
//
// DEPLOYMENT (do NOT run without Ali's approval):
//   1. `supabase functions deploy admin-accounts` (needs a project).
//   2. Set SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY
//      as Edge Function secrets (service key NEVER leaves the runtime).
//   3. `verify_jwt = true` in config.toml (already added in source).
// No dashboard SQL is needed: the tables (profiles.status, app_admins,
// user_subscriptions, admin_audit_log) all exist in migrations
// 0001/0011/0013, and the S-0 trigger guard (0020) stops a suspended
// user clearing their own status.
import { err, errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { serve, type Clients } from "../_shared/entry.ts";
import type { Db } from "../_shared/types.ts";
import type { SupabaseAuthLike } from "../_shared/auth.ts";

const PLAN_IDS = ["free", "basic", "standard", "premium"] as const;
const NO_PLAN_DAILY_LIMIT = 50;
const FREE_PLAN_DAILY_LIMIT = 10;
const FREE_PLAN_PER_FEATURE_LIMIT = 10;

/** The acting admin: validated JWT + app_admins membership. Deliberately
 * NOT requireAuth — the acting admin's own suspension status is not
 * re-checked here (see the header note). */
async function requireActingAdmin(
  req: Request,
  auth: SupabaseAuthLike,
  db: Db,
): Promise<{ userId: string; email: string }> {
  const header = req.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) throw err(401, "unauthenticated", "Sign in to continue.");
  const { user, error } = await auth.getUser(token);
  if (error || !user) throw err(401, "unauthenticated", "Sign in to continue.");
  if (!(await db.isAdmin(user.id))) throw err(403, "forbidden", "Only an admin can do that.");
  return { userId: user.id, email: typeof user.email === "string" ? user.email.toLowerCase() : "" };
}

function userIdFrom(body: Record<string, unknown>): string {
  const id = typeof body.userId === "string" ? body.userId.trim() : "";
  if (!id) throw err(400, "validation_failed", "userId is required.");
  return id;
}

async function handleSuspend(db: Db, actor: { userId: string }, body: Record<string, unknown>): Promise<Response> {
  const targetId = userIdFrom(body);
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) || null : null;
  const target = await db.getProfile(targetId);
  if (!target) throw err(404, "not_found", "User not found.");
  const status = await db.getAccountStatus(targetId);
  if (status === "suspended") {
    return json(200, { userId: targetId, status: "suspended", alreadySuspended: true });
  }
  // Last-admin guard: never suspend the final admin account.
  if (target.role === "admin" || (await db.isAdmin(targetId))) {
    const adminCount = await db.countAdmins();
    if (adminCount <= 1) {
      throw err(400, "last_admin", "Cannot suspend the last remaining admin.");
    }
  }
  await db.setAccountStatus(targetId, "suspended");
  await db.setAuthBan(targetId, true);
  await db.insertAdminAudit(actor.userId, "admin.suspend", targetId, { status: "suspended", reason }, "ok");
  return json(200, { userId: targetId, status: "suspended", alreadySuspended: false, reason });
}

async function handleUnsuspend(db: Db, actor: { userId: string }, body: Record<string, unknown>): Promise<Response> {
  const targetId = userIdFrom(body);
  const target = await db.getProfile(targetId);
  if (!target) throw err(404, "not_found", "User not found.");
  const status = await db.getAccountStatus(targetId);
  if (status === "active") {
    return json(200, { userId: targetId, status: "active", alreadyActive: true });
  }
  await db.setAccountStatus(targetId, "active");
  await db.setAuthBan(targetId, false);
  await db.insertAdminAudit(actor.userId, "admin.unsuspend", targetId, { status: "active" }, "ok");
  return json(200, { userId: targetId, status: "active", alreadyActive: false });
}

async function handleAssignPlan(db: Db, actor: { userId: string }, body: Record<string, unknown>): Promise<Response> {
  const targetId = userIdFrom(body);
  const target = await db.getProfile(targetId);
  if (!target) throw err(404, "not_found", "User not found.");
  const planId = body.planId === null ? null : typeof body.planId === "string" ? body.planId.trim().toLowerCase() : "";
  if (planId !== null && !(PLAN_IDS as readonly string[]).includes(planId)) {
    throw err(400, "validation_failed", `Unknown plan: ${planId || "(none)"}. Plans are free, basic, standard, premium (or null to remove).`);
  }
  const previous = await db.getUserPlan(targetId);
  const previousPlanId = previous.planId;
  await db.assignUserPlan(targetId, planId, actor.userId);
  await db.insertAdminAudit(
    actor.userId,
    planId === null ? "admin.plan_remove" : "admin.plan_assign",
    targetId,
    { planId, previousPlanId },
    "ok",
  );
  // Binding Free-plan rule: assigning Free to a no-plan user is a
  // downgrade (50 -> 10 chats/day). Name it in the response.
  const downgradeWarning = planId === "free" && previousPlanId === null
    ? `Assigning Free moves this user from the no-plan default (${NO_PLAN_DAILY_LIMIT} chats/day) to Free (${FREE_PLAN_DAILY_LIMIT} chats/day, ${FREE_PLAN_PER_FEATURE_LIMIT} uses/feature/day).`
    : null;
  return json(200, { userId: targetId, planId, previousPlanId, downgradeWarning });
}

async function handleListUsers(db: Db, url: URL): Promise<Response> {
  const limitRaw = Number(url.searchParams.get("limit") ?? "50");
  const offsetRaw = Number(url.searchParams.get("offset") ?? "0");
  const limit = Number.isInteger(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 50;
  const offset = Number.isInteger(offsetRaw) ? Math.max(offsetRaw, 0) : 0;
  const { profiles, total } = await db.listProfiles(limit, offset);
  const users = [];
  for (const p of profiles) {
    const { planId, plan } = await db.getUserPlan(p.id);
    users.push({
      userId: p.id,
      email: p.email,
      name: p.name,
      role: p.role,
      clientUid: p.clientUid,
      status: p.status ?? "active",
      planId,
      plan: plan ? { id: plan.id, name: plan.name, dailyLimit: plan.dailyLimit } : null,
    });
  }
  return json(200, { users, total, limit, offset });
}

async function handleGetUser(db: Db, userId: string): Promise<Response> {
  const p = await db.getProfile(userId);
  if (!p) throw err(404, "not_found", "User not found.");
  const status = await db.getAccountStatus(userId);
  const { planId, plan } = await db.getUserPlan(userId);
  return json(200, {
    user: {
      userId: p.id,
      email: p.email,
      name: p.name,
      country: p.country,
      mobile: p.mobile,
      role: p.role,
      clientUid: p.clientUid,
      status,
      planId,
      plan: plan ? { id: plan.id, name: plan.name, dailyLimit: plan.dailyLimit } : null,
    },
  });
}

export async function handleAdminAccounts(req: Request, clients: Clients): Promise<Response> {
  try {
    return await handleAdminAccountsInner(req, clients);
  } catch (e) {
    return errorResponse(e);
  }
}

async function handleAdminAccountsInner(req: Request, clients: Clients): Promise<Response> {
  const url = new URL(req.url);
  const suffix = url.pathname.replace(/^\/functions\/v1\/admin-accounts\/?/, "").replace(/^\//, "");
  const actor = await requireActingAdmin(req, clients.auth, clients.db);
  const db = clients.db;
  if (req.method === "GET" && suffix === "users") return handleListUsers(db, url);
  if (req.method === "GET" && suffix.startsWith("users/")) {
    const id = decodeURIComponent(suffix.slice("users/".length));
    if (!id || id.includes("/")) throw err(400, "validation_failed", "A user id is required.");
    return handleGetUser(db, id);
  }
  if (req.method === "POST" && suffix === "suspend") return handleSuspend(db, actor, await readJson(req) as Record<string, unknown>);
  if (req.method === "POST" && suffix === "unsuspend") return handleUnsuspend(db, actor, await readJson(req) as Record<string, unknown>);
  if (req.method === "POST" && suffix === "assign-plan") return handleAssignPlan(db, actor, await readJson(req) as Record<string, unknown>);
  return methodNotAllowed("GET, POST");
}


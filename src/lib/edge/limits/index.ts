// @ts-nocheck — Batch C (Lovable-repo completion round).
// Limits Edge Function. SOURCE ONLY — NOT deployed, and it must NOT
// be deployed without Ali's explicit authorization (same hold as the
// other Edge Functions and migrations 0013-0022).
//
// Routes (path suffix after /functions/v1/limits):
//   GET /users/:email — the caller's plan + daily limits + usage
//     (api_call_global_limit, user_api_call_limits, api_call_usage,
//     user_subscriptions, plans). This is what AiChatPanel's quota
//     probe calls. A caller may probe only their OWN email; an admin
//     may probe any user's email. Identity comes ONLY from the
//     validated JWT — never from a body field.
//
// No write routes: limit changes are admin-only and live in the
// multiplexed `admin` function (/admin/api-call-limits*,
// /admin/subscription*, /admin/free-plan/limits*).
import { err, errorResponse, json, methodNotAllowed } from "../_shared/http.ts";
import { requireAuth } from "../_shared/auth.ts";
import type { Clients } from "../_shared/entry.ts";
import { utcDay } from "../_shared/types.ts";

export async function handleLimits(req: Request, clients: Clients): Promise<Response> {
  try {
    return await handleLimitsInner(req, clients);
  } catch (e) {
    return errorResponse(e);
  }
}

async function handleLimitsInner(req: Request, clients: Clients): Promise<Response> {
  const url = new URL(req.url);
  const suffix = url.pathname.replace(/^\/functions\/v1\/limits\/?/, "").replace(/^\//, "");
  const parts = suffix.split("/").filter(Boolean);
  const user = await requireAuth(req, clients.auth, clients.db);
  const db = clients.db;

  if (req.method === "GET" && parts[0] === "users" && parts.length === 2) {
    const email = decodeURIComponent(parts[1]).trim().toLowerCase();
    if (!email) throw err(400, "validation_failed", "An email is required.");
    // Own email only — unless the caller is an admin.
    if (email !== user.email && !user.isAdmin) {
      throw err(403, "forbidden", "You can only check your own limits.");
    }
    const target = await db.getProfileByEmail(email);
    if (!target) throw err(404, "not_found", `Unknown user: ${email}.`);
    const day = utcDay();
    const { planId, plan } = await db.getUserPlan(target.id);
    const usedToday = await db.countLogicalToday(target.id, day);
    const apiCall = await db.getApiCallStatus(target.id, day);
    const referralBalance = await db.referralBalance(target.id);
    const chatDailyLimit = plan?.dailyLimit ?? 50;
    return json(200, {
      userEmail: email,
      planId,
      plan: plan ? { id: plan.id, name: plan.name, priceUsd: plan.priceUsd, dailyLimit: plan.dailyLimit, maxAutomations: plan.maxAutomations, uploadsPerDay: plan.uploadsPerDay } : null,
      day,
      chat: {
        dailyLimit: chatDailyLimit,
        usedToday,
        remaining: Math.max(0, chatDailyLimit - usedToday),
      },
      apiCall: {
        effectiveLimit: apiCall.effectiveLimit,
        effectiveFrom: apiCall.effectiveFrom,
        used: apiCall.used,
        remaining: apiCall.remaining,
        globalLimit: apiCall.globalLimit,
        userOverride: apiCall.userOverride,
        defaultLimit: apiCall.defaultLimit,
        day: apiCall.day,
      },
      referralBalance,
    });
  }

  return methodNotAllowed("GET /users/:email");
}

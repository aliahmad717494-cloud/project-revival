// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — plans Edge Function.
// GET: list the 4 plans + the caller's limits.
// POST /checkout: HONEST 501 payment_unavailable, exactly like Node
// (subscriptions.js): no payment provider is configured, no payment
// is taken, the plan does not change. Admin plan assignment is a
// Phase 3 admin route — NOT here.
import { errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { requireAuth } from "../_shared/auth.ts";
import { serve, type Clients } from "../_shared/entry.ts";
import { utcDay } from "../_shared/types.ts";

export async function handlePlans(req: Request, clients: Clients): Promise<Response> {
  try {
    const user = await requireAuth(req, clients.auth, clients.db);
    const db = clients.db;

    if (req.method === "GET") {
      const plans = await db.listPlans();
      const { planId, plan } = await db.getUserPlan(user.userId);
      const day = utcDay();
      const usedToday = await db.countLogicalToday(user.userId, day);
      const apiCall = await db.getApiCallStatus(user.userId, day);
      const referralBalance = await db.referralBalance(user.userId);
      return json(200, {
        ok: true,
        plans: plans.map((p) => ({
          id: p.id, name: p.name, priceUsd: p.priceUsd, billingPeriod: "monthly",
          dailyLimit: p.dailyLimit, maxAutomations: p.maxAutomations,
          uploadsPerDay: p.uploadsPerDay, features: p.features, active: true,
        })),
        myPlan: plan ? { id: plan.id, name: plan.name, priceUsd: plan.priceUsd, dailyLimit: plan.dailyLimit } : null,
        planId,
        limits: {
          chat: {
            dailyLimit: plan?.dailyLimit ?? 50,
            usedToday,
            remaining: Math.max(0, (plan?.dailyLimit ?? 50) - usedToday),
          },
          apiCall: {
            effectiveLimit: apiCall.effectiveLimit,
            effectiveFrom: apiCall.effectiveFrom,
            used: apiCall.used,
            remaining: apiCall.remaining,
            day: apiCall.day,
          },
          referralBalance,
        },
      });
    }

    if (req.method === "POST") {
      const url = new URL(req.url);
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts[parts.length - 1] !== "checkout") return methodNotAllowed("GET, POST /checkout");
      const body = await readJson(req);
      const planId = typeof body.planId === "string" ? body.planId : "";
      const plans = await db.listPlans();
      if (!plans.some((p) => p.id === planId)) {
        return json(400, { error: { code: "validation_failed", message: `Unknown plan: ${planId || "(none)"}. Plans are free, basic, standard, premium.` } });
      }
      // Honest 501 until Ali configures a payment provider. Never
      // fake a charge, a plan change, or a receipt.
      return json(501, {
        error: {
          code: "payment_unavailable",
          message: "Payment is not available yet — no payment provider is configured. Your plan has not changed and no payment was taken.",
          planId,
        },
      });
    }

    return methodNotAllowed("GET, POST");
  } catch (e) {
    return errorResponse(e);
  }
}


// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — auth-bridge Edge Function.
// POST, JWT required. Supabase Auth JWT -> app user record:
// create-or-fetch the profile on first sight, return plan + limits.
// NO password handling here — Supabase Auth owns passwords.
//
// ADMIN EMAIL RULE (binding, Ali 21 Nov 2026 ~06:48 PKT): ONE admin
// email + password everywhere. The admin email is 494motors@gmail.com.
// Signup with it is refused here with 403 admin_email_reserved (the
// same rule Node enforces in users.js) unless the caller already IS
// the admin — the admin account is created ONLY through the one-time
// admin-bootstrap, never through signup. The password is Ali's own
// chosen password, entered by him at setup on each path; the two
// paths do not share a stored password.
import { err, errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { requireAuth } from "../_shared/auth.ts";
import { serve, type Clients } from "../_shared/entry.ts";
import { ADMIN_EMAIL, utcDay } from "../_shared/types.ts";

export interface AuthBridgeBody {
  name?: string;
  country?: string;
  ref?: string;
  deviceId?: string;
}

export async function handleAuthBridge(req: Request, clients: Clients): Promise<Response> {
  try {
    if (req.method !== "POST") return methodNotAllowed("POST");
    const user = await requireAuth(req, clients.auth, clients.db);

    // The admin email can never be registered through signup.
    if (user.email === ADMIN_EMAIL && !user.isAdmin) {
      throw err(403, "admin_email_reserved", "This email is reserved for the admin account. Use the admin setup instead.");
    }

    const body = await readJson(req);
    const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : null;
    const country = typeof body.country === "string" && body.country.trim() ? body.country.trim().toUpperCase() : null;
    const ref = typeof body.ref === "string" && body.ref.trim() ? body.ref.trim() : null;
    const deviceId = typeof body.deviceId === "string" && body.deviceId.trim() ? body.deviceId.trim() : null;

    let profile = await clients.db.getProfile(user.userId);
    let created = false;
    if (!profile) {
      const clientUid = await clients.db.nextClientUid();
      profile = await clients.db.createProfile({
        id: user.userId,
        email: user.email,
        name,
        country,
        role: "user",
        clientUid,
      });
      created = true;
      if (ref) {
        // Unknown ref stores nothing and never fails signup; a
        // self-referral is stored as blocked, never credited.
        await clients.db.recordReferralJoin(ref, user.userId, user.email, deviceId);
      }
    } else {
      // Fill in name/country on first sight only — never overwrite
      // what the user already set.
      const patch: Record<string, string | null> = {};
      if (name && !profile.name) patch.name = name;
      if (country && !profile.country) patch.country = country;
      if (Object.keys(patch).length > 0) {
        profile = (await clients.db.updateProfile(user.userId, patch)) ?? profile;
      }
    }

    const { planId, plan } = await clients.db.getUserPlan(user.userId);
    const day = utcDay();
    const usedToday = await clients.db.countLogicalToday(user.userId, day);
    const apiCall = await clients.db.getApiCallStatus(user.userId, day);
    const referralBalance = await clients.db.referralBalance(user.userId);
    const referralBonus = await clients.db.getReferralBonus();

    return json(200, {
      ok: true,
      created,
      profile: {
        id: profile.id,
        email: profile.email,
        name: profile.name,
        country: profile.country,
        role: profile.role,
        clientUid: profile.clientUid,
      },
      plan: plan ? { id: plan.id, name: plan.name, priceUsd: plan.priceUsd, dailyLimit: plan.dailyLimit } : null,
      planId,
      limits: {
        chat: {
          // Unassigned users keep 50 chats/day (audit §5.2 — Free
          // stays opt-in, not the default).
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
      },
      referral: { balance: referralBalance, bonus: referralBonus, link: profile.clientUid ? `/?ref=${profile.clientUid}` : null },
      profileIncomplete: profile.name === null || profile.country === null,
    });
  } catch (e) {
    return errorResponse(e);
  }
}


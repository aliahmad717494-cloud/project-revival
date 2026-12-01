// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — the real Db over supabase-js.
//
// Used ONLY by the Deno entrypoints (index.ts). Handlers depend on the
// Db interface (types.ts), so they stay testable with a mock.
// Two clients: `sb` (anon key, RLS-enforced, user-scoped) for reads,
// and `service` (service-role key, bypasses RLS) for writes the user
// must not be able to do directly (profile creation, cache writes,
// RPC calls, admin provisioning). The service-role key NEVER leaves
// the Edge Function runtime — it is an Edge Function secret, never in
// frontend code and never in this repo.
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AdminAuditRow, ApiCallStatus, BriefingAdminFeature, BriefingSettings, CmcDailyState, DailyValue, Db, FeedbackItem, FeedbackNote, KbFact, LogicalRow,
  Plan, Profile, ReserveResult,
} from "./types.ts";

const API_CALL_DEFAULT = 1;

type Row = Record<string, unknown>;

function toProfile(row: Row): Profile {
  const status = row.status as string | null | undefined;
  return {
    id: row.id as string,
    email: row.email as string,
    name: (row.name as string | null) ?? null,
    country: (row.country as string | null) ?? null,
    mobile: (row.mobile as string | null) ?? null,
    role: (row.role as "admin" | "user") ?? "user",
    clientUid: (row.client_uid as string | null) ?? null,
    status: status === "suspended" ? "suspended" : status === "active" ? "active" : null,
  };
}

function toPlan(row: Row): Plan {
  return {
    id: row.id as string,
    name: row.name as string,
    priceUsd: Number(row.price_usd),
    dailyLimit: row.daily_limit === null ? null : Number(row.daily_limit),
    maxAutomations: Number(row.max_automations),
    uploadsPerDay: row.uploads_per_day === null ? null : Number(row.uploads_per_day),
    features: Array.isArray(row.features) ? (row.features as string[]) : [],
  };
}

function toKbFact(row: Row): KbFact {
  return {
    id: row.id as string,
    category: row.category as string,
    language: row.language as string,
    question: row.question as string,
    patterns: Array.isArray(row.patterns) ? (row.patterns as string[]) : [],
    answer: row.answer as string,
  };
}

function toFeedbackNote(row: Row): FeedbackNote {
  return {
    id: Number(row.id),
    feedbackId: Number(row.feedback_id),
    authorEmail: row.author_email as string,
    note: row.note as string,
    createdAt: row.created_at as string,
  };
}

function toFeedbackItem(row: Row, notes?: FeedbackNote[]): FeedbackItem {
  return {
    id: Number(row.id),
    userEmail: row.user_email as string,
    clientUid: (row.client_uid as string | null) ?? null,
    message: row.message as string,
    contactEmail: (row.contact_email as string | null) ?? null,
    status: row.status as FeedbackItem["status"],
    type: row.type as FeedbackItem["type"],
    rating: (row.rating as number | null) ?? null,
    featureKey: (row.feature_key as string | null) ?? null,
    createdAt: row.created_at as string,
    resolvedAt: (row.resolved_at as string | null) ?? null,
    resolvedBy: (row.resolved_by as string | null) ?? null,
    ...(notes !== undefined ? { notes } : {}),
  };
}

export function createDb(sb: SupabaseClient, service: SupabaseClient): Db {
  const rpc = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await service.rpc(name, args);
    if (error) throw error;
    return data as T;
  };

  // Resolve a user's CURRENT email from their Auth user id, for the
  // user_id-keyed feedback methods below. GoTrue Admin first; the
  // profiles row (same id) as fallback. Throws when neither source
  // has an email — callers then fail honestly (500, generic message)
  // instead of writing rows under a wrong or empty identity.
  const resolveUserEmail = async (userId: string): Promise<string> => {
    const { data, error } = await service.auth.admin.getUserById(userId);
    const authEmail = !error && data?.user?.email ? String(data.user.email).toLowerCase() : "";
    if (authEmail) return authEmail;
    const { data: profile } = await service.from("profiles").select("email").eq("id", userId).maybeSingle();
    const profileEmail = profile ? String((profile as Row).email ?? "").toLowerCase() : "";
    if (profileEmail) return profileEmail;
    throw new Error(`Could not resolve an email for user ${userId}.`);
  };

  return {
    async getProfile(userId) {
      const { data } = await sb.from("profiles").select("*").eq("id", userId).maybeSingle();
      return data ? toProfile(data as Row) : null;
    },
    async getProfileByEmail(email) {
      const { data } = await service.from("profiles").select("*").ilike("email", email.toLowerCase()).maybeSingle();
      return data ? toProfile(data as Row) : null;
    },
    async getProfileByClientUid(uid) {
      const { data } = await service.from("profiles").select("*").eq("client_uid", uid).maybeSingle();
      return data ? toProfile(data as Row) : null;
    },
    async createProfile(p) {
      const { data, error } = await service.from("profiles").upsert({
        id: p.id,
        email: p.email.toLowerCase(),
        name: p.name ?? null,
        country: p.country ?? null,
        role: p.role ?? "user",
        client_uid: p.clientUid ?? null,
        updated_at: new Date().toISOString(),
      }).select("*").single();
      if (error) throw error;
      return toProfile(data as Row);
    },
    async updateProfile(userId, patch) {
      const upd: Row = { updated_at: new Date().toISOString() };
      if (patch.name !== undefined) upd.name = patch.name;
      if (patch.country !== undefined) upd.country = patch.country;
      if (patch.role !== undefined) upd.role = patch.role;
      if (patch.clientUid !== undefined) upd.client_uid = patch.clientUid;
      const { data, error } = await service.from("profiles").update(upd).eq("id", userId).select("*").single();
      if (error) throw error;
      return data ? toProfile(data as Row) : null;
    },
    async isAdmin(userId) {
      const { count } = await service.from("app_admins").select("user_id", { count: "exact", head: true }).eq("user_id", userId);
      return (count ?? 0) > 0;
    },
    async countAdmins() {
      const { count } = await service.from("app_admins").select("user_id", { count: "exact", head: true });
      return count ?? 0;
    },
    async createAdminRow(userId, email) {
      const { error } = await service.from("app_admins").insert({ user_id: userId, email: email.toLowerCase() });
      if (error) throw error;
    },
    async deleteAdminRow(userId) {
      const { error, count } = await service.from("app_admins").delete({ count: "exact" }).eq("user_id", userId);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
    async deleteAuthUser(userId) {
      const { error } = await service.auth.admin.deleteUser(userId);
      if (error) throw error;
    },
    async deleteProfile(userId) {
      const { error } = await service.from("profiles").delete().eq("id", userId);
      if (error) throw error;
    },
    async createAuthUser(email, password) {
      const { data, error } = await service.auth.admin.createUser({
        email: email.toLowerCase(),
        password,
        email_confirm: true,
      });
      if (error) throw error;
      return { userId: data.user.id };
    },
    // --- Feedback (P0-3, 28 Nov 2026) ---
    // Writes use the service role (the function is the writer). Reads
    // ALSO use the service role: 0011 enables RLS on client_feedback
    // with ZERO policies, so even the owner reads 0 rows through the
    // anon client. Safety comes from the handler, not RLS: the email
    // is taken ONLY from the validated JWT (requireAuth), never from
    // the body, so /mine can only ever return the caller's own rows.
    async submitFeedback(args) {
      const { data, error } = await service.from("client_feedback").insert({
        user_email: args.userEmail.toLowerCase(),
        client_uid: args.clientUid,
        message: args.message,
        contact_email: args.contactEmail,
        status: "new",
        type: args.type,
        rating: args.rating,
        feature_key: args.featureKey,
      }).select("*").single();
      if (error) throw error;
      return toFeedbackItem(data as Row);
    },
    async countFeedbackToday(userEmail, dayStartIso) {
      const { count } = await service.from("client_feedback")
        .select("id", { count: "exact", head: true })
        .eq("user_email", userEmail.toLowerCase()).gte("created_at", dayStartIso);
      return count ?? 0;
    },
    async findRecentDuplicateFeedback(userEmail, message, sinceIso) {
      const { data } = await service.from("client_feedback").select("*")
        .eq("user_email", userEmail.toLowerCase()).eq("message", message)
        .gte("created_at", sinceIso).order("created_at", { ascending: false }).limit(1).maybeSingle();
      return data ? toFeedbackItem(data as Row) : null;
    },
    async listOwnFeedback(userEmail, limit, offset) {
      const { data, error, count } = await service.from("client_feedback")
        .select("*", { count: "exact" }).eq("user_email", userEmail.toLowerCase())
        .order("created_at", { ascending: false }).range(offset, offset + Math.max(1, limit) - 1);
      if (error) throw error;
      return { items: (data as Row[]).map((r) => toFeedbackItem(r)), total: count ?? 0 };
    },
    async listFeedbackAdmin(args) {
      let q = service.from("client_feedback").select("*", { count: "exact" });
      if (args.status) q = q.eq("status", args.status);
      if (args.type) q = q.eq("type", args.type);
      const { data, error, count } = await q.order("created_at", { ascending: false })
        .range(args.offset, args.offset + Math.max(1, args.limit) - 1);
      if (error) throw error;
      return { items: (data as Row[]).map((r) => toFeedbackItem(r)), total: count ?? 0 };
    },
    async getFeedbackWithNotes(id) {
      const { data } = await service.from("client_feedback").select("*").eq("id", id).maybeSingle();
      if (!data) return null;
      const { data: notes } = await service.from("feedback_notes").select("*")
        .eq("feedback_id", id).order("created_at", { ascending: true });
      return toFeedbackItem(data as Row, ((notes as Row[]) ?? []).map(toFeedbackNote));
    },
    async setFeedbackStatus(id, status, by) {
      // client_feedback has no updated_at column (0011) — status +
      // resolved_at/resolved_by are the only writes.
      const patch: Row = { status };
      if (status === "resolved") {
        patch.resolved_at = new Date().toISOString();
        patch.resolved_by = by;
      } else {
        patch.resolved_at = null;
        patch.resolved_by = null;
      }
      const { data, error } = await service.from("client_feedback").update(patch).eq("id", id).select("*").maybeSingle();
      if (error) throw error;
      return data ? toFeedbackItem(data as Row) : null;
    },
    async addFeedbackNote(id, note, by) {
      const { data, error } = await service.from("feedback_notes").insert({
        feedback_id: id, author_email: by, note,
      }).select("*").single();
      if (error) throw error;
      return toFeedbackNote(data as Row);
    },
    // --- Feedback keyed by Auth user id (Batch A, 1 Dec 2026) ---
    // No schema change: migration 0011 has user_email only on
    // client_feedback (and author_email only on feedback_notes).
    // Each method resolves the caller's current email from their
    // Auth user id (resolveUserEmail above) and then runs the same
    // service-role query as its email-keyed twin. Honest limit:
    // ownership follows the CURRENT email — a user who changes
    // their Auth email will not see pre-change rows under /mine
    // until a user_id column + backfill migration lands.
    async submitFeedbackByUser(args) {
      const userEmail = await resolveUserEmail(args.userId);
      const { data, error } = await service.from("client_feedback").insert({
        user_email: userEmail,
        client_uid: args.clientUid,
        message: args.message,
        contact_email: args.contactEmail,
        status: "new",
        type: args.type,
        rating: args.rating,
        feature_key: args.featureKey,
      }).select("*").single();
      if (error) throw error;
      return toFeedbackItem(data as Row);
    },
    async countFeedbackTodayByUser(userId, dayStartIso) {
      const userEmail = await resolveUserEmail(userId);
      const { count } = await service.from("client_feedback")
        .select("id", { count: "exact", head: true })
        .eq("user_email", userEmail).gte("created_at", dayStartIso);
      return count ?? 0;
    },
    async findRecentDuplicateFeedbackByUser(userId, message, sinceIso) {
      const userEmail = await resolveUserEmail(userId);
      const { data } = await service.from("client_feedback").select("*")
        .eq("user_email", userEmail).eq("message", message)
        .gte("created_at", sinceIso).order("created_at", { ascending: false }).limit(1).maybeSingle();
      return data ? toFeedbackItem(data as Row) : null;
    },
    async listOwnFeedbackByUser(userId, limit, offset) {
      const userEmail = await resolveUserEmail(userId);
      const { data, error, count } = await service.from("client_feedback")
        .select("*", { count: "exact" }).eq("user_email", userEmail)
        .order("created_at", { ascending: false }).range(offset, offset + Math.max(1, limit) - 1);
      if (error) throw error;
      return { items: (data as Row[]).map((r) => toFeedbackItem(r)), total: count ?? 0 };
    },
    async addFeedbackNoteByUser(id, note, byUserId) {
      const authorEmail = await resolveUserEmail(byUserId);
      const { data, error } = await service.from("feedback_notes").insert({
        feedback_id: id, author_email: authorEmail, note,
      }).select("*").single();
      if (error) throw error;
      return toFeedbackNote(data as Row);
    },
    // --- Usage events (coordinator, 1 Dec 2026) ---
    // Standalone writer for the usage-events function. The table
    // (drizzle 0001) is keyed by user_email, not user_id, and has
    // no meta column — the handler resolves the email from the JWT
    // and drops meta (see usage-events/index.ts).
    async recordUsageEvent(args) {
      const { error } = await service.from("feature_usage_events").insert({
        user_email: args.userEmail.toLowerCase(),
        feature_key: args.featureKey,
        event_type: args.eventType,
        platform: args.platform,
        app_version: args.appVersion,
        plan: args.plan,
      });
      if (error) throw error;
    },
    // --- Suspended-account enforcement (S-1/S-2, 28 Nov 2026) ---
    // All status reads/writes use the SERVICE role: the check works
    // even after S-4 restrictive RLS lands, and a suspended user can
    // never read or clear their own status through these paths.
    async getAccountStatus(userId) {
      const { data } = await service.from("profiles").select("status").eq("id", userId).maybeSingle();
      const status = (data as Row | null)?.status as string | null | undefined;
      return status === "suspended" ? "suspended" : "active";
    },
    async setAccountStatus(userId, status) {
      const { error } = await service.from("profiles").update({ status, updated_at: new Date().toISOString() }).eq("id", userId);
      if (error) throw error;
    },
    async setAuthBan(userId, banned) {
      // A long ban on suspend; cleared on unsuspend. The ban is the
      // ONLY mechanism that stops fresh password sign-ins and
      // invalidates the session at the Auth layer. Live behaviour of
      // an already-issued JWT under a ban is UNVERIFIED (S-2 honest
      // unknown): worst case it works until its 1 h expiry, and S-1
      // refuses it at every Edge Function in the meantime.
      const { error } = await service.auth.admin.updateUserById(userId, {
        ban_duration: banned ? "87600h" : "0h",
      });
      if (error) throw error;
    },
    async assignUserPlan(userId, planId, updatedBy) {
      if (planId === null) {
        const { error } = await service.from("user_subscriptions").delete().eq("user_id", userId);
        if (error) throw error;
        return;
      }
      const { error } = await service.from("user_subscriptions").upsert({
        user_id: userId,
        plan_id: planId,
        status: "active",
        updated_by: updatedBy,
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (error) throw error;
    },
    async listProfiles(limit, offset) {
      const { data, error, count } = await service.from("profiles")
        .select("*", { count: "exact" }).order("created_at", { ascending: false })
        .range(offset, offset + Math.max(1, limit) - 1);
      if (error) throw error;
      return { profiles: (data as Row[]).map(toProfile), total: count ?? 0 };
    },
    async insertAdminAudit(actor, action, target, after, result) {
      const { error } = await service.from("admin_audit_log").insert({
        actor, action, target, after_json: after ?? null, result,
      });
      if (error) throw error;
    },
    async listAdminAudit(args) {
      // The table timestamps rows with `at`, not `created_at`.
      let q = service.from("admin_audit_log").select("*", { count: "exact" });
      if (args.actor) q = q.eq("actor", args.actor);
      if (args.action) q = q.eq("action", args.action);
      const { data, error, count } = await q.order("at", { ascending: false })
        .range(args.offset, args.offset + Math.max(1, args.limit) - 1);
      if (error) throw error;
      return {
        items: (data as Row[]).map((r): AdminAuditRow => ({
          id: r.id as number | string,
          actor: r.actor as string,
          action: r.action as string,
          target: (r.target as string | null) ?? null,
          after: (r.after_json as Record<string, unknown> | null) ?? null,
          result: r.result as string,
          createdAt: (r.at as string | null) ?? null,
        })),
        total: count ?? 0,
      };
    },
    async listPlans() {
      const { data, error } = await sb.from("plans").select("*").eq("active", true).order("price_usd");
      if (error) throw error;
      return (data as Row[]).map(toPlan);
    },
    async getUserPlan(userId) {
      const { data } = await sb.from("user_subscriptions").select("plan_id").eq("user_id", userId).eq("status", "active").maybeSingle();
      if (!data) return { planId: null, plan: null };
      const { data: planRow } = await sb.from("plans").select("*").eq("id", (data as Row).plan_id).maybeSingle();
      return { planId: (data as Row).plan_id as string, plan: planRow ? toPlan(planRow as Row) : null };
    },
    async countLogicalToday(userId, day) {
      const start = `${day}T00:00:00Z`;
      const end = `${day}T23:59:59.999Z`;
      const { count } = await sb.from("logical_requests")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId).gte("created_at", start).lte("created_at", end);
      return count ?? 0;
    },
    async getLogicalByIdempotency(userId, key) {
      const { data } = await sb.from("logical_requests").select("*").eq("user_id", userId).eq("idempotency_key", key).maybeSingle();
      if (!data) return null;
      const r = data as Row;
      return { id: r.id as string, responseText: (r.response_text as string | null) ?? null, answerLayer: (r.answer_layer as string | null) ?? null, status: r.status as string };
    },
    async recordCountedChat(args) {
      const rows = await rpc<Array<{ id: string; is_first: boolean; spent: boolean }>>("record_counted_chat", {
        p_user_id: args.userId,
        p_user_email: args.userEmail,
        p_idempotency_key: args.idempotencyKey,
        p_lang: args.lang,
        p_provider_id: args.providerId,
        p_model_used: args.modelUsed,
        p_status: args.status,
        p_response_text: args.responseText,
        p_answer_layer: args.answerLayer,
        p_attempts: args.attempts,
        p_spend_credit: args.spendCredit,
      });
      const row = rows[0];
      return { id: row.id, isFirst: row.is_first, spent: row.spent };
    },
    async listKnowledgeFacts() {
      const { data, error } = await sb.from("knowledge_facts").select("*").order("id");
      if (error) throw error;
      return (data as Row[]).map(toKbFact);
    },
    async reserveApiCall(userId, day) {
      const rows = await rpc<Array<{ allowed: boolean; used: number; effective_limit: number; effective_from: string }>>("reserve_api_call", {
        p_user_id: userId, p_day: day,
      });
      const r = rows[0];
      return { allowed: r.allowed, used: r.used, effectiveLimit: r.effective_limit, effectiveFrom: r.effective_from };
    },
    async reserveFreeFeatureUse(userId, feature, day) {
      const rows = await rpc<Array<{ allowed: boolean; used: number; effective_limit: number; effective_from: string }>>("reserve_free_feature_use", {
        p_user_id: userId, p_feature: feature, p_day: day,
      });
      const r = rows[0];
      return { allowed: r.allowed, used: r.used, effectiveLimit: r.effective_limit, effectiveFrom: r.effective_from };
    },
    async getApiCallStatus(userId, day) {
      const { data: g } = await sb.from("api_call_global_limit").select("daily_limit").eq("id", "global").maybeSingle();
      const { data: u } = await sb.from("user_api_call_limits").select("daily_limit").eq("user_id", userId).maybeSingle();
      const { count } = await sb.from("api_call_usage").select("count", { count: "exact", head: true }).eq("user_id", userId).eq("day", day);
      const globalLimit = g ? ((g as Row).daily_limit as number | null) : null;
      const userOverride = u ? ((u as Row).daily_limit as number | null) : null;
      const effectiveLimit = userOverride ?? globalLimit ?? API_CALL_DEFAULT;
      const effectiveFrom = userOverride !== null && userOverride !== undefined ? "user-override" : globalLimit !== null && globalLimit !== undefined ? "global" : "default";
      const used = count ?? 0;
      return { effectiveLimit, effectiveFrom, used, remaining: Math.max(0, effectiveLimit - used), globalLimit, userOverride, defaultLimit: API_CALL_DEFAULT, day };
    },
    async getReferralBonus() {
      const { data } = await sb.from("referral_settings").select("bonus_credits").eq("id", 1).maybeSingle();
      return data ? Number((data as Row).bonus_credits) : 5;
    },
    async nextClientUid() {
      const uid = await rpc<string>("next_client_uid", {});
      return String(uid);
    },
    async referralBalance(userId) {
      const rows = await rpc<number>("referral_balance", { p_user_id: userId });
      return Number(rows);
    },
    async recordReferralJoin(refCode, referredUserId, referredEmail, deviceId) {
      const rows = await rpc<Array<{ recorded: boolean; status: string }>>("record_referral_join", {
        p_ref_code: refCode, p_referred_user_id: referredUserId, p_referred_email: referredEmail, p_device_id: deviceId,
      });
      const r = rows[0];
      return { recorded: r.recorded, status: r.status };
    },
    async activateReferral(referredUserId) {
      const rows = await rpc<Array<{ activated: boolean; bonus: number }>>("activate_referral", {
        p_referred_user_id: referredUserId,
      });
      const r = rows[0];
      return { activated: r.activated, bonus: r.bonus };
    },
    async getDailyValue(key) {
      const { data } = await sb.from("daily_values").select("*").eq("key", key).maybeSingle();
      if (!data) return null;
      const r = data as Row;
      return { key: r.key as string, value: r.value, source: r.source as string, effectiveDate: (r.effective_date as string | null) ?? null, fetchedAt: Number(r.fetched_at), stale: Boolean(r.stale) };
    },
    async setDailyValue(key, value, source, effectiveDate, fetchedAt, stale) {
      const { error } = await service.from("daily_values").upsert({
        key, value, source, effective_date: effectiveDate, fetched_at: fetchedAt, stale,
      });
      if (error) throw error;
    },
    async getPreviousPrice(itemKey) {
      const { data } = await sb.from("price_history").select("*").eq("item_key", itemKey).maybeSingle();
      if (!data) return null;
      const r = data as Row;
      return { value: r.previous_value, fetchedAt: Number(r.previous_fetched_at) };
    },
    async savePreviousPrice(itemKey, value, fetchedAt) {
      const { error } = await service.from("price_history").upsert({
        item_key: itemKey, previous_value: value, previous_fetched_at: fetchedAt, updated_at: fetchedAt,
      });
      if (error) throw error;
    },
    async getCmcDailyState(today) {
      const { data } = await service.from("cmc_daily_slots").select("*").eq("id", "day").maybeSingle();
      if (!data) return { day: today, slots: [], emergency: false };
      const r = data as Row;
      if (r.day !== today) return { day: today, slots: [], emergency: false };
      return { day: r.day as string, slots: Array.isArray(r.slots) ? (r.slots as number[]) : [], emergency: Boolean(r.emergency) };
    },
    async recordCmcDailySlotUse(slotNo, emergency, today) {
      const cur = await this.getCmcDailyState(today);
      const slots = cur.slots.includes(slotNo) ? cur.slots : [...cur.slots, slotNo];
      const { error } = await service.from("cmc_daily_slots").upsert({
        id: "day", day: today, slots, emergency: cur.emergency || emergency, updated_at: new Date().toISOString(),
      });
      if (error) throw error;
    },
    async getCmcKeepalive(slotNo) {
      const { data } = await service.from("cmc_keepalive").select("last_date").eq("slot_no", slotNo).maybeSingle();
      return data ? ((data as Row).last_date as string | null) : null;
    },
    async setCmcKeepalive(slotNo, day) {
      const { error } = await service.from("cmc_keepalive").upsert({ slot_no: slotNo, last_date: day, updated_at: new Date().toISOString() });
      if (error) throw error;
    },
    async getCmcSlotUsage(slotNo, month) {
      const { data } = await service.from("cmc_slot_usage").select("requests").eq("slot_no", slotNo).eq("month", month).maybeSingle();
      return data ? Number((data as Row).requests) : 0;
    },
    async recordCmcSlotUsage(slotNo, month) {
      // Atomic increment via RPC (migration 0006): one statement,
      // no read-then-write.
      const { error } = await service.rpc("record_cmc_slot_usage", { p_slot_no: slotNo, p_month: month });
      if (error) throw error;
    },
    async getLoginAttempt(keyHash) {
      const rows = await rpc<Array<{ failures: number; locked_until: string | null }>>("login_attempt_check", {
        p_key_hash: keyHash,
      });
      const r = rows[0];
      return {
        failures: r?.failures ?? 0,
        lockedUntilMs: r?.locked_until ? Date.parse(r.locked_until) : null,
      };
    },
    async recordLoginAttempt(keyHash, success) {
      const rows = await rpc<Array<{ failures: number; locked_until: string | null }>>("login_attempt_record", {
        p_key_hash: keyHash,
        p_success: success,
      });
      const r = rows[0];
      return {
        failures: r?.failures ?? 0,
        lockedUntilMs: r?.locked_until ? Date.parse(r.locked_until) : null,
      };
    },
    // --- Daily Briefing (migration 0012) ---
    // Reads use the user-scoped client (RLS: own row / admin reads
    // all); writes use the service role (upsert on first save), the
    // same split as profiles above. No email is ever trusted here —
    // the caller is identified by Auth user id only.
    async getBriefingSettings(userId): Promise<BriefingSettings | null> {
      const { data } = await sb.from("briefing_settings").select("*").eq("user_id", userId).maybeSingle();
      if (!data) return null;
      const r = data as Row;
      return {
        userId: r.user_id as string,
        time: r.time as string,
        features: (r.features as Record<string, unknown>) ?? {},
      };
    },
    async saveBriefingSettings(userId, time, features): Promise<BriefingSettings> {
      const { data, error } = await service.from("briefing_settings").upsert({
        user_id: userId,
        time,
        features,
        updated_at: new Date().toISOString(),
      }).select("*").single();
      if (error) throw error;
      const r = data as Row;
      return {
        userId: r.user_id as string,
        time: r.time as string,
        features: (r.features as Record<string, unknown>) ?? {},
      };
    },
    async listBriefingAdminFeatures(): Promise<BriefingAdminFeature[]> {
      const { data, error } = await sb.from("briefing_admin_features").select("*").order("feature");
      if (error) throw error;
      return (data as Row[]).map((r) => ({
        feature: r.feature as string,
        enabled: Boolean(r.enabled),
        locked: Boolean(r.locked),
        addedBy: (r.added_by as string | null) ?? null,
        createdAt: r.created_at as string,
      }));
    },
    async upsertBriefingAdminFeature(feature, enabled, locked, addedBy): Promise<BriefingAdminFeature> {
      const { data, error } = await service.from("briefing_admin_features").upsert({
        feature,
        enabled,
        locked,
        added_by: addedBy,
        created_at: new Date().toISOString(),
      }).select("*").single();
      if (error) throw error;
      const r = data as Row;
      return {
        feature: r.feature as string,
        enabled: Boolean(r.enabled),
        locked: Boolean(r.locked),
        addedBy: (r.added_by as string | null) ?? null,
        createdAt: r.created_at as string,
      };
    },
    async deleteBriefingAdminFeature(feature): Promise<boolean> {
      const { error, count } = await service.from("briefing_admin_features").delete({ count: "exact" }).eq("feature", feature);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
  };
}

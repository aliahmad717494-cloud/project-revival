// @ts-nocheck — Batch E (Lovable-repo completion round, 1 Dec 2026).
// chat-history Edge Function — the signed-in user's chat history from
// logical_requests (migration 0000; the table the chat function itself
// writes via record_counted_chat).
// SOURCE ONLY — NOT deployed, and it must NOT be deployed without
// Ali's explicit authorization (same hold as the other Edge Functions).
//
// Routes (path suffix after /functions/v1/chat-history):
//   GET /            list the caller's own requests, newest first
//                    (?limit&offset; limit 1..100, default 50)
//   GET /:id         get one of the caller's own requests
//   GET /admin       admin list of any user's requests (?userId, required)
//   GET /admin/:id   admin get of any request
//
// RULES:
// - Identity comes ONLY from the validated JWT, never from the body.
//   / and /:id filter by the JWT user id — a user can never read
//   another user's history through them.
// - There is NO admin list-all: /admin requires a userId query param,
//   and the admin check is requireAdminUser (app_admins membership).
// - No secrets live in logical_requests (no keys, no tokens); the
//   rows returned are the caller's own (or an admin's explicit lookup).
//
// NOTE on data access: the shared Db interface (_shared/types.ts)
// has no logical_requests list/get methods and _shared/* is frozen,
// so this handler builds its own service-role client from the handler
// context's env accessor (clients.env), the same precedent as
// username-claim/index.ts. The service key NEVER leaves the runtime.
import { createClient } from "@supabase/supabase-js";
import { err, errorResponse, json, methodNotAllowed } from "../_shared/http.ts";
import { requireAdminUser, requireAuth } from "../_shared/auth.ts";
import type { Clients } from "../_shared/entry.ts";

function serviceClient(clients: Clients) {
  const url = clients.env("SUPABASE_URL");
  const key = clients.env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw err(503, "service_unavailable", "Supabase is not configured for this function.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function parseLimitOffset(url: URL): { limit: number; offset: number } {
  const limitRaw = Number(url.searchParams.get("limit") ?? "50");
  const offsetRaw = Number(url.searchParams.get("offset") ?? "0");
  return {
    limit: Number.isInteger(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 50,
    offset: Number.isInteger(offsetRaw) ? Math.max(offsetRaw, 0) : 0,
  };
}

function publicRow(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    userId: row.user_id,
    userEmail: row.user_email,
    lang: row.lang,
    modelRequested: row.model_requested,
    providerId: row.provider_id,
    modelUsed: row.model_used,
    status: row.status,
    policyRule: row.policy_rule,
    attempts: row.attempts,
    responseText: row.response_text,
    answerLayer: row.answer_layer,
    createdAt: row.created_at,
  };
}

export async function handleChatHistory(req: Request, clients: Clients): Promise<Response> {
  try {
    return await handleChatHistoryInner(req, clients);
  } catch (e) {
    return errorResponse(e);
  }
}

async function handleChatHistoryInner(req: Request, clients: Clients): Promise<Response> {
  if (req.method !== "GET") return methodNotAllowed("GET");
  const url = new URL(req.url);
  const suffix = url.pathname.replace(/^\/functions\/v1\/chat-history\/?/, "").replace(/^\//, "");
  const user = await requireAuth(req, clients.auth, clients.db);
  const service = serviceClient(clients);
  const { limit, offset } = parseLimitOffset(url);

  // ---- Admin routes (explicit user scope; no list-all) ----
  if (suffix === "admin" || suffix.startsWith("admin/")) {
    requireAdminUser(user);
    if (suffix === "admin") {
      const userId = url.searchParams.get("userId") ?? url.searchParams.get("user_id");
      if (!userId) throw err(400, "validation_failed", "userId is required — there is no admin list-all for chat history.");
      const { data, error, count } = await service.from("logical_requests")
        .select("*", { count: "exact" }).eq("user_id", userId)
        .order("created_at", { ascending: false }).range(offset, offset + Math.max(1, limit) - 1);
      if (error) throw error;
      return json(200, { requests: ((data as Record<string, unknown>[]) ?? []).map(publicRow), total: count ?? 0, limit, offset, userId });
    }
    const id = suffix.slice("admin/".length).split("/")[0];
    if (!id) throw err(400, "validation_failed", "A request id is required.");
    const { data, error } = await service.from("logical_requests").select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!data) throw err(404, "not_found", "Chat request not found.");
    return json(200, { request: publicRow(data as Record<string, unknown>) });
  }

  // ---- Own history ----
  if (suffix === "") {
    const { data, error, count } = await service.from("logical_requests")
      .select("*", { count: "exact" }).eq("user_id", user.userId)
      .order("created_at", { ascending: false }).range(offset, offset + Math.max(1, limit) - 1);
    if (error) throw error;
    return json(200, { requests: ((data as Record<string, unknown>[]) ?? []).map(publicRow), total: count ?? 0, limit, offset });
  }
  const id = suffix.split("/")[0];
  const { data, error } = await service.from("logical_requests")
    .select("*").eq("id", id).eq("user_id", user.userId).maybeSingle();
  if (error) throw error;
  if (!data) throw err(404, "not_found", "Chat request not found.");
  return json(200, { request: publicRow(data as Record<string, unknown>) });
}

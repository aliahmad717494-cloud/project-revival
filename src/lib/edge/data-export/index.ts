// @ts-nocheck — Batch E (Lovable-repo completion round, 1 Dec 2026).
// data-export Edge Function — a signed-in user exports their OWN data
// as JSON: profiles, logical_requests, client_feedback (owner reads
// only). An admin may export any user's data by id.
// SOURCE ONLY — NOT deployed, and it must NOT be deployed without
// Ali's explicit authorization (same hold as the other Edge Functions).
//
// Routes (path suffix after /functions/v1/data-export):
//   GET /            own export
//   GET /?userId=   admin export of that user's data
//
// ENCRYPTION — NOT DONE HERE, deliberately: encrypting the export
// needs a key secret, and no encryption key exists for this function.
// The export is therefore returned as PLAIN JSON over the
// authenticated (JWT) request. Adding encryption is a follow-up that
// needs an Edge Function secret (e.g. DATA_EXPORT_KEY) plus Ali's
// approval — until then, do NOT claim this export is encrypted.
//
// NOTE on data access: the shared Db interface (_shared/types.ts)
// has no logical_requests / client_feedback list methods and _shared/*
// is frozen, so this handler builds its own service-role client from
// the handler context's env accessor (clients.env), the same precedent
// as username-claim/index.ts. The service key NEVER leaves the runtime.
// Reads are still owner-scoped in the handler: the user id / email
// come ONLY from the validated JWT (or, for the admin route, from the
// admin-checked userId param resolved through profiles).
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

export async function handleDataExport(req: Request, clients: Clients): Promise<Response> {
  try {
    return await handleDataExportInner(req, clients);
  } catch (e) {
    return errorResponse(e);
  }
}

async function handleDataExportInner(req: Request, clients: Clients): Promise<Response> {
  if (req.method !== "GET") return methodNotAllowed("GET");
  const user = await requireAuth(req, clients.auth, clients.db);
  const url = new URL(req.url);
  const targetUserIdParam = url.searchParams.get("userId") ?? url.searchParams.get("user_id");

  let targetUserId = user.userId;
  let targetEmail = user.email;
  if (targetUserIdParam) {
    requireAdminUser(user);
    targetUserId = targetUserIdParam;
    const targetProfile = await clients.db.getProfile(targetUserId);
    if (!targetProfile) throw err(404, "not_found", "User not found.");
    targetEmail = targetProfile.email;
  }

  const service = serviceClient(clients);
  const profile = await clients.db.getProfile(targetUserId);
  const { data: requests, error: reqError } = await service.from("logical_requests")
    .select("*").eq("user_id", targetUserId).order("created_at", { ascending: false });
  if (reqError) throw reqError;
  const { data: feedback, error: fbError } = await service.from("client_feedback")
    .select("*").eq("user_email", targetEmail.toLowerCase()).order("created_at", { ascending: false });
  if (fbError) throw fbError;

  return json(200, {
    exportedAt: new Date().toISOString(),
    userId: targetUserId,
    // Plain JSON, NOT encrypted — see the header note: encryption
    // needs a key secret that does not exist yet.
    encrypted: false,
    profiles: profile ? [profile] : [],
    logicalRequests: (requests as Record<string, unknown>[]) ?? [],
    clientFeedback: (feedback as Record<string, unknown>[]) ?? [],
  });
}

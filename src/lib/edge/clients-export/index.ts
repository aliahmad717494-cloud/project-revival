// @ts-nocheck — Batch E (Lovable-repo completion round, 1 Dec 2026).
// clients-export Edge Function — admin-only CSV export of
// client_profiles (migration 0000).
// SOURCE ONLY — NOT deployed, and it must NOT be deployed without
// Ali's explicit authorization (same hold as the other Edge Functions).
//
// Routes (path suffix after /functions/v1/clients-export):
//   GET /   CSV download (?limit, default 5000, max 10000)
//
// The CSV is generated in the function and returned as text/csv with
// a Content-Disposition attachment. No secrets in the export:
// client_profiles holds no emails, passwords, keys or tokens — only
// the client uid, display name, admin rating + note, and timestamps.
// user_id is included as the join key (an admin-only identifier, not
// a credential).
//
// NOTE on data access: the shared Db interface (_shared/types.ts)
// has no client_profiles method and _shared/* is frozen, so this
// handler builds its own service-role client from the handler
// context's env accessor (clients.env), the same precedent as
// username-claim/index.ts. The service key NEVER leaves the runtime.
import { createClient } from "@supabase/supabase-js";
import { err, errorResponse, methodNotAllowed, CORS_HEADERS } from "../_shared/http.ts";
import { requireAdminUser, requireAuth } from "../_shared/auth.ts";
import type { Clients } from "../_shared/entry.ts";

const DEFAULT_LIMIT = 5000;
const MAX_LIMIT = 10000;
const COLUMNS = [
  "user_id", "client_uid", "name", "rating", "rating_note",
  "rated_by", "rated_at", "first_seen_at", "last_seen_at",
] as const;

/** RFC 4180 field escaping: quote when the value contains a comma,
 * quote, CR or LF; double any embedded quotes. */
function csvField(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export async function handleClientsExport(req: Request, clients: Clients): Promise<Response> {
  try {
    return await handleClientsExportInner(req, clients);
  } catch (e) {
    return errorResponse(e);
  }
}

async function handleClientsExportInner(req: Request, clients: Clients): Promise<Response> {
  if (req.method !== "GET") return methodNotAllowed("GET");
  const user = await requireAuth(req, clients.auth, clients.db);
  requireAdminUser(user);
  const url = new URL(req.url);
  const limitRaw = Number(url.searchParams.get("limit") ?? String(DEFAULT_LIMIT));
  const limit = Number.isInteger(limitRaw) ? Math.min(Math.max(limitRaw, 1), MAX_LIMIT) : DEFAULT_LIMIT;

  const sbUrl = clients.env("SUPABASE_URL");
  const key = clients.env("SUPABASE_SERVICE_ROLE_KEY");
  if (!sbUrl || !key) throw err(503, "service_unavailable", "Supabase is not configured for this function.");
  const service = createClient(sbUrl, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data, error } = await service.from("client_profiles")
    .select("*").order("first_seen_at", { ascending: false }).limit(limit);
  if (error) throw error;
  const rows = (data as Record<string, unknown>[]) ?? [];
  const lines = [COLUMNS.join(",")];
  for (const r of rows) {
    lines.push(COLUMNS.map((c) => csvField(r[c])).join(","));
  }
  const day = new Date().toISOString().slice(0, 10);
  return new Response(lines.join("\r\n") + "\r\n", {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="clients-export-${day}.csv"`,
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}

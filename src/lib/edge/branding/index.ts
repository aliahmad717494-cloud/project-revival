// @ts-nocheck — Batch E (Lovable-repo completion round, 1 Dec 2026).
// branding Edge Function — user read of the app_settings branding
// keys + admin update, in a single function with the role check
// inside. Mirrors the Node branding routes (server/lib/admin-final.js:
// getBranding / PUT /api/v1/admin/branding).
// SOURCE ONLY — NOT deployed, and it must NOT be deployed without
// Ali's explicit authorization (same hold as the other Edge Functions).
//
// Branding keys in app_settings (value = image data URL or null):
//   app_logo   — the app logo (client header)
//   agent_logo — the agent logo
//
// Routes (path suffix after /functions/v1/branding):
//   GET /   any signed-in user reads { appLogo, agentLogo }
//   PUT /   admin only: { appLogo?, agentLogo? } — an image data URL
//           sets the logo; null or "" clears it (deletes the row)
//
// Logo validation is the Node rule (admin-final.js): a base64 data
// URL, PNG / JPEG / WebP / SVG only, at most 512 KiB decoded, and an
// SVG must not contain <script, javascript: or onload=.
//
// NOTE: Node serves GET /api/v1/branding publicly (no auth). On this
// path every Edge Function requires a JWT (the dispatcher + the shared
// entrypoint), so the read here is signed-in-only — that is a deliberate
// narrowing, not a parity gap to "fix" by dropping auth.
//
// NOTE on data access: the shared Db interface (_shared/types.ts)
// has no app_settings method and _shared/* is frozen, so this handler
// builds its own service-role client from the handler context's env
// accessor (clients.env), the same precedent as username-claim/index.ts.
// The service key NEVER leaves the runtime.
import { createClient } from "@supabase/supabase-js";
import { err, errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { requireAdminUser, requireAuth } from "../_shared/auth.ts";
import type { Clients } from "../_shared/entry.ts";

const LOGO_MAX_BYTES = 512 * 1024;
const LOGO_MIME_TYPES = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"];
const BRANDING_KEYS = [
  { field: "appLogo", alt: "app_logo", key: "app_logo" },
  { field: "agentLogo", alt: "agent_logo", key: "agent_logo" },
] as const;

function serviceClient(clients: Clients) {
  const url = clients.env("SUPABASE_URL");
  const key = clients.env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw err(503, "service_unavailable", "Supabase is not configured for this function.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function validateLogoDataUrl(value: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof value !== "string") return { ok: false, message: "Logo must be a base64 data URL (data:image/...;base64,...)." };
  const match = value.trim().match(/^data:(image\/[a-z+]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return { ok: false, message: "Logo must be a base64 data URL (data:image/...;base64,...)." };
  const mime = match[1].toLowerCase();
  if (!LOGO_MIME_TYPES.includes(mime)) {
    return { ok: false, message: `Logo must be PNG, JPEG, WebP or SVG (got ${mime}).` };
  }
  let decoded: Uint8Array;
  try {
    const bin = atob(match[2]);
    decoded = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return { ok: false, message: "Logo base64 data is not decodable." };
  }
  if (decoded.length === 0) return { ok: false, message: "Logo image is empty." };
  if (decoded.length > LOGO_MAX_BYTES) {
    return { ok: false, message: `Logo is too large (${Math.round(decoded.length / 1024)} KiB — maximum ${LOGO_MAX_BYTES / 1024} KiB).` };
  }
  if (mime === "image/svg+xml") {
    const text = new TextDecoder().decode(decoded).toLowerCase();
    if (text.includes("<script") || text.includes("javascript:") || text.includes("onload=")) {
      return { ok: false, message: "SVG logos must not contain scripts or event handlers." };
    }
  }
  return { ok: true, value: value.trim() };
}

async function getBranding(service: ReturnType<typeof createClient>): Promise<{ appLogo: string | null; agentLogo: string | null }> {
  const { data, error } = await service.from("app_settings").select("key, value").in("key", ["app_logo", "agent_logo"]);
  if (error) throw error;
  const byKey = new Map(((data as Array<{ key: string; value: string | null }>) ?? []).map((r) => [r.key, r.value]));
  return {
    appLogo: byKey.get("app_logo") ?? null,
    agentLogo: byKey.get("agent_logo") ?? null,
  };
}

export async function handleBranding(req: Request, clients: Clients): Promise<Response> {
  try {
    return await handleBrandingInner(req, clients);
  } catch (e) {
    return errorResponse(e);
  }
}

async function handleBrandingInner(req: Request, clients: Clients): Promise<Response> {
  const user = await requireAuth(req, clients.auth, clients.db);
  const service = serviceClient(clients);

  if (req.method === "GET") {
    return json(200, await getBranding(service));
  }

  if (req.method === "PUT") {
    requireAdminUser(user);
    const body = await readJson(req);
    const hasApp = "appLogo" in body || "app_logo" in body;
    const hasAgent = "agentLogo" in body || "agent_logo" in body;
    if (!hasApp && !hasAgent) {
      throw err(400, "validation_failed", "Send appLogo and/or agentLogo as an image data URL (null clears it).");
    }
    const next: Array<{ key: string; value: string | null }> = [];
    for (const { field, alt, key } of BRANDING_KEYS) {
      if (!(field in body) && !(alt in body)) continue;
      const value = field in body ? body[field] : body[alt];
      if (value === null || value === "") {
        next.push({ key, value: null });
        continue;
      }
      const checked = validateLogoDataUrl(value);
      if (!checked.ok) throw err(400, "validation_failed", checked.message);
      next.push({ key, value: checked.value });
    }
    for (const { key, value } of next) {
      if (value === null) {
        const { error } = await service.from("app_settings").delete().eq("key", key);
        if (error) throw error;
      } else {
        const { error } = await service.from("app_settings").upsert({
          key, value, updated_at: new Date().toISOString(),
        });
        if (error) throw error;
      }
    }
    return json(200, await getBranding(service));
  }

  return methodNotAllowed("GET, PUT");
}

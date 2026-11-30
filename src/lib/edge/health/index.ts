// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — health Edge Function.
// GET, no auth. Returns the port version + what is live, honestly.
import { json } from "../_shared/http.ts";
import { serve } from "../_shared/entry.ts";

export const PORT_VERSION = "ak-stage2-core";
export const PORT_VERSION_NUMBER = "0.2.0";

export function healthBody(): Record<string, unknown> {
  return {
    ok: true,
    port: "supabase",
    portVersion: PORT_VERSION,
    version: PORT_VERSION_NUMBER,
    stage: "§AK Stage 2 — core port (Phase 0 + Phase 1 + Phase 2)",
    live: [
      "health",
      "auth-bridge",
      "chat (KB + local-action + keyed-provider API fallback)",
      "prices (board + crypto + silver + oil)",
      "plans (list + limits; checkout 501 payment_unavailable)",
      "admin-bootstrap (one-time first admin)",
    ],
    notLive: [
      "local-model (Ollama) — honestly unavailable on Supabase; there is no GPU, no long-lived process, no model download",
      "Phase 3: feature manager, social/WhatsApp/YouTube, business/store/games, the 118 admin routes, pg_cron jobs",
      "full 909-fact KB — starter set only (12 facts) until the remaining seeds are migrated",
    ],
    localModel: "unavailable",
    timestamp: new Date().toISOString(),
  };
}

export async function handleHealth(req: Request): Promise<Response> {
  if (req.method !== "GET") {
    return json(405, { error: { code: "method_not_allowed", message: "Use GET." } });
  }
  return json(200, healthBody());
}


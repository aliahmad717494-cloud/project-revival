// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — health Edge Function.
// GET, no auth. Returns the port version + what is live, honestly.
//
// Batch A (Lovable-repo completion round, 1 Dec 2026): removed the
// dangling `serve` import (_shared/entry.ts exports only
// createClients/handleRequest; the Deno serve() wrapper was stripped
// but the import line was left — a latent link error). Inventory
// text corrected the same round: 668 API routes (not 118), no
// pg_cron claim (Supabase Free has no pg_cron — cache refresh runs
// via an external scheduler), and the KB is a starter set only
// (12 facts), not the full 909-fact KB.
import { json } from "../_shared/http.ts";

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
      "Phase 3: feature manager, social/WhatsApp/YouTube, business/store/games, the 668 API routes (Node-only; not ported), scheduled cache refresh via an external scheduler (Supabase has no pg_cron on the Free tier)",
      "knowledge base — starter set only (12 facts); the full 909-fact KB is not migrated",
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

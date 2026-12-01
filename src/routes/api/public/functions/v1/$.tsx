import { createFileRoute } from "@tanstack/react-router";

// Hosts the source project's Supabase Edge Functions (src/lib/edge) as one
// same-origin route: /api/public/functions/v1/<function>/<rest>. Each handler
// does its own auth (JWT bearer, admin check or shared secret) exactly as before.
async function dispatch({ request, params }: { request: Request; params: { _splat?: string } }) {
  const splat = params._splat ?? "";
  const name = splat.split("/")[0] ?? "";
  const incoming = new URL(request.url);
  const url = `https://edge.local/functions/v1/${splat}${incoming.search}`;
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const req = new Request(url, {
    method: request.method,
    headers: request.headers,
    ...(hasBody ? { body: await request.arrayBuffer() } : {}),
  });
  const { handleRequest } = await import("@/lib/edge/_shared/entry.ts");
  switch (name) {
    case "health": {
      const m = await import("@/lib/edge/health/index.ts");
      return m.handleHealth(req);
    }
    case "username-claim": {
      const m = await import("@/lib/edge/username-claim/index.ts");
      return m.serveUsernameClaim(req);
    }
    case "admin-accounts": {
      const m = await import("@/lib/edge/admin-accounts/index.ts");
      return handleRequest(req, m.handleAdminAccounts);
    }
    case "admin-bootstrap": {
      const m = await import("@/lib/edge/admin-bootstrap/index.ts");
      return handleRequest(req, m.handleAdminBootstrap);
    }
    case "auth-bridge": {
      const m = await import("@/lib/edge/auth-bridge/index.ts");
      return handleRequest(req, m.handleAuthBridge);
    }
    case "auth-guard": {
      const m = await import("@/lib/edge/auth-guard/index.ts");
      return handleRequest(req, m.handleAuthGuard);
    }
    case "briefing": {
      const m = await import("@/lib/edge/briefing/index.ts");
      return handleRequest(req, m.handleBriefing);
    }
    case "cache-refresh": {
      const m = await import("@/lib/edge/cache-refresh/index.ts");
      return handleRequest(req, (r, c) => m.handleCacheRefresh(r, c));
    }
    case "chat": {
      const m = await import("@/lib/edge/chat/index.ts");
      return handleRequest(req, m.handleChat);
    }
    case "feedback": {
      const m = await import("@/lib/edge/feedback/index.ts");
      return handleRequest(req, m.handleFeedback);
    }
    case "plans": {
      const m = await import("@/lib/edge/plans/index.ts");
      return handleRequest(req, m.handlePlans);
    }
    case "prices": {
      const m = await import("@/lib/edge/prices/index.ts");
      return handleRequest(req, m.handlePrices);
    }
    case "admin": {
      // Collision (Batch B vs Batch C, resolved by the coordinator):
      // /admin/verification and /admin/moderation/* belong to the
      // community handler, every other /admin/* path belongs to the
      // multiplexed admin function. One case can only route to one
      // handler, so split on the SECOND segment here. handleCommunity
      // strips either mount prefix itself (community|admin), and
      // handleAdmin strips the /functions/v1/admin/ prefix.
      const second = splat.split("/")[1] ?? "";
      if (second === "verification" || second === "moderation") {
        const m = await import("@/lib/edge/community/index.ts");
        return handleRequest(req, m.handleCommunity);
      }
      const m = await import("@/lib/edge/admin/index.ts");
      return handleRequest(req, m.handleAdmin);
    }
    case "branding": {
      const m = await import("@/lib/edge/branding/index.ts");
      return handleRequest(req, m.handleBranding);
    }
    case "chat-history": {
      const m = await import("@/lib/edge/chat-history/index.ts");
      return handleRequest(req, m.handleChatHistory);
    }
    case "clients-export": {
      const m = await import("@/lib/edge/clients-export/index.ts");
      return handleRequest(req, m.handleClientsExport);
    }
    case "community": {
      const m = await import("@/lib/edge/community/index.ts");
      return handleRequest(req, m.handleCommunity);
    }
    case "data-export": {
      const m = await import("@/lib/edge/data-export/index.ts");
      return handleRequest(req, m.handleDataExport);
    }
    case "feature-registry": {
      const m = await import("@/lib/edge/feature-registry/index.ts");
      return handleRequest(req, m.handleFeatureRegistry);
    }
    case "features": {
      // Alias (Batch C): the frontend calls GET /features/visible,
      // so the first segment is "features", not "feature-registry".
      // Same handler — handleFeatureRegistry strips both the
      // /feature-registry and /features prefixes itself.
      const m = await import("@/lib/edge/feature-registry/index.ts");
      return handleRequest(req, m.handleFeatureRegistry);
    }
    case "knowledge-admin": {
      const m = await import("@/lib/edge/knowledge-admin/index.ts");
      return handleRequest(req, m.handleKnowledgeAdmin);
    }
    case "limits": {
      const m = await import("@/lib/edge/limits/index.ts");
      return handleRequest(req, m.handleLimits);
    }
    case "pages": {
      const m = await import("@/lib/edge/pages/index.ts");
      return handleRequest(req, m.handlePages);
    }
    case "seed": {
      const m = await import("@/lib/edge/seed/index.ts");
      return handleRequest(req, m.handleSeed);
    }
    case "usage-events": {
      const m = await import("@/lib/edge/usage-events/index.ts");
      return handleRequest(req, m.handleUsageEvents);
    }
    default:
      return Response.json({ error: { code: "not_found", message: "Unknown function." } }, { status: 404 });
  }
}

export const Route = createFileRoute("/api/public/functions/v1/$")({
  server: {
    handlers: {
      GET: dispatch,
      POST: dispatch,
      PUT: dispatch,
      PATCH: dispatch,
      DELETE: dispatch,
      OPTIONS: dispatch,
    },
  },
});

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

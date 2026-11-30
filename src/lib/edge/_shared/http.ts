// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — shared HTTP + error helpers.
//
// CORS (finalization, 21 Nov 2026) — WHY these headers exist, and
// why they are `*` with NO credentials mode:
//   The Edge Functions are called from a browser on a DIFFERENT
//   origin (the Lovable-hosted frontend) than *.supabase.co. Without
//   CORS headers every browser fetch fails at the preflight — the
//   functions were unreachable from the web app at all, even though
//   the same calls work from curl. That was a real bug in the port.
//   Auth on this path is Bearer JWT (Authorization header, see
//   auth.ts) — NOT cookies — so no credentialed CORS is needed or
//   wanted: `Access-Control-Allow-Origin: *` lets any web origin
//   call the functions, but every protected function still requires
//   a valid Supabase JWT; a browser without a token gets 401 exactly
//   as curl without a token does, so CORS adds no attack surface.
//   admin-bootstrap stays one-time (409 after the first admin) and
//   still requires the Ali-supplied password. Do NOT add
//   Access-Control-Allow-Credentials here — there is no cookie
//   session on this path to carry (see the cross-origin cookie
//   sign-in limitation in docs/SUPABASE-PORT.md).
export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

/** True for a CORS preflight request (OPTIONS + the preflight header). */
export function isPreflightRequest(req: Request): boolean {
  return req.method === "OPTIONS";
}

/** The 204 answer to a CORS preflight. Carries the CORS headers. */
export function corsPreflightResponse(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export class HttpError extends Error {
  status: number;
  code: string;
  extra: Record<string, unknown>;
  constructor(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function err(status: number, code: string, message: string, extra: Record<string, unknown> = {}): HttpError {
  return new HttpError(status, code, message, extra);
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    // CORS headers ride on EVERY response (success and error alike)
    // so a browser caller can always read the body it got.
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS_HEADERS },
  });
}

export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) {
    return json(e.status, { error: { code: e.code, message: e.message, ...e.extra } });
  }
  console.error(e);
  return json(500, { error: { code: "internal_error", message: "Something went wrong." } });
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
    return {};
  } catch {
    return {};
  }
}

export function methodNotAllowed(allowed: string): Response {
  return json(405, { error: { code: "method_not_allowed", message: `Use ${allowed}.` } });
}

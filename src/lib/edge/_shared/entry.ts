// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — per-function entrypoint helpers.
//
// Env (Edge Function secrets / Supabase-provided):
//   SUPABASE_URL, SUPABASE_ANON_KEY — provided by Supabase.
//   SUPABASE_SERVICE_ROLE_KEY — Edge Function secret. Bypasses RLS.
//     NEVER in frontend code, NEVER in this repo.
//   CMC_API_KEY_1/2/3, GEMINI_API_KEY, OPENAI_API_KEY,
//   GROQ_API_KEY — provider keys, Edge Function secrets only.
import { createClient } from "@supabase/supabase-js";
import { createDb } from "./db.ts";
import { corsPreflightResponse, errorResponse, isPreflightRequest } from "./http.ts";
import type { Db } from "./types.ts";
import type { SupabaseAuthLike } from "./auth.ts";

export interface Clients {
  db: Db;
  auth: SupabaseAuthLike;
  env: (name: string) => string | undefined;
}

export function createClients(): Clients {
  const env = (name: string): string | undefined => (name === "SUPABASE_ANON_KEY" ? (process.env["SUPABASE_ANON_KEY"] ?? process.env["SUPABASE_PUBLISHABLE_KEY"]) : process.env[name]);
  const url = env("SUPABASE_URL");
  const anonKey = env("SUPABASE_ANON_KEY");
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) {
    throw new Error("Supabase is not configured: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY must be set as Edge Function secrets.");
  }
  const anon = createClient(url, anonKey);
  const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  return {
    db: createDb(anon, service),
    auth: {
      getUser: async (token: string) => {
        const { data, error } = await anon.auth.getUser(token);
        return { user: data?.user ? { id: data.user.id, email: data.user.email ?? null } : null, error };
      },
    },
    env,
  };
}

/**
 * One request through the standard pipeline, without Deno.serve —
 * the unit-testable core of serve(). A CORS preflight (OPTIONS) is
 * answered 204 BEFORE clients are built, so it succeeds even when
 * Supabase env is missing (the real request then fails honestly);
 * anything else builds clients once and maps thrown HttpErrors to
 * JSON responses. `clientsFactory` is a test seam (defaults to the
 * real createClients).
 */
export async function handleRequest(
  req: Request,
  handler: (req: Request, clients: Clients) => Promise<Response>,
  clientsFactory: () => Clients = createClients,
): Promise<Response> {
  if (isPreflightRequest(req)) return corsPreflightResponse();
  try {
    const clients = clientsFactory();
    return await handler(req, clients);
  } catch (e) {
    return errorResponse(e);
  }
}


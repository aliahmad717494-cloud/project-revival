// @ts-nocheck
/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * Base URL of the Node API (chat, tools, features, registry, plans,
   * admin). Same-origin default '/api/v1' (local dev: the Vite proxy
   * forwards /api to the local chat server on 127.0.0.1:8787).
   * On Lovable, set this to the hosted backend's address, e.g.
   * https://api.example.com/api/v1 — never hardcode a production URL
   * in source. See src/modules/config.ts.
   */
  readonly VITE_API_BASE_URL?: string;
  /**
   * Supabase project URL, provided by Lovable when Supabase is
   * connected to the Lovable project (Lovable → Integrations →
   * Supabase). Unset = Supabase Auth is unavailable; the auth UI says
   * so honestly instead of faking a login. Never invent a value.
   */
  readonly VITE_SUPABASE_URL?: string;
  /**
   * Supabase anonymous (publishable) key, provided by Lovable alongside
   * VITE_SUPABASE_URL. This is the public anon key, safe to ship in the
   * frontend build; it is NOT the service-role key (never put a
   * service-role key in the frontend).
   */
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

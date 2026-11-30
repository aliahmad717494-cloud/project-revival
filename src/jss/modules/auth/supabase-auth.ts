// @ts-nocheck
/**
 * Supabase Auth — Phase 5 Android rebuild (22 Nov 2026).
 *
 * CANONICAL COPY (Phase 6 Shared Consistency, 22 Nov 2026): this file
 * in the MAIN project is the one source of truth for Supabase Auth.
 * The Lovable package carries a byte-identical copy, kept in step by
 * `scripts/sync-shared.mjs` (`npm run sync:shared`) — never edit the
 * package copy by hand; edit here and sync. Origin: Lovable round §AH
 * Stream 8, 20 Nov 2026, ported into the main project in Phase 5 with
 * the JWT-attach additions below. The two trees share the same
 * relative imports (`../ai/settings-api`, `../config`), so the copy is
 * verbatim — no path rewriting.
 *
 * On Lovable, authentication is Supabase Auth (Lovable's built-in
 * auth, "Lovable Cloud"): Lovable connects a Supabase project to the
 * Lovable project and provides VITE_SUPABASE_URL +
 * VITE_SUPABASE_ANON_KEY as environment variables. Supabase sends the
 * confirmation email and confirms the address — no code here sends
 * email, and no credential is invented.
 *
 * This module is the ONLY place that talks to Supabase Auth:
 *   - signup: name + email + password (the name is stored in the
 *     user's metadata so the assistant can address the owner by it,
 *     the same as the Node signup collects it). When Supabase email
 *     confirmation is on, signUp returns a user with NO session until
 *     the user clicks the link in the confirmation email — the caller
 *     must show the honest "check your email" state (see
 *     `needsEmailConfirmation`) instead of pretending the user is
 *     signed in.
 *   - sign-in: email + password (signInWithPassword).
 *   - session restore: the Supabase client persists its session in
 *     the browser (localStorage) and refreshes it automatically.
 *
 * When Supabase is NOT configured (env vars unset — e.g. a standalone
 * build, or before Ali connects Supabase in Lovable), every function
 * here refuses honestly: getSupabaseClient() returns null and the
 * sign-up/sign-in functions throw an error whose message says to
 * connect Supabase in Lovable. The Login/Signup pages then fall back
 * to the self-hosted Node auth (POST /api/v1/auth/…) or show the
 * honest unavailable state — never a fake login.
 *
 * This does NOT replace the Node auth (Stream 4, self-hosted/app
 * path): the two paths coexist. Supabase Auth is the identity on
 * Lovable; the Node backend keeps its own cookie+CSRF session for the
 * self-hosted path. A Supabase user is NOT automatically a Node user:
 * Node API calls still need the Node session (or a hosted backend
 * that accepts the Supabase JWT — the chat client attaches it, see
 * getSupabaseAuthHeaders below).
 *
 * Phase 5 additions (this rebuild — the JWT-attach half of the §3.4
 * decision, settled as Supabase Auth JWT):
 *   - getSupabaseAccessToken(): the current session's access token,
 *     or null when nobody is signed in via Supabase. Never throws.
 *   - getSupabaseAuthHeaders(baseUrl): `{ Authorization: 'Bearer …' }`
 *     ONLY when the API base IS the Supabase Edge Functions URL AND a
 *     session token exists; `{}` otherwise. The token is never sent to
 *     a Node/self-hosted backend. Used by the chat HTTP client.
 *
 * Verification + Repair round, Stream S1 — AUTH (22 Nov 2026):
 * the UI integration is now wired (LoginPage / SignupPage /
 * App.tsx), plus:
 *   - refreshSupabaseSession(): explicit token refresh (the client
 *     also refreshes automatically via autoRefreshToken).
 *   - subscribeSupabaseAuthChange(): session events (sign-in,
 *     token refresh, sign-out) so App can restore/clear the user.
 *   - fetchSupabaseServerProfile(): the server-verified profile
 *     (incl. role) from the auth-bridge Edge Function — the role
 *     that decides AdminGate comes from the server, never from the
 *     JWT-mapped profile alone (which is always role 'user').
 *   - supabaseSignUp() accepts an optional locationCountry, stored
 *     in the user's metadata (the §AI signup location rule).
 *
 * NOT wired here (separate workstream): the live Supabase project
 * (create project, run migrations, deploy the 6 Edge Functions, set
 * secrets, create the first admin). Until those land, authenticated
 * Supabase calls fail honestly with 401 — never a fake success. No
 * live Supabase project exists yet, so nothing here has been
 * live-tested against one.
 */

import { createClient, type SupabaseClient, type User as SupabaseUser } from '@supabase/supabase-js';
import { getSupabaseConfig, getSupabaseFunctionsBase, isSupabaseBackend } from '../config';
import type { UserProfile } from '../ai/settings-api';

export const SUPABASE_NOT_CONFIGURED_MESSAGE =
  'Login is not available here yet — connect Supabase in Lovable (Integrations → Supabase) to enable sign-in.';

/** Storage key for the persisted Supabase session (browser localStorage). */
const SUPABASE_STORAGE_KEY = 'jss-supabase-auth';

let cachedClient: SupabaseClient | null | undefined;

/**
 * The Supabase client, or null when Supabase is not configured (or the
 * client could not be created). Never throws; never invents a config.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (cachedClient !== undefined) return cachedClient;
  const config = getSupabaseConfig();
  if (config === null) {
    cachedClient = null;
    return null;
  }
  try {
    cachedClient = createClient(config.url, config.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        storageKey: SUPABASE_STORAGE_KEY,
      },
    });
  } catch {
    cachedClient = null;
  }
  return cachedClient;
}

/** Test seam: forget the cached client (e.g. after the env changes). */
export function resetSupabaseClientForTests(): void {
  cachedClient = undefined;
}

/**
 * Map a Supabase user to the app's UserProfile shape (the same shape
 * the Node /api/v1/auth routes return, so the rest of the app does not
 * care which auth path signed the user in). Supabase users are always
 * role 'user' — the admin account is created only through the Node
 * first-run setup flow, never through Supabase signup.
 */
export function supabaseUserToProfile(user: SupabaseUser): UserProfile {
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const name =
    typeof metadata.name === 'string' && metadata.name.length > 0
      ? metadata.name
      : typeof metadata.full_name === 'string' && metadata.full_name.length > 0
        ? metadata.full_name
        : null;
  const createdAt = user.created_at ? Date.parse(user.created_at) : NaN;
  return {
    id: user.id,
    email: user.email ?? '',
    name,
    role: 'user',
    createdAt: Number.isNaN(createdAt) ? null : createdAt,
    lastSeenAt: user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : null,
  };
}

export interface SupabaseSignUpResult {
  /** The signed-in profile — null when email confirmation is pending. */
  profile: UserProfile | null;
  /**
   * True when Supabase created the user but did NOT return a session:
   * the confirmation email is on its way and the user must click its
   * link before they can sign in. The caller shows "check your email".
   */
  needsEmailConfirmation: boolean;
}

/**
 * Sign up with Supabase Auth: name + email + password. The name is
 * stored in the user's metadata. `opts.locationCountry` (the §AI
 * signup location rule) is stored in the metadata too, so the
 * country survives on the Supabase path. Throws an Error with
 * Supabase's message on failure, or SUPABASE_NOT_CONFIGURED_MESSAGE
 * when Supabase is not connected.
 */
export async function supabaseSignUp(
  name: string,
  email: string,
  password: string,
  opts: { locationCountry?: string } = {},
): Promise<SupabaseSignUpResult> {
  const client = getSupabaseClient();
  if (client === null) throw new Error(SUPABASE_NOT_CONFIGURED_MESSAGE);
  const redirectTo =
    typeof window !== 'undefined' && typeof window.location !== 'undefined'
      ? window.location.origin
      : undefined;
  const metadata: Record<string, string> = { name: name.trim() };
  if (typeof opts.locationCountry === 'string' && opts.locationCountry.trim()) {
    metadata.country = opts.locationCountry.trim().toUpperCase();
  }
  const { data, error } = await client.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      data: metadata,
      ...(redirectTo ? { emailRedirectTo: redirectTo } : {}),
    },
  });
  if (error) throw new Error(error.message);
  if (data.session && data.user) {
    return { profile: supabaseUserToProfile(data.user), needsEmailConfirmation: false };
  }
  if (data.user) {
    // User created, no session yet — email confirmation is pending.
    return { profile: null, needsEmailConfirmation: true };
  }
  // No user and no session: nothing was created; treat as pending
  // confirmation rather than inventing a success.
  return { profile: null, needsEmailConfirmation: true };
}

/**
 * Sign in with Supabase Auth: email + password. Throws an Error with
 * Supabase's message on failure (wrong password, unconfirmed email,
 * …), or SUPABASE_NOT_CONFIGURED_MESSAGE when Supabase is not
 * connected. A user who has not confirmed their email yet cannot sign
 * in — Supabase answers with an "Email not confirmed" error, shown
 * as-is.
 */
export async function supabaseSignIn(email: string, password: string): Promise<UserProfile> {
  const client = getSupabaseClient();
  if (client === null) throw new Error(SUPABASE_NOT_CONFIGURED_MESSAGE);
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw new Error(error.message);
  if (!data.user) throw new Error('Sign-in did not return a user. Please try again.');
  return supabaseUserToProfile(data.user);
}

/** Sign out of Supabase Auth. No-op when Supabase is not configured. */
export async function supabaseSignOut(): Promise<void> {
  const client = getSupabaseClient();
  if (client === null) return;
  try {
    await client.auth.signOut();
  } catch {
    /* Sign-out is best-effort; the local session is cleared by the client. */
  }
}

/**
 * Restore the persisted Supabase session (if any) and return the
 * signed-in user's profile, or null when nobody is signed in via
 * Supabase. Never throws.
 */
export async function getSupabaseSessionUser(): Promise<UserProfile | null> {
  const client = getSupabaseClient();
  if (client === null) return null;
  try {
    const { data, error } = await client.auth.getSession();
    if (error || !data.session?.user) return null;
    return supabaseUserToProfile(data.session.user);
  } catch {
    return null;
  }
}

/**
 * Explicitly refresh the Supabase session (the client also refreshes
 * automatically before expiry — `autoRefreshToken: true` — but an
 * explicit refresh is the recovery path when the app reopens after
 * the access token expired, e.g. after the device slept). Returns
 * the refreshed profile, or null when there is no refreshable
 * session. Never throws.
 */
export async function refreshSupabaseSession(): Promise<UserProfile | null> {
  const client = getSupabaseClient();
  if (client === null) return null;
  try {
    const { data, error } = await client.auth.refreshSession();
    if (error || !data.session?.user) return null;
    return supabaseUserToProfile(data.session.user);
  } catch {
    return null;
  }
}

export type SupabaseAuthEvent = 'SIGNED_IN' | 'SIGNED_OUT' | 'TOKEN_REFRESHED' | 'USER_UPDATED' | 'PASSWORD_RECOVERY' | string;

/**
 * Subscribe to Supabase Auth state changes. The callback receives
 * the event and the signed-in profile (null on SIGNED_OUT). Returns
 * an unsubscribe function. The subscription is how App.tsx learns
 * that the session was refreshed, or that the user signed out in
 * another tab — without it a stale session could linger on screen.
 * No-op (returns a no-op unsubscribe) when Supabase is not
 * configured. Never throws.
 */
export function subscribeSupabaseAuthChange(
  onChange: (event: SupabaseAuthEvent, profile: UserProfile | null) => void,
): () => void {
  const client = getSupabaseClient();
  if (client === null) return () => undefined;
  try {
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      onChange(_event, session?.user ? supabaseUserToProfile(session.user) : null);
    });
    return () => {
      try {
        data.subscription.unsubscribe();
      } catch {
        /* Unsubscribe is best-effort. */
      }
    };
  } catch {
    return () => undefined;
  }
}

/**
 * The server-verified profile for the current Supabase session,
 * from the auth-bridge Edge Function (POST /auth-bridge with the
 * JWT). The server reads the role from its own database
 * (`profiles.role` / `app_admins`) — this is the ONLY role the
 * AdminGate may trust on the Supabase path. The JWT-mapped profile
 * (`supabaseUserToProfile`) is always role 'user' and must never
 * open admin UI.
 *
 * Returns null on ANY failure (no Supabase config, no session, the
 * Edge Function unreachable, 401/403, bad payload) — the caller
 * then keeps the JWT-mapped profile (role 'user'), i.e. it fails
 * closed for admin. Never throws.
 */
export async function fetchSupabaseServerProfile(
  fetchFn: typeof fetch = fetch,
  opts: { name?: string | null; country?: string | null } = {},
): Promise<UserProfile | null> {
  try {
    const functionsBase = getSupabaseFunctionsBase();
    if (functionsBase === null) return null;
    const token = await getSupabaseAccessToken();
    if (token === null) return null;
    const res = await fetchFn(`${functionsBase}/auth-bridge`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(opts.name ? { name: opts.name } : {}),
        ...(opts.country ? { country: opts.country } : {}),
      }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      profile?: { id?: unknown; email?: unknown; name?: unknown; role?: unknown };
    };
    const p = body?.profile;
    if (!p || typeof p.id !== 'string' || typeof p.email !== 'string') return null;
    const role = p.role === 'admin' ? 'admin' : 'user';
    return {
      id: p.id,
      email: p.email,
      name: typeof p.name === 'string' ? p.name : null,
      role,
      createdAt: null,
      lastSeenAt: null,
    };
  } catch {
    return null;
  }
}

/**
 * The current Supabase session's access token (JWT), or null when
 * nobody is signed in via Supabase (or Supabase is not configured).
 * The token comes from the Supabase client's own persisted session —
 * it is never invented, never read from user input, and never logged.
 * Never throws.
 */
export async function getSupabaseAccessToken(): Promise<string | null> {
  const client = getSupabaseClient();
  if (client === null) return null;
  try {
    const { data, error } = await client.auth.getSession();
    if (error) return null;
    const token = data.session?.access_token;
    return typeof token === 'string' && token.length > 0 ? token : null;
  } catch {
    return null;
  }
}

/**
 * Authorization headers for an API call to `baseUrl` on the Supabase
 * path — the JWT-attach half of the §3.4 decision (Phase 5).
 *
 * Returns `{ Authorization: 'Bearer <Supabase JWT>' }` ONLY when both
 * hold: (a) `baseUrl` IS the Supabase Edge Functions URL
 * (`isSupabaseBackend`), and (b) a Supabase session token exists.
 * Otherwise `{}` — in particular the token is NEVER attached to a
 * Node/self-hosted backend, a same-origin call, or any other host.
 * The Edge Functions (chat, prices, plans, auth-bridge) require the
 * JWT; without it they answer 401 honestly, never a fake success.
 *
 * `getToken` is a test seam (defaults to the live session token).
 * Never throws.
 */
export async function getSupabaseAuthHeaders(
  baseUrl: string,
  getToken: () => Promise<string | null> = getSupabaseAccessToken,
): Promise<Record<string, string>> {
  try {
    if (!isSupabaseBackend(baseUrl)) return {};
    const token = await getToken();
    if (typeof token !== 'string' || token.length === 0) return {};
    return { Authorization: `Bearer ${token}` };
  } catch {
    return {};
  }
}

// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 follow-up — username-claim Edge Function (MASTER UPGRADE,
// Phase 10.3, 26 Nov 2026). SOURCE ONLY — NOT deployed, no Supabase
// project exists yet, and it must NOT be deployed without Ali's explicit
// authorization (same hold as migrations 0013–0015).
//
// Closes gap F8 from migration 0014: no Edge Function wrote the 0013
// tables, so the username rules (case-insensitive uniqueness, reserved
// names, shape checks) were UNENFORCED on Supabase. This function is
// the only writer of user_profiles.username on the Supabase path:
// direct insert/update on user_profiles must be revoked (see the
// deployment note at the bottom) so no client can claim a name by
// writing the table directly.
//
// It mirrors the Node rules exactly (server/lib/username.js +
// server/lib/user-profiles.js):
//   - Usernames: 3–30 chars, a-z0-9._-, start/end alphanumeric, no
//     "..", not all digits. Case-insensitive uniqueness (lower()).
//   - `494motors` is reserved FOR the admin account
//     (494motors@gmail.com) — only that email may claim it; no future
//     signup may take it first. NOTHING is auto-assigned.
//   - Change: at most one change per 30 days (username_changed_at).
//     Admin changes bypass the cooldown on Node; this function has NO
//     admin override in v1 (admin changes go through the Node admin
//     panel until a later version adds it — documented, not silent).
//   - Hold: a released username is held 90 days in username_history
//     before anyone else may claim it.
//   - The acting user comes ONLY from the validated JWT — never from
//     a body/query `email` field.
//
// Routes (path suffix after /functions/v1/username-claim):
//   POST /claim        { username, displayName?, bio?, visibility? }
//   POST /change       same body (30-day cooldown enforced)
//   GET  /availability?username=   — { code: 'available' | 'username_taken' | 'invalid' | 'reserved' }
// Errors use the shared { error: { code, message } } shape; a taken
// name is 409 `username_taken`, an invalid name 400 `validation_failed`.
//
// DEPLOYMENT (do NOT run without Ali's approval):
//   1. `supabase functions deploy username-claim` (needs a project).
//   2. Set SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY
//      as Edge Function secrets (service key bypasses RLS — it NEVER
//      leaves the runtime, never frontend code, never this repo).
//   3. Revoke direct client writes on user_profiles.username so this
//      function is the only writer (see the commented SQL at the end
//      of this file — run it only as part of the deployment).
import { createClient } from "@supabase/supabase-js";
import { err, errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";

/** The single admin email (provided by Ali, 17 Nov 2026). */
export const ADMIN_EMAIL = "494motors@gmail.com";
export const RESERVED_USERNAME = "494motors";
export const USERNAME_CHANGE_COOLDOWN_DAYS = 30;
export const USERNAME_HOLD_DAYS = 90;

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/;

/** Lowercase + trim, exactly like Node's normalizeUsername. */
export function normalizeUsername(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

/**
 * Validate a username shape + reserved-name rule.
 * Returns { ok: true, username } or { ok: false, code, message }.
 * code is 'invalid' | 'reserved' | 'all_digits' — the same codes
 * Node returns (username.js), so the client can reuse its messages.
 */
export function validateUsernameClaim(raw: unknown, forEmail: string): { ok: true; username: string } | { ok: false; code: string; message: string } {
  const username = normalizeUsername(raw);
  if (!username) return { ok: false, code: "invalid", message: "Choose a username." };
  if (username.length < 3 || username.length > 30) {
    return { ok: false, code: "invalid", message: "Usernames are 3–30 characters." };
  }
  if (!USERNAME_RE.test(username) || username.includes("..")) {
    return { ok: false, code: "invalid", message: "Use lowercase letters, numbers, dots, underscores and hyphens — starting and ending with a letter or number, no double dots." };
  }
  if (/^\d+$/.test(username)) {
    return { ok: false, code: "all_digits", message: "A username cannot be all digits." };
  }
  if (username === RESERVED_USERNAME && forEmail.toLowerCase() !== ADMIN_EMAIL) {
    return { ok: false, code: "reserved", message: "That username is reserved." };
  }
  return { ok: true, username };
}

/** Display-name rule (Node: 1–50 chars, no control characters). */
export function validateDisplayNameClaim(raw: unknown): { ok: true; displayName: string | null } | { ok: false; code: string; message: string } {
  if (raw === undefined || raw === null || raw === "") return { ok: true, displayName: null };
  if (typeof raw !== "string") return { ok: false, code: "invalid", message: "Display name must be a string." };
  const displayName = raw.trim().replace(/\s+/g, " ");
  if (!displayName) return { ok: true, displayName: null };
  if (displayName.length > 50) return { ok: false, code: "invalid", message: "Display names are at most 50 characters." };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(displayName)) return { ok: false, code: "invalid", message: "A display name cannot contain control characters." };
  return { ok: true, displayName };
}

export interface UsernameProfileRow {
  user_id: string;
  username: string | null;
  display_name: string | null;
  bio: string | null;
  visibility: string | null;
  username_changed_at: string | null;
}

/** Minimal Supabase client surface this function needs (test seam). */
export interface UsernameClaimStore {
  getProfile(userId: string): Promise<UsernameProfileRow | null>;
  findByUsernameLower(username: string): Promise<{ user_id: string } | null>;
  heldUntil(username: string, now: Date): Promise<string | null>;
  upsertProfile(userId: string, patch: Record<string, unknown>): Promise<UsernameProfileRow>;
  recordRelease(username: string, userId: string, holdUntil: Date): Promise<void>;
  /** S-3 (28 Nov 2026): service-role read of profiles.status; no
   * profile row = 'active'. A suspended user is refused on ALL routes. */
  getAccountStatus(userId: string): Promise<"active" | "suspended">;
}

function daysBetween(a: Date, b: Date): number {
  return Math.floor((b.getTime() - a.getTime()) / (24 * 60 * 60 * 1000));
}

async function handleClaim(
  store: UsernameClaimStore,
  user: { id: string; email: string },
  body: Record<string, unknown>,
  isChange: boolean,
): Promise<Response> {
  const checked = validateUsernameClaim(body.username, user.email);
  if (!checked.ok) throw err(400, checked.code, checked.message);
  const display = validateDisplayNameClaim(body.displayName);
  if (!display.ok) throw err(400, display.code, display.message);
  const bio = typeof body.bio === "string" ? body.bio.trim().slice(0, 500) || null : null;
  const visibility = body.visibility === "public" ? "public" : "private";
  const now = new Date();
  const profile = await store.getProfile(user.id);
  if (isChange) {
    if (!profile || !profile.username) throw err(400, "invalid", "Claim a username first — there is nothing to change yet.");
    if (profile.username.toLowerCase() === checked.username) {
      throw err(400, "invalid", "That is already your username.");
    }
    if (profile.username_changed_at) {
      const changedAt = new Date(profile.username_changed_at);
      if (daysBetween(changedAt, now) < USERNAME_CHANGE_COOLDOWN_DAYS) {
        throw err(400, "username_cooldown", "You can change your username once every 30 days.");
      }
    }
  } else if (profile && profile.username) {
    throw err(409, "username_taken", "You already have a username — use /change to change it.");
  }
  const takenBy = await store.findByUsernameLower(checked.username);
  if (takenBy && takenBy.user_id !== user.id) throw err(409, "username_taken", "That username is already taken.");
  const held = await store.heldUntil(checked.username, now);
  if (held) throw err(409, "username_taken", "That username was recently released and is held for 90 days.");
  const previous = profile?.username ?? null;
  const updated = await store.upsertProfile(user.id, {
    username: checked.username,
    display_name: display.displayName,
    bio,
    visibility,
    username_changed_at: now.toISOString(),
  });
  if (isChange && previous && previous.toLowerCase() !== checked.username) {
    const holdUntil = new Date(now.getTime() + USERNAME_HOLD_DAYS * 24 * 60 * 60 * 1000);
    await store.recordRelease(previous.toLowerCase(), user.id, holdUntil);
  }
  return json(200, {
    profile: {
      username: updated.username,
      displayName: updated.display_name,
      bio: updated.bio,
      visibility: updated.visibility,
    },
    usernameChanged: isChange,
  });
}

async function handleAvailability(store: UsernameClaimStore, usernameRaw: string | null, email: string): Promise<Response> {
  const checked = validateUsernameClaim(usernameRaw, email);
  if (!checked.ok) return json(200, { code: checked.code, available: false, message: checked.message });
  const takenBy = await store.findByUsernameLower(checked.username);
  if (takenBy) return json(200, { code: "username_taken", available: false });
  const held = await store.heldUntil(checked.username, new Date());
  if (held) return json(200, { code: "username_taken", available: false, message: "That username was recently released and is held for 90 days." });
  return json(200, { code: "available", available: true });
}

export function createUsernameClaimStore(service: any): UsernameClaimStore {
  return {
    async getProfile(userId) {
      const { data, error } = await service.from("user_profiles").select("*").eq("user_id", userId).maybeSingle();
      if (error) throw err(503, "service_unavailable", "Could not read your profile.");
      return (data as UsernameProfileRow | null) ?? null;
    },
    async findByUsernameLower(username) {
      const { data, error } = await service.from("user_profiles").select("user_id").ilike("username", username).maybeSingle();
      if (error) throw err(503, "service_unavailable", "Could not check that username.");
      return (data as { user_id: string } | null) ?? null;
    },
    async heldUntil(username, now) {
      const { data, error } = await service.from("username_history").select("hold_until").eq("username", username).gt("hold_until", now.toISOString()).order("hold_until", { ascending: false }).limit(1).maybeSingle();
      if (error) throw err(503, "service_unavailable", "Could not check the username hold.");
      return (data as { hold_until: string } | null)?.hold_until ?? null;
    },
    async upsertProfile(userId, patch) {
      const { data, error } = await service.from("user_profiles").upsert({ user_id: userId, ...patch }, { onConflict: "user_id" }).select("*").single();
      if (error) throw err(503, "service_unavailable", "Could not save your profile.");
      return data as UsernameProfileRow;
    },
    async recordRelease(username, userId, holdUntil) {
      const now = new Date();
      const { error } = await service.from("username_history").insert({
        username, user_id: userId, released_at: now.toISOString(), hold_until: holdUntil.toISOString(), created_at: now.toISOString(),
      });
      if (error) throw err(503, "service_unavailable", "Could not record the released username.");
    },
    async getAccountStatus(userId) {
      const { data, error } = await service.from("profiles").select("status").eq("id", userId).maybeSingle();
      if (error) throw err(503, "service_unavailable", "Could not check your account status.");
      return (data as { status?: string } | null)?.status === "suspended" ? "suspended" : "active";
    },
  };
}

export async function handleUsernameClaim(
  req: Request,
  clients: { auth: { getUser(token: string): Promise<{ user: { id: string; email?: string | null } | null; error: unknown }> }; store: UsernameClaimStore },
): Promise<Response> {
  try {
    return await handleUsernameClaimInner(req, clients);
  } catch (e) {
    return errorResponse(e);
  }
}

async function handleUsernameClaimInner(
  req: Request,
  clients: { auth: { getUser(token: string): Promise<{ user: { id: string; email?: string | null } | null; error: unknown }> }; store: UsernameClaimStore },
): Promise<Response> {
  const url = new URL(req.url);
  const suffix = url.pathname.replace(/^\/functions\/v1\/username-claim\/?/, "").replace(/^\//, "");
  const header = req.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) throw err(401, "unauthenticated", "Sign in to continue.");
  const { user, error } = await clients.auth.getUser(token);
  if (error || !user) throw err(401, "unauthenticated", "Sign in to continue.");
  const email = typeof user.email === "string" ? user.email.toLowerCase() : "";
  // S-3 (28 Nov 2026): this function validates the JWT with its own
  // anon client, bypassing requireAuth, so S-1 does not cover it. A
  // suspended user is refused on ALL three routes (claim, change,
  // availability) before any other work.
  if ((await clients.store.getAccountStatus(user.id)) === "suspended") {
    throw err(403, "account_suspended", "This account has been suspended. Please contact the admin.");
  }
  if (req.method === "GET" && suffix === "availability") {
    return handleAvailability(clients.store, url.searchParams.get("username"), email);
  }
  if (req.method === "POST" && (suffix === "claim" || suffix === "change")) {
    const body = await readJson(req);
    return handleClaim(clients.store, { id: user.id, email }, body as Record<string, unknown>, suffix === "change");
  }
  return methodNotAllowed("GET, POST");
}

export async function serveUsernameClaim(req: Request): Promise<Response> {
  {
    try {
      if (req.method === "OPTIONS") {
        const { corsPreflightResponse } = await import("../_shared/http.ts");
        return corsPreflightResponse();
      }
      const url = process.env["SUPABASE_URL"];
      const anonKey = (process.env["SUPABASE_ANON_KEY"] ?? process.env["SUPABASE_PUBLISHABLE_KEY"]);
      const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
      if (!url || !anonKey || !serviceKey) {
        return errorResponse(err(503, "service_unavailable", "Supabase is not configured for this function."));
      }
      const anon = createClient(url, anonKey);
      const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
      return await handleUsernameClaim(req, {
        auth: {
          getUser: async (token: string) => {
            const { data, error } = await anon.auth.getUser(token);
            return { user: data?.user ? { id: data.user.id, email: data.user.email ?? null } : null, error };
          },
        },
        store: createUsernameClaimStore(service),
      });
    } catch (e) {
      return errorResponse(e);
    }
  }
}


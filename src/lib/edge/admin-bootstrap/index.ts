// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — admin-bootstrap Edge Function.
// POST, NO auth (one-time setup). Creates the FIRST admin only.
//
// BINDING RULE (Ali, 21 Nov 2026 ~06:48 PKT): ONE admin email +
// password EVERYWHERE. The admin email is 494motors@gmail.com and
// the password is the one Ali chose himself. This function accepts
// the email + password SUPPLIED BY ALI AT SETUP TIME — the same
// credentials as the Node first-run setup — and NEVER invents,
// seeds, defaults, or hardcodes any admin email or password:
//   * email MUST be 494motors@gmail.com — anything else is refused.
//   * password MUST be 8–15 chars (Ali, 24 Nov 2026 ~16:21 PKT;
//     supersedes the 8–20 rule from the same day and the earlier
//     N13 9–15 rule), supplied by Ali in the request.
//   * NO fallback values, NO example credentials, NO password value
//     stored/logged/returned anywhere (not in a file, doc, log,
//     test, migration, or report).
//   * The function REFUSES (409 admin_already_exists) if any admin
//     already exists — bootstrap closes after the first admin.
//   * F2 FIX (28 Nov 2026, security audit): the function is gated by
//     a shared bootstrap token — Edge Function secret
//     ADMIN_BOOTSTRAP_TOKEN — compared timing-safely (SHA-256 +
//     constant-time byte compare, same pattern as the Node
//     verifyBootstrapToken). The token is checked FIRST, before the
//     email/password checks and before the admin-exists check, and
//     the function fails closed with 401 when the secret is unset
//     or the presented token does not match. No distinction is made
//     between "secret unset" and "wrong token" (no oracle). The
//     token is NEVER a default, NEVER in code, and NEVER logged or
//     returned. Ali sets it once in the Supabase dashboard → Edge
//     Functions → Secrets (or `supabase secrets set
//     ADMIN_BOOTSTRAP_TOKEN=<long-random-string>`) and sends it as
//     `bootstrap_token` in the same POST body; see supabase/README.md
//     § "How Ali runs it" steps 4 and 6.
//   * The Supabase Auth user created here is the SAME identity
//     (494motors@gmail.com) as the Node admin, so the one login
//     works on both paths. The two paths do NOT share a stored
//     password — Ali enters the same password on each path himself.
//
// How Ali runs it (see supabase/README.md § "First admin"):
//   1. Set the ADMIN_BOOTSTRAP_TOKEN Edge Function secret.
//   2. Deploy this function.
//   3. POST {"email": "494motors@gmail.com", "password": "<ADMIN_PASSWORD_SET_BY_ALI>", "bootstrap_token": "<ADMIN_BOOTSTRAP_TOKEN>"}
//      once, from a private terminal (never in chat, never in a file).
//   4. Verify the 201 response, then never call it again — any later
//      call answers 409.
import { err, errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { serve, type Clients } from "../_shared/entry.ts";
import { ADMIN_EMAIL, validateAdminPassword } from "../_shared/types.ts";

/**
 * Timing-safe check of a presented bootstrap token against the
 * server-side secret (Edge Function secret ADMIN_BOOTSTRAP_TOKEN).
 * False when the secret is unset — bootstrap is then not configured
 * and every call fails closed. Same pattern as the Node
 * verifyBootstrapToken (SHA-256 both sides, constant-time compare);
 * Web Crypto here because Deno has no node:crypto timingSafeEqual.
 * Never throws for a missing/empty token.
 */
export async function verifyBootstrapToken(
  token: unknown,
  expected: string | undefined,
): Promise<boolean> {
  if (!expected || typeof token !== "string" || !token) return false;
  const data = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", data.encode(token)),
    crypto.subtle.digest("SHA-256", data.encode(expected)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export async function handleAdminBootstrap(req: Request, clients: Clients): Promise<Response> {
  try {
    if (req.method !== "POST") return methodNotAllowed("POST");
    const body = await readJson(req);

    // F2 gate FIRST: without the shared bootstrap token nothing else
    // is evaluated — no email/password check, no admin-exists check,
    // no information about whether an admin already exists.
    const tokenOk = await verifyBootstrapToken(
      body.bootstrap_token,
      clients.env("ADMIN_BOOTSTRAP_TOKEN"),
    );
    if (!tokenOk) {
      throw err(401, "unauthenticated", "A valid bootstrap token is required. Set the ADMIN_BOOTSTRAP_TOKEN Edge Function secret and send it as bootstrap_token.");
    }

    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = body.password;

    if (!email) throw err(400, "validation_failed", "An admin email is required.");
    if (email !== ADMIN_EMAIL) {
      throw err(400, "validation_failed", "Only the admin email can be bootstrapped. No other admin email exists.");
    }
    const pwError = validateAdminPassword(password);
    if (pwError) throw err(400, "validation_failed", pwError);

    // Bootstrap closes the moment the first admin exists.
    const existing = await clients.db.countAdmins();
    if (existing > 0) {
      throw err(409, "admin_already_exists", "An admin already exists — bootstrap is closed. Use the unified sign-in instead.");
    }

    // The password goes straight to Supabase Auth and nowhere else:
    // it is never stored, logged, or returned by this function.
    const { userId } = await clients.db.createAuthUser(email, password as string);
    await clients.db.createProfile({ id: userId, email, name: "Ali", role: "admin", clientUid: null });
    await clients.db.createAdminRow(userId, email);

    return json(201, {
      ok: true,
      admin: { email, userId },
      note: "First admin created. Bootstrap is now closed — any further call returns 409 admin_already_exists. Sign in with this email and the password you chose.",
    });
  } catch (e) {
    return errorResponse(e);
  }
}


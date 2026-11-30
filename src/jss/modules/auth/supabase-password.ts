// @ts-nocheck
// Supabase password change (24 Nov 2026) — kept OUT of
// supabase-auth.ts on purpose: that file is a byte-identical shared
// copy with the main project (phase6-shared-consistency enforces it),
// so new package-only helpers live here instead.
//
// Change the signed-in user's password on the Supabase path
// (client.auth.updateUser). The NEW password must be 8–15 characters
// (Ali, 24 Nov 2026 ~16:21 PKT — supersedes the 8–20 rule from the
// same day and N13 9–15); anything else is refused
// here before Supabase is asked, with the shared policy message.
// The CURRENT password is never re-checked by this call — Supabase
// accepts a password change from a valid session — and the existing
// password keeps working until the change succeeds. Throws an Error
// with Supabase's message on failure, or the not-configured message
// when Supabase is not connected. No password is ever logged.
// NOTE: no UI calls this yet (there is no change-password screen in
// the package); the function exists so the next UI round wires the
// same rule instead of inventing its own.
import { getSupabaseClient, SUPABASE_NOT_CONFIGURED_MESSAGE } from './supabase-auth';
import { validatePassword } from './login-policy';

export async function supabaseChangePassword(newPassword: string): Promise<void> {
  const policyError = validatePassword(newPassword);
  if (policyError) throw new Error(policyError);
  const client = getSupabaseClient();
  if (client === null) throw new Error(SUPABASE_NOT_CONFIGURED_MESSAGE);
  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) throw new Error(error.message);
}

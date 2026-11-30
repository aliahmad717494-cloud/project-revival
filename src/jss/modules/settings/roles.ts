// @ts-nocheck
/**
 * Roles — development gate only, NOT real authentication.
 *
 * NEUTRALISED AS A GATE FOR SERVER OPERATIONS (API-key management round,
 * 16 Nov 2026): this localStorage test switch must NEVER gate a credential,
 * provider, limit, usage or any other server operation. Those are gated
 * only by the server HttpOnly cookie session (ChatAdminApi.getSession /
 * login / logout) — see src/components/AdminProviderManager.tsx, which no
 * longer imports this module at all.
 *
 * What remains here is the LOCAL wake-phrase settings switch only, kept
 * because design §4.7 leaves the non-key sections (wake phrase etc.) on
 * their current behaviour and because the switch UI is pinned by
 * integration-wiring tests. It grants nothing on the server: the server
 * never sees this value. Full deletion of this module (and of the role
 * switch UI) is a Stream 6 follow-up once session auth is wired into App.
 *
 * STREAM 6 DECISION (16 Nov 2026) — KEPT, not deleted. Deleting it now
 * would require one of two product changes, neither approved in this
 * verification stream: (a) lifting the server admin session up into
 * App/AdminPanel and gating the LOCAL wake-phrase / provider / threshold
 * / mute / settings controls on it (AdminProviderManager holds the
 * session internally and does not expose it), or (b) leaving those local
 * controls ungated. The one-tap switch is also pinned by
 * tests/integration-wiring.test.tsx ("Switch to User view" / "Switch to
 * Admin"). The module is honest as it stands: it gates nothing on the
 * server (the server never sees this value), it is fail-closed to
 * 'user', and the Admin Panel copy now says so. Deletion stays a
 * separate, Ali-approved step: wire session state into App first, then
 * delete this module and update the integration-wiring tests.
 * ULTIMATE MASTER (C-35, Decisions Q5): unknown / missing / corrupt
 * roles default to 'user' — FAIL CLOSED. A corrupt or missing role must
 * never silently grant admin powers. Admin is an explicit, stored
 * choice; existing stored 'admin' roles are preserved by migration
 * (only unknown/missing/corrupt values change). The UI offers a
 * visible, one-tap "Switch to Admin" control (integration stream).
 *
 * SECURITY CLOSURES VERIFICATION (16 Nov 2026) — KEPT, with the
 * resolution verified in code, not assumed. What this module gates
 * today is LOCAL-ONLY: AdminPanel's wake-phrase / provider /
 * threshold / mute / language settings (src/components/AdminPanel.tsx
 * — `canChangeWakePhrase(role)` / `requireAdmin(role)` disable those
 * device-local controls for 'user') and the turn processor's
 * `isAdmin` flag (src/App.tsx:636, local command handling only).
 * It gates NOTHING on the server: the server never sees this value —
 * every provider/credential/limit/usage endpoint is gated by the
 * server HttpOnly cookie session (server/lib/auth.js `requireAdmin`,
 * enforced centrally in server/lib/handlers.js), and
 * AdminProviderManager holds that session internally via
 * ChatAdminApi.getSession/login/logout
 * (src/components/AdminProviderManager.tsx:171). The "Switch to
 * Admin" button (src/App.tsx:1098–1100) therefore cannot reach a
 * credential, a key, a limit, or a provider — the worst it grants is
 * editing device-local wake settings. Deletion is STILL a separate,
 * Ali-approved step, because it needs a product decision first:
 * EXACT FOLLOW-UP — (1) lift the server admin session into App
 * (call ChatAdminApi.getSession on load, keep `serverAdmin` state,
 * pass it to AdminPanel in place of `role`, and replace the
 * "Switch to Admin" button with the real sign-in flow already in
 * AdminProviderManager/FirstRunSetup); (2) only then delete this
 * module + the role switch UI and update
 * tests/integration-wiring.test.tsx (which pins "Switch to User
 * view" / "Switch to Admin"). Do NOT delete this module before (1):
 * the local settings would be left either ungated or unreachable.
 */
import { recordValidationNotice } from './validation';

export type Role = 'admin' | 'user';

export const ROLE_KEY = 'ali-ai-voice-agent.role.v1';
const KEY = ROLE_KEY;
let memoryRole: Role = 'user'; // fail closed: no stored role means regular user

export function loadRole(): Role {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === 'admin') return 'admin';
    if (stored === 'user') return 'user';
    // Missing, empty or corrupt — fail closed to 'user', and say so.
    if (stored !== null) {
      recordValidationNotice({
        kind: 'warning',
        field: 'role',
        message: `Stored role ${JSON.stringify(stored)} is not a known role — defaulted to regular user. Admin must be chosen explicitly.`,
        applied: 'user',
      });
    }
    return 'user';
  } catch { return memoryRole; }
}

export function saveRole(role: Role): void {
  if (role !== 'admin' && role !== 'user') {
    recordValidationNotice({
      kind: 'rejected',
      field: 'role',
      message: `Role ${JSON.stringify(role)} is not a known role — the previous role was kept.`,
      applied: 'previous role',
    });
    return;
  }
  try { localStorage.setItem(KEY, role); } catch { memoryRole = role; }
}

/** Only Admin may change the wake phrase. Regular users may use the active phrase. */
export function canChangeWakePhrase(role: Role): boolean {
  return role === 'admin';
}

export function requireAdmin(role: Role): { ok: true } | { ok: false; error: string } {
  return role === 'admin'
    ? { ok: true }
    : { ok: false, error: 'Only an Admin can change the wake phrase. You are using the regular-user role.' };
}

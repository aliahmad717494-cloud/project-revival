// @ts-nocheck
/**
 * AdminGate (§AL, Stream 4, 21 Nov 2026) — admin-only rendering gate.
 *
 * The admin panel and every admin section must be visible ONLY after
 * signing in with the admin account. This gate is the single
 * client-side enforcement point for that rule:
 *
 *   <AdminGate isAdmin={canAccessAdmin(user)}>
 *     <AdminPanel ... />
 *   </AdminGate>
 *
 * Authority is the SERVER-verified user session (`user.role`, from
 * GET /me after sign-in — see src/App.tsx handleAuthSuccess and the
 * startup getMe restore). The `isAdmin` prop is that session value
 * passed down by App (Stream 1 owns the mount). When `isAdmin` is
 * not passed, the `user` prop is used instead (role 'admin', or the
 * admin email as a belt-and-braces check). When neither is passed
 * the gate FAILS CLOSED — nothing renders.
 *
 * This gate NEVER consults the local role switch in
 * src/modules/settings/roles.ts: that switch is a device-local test
 * control, not authentication, and must never reveal admin UI.
 * Server-side admin endpoints stay gated by the server HttpOnly
 * cookie session regardless of what this gate renders.
 *
 * `useIsAdmin()` reads the gate's decision from context (false
 * outside a gate) so sections inside the gate can branch on it
 * without re-threading props.
 */
import { createContext, useContext, type ReactNode } from 'react';
import type { UserProfile } from '../modules/ai/settings-api';

/** The admin/owner account. The password is Ali's own and is never stored or written anywhere. */
export const ADMIN_EMAIL = '494motors@gmail.com';

export function isAdminEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === ADMIN_EMAIL;
}

/** True only for the server-verified admin session (role wins; the admin email is a belt-and-braces check). */
export function isAdminUser(user: UserProfile | null | undefined): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return isAdminEmail(user.email);
}

const AdminContext = createContext<boolean>(false);

/** The gate's decision for the nearest enclosing <AdminGate> — false outside one. */
export function useIsAdmin(): boolean {
  return useContext(AdminContext);
}

export interface AdminGateProps {
  /**
   * Server-verified admin flag (App: canAccessAdmin(user)).
   * When given it is authoritative. When omitted, `user` decides.
   */
  isAdmin?: boolean;
  /** Signed-in profile (server-verified). Used only when `isAdmin` is omitted. */
  user?: UserProfile | null;
  /** Rendered instead of the children for non-admins. Defaults to nothing — no admin UI leaks. */
  fallback?: ReactNode;
  children: ReactNode;
}

export function AdminGate({ isAdmin, user, fallback = null, children }: AdminGateProps) {
  const allowed = isAdmin ?? isAdminUser(user);
  return <AdminContext.Provider value={allowed}>{allowed ? children : fallback}</AdminContext.Provider>;
}

export default AdminGate;

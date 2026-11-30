// @ts-nocheck
/**
 * Unified dashboard — Final UI Cleanup round (24 Nov 2026, Ali).
 *
 * ONE dashboard, ONE layout, ONE navigation system, ONE design
 * language. Admin + Client are not two apps: after sign-in the same
 * shell (topbar + 18-item hamburger + 7 category groups + voice
 * card) shows features by role, decided ONLY by the server-verified
 * session (`user.role` from GET /me — see AdminGate). Admins see all
 * authorized Admin + Client functionality; regular clients see only
 * permitted Client features. Admin controls/data are never exposed
 * to ordinary users: the Admin Panel button, the hamburger's Admin
 * item and the Settings drawer "Open Admin Panel" button are all
 * gated on `canAccessAdmin(user)` here, and the panel itself is
 * mounted inside <AdminGate>. The local role switch in
 * src/modules/settings/roles.ts gates NOTHING here — it is a
 * device-local test control for local wake settings only. Server
 * admin endpoints stay gated by the HttpOnly cookie session
 * regardless of what this module renders.
 *
 * HONEST SECTION INVENTORY (verified by grep on 24 Nov 2026 —
 * the "46" quoted in the previous round does NOT reproduce):
 * - AdminPanel.tsx: 57 distinct `admin-*` anchors = 25 inline
 *   `<section class="admin-section">` (incl. the diagnostics
 *   console) + 32 `<div class="admin-mount">` mounts, each mounting
 *   one admin component. The list below is those 57 anchors.
 *   (Control Center round, 24 Nov 2026, added 7 mounts:
 *   admin-control-overview/features/releases/clients/analytics/
 *   feedback/audit.)
 * - AdminFinalSections (mounted at #admin-final): 6 sub-sections
 *   (D4, 26 Nov 2026: was 7 — the feedback inbox was removed in
 *   Stage B1, 25 Nov 2026; the canonical inbox is the Control
 *   Center's AdminFeedbackSection).
 * - Rendered `.admin-section` elements in the browser were 62 with
 *   the default Heed provider + signed-in admin (measured 26 Nov
 *   2026; 1B measured 62–63, the ±1 being the conditional D2
 *   section and locked-vs-unlocked sub-sections; Phase 3B measured
 *   64 live on 26 Nov 2026 — the count drifts as sections mount
 *   late, which is why no measured default is kept anymore: see
 *   src/modules/admin/admin-section-count.ts). The anchor
 *   inventory (57 ids) is NOT the rendered count: mounted
 *   components render extra `.admin-section` elements of their own
 *   and some render none. The DashboardHome card therefore shows
 *   the live DOM count published by AdminPanel (see
 *   src/modules/admin/admin-section-count.ts), never this list's
 *   length. The "46" figure matches nothing in the code and is not
 *   used anywhere here.
 * - SettingsPanel (Client): 17 numbered sections — verified, list below.
 * - HamburgerMenu: 18 items, exactly 1 adminOnly (Admin Panel).
 * - SectionRegistry: 7 client categories, visible to both roles.
 */
import { isAdminUser } from './AdminGate';
import type { UserProfile } from '../modules/ai/settings-api';
import { DASHBOARD_CATEGORIES } from './SectionRegistry';

export type DashboardRole = 'admin' | 'user';

/** The role for this signed-in session. Fail closed: no user → 'user'. */
export function dashboardRole(user: UserProfile | null | undefined): DashboardRole {
  return isAdminUser(user) ? 'admin' : 'user';
}

/** True only for the server-verified admin session. The single gate for every admin entry point in the dashboard. */
export function canAccessAdmin(user: UserProfile | null | undefined): boolean {
  return dashboardRole(user) === 'admin';
}

/** The 7 client categories — visible to BOTH roles (admins see them too). */
export const CLIENT_CATEGORIES = DASHBOARD_CATEGORIES;

/** The 17 numbered Client sections in SettingsPanel — visible to BOTH roles. */
export const CLIENT_SECTIONS_17: readonly string[] = [
  'Wake-word Settings',
  'My Voice & Microphone',
  'Background Noise Filter',
  'D2 Audio Filter',
  'Phrase Management',
  'Language Settings',
  'Voice & Speech Settings',
  'Conversation Settings',
  'Interruption / Barge-in',
  'Commands & Integrations',
  'Contacts & Calling',
  'Diagnostics',
  'Privacy & Permissions',
  'AI Chat',
  'Subscription',
  'Feedback to Admin',
  'Business Automation',
];

/**
 * The 57 distinct `admin-*` anchors in AdminPanel.tsx (admin only):
 * 25 inline sections + 32 mounted components. Keep this list in
 * sync with AdminPanel.tsx — tests/unified-dashboard.test.ts
 * asserts every entry exists in that file.
 *
 * Notes (fix wave 13.1, 26 Nov 2026): 'admin-user-search' was removed —
 * Stage B1 removed the AdminUserSearch mount (client search is the
 * Control Center's ClientManagementSection) and the jump-nav link to it
 * was dead. 'admin-control-features' is NOT an id in AdminPanel.tsx
 * source: the mount div is 'admin-control-features-mount' and the
 * 'admin-control-features' id lives in the mounted
 * FeatureManagementCenter child (the jump-nav link still resolves to
 * it at runtime). 'admin-control-announcements' and
 * 'admin-control-pages-mount' are real mount ids the list previously
 * omitted.
 */
export const ADMIN_SECTION_ANCHORS: readonly string[] = [
  'admin-agency',
  'admin-analytics',
  'admin-api-limits',
  'admin-apk',
  'admin-books',
  'admin-cache',
  'admin-caps',
  'admin-client-profiles',
  'admin-client-settings',
  'admin-community-moderation-mount',
  'admin-community-verified-mount',
  'admin-config-history',
  'admin-control-analytics',
  'admin-control-announcements',
  'admin-control-audit',
  'admin-control-clients',
  'admin-control-features-mount',
  'admin-control-feedback',
  'admin-control-overview',
  'admin-control-pages-mount',
  'admin-control-releases',
  'admin-d2',
  'admin-default-theme',
  'admin-detection-settings',
  'admin-diagnostics',
  'admin-error-log',
  'admin-event-history',
  'admin-feature-flags',
  'admin-feature-manager',
  'admin-features-ai',
  'admin-final',
  'admin-four-way',
  'admin-free-plan',
  'admin-kb',
  'admin-languages',
  'admin-licenses',
  'admin-live-detector',
  'admin-mic',
  'admin-model-health',
  'admin-model-states',
  'admin-model-status',
  'admin-offscreen',
  'admin-payment-methods',
  'admin-phrase-registry',
  'admin-platforms',
  'admin-presets',
  'admin-providers',
  'admin-recommended',
  'admin-referrals',
  'admin-security',
  'admin-social-limits',
  'admin-store',
  'admin-subscriptions',
  'admin-test-results',
  'admin-training',
  'admin-voice-system',
  'admin-wake-phrase',
  'admin-whatsapp-1to1',
  'admin-whatsapp-posts',
];

/** The 6 sub-sections inside AdminFinalSections (mounted at #admin-final, admin only).
 * D4, 26 Nov 2026: was 7 — 'Feedback inbox' was removed in Stage B1
 * (25 Nov 2026); the canonical feedback admin UI is the Control
 * Center's AdminFeedbackSection (mounted at #admin-control-feedback).
 * Keep this list in sync with AdminFinalSections.tsx — do not
 * re-add the inbox without reversing the B1 decision (see the note
 * in AdminFinalSections.tsx). */
export const ADMIN_FINAL_SECTIONS: readonly string[] = [
  'Analytics dashboard',
  'Branding',
  'Naat curation',
  'Key management',
  'Subscription plans',
  'Automations',
];

/**
 * D4 (26 Nov 2026) + Phase 3B (26 Nov 2026): the rendered-section
 * count for the DashboardHome Admin Panel card is the LIVE DOM count
 * published by AdminPanel — there is deliberately NO default and NO
 * re-export of one here. The old measured default (62) was stale:
 * the live panel renders 64. The count lives only in
 * src/modules/admin/admin-section-count.ts (null until the panel
 * publishes); see that module. It is NOT
 * `ADMIN_SECTION_ANCHORS.length` (59) — anchors are mount/inline
 * ids, not rendered sections.
 */

/** Role matrix: what each role sees in the unified dashboard. */
export const DASHBOARD_ROLE_MATRIX: Record<
  DashboardRole,
  { categories: number; clientSections: number; adminAnchors: number; adminFinalSections: number; adminPanel: boolean }
> = {
  admin: {
    categories: CLIENT_CATEGORIES.length,
    clientSections: CLIENT_SECTIONS_17.length,
    adminAnchors: ADMIN_SECTION_ANCHORS.length,
    adminFinalSections: ADMIN_FINAL_SECTIONS.length,
    adminPanel: true,
  },
  user: {
    categories: CLIENT_CATEGORIES.length,
    clientSections: CLIENT_SECTIONS_17.length,
    adminAnchors: 0,
    adminFinalSections: 0,
    adminPanel: false,
  },
};

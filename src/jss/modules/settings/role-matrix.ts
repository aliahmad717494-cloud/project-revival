// @ts-nocheck
// Unified-dashboard role matrix (24 Nov 2026) — ONE dashboard, one
// navigation, one design language; what each role SEES differs.
//
//   - Clients (role 'user', signed in or not): the 7 dashboard
//     categories (SectionRegistry) + the 17 SettingsPanel sections.
//     No Admin entry anywhere: not in the hamburger menu, not on the
//     dashboard home, not in the Settings drawer.
//   - Admins (server-verified role 'admin', via AdminGate): everything
//     clients see, PLUS the Admin Panel, reachable from the same
//     dashboard home (Admin card), the same hamburger menu and the
//     Settings drawer. The Admin Panel itself stays behind <AdminGate>
//     (App.tsx) and every admin server route stays gated server-side;
//     this matrix only decides what is OFFERED in the UI.
//
// VERIFIED ADMIN INVENTORY — package tree, counted 24 Nov 2026
// (grep, not memory). The old "46 admin sections" number does NOT map
// to any single code count and must not be quoted:
//   * 56 unique `id="admin-…"` anchors in AdminPanel.tsx (0 duplicates)
//     (24 Nov 2026 Control Center round added 7 mounts:
//     admin-control-overview/features/releases/clients/analytics/
//     feedback/audit)
//   * 25 inline `<section className="admin-section">` in AdminPanel.tsx
//   * 31 mounted admin child components in AdminPanel.tsx (incl.
//     AdminProviderManager, KnowledgeTraining, Analytics, UserSearch,
//     Subscription, SocialLimits, FeatureFlags, FreePlanLimits,
//     ApiCallLimits, FeatureManager, WhatsAppPosts, WhatsApp1to1,
//     License, ClientProfiles, Referral, OffscreenAllowlist,
//     PaymentMethods, SecurityAlerts, CacheAdmin, AgencyInfo,
//     ApkManagement, StorePanel + BooksPanel (isAdmin), and the
//     AdminFinalSections group)
//   * 7 sub-sections inside AdminFinalSections (Analytics charts,
//     Branding, Naat curation, Key management, Plan manager,
//     Automations, Feedback inbox) sharing one SectionShell element
//   * Previous round's live browser render counted 57 `.admin-section`
//     elements — a RUNTIME count: several child components render
//     their sections conditionally, so the static max (25 inline +
//     children) and the live count differ. Quote the static inventory
//     above, never a single invented total.
// CLIENT INVENTORY: 17 numbered SettingsPanel sections (n=1..17) +
// the 7 dashboard categories (76 named sections in SectionRegistry,
// Tools covering #1–100). Nothing was removed in this round.
import { DASHBOARD_CATEGORIES, type DashboardCategory } from '../../components/SectionRegistry';
import { canAccessAdmin } from '../../components/UnifiedDashboard';
import type { UserProfile } from '../ai/settings-api';

export const CLIENT_SETTINGS_SECTION_COUNT = 17;

/** Verified static admin inventory (see the header comment). */
export const ADMIN_INVENTORY = {
  /** Unique id="admin-…" anchors in AdminPanel.tsx. */
  anchors: 56,
  /** Inline <section className="admin-section"> in AdminPanel.tsx. */
  inlineSections: 25,
  /** Mounted admin child components in AdminPanel.tsx. */
  mountedComponents: 24,
  /** Sub-sections inside AdminFinalSections. */
  finalSubSections: 7,
} as const;

/** Dashboard categories visible to a role. Admins see all 7; clients see all 7 too — the difference is the Admin Panel, not the categories. */
export function dashboardCategoriesForRole(role: 'admin' | 'user'): readonly DashboardCategory[] {
  void role;
  return DASHBOARD_CATEGORIES;
}

/**
 * True only for the server-verified admin session.
 * SHIM (Lovable FINAL v2, 29 Nov 2026): canViewAdmin is the same
 * predicate as Main's canAccessAdmin (both = server-verified role
 * 'admin' OR the admin email) — this file keeps the Lovable name as
 * a thin alias so the Lovable-only tests importing it keep working.
 * App.tsx / AdminGate keep using canAccessAdmin; nothing new
 * imports canViewAdmin.
 */
export function canViewAdmin(user: UserProfile | null | undefined): boolean {
  return canAccessAdmin(user);
}

/** Role label shown in the account panel (Admin / Client). */
export function roleLabel(user: UserProfile | null | undefined): 'Admin' | 'Client' {
  return canViewAdmin(user) ? 'Admin' : 'Client';
}

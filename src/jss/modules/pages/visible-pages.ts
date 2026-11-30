// @ts-nocheck
/**
 * Stage C4 (§6) — client navigation driven by GET /api/v1/pages.
 *
 * The server returns the page rows visible to the signed-in user
 * (published only, plan- and group-filtered, admins see all). The
 * dashboard nav (DashboardHome) consumes that list through these
 * pure helpers — it never invents a section and never hides one the
 * server still lists:
 *
 * - A page row's `id` is the slug of its section title
 *   (`Account` → `account`, `Morning briefing` →
 *   `morning-briefing`, … — the v42 seed from SectionRegistry.ts).
 * - A category is shown only while at least one of its sections is
 *   in the visible list; its card count is the visible section
 *   count, not the registry total.
 * - `null` (not fetched yet, signed out, or fetch failed) means
 *   "fail open": the registry counts are shown exactly as before.
 *   The server stays the enforcement point for server-backed
 *   features; this nav only reflects what the server returned.
 *
 * Honest limit (Stage C4, recorded, not hidden): this gates the
 * dashboard NAV and whole category blocks in App.tsx. Individual
 * panels inside an open category are NOT yet hidden one by one —
 * the mounts are hardcoded and several newer sections (public
 * profile search, notification inbox, prayer/reminders) have no
 * page row at all. Per-section gating inside a category is a
 * Stage D follow-up.
 */
import type { DashboardCategory } from '../../components/SectionRegistry';
import type { PageItem } from '../admin/control-center-api';

/** The v42 page id for a registry section title. */
export function slugifySectionTitle(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Visible page ids, as a set (empty when pages is null — see fail-open rule). */
export function visiblePageIds(pages: PageItem[] | null | undefined): Set<string> {
  if (!Array.isArray(pages)) return new Set<string>();
  return new Set(pages.map((p) => p.id));
}

/**
 * Visible section count per category id. Returns null when pages
 * have not been fetched (fail open — callers show registry counts).
 */
export function categoryVisibleCounts(
  pages: PageItem[] | null | undefined,
  categories: readonly DashboardCategory[],
): Map<string, number> | null {
  if (!Array.isArray(pages)) return null;
  const ids = visiblePageIds(pages);
  const out = new Map<string, number>();
  for (const category of categories) {
    out.set(
      category.id,
      category.sections.filter((title) => ids.has(slugifySectionTitle(title))).length,
    );
  }
  return out;
}

/** True when the category has no visible section in the fetched list. */
export function isCategoryHiddenByPages(
  pages: PageItem[] | null | undefined,
  category: DashboardCategory,
): boolean {
  const counts = categoryVisibleCounts(pages, [category]);
  if (counts === null) return false;
  return (counts.get(category.id) ?? 0) === 0;
}

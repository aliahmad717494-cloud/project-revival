// @ts-nocheck
/**
 * §AL Stream 1 — Dashboard home (21 Nov 2026).
 *
 * The clean home view: one assistant status card plus one card per
 * feature category. No long text dump — each card opens its category;
 * the voice assistant itself lives in the voice card above this grid.
 * Presentational only: no data is fetched or invented here.
 *
 * Phase 9 — Animations (22 Nov 2026): the hero is a LayeredShowcase
 * (scroll parallax orbs + a centre mic disc that zooms with scroll),
 * the cards reveal on scroll (staggered) and carry the Aceternity-
 * style 3D tilt (CardContainer/CardBody/CardItem). All motion is
 * transform/opacity-only and fully static under reduced motion and
 * on touch devices (no mouse events → no tilt).
 *
 * Agent A (23 Nov 2026) — premium hero: the centre disc is a
 * professional inline SVG mic (no emoji), tighter copy, and the voice
 * card shows a live status line from the detector state passed in
 * (Listening now / Ready) — other cards show only their real section
 * count, nothing invented.
 */
import { DASHBOARD_ALL_ID, DASHBOARD_CATEGORIES, categoryCountLabel } from './SectionRegistry';
import { categoryVisibleCounts } from '../modules/pages/visible-pages';
import type { PageItem } from '../modules/admin/control-center-api';
import { useAdminSectionCount } from '../modules/admin/admin-section-count';
import LayeredShowcase from './LayeredShowcase';
import PinnedShowcase from './PinnedShowcase';
import ScrollReveal from './ScrollReveal';
import { CardBody, CardContainer, CardItem } from './ThreeDCard';

interface DashboardHomeProps {
  /** Active wake phrase, shown in the status card. */
  wakePhrase: string;
  /** Current conversation state label (e.g. "Listening…"). */
  stateLabel: string;
  /** True while the wake-word detector is listening. */
  listeningActive: boolean;
  /** Open a category ('all' opens the full unfiltered list). */
  onSelect: (categoryId: string) => void;
  /** Server-verified admin — shows the Admin Panel card on the home grid. Never true for regular clients. */
  isAdmin?: boolean;
  /** Open the Admin Panel (admin only). */
  onOpenAdmin?: () => void;
  /**
   * Stage C4 (§6) — pages visible to this user from
   * GET /api/v1/pages (published, plan/group-filtered). Null =
   * not fetched / signed out / fetch failed: fail open and show the
   * registry counts exactly as before. When an array, a category
   * card shows its VISIBLE section count and a category with zero
   * visible sections is hidden from the nav.
   */
  visiblePages?: PageItem[] | null;
}

export default function DashboardHome({ wakePhrase, stateLabel, listeningActive, onSelect, isAdmin = false, onOpenAdmin, visiblePages = null }: DashboardHomeProps) {
  // Stage C4: null = fail open (registry counts); an array filters.
  const visibleCounts = categoryVisibleCounts(visiblePages, DASHBOARD_CATEGORIES);
  // D4 (26 Nov 2026, item 3) + Phase 3B (26 Nov 2026): the Admin
  // Panel card shows the DYNAMIC count of rendered `.admin-section`
  // elements — the live DOM count published by AdminPanel, never the
  // hard-coded 57-anchor inventory and never a measured default
  // (the old default 62 was stale: the live panel renders 64). The
  // count is null until the panel has mounted once — the card then
  // shows no count rather than a wrong one.
  const adminSectionCount = useAdminSectionCount();
  const adminCountLabel = adminSectionCount === null
    ? null
    : `${adminSectionCount} section${adminSectionCount === 1 ? '' : 's'}`;
  const shownCategories = DASHBOARD_CATEGORIES.filter(
    (category) => visibleCounts === null || (visibleCounts.get(category.id) ?? 0) > 0,
  );
  const countLabelFor = (category: (typeof DASHBOARD_CATEGORIES)[number]): string => {
    if (visibleCounts === null) return categoryCountLabel(category);
    if (category.countLabel && (visibleCounts.get(category.id) ?? 0) === category.sections.length) return category.countLabel;
    const n = visibleCounts.get(category.id) ?? 0;
    return `${n} section${n === 1 ? '' : 's'}`;
  };
  return (
    <section className="dash-home" aria-label="Dashboard">
      <LayeredShowcase
        className="dash-hero final-fade-in"
        label="Ready to listen"
        layers={[
          { node: <span className="layered-orb layered-orb-a" />, depth: 0.35 },
          { node: <span className="layered-orb layered-orb-b" />, depth: 0.7 },
        ]}
        center={(
          <span className="layered-disc" aria-hidden>
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <path d="M12 19v4" />
            </svg>
          </span>
        )}
      >
        <div>
          <h2>Ready to listen</h2>
          <p>
            Say “{wakePhrase}” or tap the microphone.
            {listeningActive ? ' Listening now.' : ''}
          </p>
        </div>
        <span className="dash-state" aria-live="polite">{stateLabel}</span>
      </LayeredShowcase>

      <div className="dash-grid" role="list" aria-label="Feature categories">
        {shownCategories.map((category, index) => (
          <ScrollReveal key={category.id} delayMs={index * 60} className="dash-card-reveal">
            <CardContainer className="dash-card-3d">
              <CardBody className="dash-card-3d-body">
                <CardItem translateZ={18} className="dash-card-3d-item">
                  <button
                    type="button"
                    role="listitem"
                    className="dash-card"
                    onClick={() => onSelect(category.id)}
                    aria-label={`${category.label} — ${countLabelFor(category)}`}
                  >
                    <span className="dash-card-icon" aria-hidden>{category.icon}</span>
                    <span className="dash-card-label">{category.label}</span>
                    <span className="dash-card-tagline">{category.tagline}</span>
                    {/* Live status only where this view actually has data:
                        the voice card reflects the detector state; the
                        other cards show their real section count below.
                        Nothing is invented. */}
                    {category.id === 'voice' && (
                      <span className="dash-card-status">{listeningActive ? 'Listening now' : 'Ready — say “Hey Ali”'}</span>
                    )}
                    <span className="dash-card-count">{countLabelFor(category)} ›</span>
                  </button>
                </CardItem>
              </CardBody>
            </CardContainer>
          </ScrollReveal>
        ))}
        <ScrollReveal delayMs={DASHBOARD_CATEGORIES.length * 60} className="dash-card-reveal">
          <CardContainer className="dash-card-3d">
            <CardBody className="dash-card-3d-body">
              <CardItem translateZ={18} className="dash-card-3d-item">
                <button
                  type="button"
                  role="listitem"
                  className="dash-card dash-card-all"
                  onClick={() => onSelect(DASHBOARD_ALL_ID)}
                  aria-label="View all sections"
                >
                  <span className="dash-card-icon" aria-hidden>☰</span>
                  <span className="dash-card-label">View all sections</span>
                  <span className="dash-card-tagline">Every feature on one page.</span>
                  <span className="dash-card-count">All ›</span>
                </button>
              </CardItem>
            </CardBody>
          </CardContainer>
        </ScrollReveal>
        {isAdmin && onOpenAdmin && (
          <ScrollReveal delayMs={(DASHBOARD_CATEGORIES.length + 1) * 60} className="dash-card-reveal">
            <CardContainer className="dash-card-3d">
              <CardBody className="dash-card-3d-body">
                <CardItem translateZ={18} className="dash-card-3d-item">
                  <button
                    type="button"
                    role="listitem"
                    className="dash-card dash-card-admin"
                    onClick={onOpenAdmin}
                    aria-label={adminCountLabel ? `Admin Panel — ${adminCountLabel}` : 'Admin Panel'}
                  >
                    <span className="dash-card-icon" aria-hidden>✦</span>
                    <span className="dash-card-label">Admin Panel</span>
                    <span className="dash-card-tagline">Admin controls, providers and clients.</span>
                    <span className="dash-card-count">{adminCountLabel ? `${adminCountLabel} ›` : '›'}</span>
                  </button>
                </CardItem>
              </CardBody>
            </CardContainer>
          </ScrollReveal>
        )}
      </div>

      {/* W3 — Scroll effects (23 Nov 2026): the SPA's pinned showcase
          moment — a sticky panel that stays pinned for one viewport of
          scroll while its orbs parallax and the mic disc zooms with
          scroll progress. Placed after the category grid so it never
          delays reaching any card or section. */}
      <PinnedShowcase />
    </section>
  );
}

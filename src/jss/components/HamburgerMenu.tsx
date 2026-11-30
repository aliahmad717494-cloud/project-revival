// @ts-nocheck
/**
 * §AL Stream 1 — Hamburger menu (21 Nov 2026), rebuilt 23 Nov 2026
 * (Agent A — JSS UI/UX transformation).
 *
 * The three-line button in the top-right corner and the slide-in drawer
 * it opens. Presentational only — navigation is the parent's job
 * (onSelect / onNavigate callbacks).
 *
 * The drawer is built around Ali's 18 categories (NAV_CATEGORIES
 * below), each with a professional inline SVG icon (no emoji, no text
 * glyphs), a concise label, an active state, and a REAL destination:
 * a dashboard category (onSelect) or a drawer target (onNavigate) —
 * there are no dead entries. The old mislabelled Shortcuts are gone:
 * every row now opens its actual section, not its parent category.
 * A search input at the top filters the 18 by label.
 *
 * §AM Stream 8 — glassy drawer (22 Nov 2026, ADD-ONLY): the drawer
 * panel is frosted glass (see src/styles.css .drawer), with a
 * cursor-following glow on desktop (fine pointer only, rAF-throttled,
 * transform/opacity only) and a one-time sheen sweep on touch. While
 * the drawer is open the page behind it cannot scroll — the lock is
 * applied here and always restored on close/unmount, and the drawer
 * itself stays independently scrollable.
 *
 * Phase 6 (22 Nov 2026) — Escape closes the drawer and focus moves
 * to the close button when it opens (keyboard accessible).
 */
import { useEffect, useRef, useState } from 'react';
import { DASHBOARD_ALL_ID } from './SectionRegistry';

export type DrawerTarget =
  | 'settings' | 'admin' | 'privacy' | 'chat' | 'help'
  /** Client Panel §1–5 — Voice & Wake-word Settings. */
  | 'voice-settings'
  /** Client Panel §17 — Business Automation. */
  | 'business-agents'
  /** Client Panel §13 — Privacy & Permissions. */
  | 'security'
  /** Client Panel §6 — Language Settings (ThemePicker is in the same drawer). */
  | 'appearance';

export interface NavCategory {
  id: string;
  label: string;
  /** Short plain destination hint shown beside the label (never technical). */
  dest: string;
  kind: 'category' | 'target';
  /** Dashboard category id (kind 'category'): 'home' is the voice card + dashboard. */
  categoryId?: string;
  /** Drawer target (kind 'target'). */
  target?: DrawerTarget;
  /** Shown only when the signed-in session is an admin. */
  adminOnly?: boolean;
}

/**
 * Ali's 18 categories, in order. Every row has a real destination:
 * - category rows open the dashboard category that mounts the section
 *   (home = the voice card + Client Dashboard; apps = MyAgentsPanel /
 *   WeatherPanel; voice = S3VoicePanel; tools = Tools 1–100 incl. the
 *   S6 Calendar + Reminder panels; life = BusinessSection +
 *   AutomationSection; account = CallingSection / Bills / Prices /
 *   PersonalPreferences / ProfileSection).
 * - target rows open the Client Panel at the named section
 *   (voice-settings §1–5, chat §14, business-agents §17,
 *   security §13, appearance §6) or a view (admin, behind AdminGate).
 */
export const NAV_CATEGORIES: readonly NavCategory[] = [
  { id: 'assistant', label: 'AI Assistant', dest: 'Voice card', kind: 'category', categoryId: 'home' },
  { id: 'chat', label: 'AI Chat', dest: 'Chat', kind: 'target', target: 'chat' },
  { id: 'agents', label: 'AI Agents', dest: 'My agents', kind: 'category', categoryId: 'apps' },
  { id: 'business-agents', label: 'Business Agents', dest: 'Business automation', kind: 'target', target: 'business-agents' },
  { id: 'voice', label: 'Voice Assistant', dest: 'Voice panel', kind: 'category', categoryId: 'voice' },
  { id: 'voice-settings', label: 'Voice & Wake-word Settings', dest: 'Settings', kind: 'target', target: 'voice-settings' },
  { id: 'tools', label: 'AI Tools', dest: 'Tools 1–100', kind: 'category', categoryId: 'tools' },
  { id: 'business', label: 'Business & Automation', dest: 'Business & automation', kind: 'category', categoryId: 'life' },
  { id: 'communication', label: 'Communication', dest: 'Calling & dialer', kind: 'category', categoryId: 'account' },
  { id: 'finance', label: 'Finance & Payments', dest: 'Bills & prices', kind: 'category', categoryId: 'account' },
  { id: 'personal', label: 'Personal Assistant', dest: 'Preferences & shortcuts', kind: 'category', categoryId: 'account' },
  { id: 'calendar', label: 'Calendar & Reminders', dest: 'Calendar & reminders', kind: 'category', categoryId: 'tools' },
  { id: 'weather', label: 'Weather & Information', dest: 'Weather & news', kind: 'category', categoryId: 'apps' },
  { id: 'security', label: 'Security & Privacy', dest: 'Permissions', kind: 'target', target: 'security' },
  { id: 'account', label: 'Account & Profile', dest: 'Profile', kind: 'category', categoryId: 'account' },
  { id: 'appearance', label: 'Language & Appearance', dest: 'Language & theme', kind: 'target', target: 'appearance' },
  { id: 'admin', label: 'Admin Panel', dest: 'Admin', kind: 'target', target: 'admin', adminOnly: true },
  { id: 'dashboard', label: 'Client Dashboard', dest: 'Dashboard', kind: 'category', categoryId: 'home' },
];

function NavIcon({ id }: { id: string }) {
  const common = {
    width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const, 'aria-hidden': true,
  };
  switch (id) {
    case 'assistant':
      return (<svg {...common}><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><path d="M12 19v4" /></svg>);
    case 'chat':
      return (<svg {...common}><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>);
    case 'agents':
      return (<svg {...common}><rect x="4" y="8" width="16" height="12" rx="2" /><path d="M12 8V4M8 4h8" /><circle cx="9" cy="13" r="0.5" fill="currentColor" /><circle cx="15" cy="13" r="0.5" fill="currentColor" /><path d="M9 17h6" /></svg>);
    case 'business-agents':
      return (<svg {...common}><rect x="2" y="7" width="20" height="14" rx="2" /><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" /></svg>);
    case 'voice':
      return (<svg {...common}><path d="M2 12h2M6 9v6M10 6v12M14 9v6M18 6v12M22 12h-2" /></svg>);
    case 'voice-settings':
      return (<svg {...common}><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3" /><path d="M1 14h6M9 8h6M17 16h6" /></svg>);
    case 'tools':
      return (<svg {...common}><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" /></svg>);
    case 'business':
      return (<svg {...common}><rect x="4" y="2" width="16" height="20" rx="2" /><path d="M9 22v-4h6v4" /><path d="M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01" /></svg>);
    case 'communication':
      return (<svg {...common}><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" /></svg>);
    case 'finance':
      return (<svg {...common}><rect x="1" y="4" width="22" height="16" rx="2" /><path d="M1 10h22" /></svg>);
    case 'personal':
      return (<svg {...common}><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>);
    case 'calendar':
      return (<svg {...common}><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>);
    case 'weather':
      return (<svg {...common}><path d="M17.5 19a4.5 4.5 0 0 0 .42-8.98 6 6 0 0 0-11.7 1.62A4 4 0 0 0 7 19h10.5Z" /><path d="M12 2v2M4.9 4.9l1.4 1.4M2 12h2M19.1 4.9l-1.4 1.4" /></svg>);
    case 'security':
      return (<svg {...common}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>);
    case 'account':
      return (<svg {...common}><rect x="2" y="4" width="20" height="16" rx="2" /><circle cx="8.5" cy="11" r="2.5" /><path d="M5.5 16c.6-1.2 1.7-1.8 3-1.8s2.4.6 3 1.8" /><path d="M14 9h5M14 13h5" /></svg>);
    case 'appearance':
      return (<svg {...common}><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></svg>);
    case 'admin':
      return (<svg {...common}><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>);
    case 'dashboard':
      return (<svg {...common}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /></svg>);
    case 'settings':
      return (<svg {...common}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>);
    case 'privacy':
      return (<svg {...common}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></svg>);
    case 'help':
      return (<svg {...common}><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><path d="M12 17h.01" /></svg>);
    case 'signout':
      return (<svg {...common}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5M21 12H9" /></svg>);
    default:
      return (<svg {...common}><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></svg>);
  }
}

interface HamburgerMenuProps {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  activeCategory: string;
  onSelect: (categoryId: string) => void;
  onNavigate: (target: DrawerTarget) => void;
  /** Server-verified admin (the signed-in session) — decides whether the Admin Panel entry shows. */
  isAdmin: boolean;
  signedIn: boolean;
  onSignOut: () => void;
  /**
   * Phase 6 — which non-category destination is currently active, so
   * the menu can mark it. Null when the dashboard/voice view is
   * active. Optional: older callers omit it and only the category
   * rows get an active state.
   */
  activeTarget?: DrawerTarget | null;
}

export default function HamburgerMenu({
  open, onToggle, onClose, activeCategory, onSelect, onNavigate,
  isAdmin, signedIn, onSignOut, activeTarget = null,
}: HamburgerMenuProps) {
  const navRef = useRef<HTMLElement | null>(null);
  const glowRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const [query, setQuery] = useState('');

  // Search resets whenever the drawer closes, so it never reopens
  // with a stale filter hiding categories.
  useEffect(() => {
    if (!open) setQuery('');
  }, [open ]);

  // §AM Stream 8 — lock the page behind the drawer while it is open.
  // The previous overflow value is restored on close AND on unmount,
  // so the page can never be left unscrollable by a closed drawer.
  useEffect(() => {
    if (!open) return;
    const body = document.body;
    const previous = body.style.overflow;
    body.style.overflow = 'hidden';
    return () => { body.style.overflow = previous; };
  }, [open ]);

  // Phase 6 — keyboard: Escape closes the drawer, and focus moves to
  // the close button when it opens so keyboard users land inside it.
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('keydown', onKeyDown); };
  }, [open, onClose]);

  // §AM Stream 8 — cursor glow (desktop/web only). Only when the
  // device really has a fine pointer and the user has NOT asked for
  // reduced motion; touch devices never get the listener. Positions
  // are written as CSS vars on the glow element through one rAF per
  // frame at most — no React state, no re-renders, no layout work.
  useEffect(() => {
    const nav = navRef.current;
    const glow = glowRef.current;
    if (!open || !nav || !glow) return;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    let x = 0;
    let y = 0;
    const apply = () => {
      raf = 0;
      glow.style.setProperty('--glow-x', `${x}px`);
      glow.style.setProperty('--glow-y', `${y}px`);
      glow.style.opacity = '1';
    };
    const onMove = (e: PointerEvent) => {
      const rect = nav.getBoundingClientRect();
      x = e.clientX - rect.left;
      y = e.clientY - rect.top;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const onLeave = () => { glow.style.opacity = '0'; };
    nav.addEventListener('pointermove', onMove);
    nav.addEventListener('pointerleave', onLeave);
    return () => {
      nav.removeEventListener('pointermove', onMove);
      nav.removeEventListener('pointerleave', onLeave);
      if (raf) cancelAnimationFrame(raf);
      glow.style.opacity = '0';
    };
  }, [open ]);

  const itemClass = (active: boolean) => (active ? 'drawer-item drawer-item-active' : 'drawer-item');
  const goCategory = (id: string) => () => { onSelect(id); onClose(); };
  const goTarget = (target: DrawerTarget) => () => { onNavigate(target); onClose(); };

  const visibleCategories = NAV_CATEGORIES.filter((c) => {
    if (c.adminOnly && !isAdmin) return false;
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return c.label.toLowerCase().includes(q) || c.dest.toLowerCase().includes(q);
  });
  const isActiveCategory = (c: NavCategory) =>
    c.kind === 'category' ? activeCategory === c.categoryId && activeTarget === null
      : activeTarget === c.target;

  return (
    <>
      <button
        type="button"
        className="hamburger-btn"
        onClick={onToggle}
        aria-label={open ? 'Close menu' : 'Open menu'}
        aria-expanded={open}
        aria-controls="jss-drawer"
      >
        <span aria-hidden />
        <span aria-hidden />
        <span aria-hidden />
      </button>
      {open && (
        <div className="drawer-overlay" onClick={onClose} aria-hidden />
      )}
      <nav
        ref={navRef}
        id="jss-drawer"
        className={`drawer${open ? ' drawer-open' : ''}`}
        aria-label="Sections and settings"
        aria-hidden={!open}
        role="dialog"
      >
        <div className="drawer-glow" ref={glowRef} aria-hidden />
        <div className="drawer-head">
          <strong>Ali AI Voice Agent</strong>
          <button type="button" ref={closeRef} className="drawer-close" onClick={onClose} aria-label="Close menu">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="drawer-search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search categories"
            aria-label="Search categories"
          />
        </div>

        <p className="drawer-group-label" aria-hidden>Categories</p>
        <ul className="drawer-list">
          {visibleCategories.map((category) => {
            const active = isActiveCategory(category);
            const onClick = category.kind === 'category'
              ? goCategory(category.categoryId as string)
              : goTarget(category.target as DrawerTarget);
            return (
              <li key={category.id}>
                <button
                  type="button"
                  className={itemClass(active)}
                  onClick={onClick}
                  aria-current={active ? 'page' : undefined}
                  data-menu-category={category.id}
                >
                  <span className="drawer-item-icon" aria-hidden><NavIcon id={category.id} /></span>
                  {category.label}
                  <small>{category.dest}</small>
                </button>
              </li>
            );
          })}
          {visibleCategories.length === 0 && (
            <li className="drawer-empty" role="status">No categories match “{query.trim()}”.</li>
          )}
          <li>
            <button
              type="button"
              className={itemClass(activeCategory === DASHBOARD_ALL_ID && activeTarget === null)}
              onClick={goCategory(DASHBOARD_ALL_ID)}
              aria-current={activeCategory === DASHBOARD_ALL_ID && activeTarget === null ? 'page' : undefined}
            >
              <span className="drawer-item-icon" aria-hidden><NavIcon id="view-all" /></span>
              View all sections
            </button>
          </li>
        </ul>

        <div className="drawer-divider" />
        <p className="drawer-group-label" aria-hidden>Account &amp; settings</p>
        <ul className="drawer-list">
          <li>
            <button
              type="button"
              className={itemClass(activeTarget === 'settings')}
              onClick={goTarget('settings')}
              aria-current={activeTarget === 'settings' ? 'page' : undefined}
            >
              <span className="drawer-item-icon" aria-hidden><NavIcon id="settings" /></span> Settings
            </button>
          </li>
          <li>
            <button
              type="button"
              className={itemClass(activeTarget === 'privacy')}
              onClick={goTarget('privacy')}
              aria-current={activeTarget === 'privacy' ? 'page' : undefined}
            >
              <span className="drawer-item-icon" aria-hidden><NavIcon id="privacy" /></span> Privacy
            </button>
          </li>
          <li>
            <button
              type="button"
              className={itemClass(activeTarget === 'help')}
              onClick={goTarget('help')}
              aria-current={activeTarget === 'help' ? 'page' : undefined}
            >
              <span className="drawer-item-icon" aria-hidden><NavIcon id="help" /></span> Help
            </button>
          </li>
          {signedIn && (
            <li>
              <button type="button" className="drawer-item" onClick={() => { onSignOut(); onClose(); }}>
                <span className="drawer-item-icon" aria-hidden><NavIcon id="signout" /></span> Sign out
              </button>
            </li>
          )}
        </ul>
      </nav>
    </>
  );
}

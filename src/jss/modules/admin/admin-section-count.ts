// @ts-nocheck
/**
 * Live admin-section count (D4, Final Website Completion round, 26 Nov 2026;
 * Phase 3B, 26 Nov 2026 — the measured default is gone).
 *
 * The DashboardHome "Admin Panel — N sections" card must show the
 * DYNAMIC count of rendered sections, not a hard-coded anchor
 * inventory (57) and not a measured default either: the default was
 * 62, the live panel renders 64 (the 64th mounts seconds after the
 * panel opens), so every measured default goes stale the moment a
 * section is added, removed, or mounts late. The count is therefore
 * UNKNOWN (null) until AdminPanel has mounted at least once and
 * published its own DOM count — DashboardHome shows no count until
 * then instead of a wrong one. Once published, the module-level
 * value persists for the session, so returning to the dashboard
 * after opening the panel shows the live count.
 *
 * Mechanism: AdminPanel counts its own rendered `.admin-section`
 * elements on mount (and whenever the provider changes, plus a
 * MutationObserver for late-mounting sub-sections) and publishes
 * the count here. DashboardHome subscribes and renders the live
 * count. The anchor inventory (59 ids in UnifiedDashboard.ts) is
 * NOT the rendered count: mounted components render extra
 * `.admin-section` elements of their own (e.g. AdminFinalSections
 * renders 6 sub-sections under one mount), and some render none.
 */
import { useSyncExternalStore } from 'react';

/**
 * Unknown until the panel publishes: no measured default is kept —
 * any default is a stale number waiting to be wrong (62 was measured
 * once; the live panel renders 64).
 */
let count: number | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** Publish a freshly measured rendered-section count. */
export function setAdminSectionCount(next: number): void {
  if (!Number.isFinite(next) || next < 0) return;
  const floored = Math.floor(next);
  if (floored === count) return;
  count = floored;
  emit();
}

/** Current count — null until AdminPanel has published at least once. */
export function getAdminSectionCount(): number | null {
  return count;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** React hook: the live admin-section count for the dashboard card (null = not yet known). */
export function useAdminSectionCount(): number | null {
  return useSyncExternalStore(subscribe, getAdminSectionCount, getAdminSectionCount);
}

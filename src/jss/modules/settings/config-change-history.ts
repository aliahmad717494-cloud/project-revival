// @ts-nocheck
/**
 * Configuration change history — an append-only, persisted log of who
 * changed what in the wake-word configuration (Stream F, Admin Panel).
 *
 * One entry per real change: who/what changed (client slider, client
 * preset, Admin setting, explicit Admin apply, restore defaults), the
 * field, old value → new value, and a timestamp. It is the audit trail
 * for "why is the detector applying THIS threshold?" — Admin shows the
 * client-selected values, the applied values, AND this log side by
 * side, so a divergence is traceable to the change that caused it.
 *
 * Storage: its own versioned localStorage key, capped at 100 entries
 * (oldest dropped first). In-memory only when storage is unavailable.
 * This is a diagnostic log, not a security audit log — there is no
 * backend and no real authentication in this build.
 */

export type ConfigChangeSource =
  | 'client-slider'
  | 'client-preset'
  | 'client-restore-defaults'
  | 'admin'
  | 'admin-apply-to-detector'
  | 'client-warning'
  | 'admin-warning'
  | 'client-enforced'
  | 'admin-enforced'
  | 'client-rejected'
  | 'admin-rejected'
  | 'migration'
  | 'profile'
  | 'profile-apply';

export interface ConfigChangeEntry {
  id: string;
  at: number;
  source: ConfigChangeSource;
  /** e.g. 'sensitivity', 'noiseFilter', 'detectionThreshold', 'cooldownMs', 'provider', 'wakePhrase', 'preset'. */
  field: string;
  oldValue: string;
  newValue: string;
}

export const CONFIG_CHANGE_HISTORY_KEY = 'ali-ai-voice-agent.config-change-history.v1';
export const CONFIG_CHANGE_HISTORY_VERSION = 1;
/** Cap: oldest entries are dropped first. */
export const CONFIG_CHANGE_HISTORY_MAX_ENTRIES = 100;

export const CONFIG_CHANGE_SOURCE_LABELS: Record<ConfigChangeSource, string> = {
  'client-slider': 'Client slider',
  'client-preset': 'Client preset',
  'client-restore-defaults': 'Restore defaults',
  admin: 'Admin',
  'admin-apply-to-detector': 'Admin → apply to detector',
  'client-warning': 'Client warning',
  'admin-warning': 'Admin warning',
  'client-enforced': 'Client enforced',
  'admin-enforced': 'Admin enforced',
  'client-rejected': 'Client rejected',
  'admin-rejected': 'Admin rejected',
  migration: 'Migration',
  profile: 'Profile',
  'profile-apply': 'Profile → apply',
};

let memoryFallback: ConfigChangeEntry[] = [];
/** Entries dropped by the 100-entry cap (S9 note: the store previously
 *  counted nothing, so the diagnostics export could only say "unknown").
 *  Counts every entry evicted by the cap, in this session and — via the
 *  persisted count — across sessions. */
let droppedCount = 0;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((l) => l());
}

export function subscribeConfigChangeHistory(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function uid(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Append one entry. No-op when old and new are identical (no real change). Returns the entry, or null when skipped. */
export function logConfigChange(
  source: ConfigChangeSource,
  field: string,
  oldValue: string,
  newValue: string,
  at: number = Date.now(),
): ConfigChangeEntry | null {
  if (oldValue === newValue) return null;
  const entry: ConfigChangeEntry = { id: uid(), at, source, field, oldValue, newValue };
  const all = [...listConfigChanges(), entry];
  if (all.length > CONFIG_CHANGE_HISTORY_MAX_ENTRIES) droppedCount += all.length - CONFIG_CHANGE_HISTORY_MAX_ENTRIES;
  const entries = all.slice(-CONFIG_CHANGE_HISTORY_MAX_ENTRIES);
  try {
    localStorage.setItem(CONFIG_CHANGE_HISTORY_KEY, JSON.stringify({ v: CONFIG_CHANGE_HISTORY_VERSION, entries, droppedCount }));
  } catch {
    memoryFallback = entries;
  }
  notify();
  return entry;
}

/** Entries oldest first. */
export function listConfigChanges(): ConfigChangeEntry[] {
  try {
    const raw = localStorage.getItem(CONFIG_CHANGE_HISTORY_KEY);
    if (!raw) return [...memoryFallback];
    const parsed = JSON.parse(raw) as { entries?: unknown; droppedCount?: unknown };
    if (typeof parsed === 'object' && parsed !== null && typeof parsed.droppedCount === 'number') droppedCount = parsed.droppedCount;
    if (typeof parsed !== 'object' || parsed === null || !Array.isArray(parsed.entries)) return [...memoryFallback];
    return (parsed.entries as ConfigChangeEntry[]).filter(
      (e): e is ConfigChangeEntry =>
        typeof e === 'object' && e !== null && typeof e.field === 'string' && typeof e.oldValue === 'string' && typeof e.newValue === 'string',
    );
  } catch {
    return [...memoryFallback];
  }
}

/** How many history entries the 100-entry cap has dropped (oldest first). */
export function getConfigChangeHistoryDroppedCount(): number {
  // Re-read the persisted count if this process never loaded the store.
  try {
    const raw = localStorage.getItem(CONFIG_CHANGE_HISTORY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { droppedCount?: unknown };
      if (typeof parsed === 'object' && parsed !== null && typeof parsed.droppedCount === 'number') droppedCount = parsed.droppedCount;
    }
  } catch { /* ignore — in-memory count stands */ }
  return droppedCount;
}

/** Remove all entries (Admin "clear" action / tests). Returns the count removed. */
export function clearConfigChangeHistory(): number {
  const count = listConfigChanges().length;
  droppedCount = 0;
  try {
    localStorage.removeItem(CONFIG_CHANGE_HISTORY_KEY);
  } catch { /* ignore */ }
  memoryFallback = [];
  notify();
  return count;
}

/**
 * Diff two client wake settings snapshots into history entries.
 * Used by App: the client panel writes the store directly, so the
 * diff is computed where the change is observed. A preset change logs
 * as `client-preset`; anything else as `client-slider`.
 *
 * ULTIMATE MASTER (C-49): restore-defaults is NEVER inferred from
 * values here — a user who manually sets Balanced values is logged
 * as `client-slider` / `client-preset`, not as a restore. A restore
 * is logged only by the ACTION: pass `{ restoreDefaults: true }`,
 * or call `logRestoreDefaultsAction()` from the restore handler.
 * Returns the entries logged.
 */
export function logClientWakeDiff(
  prev: { sensitivity: number; noiseFilter: number; phraseTolerance: number; preset: string },
  next: { sensitivity: number; noiseFilter: number; phraseTolerance: number; preset: string },
  options?: { restoreDefaults?: boolean },
): ConfigChangeEntry[] {
  const logged: ConfigChangeEntry[] = [];
  const source: ConfigChangeSource = options?.restoreDefaults
    ? 'client-restore-defaults'
    : next.preset !== prev.preset
      ? 'client-preset'
      : 'client-slider';
  const fields: Array<[string, number | string, number | string]> = [
    ['sensitivity', prev.sensitivity, next.sensitivity],
    ['noiseFilter', prev.noiseFilter, next.noiseFilter],
    ['phraseTolerance', prev.phraseTolerance, next.phraseTolerance],
    ['preset', prev.preset, next.preset],
  ];
  for (const [field, oldValue, newValue] of fields) {
    const entry = logConfigChange(source, field, String(oldValue), String(newValue));
    if (entry) logged.push(entry);
  }
  return logged;
}

/**
 * Log a restore-defaults action explicitly (C-49). Call this from
 * the restore handler with the before/after snapshots — never infer
 * a restore from values landing on Balanced.
 */
export function logRestoreDefaultsAction(
  prev: { sensitivity: number; noiseFilter: number; phraseTolerance: number; preset: string },
  next: { sensitivity: number; noiseFilter: number; phraseTolerance: number; preset: string },
): ConfigChangeEntry[] {
  return logClientWakeDiff(prev, next, { restoreDefaults: true });
}

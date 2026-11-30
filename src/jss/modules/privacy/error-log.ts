// @ts-nocheck
/**
 * Client error log — a real local log of captured client errors, for the
 * Admin Panel. Entries are kept on this device only (localStorage, memory
 * fallback when storage is blocked), capped at 100 entries (oldest dropped).
 * Nothing is uploaded anywhere. This is a diagnostic log, not an audit log:
 * it records app errors, not who did what — real admin-action audit logging
 * needs a backend (see docs/AUTH-DESIGN.md).
 */

export interface ErrorLogEntry {
  id: string;
  at: number;
  source: string;
  message: string;
}

const KEY = 'ali-ai-voice-agent.error-log.v1';
export const ERROR_LOG_MAX_ENTRIES = 100;

/**
 * How many entries were dropped because the cap was reached, in this
 * session (C-40: the diagnostics export states "oldest N dropped this
 * session"). The persisted log cannot know about drops from earlier
 * sessions, so the count is session-only by construction; reset by
 * `clearErrorLog()`.
 */
let droppedCount = 0;

/** Entries dropped by the cap in this session. */
export function getErrorLogDroppedCount(): number {
  return droppedCount;
}

let memoryFallback: ErrorLogEntry[] = [];

function uid(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function read(): ErrorLogEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [...memoryFallback];
    const parsed = JSON.parse(raw) as ErrorLogEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [...memoryFallback];
  }
}

function write(entries: ErrorLogEntry[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries));
  } catch {
    memoryFallback = entries;
  }
}

/** Record one client error. Returns the stored entry. */
export function logError(source: string, message: string): ErrorLogEntry {
  const entry: ErrorLogEntry = { id: uid(), at: Date.now(), source, message: String(message) };
  const next = [...read(), entry];
  droppedCount += Math.max(0, next.length - ERROR_LOG_MAX_ENTRIES);
  write(next.slice(-ERROR_LOG_MAX_ENTRIES));
  return entry;
}

export function listErrorLog(): ErrorLogEntry[] {
  return read();
}

/** Remove all entries. Returns how many were removed. */
export function clearErrorLog(): number {
  const count = read().length;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  memoryFallback = [];
  droppedCount = 0;
  return count;
}

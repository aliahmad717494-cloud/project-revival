// @ts-nocheck
/**
 * S3 (138-feature round) — tiny localStorage helper shared by the S3
 * client modules. Same pattern as src/modules/reminders/reminders.ts:
 * localStorage when available, in-memory fallback when storage is
 * blocked (private mode / SSR / tests). Personal data stays on the
 * user's own device; nothing here ever leaves it.
 */
const memory = new Map<string, string>();

export function s3Load<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return memory.has(key) ? (JSON.parse(memory.get(key)!) as T) : fallback;
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function s3Save(key: string, value: unknown): void {
  try {
    const raw = JSON.stringify(value);
    if (typeof localStorage === 'undefined') memory.set(key, raw);
    else localStorage.setItem(key, raw);
  } catch {
    try { memory.set(key, JSON.stringify(value)); } catch { /* ignore */ }
  }
}

export function s3Remove(key: string): void {
  try {
    if (typeof localStorage === 'undefined') memory.delete(key);
    else localStorage.removeItem(key);
  } catch { /* ignore */ }
}

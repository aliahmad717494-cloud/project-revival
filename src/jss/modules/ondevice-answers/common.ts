// @ts-nocheck
/**
 * On-device answers — shared helpers (§AL Stream 2, 21 Nov 2026).
 *
 * When no backend is reachable the voice agent must still ANSWER
 * weather / dollar / open-app commands instead of dying on
 * "Chat backend unavailable". These modules call free, no-key public
 * APIs directly from the device (Open-Meteo, ExchangeRate-API,
 * wttr.in) — the same sources the chat server uses server-side, just
 * fetched on-device as the fallback. No key, no account, no paid API.
 *
 * Honesty rules (binding, same as the server modules):
 * - A failure NEVER returns an invented value. It returns
 *   `{ ok: false, message }` and the caller speaks that message.
 * - A cached value is ALWAYS labelled with when it was fetched / its
 *   snapshot date — never presented as live when it is not.
 * - Every live answer carries its source.
 */
export interface FetchJsonResult {
  ok: boolean;
  status?: number;
  json?: unknown;
  reason?: string;
}

/** Fetch JSON with a hard timeout. Never throws. */
export async function fetchJsonWithTimeout(
  url: string,
  ms: number,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<FetchJsonResult> {
  if (typeof fetchFn !== 'function') return { ok: false, reason: 'fetch-unavailable' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetchFn(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res || typeof res.status !== 'number' || res.status < 200 || res.status >= 300) {
      return { ok: false, status: typeof res?.status === 'number' ? res.status : undefined, reason: `http-${res?.status ?? '?'}` };
    }
    try {
      const json: unknown = await res.json();
      return { ok: true, status: res.status, json };
    } catch {
      return { ok: false, status: res.status, reason: 'bad-json' };
    }
  } catch {
    return { ok: false, reason: 'network-error' };
  } finally {
    clearTimeout(timer);
  }
}

export interface CachedValue<T> {
  at: number;
  value: T;
}

const memoryCache = new Map<string, string>();

function storageAvailable(): boolean {
  try {
    return typeof localStorage !== 'undefined';
  } catch {
    return false;
  }
}

/** Read a cached JSON value (localStorage, memory fallback). Never throws. */
export function readCache<T>(key: string): CachedValue<T> | null {
  try {
    const raw = storageAvailable() ? localStorage.getItem(key) : memoryCache.get(key) ?? null;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedValue<T>;
    if (!parsed || typeof parsed.at !== 'number' || !('value' in parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Write a cached JSON value (localStorage, memory fallback). Never throws. */
export function writeCache<T>(key: string, value: T, at = Date.now()): void {
  try {
    const raw = JSON.stringify({ at, value });
    if (storageAvailable()) localStorage.setItem(key, raw);
    else memoryCache.set(key, raw);
  } catch {
    // Storage full/blocked — the live answer still stands.
  }
}

/** "2026-11-20" -> "20 Nov 2026" (for spoken labels). Never throws. */
export function formatSnapshotDate(isoDate: string | null | undefined): string | null {
  if (!isoDate) return null;
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** "18:10 PKT" label for a fetch time (Asia/Karachi). Never throws. */
export function formatCheckedAtLabel(atMs: number): string {
  try {
    return new Date(atMs).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Karachi',
    });
  } catch {
    return new Date(atMs).toLocaleTimeString();
  }
}

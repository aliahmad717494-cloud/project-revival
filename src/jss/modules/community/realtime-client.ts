// @ts-nocheck
/**
 * Real-time community updates — SHARED per-page SSE client
 * (FINAL REMAINING WORK, §4, 27 Nov 2026 — Worker 3).
 *
 * WHY A SINGLETON PER PAGE: one dashboard-home page mounts THREE
 * useRealtime subscribers (main CommunityFeed, the hidden profile
 * "Your public posts" feed copy, NotificationCenter) and the
 * Community destination mounts two more. With one EventSource per
 * subscriber, two open tabs hold SIX long-lived streams — Chromium's
 * entire per-origin connection pool (6) — and every further fetch
 * (including the manual Refresh fallback and the inbox reload the
 * SSE event is supposed to trigger) queues forever and never
 * settles. Proven in the browser (probe-inbox6.mjs, 27 Nov 2026):
 * the notification frame arrived at +1443 ms, the reload GET was
 * attempted at +1444 ms and was still unsettled 8 s later, while
 * the same flow on a single page settled in 690 ms. The fix is one
 * shared EventSource per page (per baseUrl): all hooks on the page
 * subscribe to it, events are deduped once globally, reconnects
 * resume once. Two tabs then hold 2 streams, not 6, and fetches
 * always have pool room. The server still sees one subscriber per
 * stream; nothing server-side changes.
 *
 * Auth, dedupe, reconnect and fallback semantics are the same as
 * before (see useRealtime.ts): same-origin session cookie, no token
 * in the URL; stable event ids deduped; reconnect re-opens with the
 * current lastEventId and backoff 1s→2s→5s→10s→30s; the server
 * replays newer events; manual Refresh stays the fallback.
 */
export type RealtimeStatus = 'disabled' | 'connecting' | 'connected' | 'offline' | 'unsupported';

export interface RealtimeEvent {
  id: string;
  type: string;
  createdAt: number;
  data: Record<string, unknown>;
}

export const REALTIME_EVENT_PATH = '/community/realtime';
export const REALTIME_BACKOFF_MS = [1000, 2000, 5000, 10000, 30000];
export const REALTIME_SEEN_CAP = 1000;

/** Parse one SSE `data:` payload into an event, or null when the
 *  payload is not a realtime event object (heartbeat / hello with a
 *  missing id / garbage are all ignored, never thrown). */
export function parseRealtimeEvent(raw: string): RealtimeEvent | null {
  if (typeof raw !== 'string' || !raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const o = parsed as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id) return null;
  if (typeof o.type !== 'string' || !o.type) return null;
  if (typeof o.createdAt !== 'number' || !Number.isFinite(o.createdAt)) return null;
  if (typeof o.data !== 'object' || o.data === null) return null;
  return { id: o.id, type: o.type, createdAt: o.createdAt, data: o.data as Record<string, unknown> };
}

/**
 * Bounded dedupe set for event ids. Returns true when the id is new
 * (and records it); false when it was already seen. Oldest ids are
 * dropped past REALTIME_SEEN_CAP so the set cannot grow without
 * bound on a long-lived tab.
 */
export function rememberEventId(seen: Set<string>, id: string): boolean {
  if (seen.has(id)) return false;
  seen.add(id);
  if (seen.size > REALTIME_SEEN_CAP) {
    const first = seen.values().next().value;
    if (first !== undefined) seen.delete(first);
  }
  return true;
}

export interface RealtimeSnapshot {
  status: RealtimeStatus;
  lastEventId: string | null;
  lastEventAt: number | null;
  reconnects: number;
}

export interface RealtimeListener {
  onEvent: (event: RealtimeEvent) => void;
  onStatus?: (snapshot: RealtimeSnapshot) => void;
}

class RealtimeClient {
  readonly baseUrl: string;
  private readonly backoffMs: number[];
  private listeners = new Set<RealtimeListener>();
  private source: EventSource | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private status: RealtimeStatus = 'connecting';
  private lastEventId: string | null = null;
  private lastEventAt: number | null = null;
  private reconnects = 0;
  private attempt = 0;
  private seen = new Set<string>();

  constructor(baseUrl: string, backoffMs: number[] = REALTIME_BACKOFF_MS) {
    this.baseUrl = baseUrl;
    this.backoffMs = backoffMs;
  }

  snapshot(): RealtimeSnapshot {
    return {
      status: this.status,
      lastEventId: this.lastEventId,
      lastEventAt: this.lastEventAt,
      reconnects: this.reconnects,
    };
  }

  subscribe(listener: RealtimeListener): () => void {
    this.listeners.add(listener);
    if (this.listeners.size === 1) {
      // Re-arm after a full unsubscribe (e.g. a remount): the
      // client is per-page, not per-mount, so a later subscriber
      // must be able to reconnect it.
      this.closed = false;
      this.start();
    }
    listener.onStatus?.(this.snapshot());
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.stop();
    };
  }

  listenerCount(): number {
    return this.listeners.size;
  }

  private setStatus(status: RealtimeStatus): void {
    if (this.status === status) return;
    this.status = status;
    const snap = this.snapshot();
    for (const l of [...this.listeners]) l.onStatus?.(snap);
  }

  private start(): void {
    if (typeof EventSource === 'undefined') {
      this.setStatus('unsupported');
      return;
    }
    this.connect();
  }

  private stop(): void {
    this.closed = true;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    try { this.source?.close(); } catch { /* already closed */ }
    this.source = null;
  }

  private connect(): void {
    if (this.closed) return;
    this.setStatus('connecting');
    const suffix = this.lastEventId
      ? `?lastEventId=${encodeURIComponent(this.lastEventId)}`
      : '';
    let source: EventSource;
    try {
      source = new EventSource(`${this.baseUrl}${REALTIME_EVENT_PATH}${suffix}`, { withCredentials: true });
    } catch {
      this.setStatus('offline');
      this.scheduleReconnect();
      return;
    }
    this.source = source;
    source.onopen = () => {
      if (this.closed || this.source !== source) return;
      this.attempt = 0;
      this.setStatus('connected');
    };
    source.onmessage = (ev: MessageEvent) => {
      if (this.closed || this.source !== source) return;
      const parsed = parseRealtimeEvent(typeof ev.data === 'string' ? ev.data : '');
      if (!parsed) return;
      // The hello frame only announces the connection — it is not
      // a community event and must not advance the resume point.
      if (parsed.type === 'hello') return;
      if (!rememberEventId(this.seen, parsed.id)) return;
      this.lastEventId = parsed.id;
      this.lastEventAt = parsed.createdAt;
      for (const l of [...this.listeners]) l.onEvent(parsed);
    };
    source.onerror = () => {
      if (this.closed || this.source !== source) return;
      this.setStatus('offline');
      try { source.close(); } catch { /* already closed */ }
      if (this.source === source) this.source = null;
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (this.closed) return;
    const step = this.backoffMs[Math.min(this.attempt, this.backoffMs.length - 1)] ?? 30000;
    this.attempt += 1;
    this.reconnects += 1;
    this.timer = setTimeout(() => this.connect(), step);
  }
}

const clients = new Map<string, RealtimeClient>();

/** The one shared client for a baseUrl (one EventSource per page). */
export function getRealtimeClient(baseUrl: string, backoffMs?: number[]): RealtimeClient {
  const existing = clients.get(baseUrl);
  if (existing) return existing;
  const client = new RealtimeClient(baseUrl, backoffMs);
  clients.set(baseUrl, client);
  return client;
}

/** Test-only: drop all cached clients (fresh EventSource per test). */
export function __resetRealtimeClientsForTests(): void {
  clients.clear();
}

export type { RealtimeClient };
export default getRealtimeClient;

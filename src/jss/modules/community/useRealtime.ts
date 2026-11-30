// @ts-nocheck
/**
 * Real-time community updates — client hook (FINAL REMAINING WORK,
 * §4, 27 Nov 2026 — Worker 3).
 *
 * Subscribes to GET /api/v1/community/realtime (SSE) through the
 * SHARED per-page client (realtime-client.ts): one EventSource per
 * page no matter how many components use this hook. Auth is the
 * same-origin session cookie (withCredentials) — no token in the
 * URL, no CSRF needed for a GET. The server filters every event
 * through the same visibility / block / mute / prefs rules as the
 * REST API, so this hook never sees another user's private content;
 * it only applies what the server chose to send.
 *
 * DEDUPE: every server event carries a stable id
 * (`type:<createdAtMs>:<rowId>`); ids already applied are skipped
 * once, globally per page, so a reconnect replay never
 * double-applies an event.
 * RECONNECT: the shared client re-opens with the CURRENT
 * lastEventId in the query string, with backoff (1 s → 2 s → 5 s →
 * 10 s → 30 s cap). The server replays everything newer than that
 * id. When the tab is hidden the connection stays open (cheap:
 * server heartbeat only); callers may pass enabled=false to pause it.
 * FALLBACK: when EventSource is unavailable (or the stream errors
 * past the retry budget) status becomes 'unsupported' / 'offline'
 * and the UI keeps its manual Refresh button, which always works —
 * this hook never replaces Refresh, it only adds live updates.
 * The hook never fetches, never polls, and never writes: it only
 * forwards parsed, deduped events to onEvent.
 */
import { useEffect, useRef, useState } from 'react';
import {
  getRealtimeClient,
  type RealtimeEvent,
  type RealtimeStatus,
  type RealtimeSnapshot,
} from './realtime-client';

export type { RealtimeEvent, RealtimeStatus, RealtimeSnapshot };
export {
  parseRealtimeEvent,
  rememberEventId,
  REALTIME_EVENT_PATH,
  REALTIME_BACKOFF_MS,
  REALTIME_SEEN_CAP,
} from './realtime-client';

export interface UseRealtimeOptions {
  baseUrl: string;
  /** Set false to pause the subscription (e.g. signed out). */
  enabled?: boolean;
  /** Called once per deduped event, in arrival order. */
  onEvent: (event: RealtimeEvent) => void;
  /** Reconnect backoff steps (ms). Defaults to 1s/2s/5s/10s/30s. */
  backoffMs?: number[];
}

export function useRealtime({ baseUrl, enabled = true, onEvent, backoffMs }: UseRealtimeOptions): {
  status: RealtimeStatus;
  lastEventId: string | null;
  lastEventAt: number | null;
  reconnects: number;
} {
  const [snapshot, setSnapshot] = useState<RealtimeSnapshot>(() => ({
    status: enabled ? 'connecting' : 'disabled',
    lastEventId: null,
    lastEventAt: null,
    reconnects: 0,
  }));
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled) {
      setSnapshot((prev) => (prev.status === 'disabled' ? prev : { ...prev, status: 'disabled' }));
      return undefined;
    }
    const client = getRealtimeClient(baseUrl, backoffMs);
    const unsubscribe = client.subscribe({
      onEvent: (event) => { onEventRef.current(event); },
      onStatus: (next) => { setSnapshot(next); },
    });
    return unsubscribe;
    // baseUrl + enabled only: onEvent is read via ref so a parent
    // re-render never tears the shared stream down.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseUrl, enabled]);

  return snapshot;
}

export default useRealtime;

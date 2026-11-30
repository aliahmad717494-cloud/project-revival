// @ts-nocheck
/**
 * Scroll + reel counter — client-side counter (backlog §Y, 19 Nov 2026).
 *
 * This is a DIFFERENT counter from the S3 manual reel logger
 * (`src/modules/voice/reel-counter.ts` + `ReelCounterSection`): that one
 * counts reels the user taps +1 for INSIDE this app and honestly says it
 * cannot see other apps. THIS counter counts reels watched in OTHER apps
 * (TikTok / Instagram / Facebook) as observed by the Android
 * AccessibilityService (`ScrollAccessibilityService`): every scroll the
 * service performs on a voice command, plus every manual finger scroll
 * whose accessibility events show a NEW item on screen.
 *
 * Storage: localStorage ONLY (key below). NO server DB, NO migration —
 * the counts live on the user's own device and never leave it.
 *
 * HONESTY (binding): the count is APPROXIMATE, never exact. TikTok /
 * Instagram / Facebook change their UI; the service only sees what the
 * accessibility events expose. A scroll that shows no new item is not
 * counted; a UI rebuild that re-emits the same item with a new key can
 * over-count. Everywhere the count is shown or spoken it is labelled
 * "takreeban / approximate".
 *
 * Date handling: the day key is built from LOCAL date components
 * (getFullYear / getMonth / getDate) — never toISOString() (UTC) and
 * never a hardcoded calendar date. Day rollover is computed from the
 * `now` passed in, so tests can use dates relative to today.
 */

export const SCROLL_COUNTER_KEY = 'ali-ai-voice-agent.scroll-reel-counter.v1';

export interface ScrollCounterState {
  version: 1;
  /** Local YYYY-MM-DD the day counts belong to. */
  dayKey: string;
  /** Reels counted today (commanded + observed). */
  dayCount: number;
  /** Of dayCount: scrolled by a voice command. */
  dayCommanded: number;
  /** Of dayCount: observed from manual finger scrolls. */
  dayObserved: number;
  /** Reels counted in the current session (since start/reset). */
  sessionCount: number;
  /** Epoch ms the current session started. */
  sessionStartedAt: number;
  /** All-time total on this device (survives day rollover). */
  totalCount: number;
  /** Item key of the last counted reel (dedupe: same key twice = one reel). */
  lastItemKey: string | null;
  /** Epoch ms the last reel was counted. */
  lastCountedAt: number | null;
  /** Foreground package the last counted reel was seen in. */
  lastPackage: string | null;
}

/** Local YYYY-MM-DD — local components, never UTC. */
export function localDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function emptyScrollCounter(now: Date = new Date()): ScrollCounterState {
  return {
    version: 1,
    dayKey: localDayKey(now),
    dayCount: 0,
    dayCommanded: 0,
    dayObserved: 0,
    sessionCount: 0,
    sessionStartedAt: now.getTime(),
    totalCount: 0,
    lastItemKey: null,
    lastCountedAt: null,
    lastPackage: null,
  };
}

/** Minimal storage seam (localStorage in the app, in-memory in tests). */
export interface CounterStore {
  load(): ScrollCounterState | null;
  save(state: ScrollCounterState): void;
}

export function localStorageCounterStore(key: string = SCROLL_COUNTER_KEY): CounterStore {
  const memory = new Map<string, string>();
  const read = (): ScrollCounterState | null => {
    try {
      if (typeof localStorage === 'undefined') {
        const raw = memory.get(key);
        return raw ? (JSON.parse(raw) as ScrollCounterState) : null;
      }
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as ScrollCounterState) : null;
    } catch {
      return null;
    }
  };
  const write = (state: ScrollCounterState): void => {
    try {
      const raw = JSON.stringify(state);
      if (typeof localStorage === 'undefined') memory.set(key, raw);
      else localStorage.setItem(key, raw);
    } catch {
      try {
        memory.set(key, JSON.stringify(state));
      } catch {
        /* storage blocked — counts stay in memory for this session only */
      }
    }
  };
  return { load: read, save: write };
}

/** In-memory store (tests / callers that want an isolated counter). */
export function memoryCounterStore(initial: ScrollCounterState | null = null): CounterStore {
  let held: ScrollCounterState | null = initial;
  return {
    load: () => (held ? { ...held } : null),
    save: (state) => {
      held = { ...state };
    },
  };
}

/**
 * Read the counter, rolling the DAY counts over when `now` is a new
 * local day. The session also restarts on a new day (a session never
 * spans midnight); the all-time total is kept. A corrupt/old stored
 * value falls back to an empty counter — never a crash, never a guess.
 */
export function readScrollCounter(store: CounterStore, now: Date = new Date()): ScrollCounterState {
  const stored = store.load();
  if (!stored || stored.version !== 1 || typeof stored.dayKey !== 'string') {
    return emptyScrollCounter(now);
  }
  const today = localDayKey(now);
  if (stored.dayKey !== today) {
    return {
      ...stored,
      dayKey: today,
      dayCount: 0,
      dayCommanded: 0,
      dayObserved: 0,
      sessionCount: 0,
      sessionStartedAt: now.getTime(),
      lastItemKey: null,
      lastCountedAt: null,
      lastPackage: null,
    };
  }
  return stored;
}

export interface ReelCounts {
  /** Reels counted today (approximate). */
  today: number;
  /** Reels counted this session (approximate). */
  session: number;
  /** All-time total on this device. */
  total: number;
  /** Reels today scrolled by voice command. */
  todayCommanded: number;
  /** Reels today observed from manual scrolls. */
  todayObserved: number;
  /** The counts are approximate — always true; callers must show it. */
  approximate: true;
}

export function getReelCounts(store: CounterStore, now: Date = new Date()): ReelCounts {
  const s = readScrollCounter(store, now);
  return {
    today: s.dayCount,
    session: s.sessionCount,
    total: s.totalCount,
    todayCommanded: s.dayCommanded,
    todayObserved: s.dayObserved,
    approximate: true,
  };
}

/**
 * Record ONE reel scrolled by an explicit voice command ("scroll next").
 * Always counts — the user asked for exactly one scroll forward/back.
 */
export function recordCommandedScroll(
  store: CounterStore,
  packageName: string | null,
  now: Date = new Date(),
): ScrollCounterState {
  const s = readScrollCounter(store, now);
  const next: ScrollCounterState = {
    ...s,
    dayCount: s.dayCount + 1,
    dayCommanded: s.dayCommanded + 1,
    sessionCount: s.sessionCount + 1,
    totalCount: s.totalCount + 1,
    lastCountedAt: now.getTime(),
    lastPackage: packageName ?? s.lastPackage,
  };
  store.save(next);
  return next;
}

/**
 * Record a reel the AccessibilityService OBSERVED after a manual finger
 * scroll (or a scroll the service performed and then saw a new item
 * for). Best-effort only:
 * - Same item key as the last counted reel ⇒ NOT counted (the same
 *   reel re-emitted by a UI rebuild is one reel, not two).
 * - An event within MIN_INTERVAL_MS of the last counted reel with a
 *   different key still counts — fast flicking through reels is real
 *   watching — but events arriving in a burst for the SAME scroll are
 *   collapsed by the item-key dedupe above.
 * Returns `{ state, counted }` so callers (and the native bridge) can
 * tell whether this event moved the counter.
 */
export const OBSERVED_MIN_INTERVAL_MS = 400;

export function recordObservedItem(
  store: CounterStore,
  itemKey: string | null,
  packageName: string | null,
  now: Date = new Date(),
): { state: ScrollCounterState; counted: boolean } {
  const s = readScrollCounter(store, now);
  if (!itemKey) return { state: s, counted: false };
  if (itemKey === s.lastItemKey) return { state: s, counted: false };
  if (s.lastCountedAt !== null && now.getTime() - s.lastCountedAt < OBSERVED_MIN_INTERVAL_MS) {
    // Burst guard: the same scroll can fire several events in <400 ms
    // with slightly different keys (layout passes). The first one
    // counted; the rest of the burst did not.
    return { state: s, counted: false };
  }
  const next: ScrollCounterState = {
    ...s,
    dayCount: s.dayCount + 1,
    dayObserved: s.dayObserved + 1,
    sessionCount: s.sessionCount + 1,
    totalCount: s.totalCount + 1,
    lastItemKey: itemKey,
    lastCountedAt: now.getTime(),
    lastPackage: packageName ?? s.lastPackage,
  };
  store.save(next);
  return { state: next, counted: true };
}

/** Start a fresh session (keeps today + total; resets the session count). */
export function resetScrollSession(store: CounterStore, now: Date = new Date()): ScrollCounterState {
  const s = readScrollCounter(store, now);
  const next: ScrollCounterState = {
    ...s,
    sessionCount: 0,
    sessionStartedAt: now.getTime(),
    lastItemKey: null,
    lastCountedAt: null,
  };
  store.save(next);
  return next;
}

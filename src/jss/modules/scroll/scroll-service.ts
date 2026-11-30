// @ts-nocheck
/**
 * Scroll service — TypeScript side of the Android AccessibilityService
 * (backlog §Y, 19 Nov 2026).
 *
 * The native side is the Capacitor plugin `JssNative` method family
 * `scrollFeed` / `getScrollServiceState` / `openAccessibilitySettings`
 * / `openAppSettings` / `setScrollConsent` (see
 * android/app/src/main/java/com/ali/voiceagent/JssNativePlugin.java and
 * `ScrollAccessibilityService.java`). This file is the typed wrapper
 * around that contract plus the client-side reel counter
 * (`scroll-counter.ts`).
 *
 * NOTE on `src/modules/jss-native-bridge.ts`: that file is owned by the
 * S5 track and is NOT edited here, so this module reaches the plugin
 * through the same `window.Capacitor.Plugins.JssNative` lookup the
 * bridge uses (duplicated here, deliberately — one small lookup, no
 * fork of the bridge). When the coordinator next touches the bridge,
 * these scroll methods can move into it and this lookup can delegate.
 *
 * On the web (or an APK without the plugin) every call resolves
 * `available: false` — never throws synchronously, never fakes a
 * native scroll. A scroll happens ONLY on the user's explicit voice
 * command (or the panel's test button) — there is NO autonomous or
 * timed scrolling anywhere in this module.
 */

import {
  getReelCounts,
  localStorageCounterStore,
  recordCommandedScroll,
  recordObservedItem,
  type CounterStore,
  type ReelCounts,
} from './scroll-counter';
import type { ScrollDirection } from './scroll-intent';

/** Re-exported so callers need only this module for counts + storage. */
export { getReelCounts, localStorageCounterStore, recordCommandedScroll, recordObservedItem };
export type { CounterStore, ReelCounts } from './scroll-counter';

export type { ScrollDirection };

/** In-app disclosure + consent flag (localStorage; user must opt in). */
export const SCROLL_CONSENT_KEY = 'ali-ai-voice-agent.scroll-consent.v1';

export function isScrollConsentGranted(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(SCROLL_CONSENT_KEY) === 'granted';
  } catch {
    return false;
  }
}

export function setScrollConsent(granted: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (granted) localStorage.setItem(SCROLL_CONSENT_KEY, 'granted');
    else localStorage.removeItem(SCROLL_CONSENT_KEY);
  } catch {
    /* storage blocked — consent simply does not persist */
  }
}

export interface ScrollServiceStatus {
  /** False on the web build / pre-§Y APK (no plugin at all). */
  nativeAvailable: boolean;
  /** True when the AccessibilityService is enabled in Android Settings. */
  enabled: boolean;
  /** True when the user granted the in-app scroll consent. */
  consentGranted: boolean;
  /** Foreground package the service last saw (TikTok etc.), if any. */
  lastPackage: string | null;
  /** Reels the native service has observed (its own count, for cross-check). */
  nativeObservedCount: number;
}

export interface ScrollResult {
  scrolled: boolean;
  direction: ScrollDirection;
  /** Foreground package that was scrolled, when the native side knows it. */
  packageName: string | null;
  /** Counter state after this scroll (today / session / total). */
  counts: ReelCounts;
  note?: string;
}

/** The native port — the seam the harness tests mock. */
export interface ScrollNativePort {
  scrollFeed(direction: ScrollDirection): Promise<{ scrolled: boolean; packageName?: string | null }>;
  getState(): Promise<{
    enabled: boolean;
    consentGranted: boolean;
    lastPackage?: string | null;
    observedCount?: number;
  }>;
  openAccessibilitySettings(): Promise<{ opened: boolean }>;
  openAppSettings(): Promise<{ opened: boolean }>;
  setConsent(granted: boolean): Promise<{ consentGranted: boolean }>;
}

type CapacitorPlugin = Record<string, ((args?: Record<string, unknown>) => Promise<unknown>) | undefined> & {
  addListener?: (event: string, cb: (data: unknown) => void) => Promise<{ remove: () => void }> | { remove: () => void };
};

function getPlugin(): CapacitorPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: { Plugins?: { JssNative?: CapacitorPlugin } } }).Capacitor;
  return cap?.Plugins?.JssNative ?? null;
}

export function isScrollNativeAvailable(): boolean {
  const plugin = getPlugin();
  return !!plugin && typeof plugin.scrollFeed === 'function';
}

/** Default port: the real Capacitor plugin. Absent on web → null. */
export function defaultScrollNativePort(): ScrollNativePort | null {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.scrollFeed !== 'function') return null;
  const call = async <T>(method: string, args?: Record<string, unknown>): Promise<T> => {
    const fn = plugin[method];
    if (typeof fn !== 'function') throw new Error(`JssNative.${method} is not available in this APK.`);
    return (await fn(args)) as T;
  };
  return {
    scrollFeed: (direction) =>
      call<{ scrolled: boolean; packageName?: string | null }>('scrollFeed', { direction }),
    getState: () =>
      call<{
        enabled: boolean;
        consentGranted: boolean;
        lastPackage?: string | null;
        observedCount?: number;
      }>('getScrollServiceState'),
    openAccessibilitySettings: () => call<{ opened: boolean }>('openAccessibilitySettings'),
    openAppSettings: () => call<{ opened: boolean }>('openAppSettings'),
    setConsent: (granted) =>
      call<{ consentGranted: boolean }>('setScrollConsent', { granted }),
  };
}

export interface ScrollDispatchDeps {
  native?: ScrollNativePort | null;
  store?: CounterStore;
  now?: Date;
}

export function defaultScrollStatus(): ScrollServiceStatus {
  return {
    nativeAvailable: false,
    enabled: false,
    consentGranted: isScrollConsentGranted(),
    lastPackage: null,
    nativeObservedCount: 0,
  };
}

/** Live status: plugin state + local consent flag. Never throws. */
export async function getScrollStatus(deps: ScrollDispatchDeps = {}): Promise<ScrollServiceStatus> {
  const port = deps.native ?? defaultScrollNativePort();
  if (!port) return defaultScrollStatus();
  try {
    const state = await port.getState();
    return {
      nativeAvailable: true,
      enabled: state.enabled === true,
      consentGranted: state.consentGranted === true && isScrollConsentGranted(),
      lastPackage: state.lastPackage ?? null,
      nativeObservedCount: state.observedCount ?? 0,
    };
  } catch {
    return { ...defaultScrollStatus(), nativeAvailable: true };
  }
}

/**
 * Dispatch ONE scroll in the foreground app, on the user's explicit
 * command. Returns `{ scrolled: false }` (never throws for a
 * no-scroll) when: no native plugin, no consent, service disabled, or
 * no scrollable view in the foreground app. A successful scroll
 * increments the client-side counter exactly once. A failed scroll
 * never increments it.
 */
export async function dispatchScroll(
  direction: ScrollDirection,
  deps: ScrollDispatchDeps = {},
): Promise<ScrollResult> {
  const store = deps.store ?? localStorageCounterStore();
  const now = deps.now ?? new Date();
  const counts = (): ReelCounts => getReelCounts(store, now);
  const port = deps.native ?? defaultScrollNativePort();
  if (!port) {
    return {
      scrolled: false,
      direction,
      packageName: null,
      counts: counts(),
      note: 'Scroll sirf Android app (APK) mein chalta hai — web build kisi aur app ko scroll nahi kar sakta.',
    };
  }
  if (!isScrollConsentGranted()) {
    return {
      scrolled: false,
      direction,
      packageName: null,
      counts: counts(),
      note: 'Pehle Scroll section mein consent dein — bina aap ki ijazat ke agent kisi app ko scroll nahi karta.',
    };
  }
  let res: { scrolled: boolean; packageName?: string | null };
  try {
    res = await port.scrollFeed(direction);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const enabledHint = /ACCESSIBILITY_NOT_ENABLED/.test(message)
      ? ' Accessibility service band hai — Settings mein on karein.'
      : '';
    return {
      scrolled: false,
      direction,
      packageName: null,
      counts: counts(),
      note: `Scroll nahi ho saka.${enabledHint}`,
    };
  }
  if (!res.scrolled) {
    return {
      scrolled: false,
      direction,
      packageName: res.packageName ?? null,
      counts: counts(),
      note: 'Koi scroll honay wali feed nahi mili — TikTok / Instagram / Facebook khol kar dobara kahen.',
    };
  }
  recordCommandedScroll(store, res.packageName ?? null, now);
  return { scrolled: true, direction, packageName: res.packageName ?? null, counts: counts() };
}

/** Open the system Accessibility settings (deep link; user enables there). */
export async function openAccessibilitySettings(deps: ScrollDispatchDeps = {}): Promise<boolean> {
  const port = deps.native ?? defaultScrollNativePort();
  if (!port) return false;
  try {
    const res = await port.openAccessibilitySettings();
    return res.opened === true;
  } catch {
    return false;
  }
}

/** Open this app's Settings page (Restricted Settings allow, Android 13+). */
export async function openAppSettings(deps: ScrollDispatchDeps = {}): Promise<boolean> {
  const port = deps.native ?? defaultScrollNativePort();
  if (!port) return false;
  try {
    const res = await port.openAppSettings();
    return res.opened === true;
  } catch {
    return false;
  }
}

export interface ReelObservedEvent {
  packageName?: string | null;
  itemKey?: string | null;
  observedCount?: number;
  at?: number;
}

/**
 * Handle one `scrollReelObserved` event from the native service:
 * count it (dedupe inside `recordObservedItem`) and return whether
 * the counter moved. Pure apart from the store write — the harness
 * drives this directly without a phone.
 */
export function handleReelObservedEvent(
  event: ReelObservedEvent,
  store: CounterStore = localStorageCounterStore(),
  now: Date = new Date(),
): { counted: boolean; counts: ReelCounts } {
  const { counted } = recordObservedItem(store, event.itemKey ?? null, event.packageName ?? null, now);
  return { counted, counts: getReelCounts(store, now) };
}

/**
 * Subscribe to native `scrollReelObserved` events (Capacitor
 * `addListener`). Returns an unsubscribe function; a no-op when the
 * plugin (or addListener) is absent — the web build simply never
 * observes reels, which is the honest state.
 */
export function subscribeReelObserved(
  cb: (event: ReelObservedEvent) => void,
  store: CounterStore = localStorageCounterStore(),
): () => void {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.addListener !== 'function') return () => {};
  let handle: { remove: () => void } | null = null;
  let removed = false;
  try {
    const maybe = plugin.addListener('scrollReelObserved', (data: unknown) => {
      const e = (data ?? {}) as ReelObservedEvent;
      handleReelObservedEvent(e, store);
      cb(e);
    });
    // Capacitor v5+ returns a Promise<PluginListenerHandle>; older
    // versions return the handle directly. Either way, unsubscribe
    // removes it once it exists (and never after a manual remove).
    if (maybe && typeof (maybe as Promise<{ remove: () => void }>).then === 'function') {
      (maybe as Promise<{ remove: () => void }>).then(
        (h) => {
          handle = h;
          if (removed) {
            try {
              h.remove();
            } catch {
              /* already removed */
            }
          }
        },
        () => {},
      );
    } else {
      handle = maybe as { remove: () => void };
    }
  } catch {
    return () => {};
  }
  return () => {
    removed = true;
    try {
      handle?.remove();
    } catch {
      /* already removed */
    }
  };
}

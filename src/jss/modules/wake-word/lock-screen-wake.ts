// @ts-nocheck
/**
 * Lock-screen wake-up — §AD Stream 1 (20 Nov 2026, Ali's decision).
 *
 * The user-permission toggle Ali ordered: "Lock screen wake-up",
 * DEFAULT OFF — the CLIENT chooses. If the user turns it on, the agent
 * keeps running in the background and wakes on the lock screen; if off,
 * no background / lock-screen wake. Home-screen / on-screen wake stays
 * on whenever the app is open, regardless of this toggle.
 *
 * PLATFORM HONESTY (binding — this module is where the web copy lives):
 *  - APK (Android): the toggle drives the real foreground service
 *    (WakeWordService + HeedOnnxScorer, onnxruntime-android 1.31.1).
 *    Turning it on needs: microphone permission + the toggle itself.
 *    Battery optimisation can still kill the service — the UI must
 *    offer the exemption deep link and say so plainly.
 *  - WEB: the web CANNOT wake on the lock screen — no browser API can
 *    listen with the screen locked. The web stores the choice (so the
 *    APK picks it up) and says so in the UI. It never claims the web
 *    app wakes on the lock screen.
 *
 * Storage: its own key (`ali-ai-voice-agent.lock-screen-wake.v1`),
 * separate from the client wake settings store (v2 schema untouched)
 * and from the server `offscreen_wake` setting (that one is the
 * server-side opt-in; this one is the on-device toggle). The native
 * side persists the same choice in SharedPreferences
 * (`lock_screen_wake`); the toggle handler writes both, and the native
 * flag is the one the service lifecycle actually follows.
 */

export const LOCK_SCREEN_WAKE_KEY = 'ali-ai-voice-agent.lock-screen-wake.v1';

export type LockScreenWakePlatform = 'android' | 'web';

export interface LockScreenWakeState {
  /** The toggle itself. Default OFF — never defaulted on. */
  enabled: boolean;
  /** ms since epoch of the last change, or null when never changed. */
  lastChangedAt: number | null;
}

export const DEFAULT_LOCK_SCREEN_WAKE: LockScreenWakeState = {
  enabled: false,
  lastChangedAt: null,
};

export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function resolveStorage(provided?: StorageLike): StorageLike {
  if (provided) return provided;
  try {
    if (typeof localStorage !== 'undefined') return localStorage as StorageLike;
  } catch {
    // storage blocked — fall through to the memory store
  }
  return memoryStorage();
}

/** Load the toggle. Corrupt / missing storage -> default OFF (never on). */
export function loadLockScreenWake(storage?: StorageLike): LockScreenWakeState {
  const store = resolveStorage(storage);
  try {
    const raw = store.getItem(LOCK_SCREEN_WAKE_KEY);
    if (!raw) return { ...DEFAULT_LOCK_SCREEN_WAKE };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_LOCK_SCREEN_WAKE };
    const rec = parsed as Record<string, unknown>;
    return {
      enabled: rec.enabled === true,
      lastChangedAt: typeof rec.lastChangedAt === 'number' ? rec.lastChangedAt : null,
    };
  } catch {
    return { ...DEFAULT_LOCK_SCREEN_WAKE };
  }
}

/** Persist the toggle exactly as given (no silent re-clamping). */
export function saveLockScreenWake(next: LockScreenWakeState, storage?: StorageLike): void {
  const store = resolveStorage(storage);
  try {
    store.setItem(LOCK_SCREEN_WAKE_KEY, JSON.stringify(next));
  } catch {
    // Storage blocked: the in-memory state is what the UI shows; the
    // native side (when present) is still written by the caller.
  }
}

/** Set the toggle. Returns the new state. */
export function setLockScreenWake(enabled: boolean, storage?: StorageLike): LockScreenWakeState {
  const next: LockScreenWakeState = { enabled, lastChangedAt: Date.now() };
  saveLockScreenWake(next, storage);
  return next;
}

/* ------------------------------------------------------------------ */
/* Decision: should the background service run?                        */
/* ------------------------------------------------------------------ */

export interface BackgroundWakeInputs {
  /** The toggle. */
  toggleOn: boolean;
  /** RECORD_AUDIO granted (native) or mic granted (web — irrelevant, see below). */
  micGranted: boolean;
  /** OS-level mic mute on (service would only capture silence). */
  osMuted: boolean;
  /** True inside the APK (Capacitor native platform). */
  isNative: boolean;
}

export type BackgroundWakeDecision =
  | { shouldStart: true; reason: 'toggle-on' }
  | {
      shouldStart: false;
      reason: 'toggle-off' | 'mic-denied' | 'os-muted' | 'web-cannot-wake';
      guidance: string;
    };

/**
 * Pure decision function (unit-tested). Rules, in order:
 *  1. Toggle OFF -> never start. Nothing else matters.
 *  2. Web -> never start: no browser can listen with the screen
 *     locked. The choice is still stored (the APK picks it up).
 *  3. Mic denied -> refuse honestly + guidance (grant the mic first).
 *  4. OS-muted -> refuse honestly (the service would hear silence).
 *  5. Otherwise -> start.
 */
export function decideBackgroundWake(inputs: BackgroundWakeInputs): BackgroundWakeDecision {
  if (!inputs.toggleOn) {
    return {
      shouldStart: false,
      reason: 'toggle-off',
      guidance:
        'Lock-screen wake is off, so the background service is stopped. Turn the toggle on to enable it.',
    };
  }
  if (!inputs.isNative) {
    return {
      shouldStart: false,
      reason: 'web-cannot-wake',
      guidance:
        'The web app cannot wake on the lock screen — no browser can listen with the screen locked. Your choice is saved; it takes effect in the Android app (APK).',
    };
  }
  if (!inputs.micGranted) {
    return {
      shouldStart: false,
      reason: 'mic-denied',
      guidance:
        'Microphone permission is not granted. Allow the microphone first, then turn lock-screen wake on again.',
    };
  }
  if (inputs.osMuted) {
    return {
      shouldStart: false,
      reason: 'os-muted',
      guidance:
        'The microphone is muted at OS level, so the background service would only hear silence. Un-mute the microphone first.',
    };
  }
  return { shouldStart: true, reason: 'toggle-on' };
}

/* ------------------------------------------------------------------ */
/* Honest copy (single source of truth for the UI).                     */
/* ------------------------------------------------------------------ */

/** Web settings copy — must never claim the web wakes on lock screen. */
export const WEB_LOCK_SCREEN_NOTE =
  'The web app cannot wake on the lock screen — no browser can listen with the screen locked. ' +
  'This choice is saved and takes effect in the Android app (APK), where background listening is real. ' +
  'On-screen wake (while the app is open) works here regardless of this toggle.';

/** Battery-optimisation copy for the permission flow. */
export const BATTERY_EXEMPTION_NOTE =
  'Android battery optimisation (Doze, plus Samsung / Xiaomi / Huawei / Oppo / Realme battery savers) ' +
  'can kill the background listening service even while this toggle is on. Exempting the app from battery ' +
  'optimisation makes that much less likely — it does not guarantee the service is never killed (the system ' +
  'can still stop it under memory pressure). The exemption is your choice in a system screen; the app cannot grant it to itself.';

/** What the toggle means, for the first-run setup flow. */
export const FIRST_RUN_LOCK_SCREEN_COPY =
  'Lock-screen wake-up is OFF by default — you choose. If you turn it on later (Settings → Lock screen wake-up), ' +
  'the agent keeps listening in the background (Android app only) and wakes on the lock screen when it hears “Hey Ali”. ' +
  'The web app cannot wake on the lock screen. On-screen wake, while the app is open, always works.';

// @ts-nocheck
/**
 * Platform detection + native capability flags — Stream 6 (MASTER FINAL BUILD).
 *
 * The JSS website runs in two shapes:
 *   - WEB: the Vite + React site in a browser. No native capabilities.
 *   - NATIVE: the same web build hosted inside the Capacitor Android shell
 *     (the APK). The native shell advertises itself and its capabilities
 *     through window globals — see below.
 *
 * HONESTY RULE (binding): a capability flag is true ONLY where the native
 * side actually implements it. Nothing here is guessed or simulated:
 *   - On the web every flag is false.
 *   - Inside the APK every flag is STILL false until the native side sets
 *     `window.__JSS_NATIVE_CAPABILITIES__` with that capability true.
 *     Today (17 Nov 2026) no native capability is implemented yet, so all
 *     four flags are false everywhere. Do not flip one to true without the
 *     matching native implementation + a device test (see
 *     docs/APK-BUILD.md).
 *
 * How the native shell advertises itself (set by the Capacitor shell /
 * MainActivity before the WebView loads the app):
 *   - `window.__JSS_NATIVE__ = true`
 *   - `window.Capacitor.isNativePlatform()` returns true (Capacitor runtime)
 *   - `window.__JSS_NATIVE_CAPABILITIES__ = { canEndCall, canAnswerCall,
 *     canSilentMode, canOffscreenWake }` — only keys the native side has
 *     actually implemented may be true.
 *
 * NOTE (§AH Stream 8): the globals were renamed JXS → JSS, but the
 * readers below still accept the old `__JXS_NATIVE__` /
 * `__JXS_NATIVE_CAPABILITIES__` globals as a fallback — the existing
 * APK (built before the rename) sets the old names. The fallback can
 * be dropped once a fresh JSS-labelled APK sets the new names.
 */

/** True only when this web build is running inside the native (APK) shell. */
export function isNative(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  if (w.__JSS_NATIVE__ === true) return true;
  // Pre-rename APK compat (see the NOTE in the header comment).
  if (w.__JXS_NATIVE__ === true) return true;
  const capacitor = w.Capacitor as { isNativePlatform?: () => boolean } | undefined;
  if (capacitor && typeof capacitor.isNativePlatform === 'function') {
    try {
      return capacitor.isNativePlatform();
    } catch {
      return false;
    }
  }
  return false;
}

type NativeCapabilityFlags = {
  /** "Call kaat do" — end the ongoing call from the assistant (native only). */
  canEndCall: boolean;
  /** "Call pick karo" — answer an incoming call (native only). */
  canAnswerCall: boolean;
  /** Namaz silent mode — put the phone on silent (native only). */
  canSilentMode: boolean;
  /** Off-screen wake-up — "Hey Ali" with the screen off (native only). */
  canOffscreenWake: boolean;
};

/**
 * Capabilities the running shell actually provides. Read once at import:
 * the shell sets its globals before the web app loads, so a later change
 * is not expected. Every flag defaults to false; a flag becomes true only
 * when the app is native AND the native side advertised that capability.
 */
function readNativeCapabilities(): NativeCapabilityFlags {
  const none: NativeCapabilityFlags = {
    canEndCall: false,
    canAnswerCall: false,
    canSilentMode: false,
    canOffscreenWake: false,
  };
  if (typeof window === 'undefined') return none;
  if (!isNative()) return none;
  const w = window as unknown as Record<string, unknown>;
  // JSS globals first, pre-rename JXS globals as fallback (see NOTE above).
  const advertised = (w.__JSS_NATIVE_CAPABILITIES__ ?? w.__JXS_NATIVE_CAPABILITIES__) as Partial<NativeCapabilityFlags> | undefined;
  if (!advertised || typeof advertised !== 'object') return none;
  return {
    canEndCall: advertised.canEndCall === true,
    canAnswerCall: advertised.canAnswerCall === true,
    canSilentMode: advertised.canSilentMode === true,
    canOffscreenWake: advertised.canOffscreenWake === true,
  };
}

export const NATIVE_CAPABILITIES: NativeCapabilityFlags = readNativeCapabilities();

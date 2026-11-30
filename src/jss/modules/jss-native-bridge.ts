// @ts-nocheck
/**
 * Typed wrapper for the JSS native bridge (Track S5, 17 Nov 2026).
 *
 * The native side is the Capacitor plugin `JssNative`
 * (android/app/src/main/java/com/ali/voiceagent/JssNativePlugin.java).
 * The FULL contract — method names, params, return values, error codes,
 * and what is blocked on the device — lives in
 * docs/_wiring/s5-manifest.md. This file is only the TypeScript shape of
 * that contract so client tracks can call it without guessing.
 *
 * On the web (or an APK without the plugin) every call resolves
 * `{ available: false }` / rejects with `NATIVE_UNAVAILABLE` — never
 * throws synchronously, never fakes a native result.
 */

export type JssNativeErrorCode =
  | 'NATIVE_UNAVAILABLE'
  | 'ROLE_NOT_GRANTED'
  | 'PERMISSION_NOT_GRANTED'
  | 'OPT_IN_REQUIRED'
  | 'NOT_CONFIRMED'
  | 'OS_MUTED'
  | 'INVALID_ARGUMENT'
  | 'SECURITY_EXCEPTION'
  | 'UNAVAILABLE';

export interface JssNativeCapabilities {
  canOpenApps: boolean;
  canEndCall: boolean;
  canAnswerCall: boolean;
  canSilentMode: boolean;
  canSendSms: boolean;
  canHardMuteMic: boolean;
  canRequestAudioFocus: boolean;
  /** True since §AD — the native Heed ONNX scorer runs in WakeWordService. */
  canOffscreenWake: boolean;
  offscreenWakeEngine: 'not-implemented' | string;
  /** §AD: the user's lock-screen wake toggle (default OFF). */
  lockScreenWakeOptIn?: boolean;
  /** §AD: true once the Heed ONNX session is loaded and scoring. */
  offscreenScorerReady?: boolean;
  /** False until the "open your mic" phrase matcher ships. */
  canVoiceUnmute: boolean;
  canScrollOtherApps: boolean;
  // Runtime gates (evaluated live on the device):
  isDefaultDialer: boolean;
  hasAnswerPermission: boolean;
  hasSmsPermission: boolean;
  hasMicrophonePermission: boolean;
  hasNotificationPermission: boolean;
  dndAccessGranted: boolean;
  ignoringBatteryOptimizations: boolean;
  offscreenListeningRunning: boolean;
  offscreenOptIn: boolean;
}

export interface JssOpenAppResult {
  opened: boolean;
  method: 'launch-intent' | 'launch-intent-with-query-extra' | 'market-search' | 'market-details' | 'web-search-fallback' | 'web-details-fallback';
  packageName?: string;
  query?: string;
  /** True for openAppSearch: no standard Android contract delivers a query into an arbitrary app. */
  queryDeliveryNotGuaranteed?: boolean;
  note?: string;
}

export interface JssCallState {
  isInCall: boolean;
  isRinging: boolean;
  isDefaultDialer: boolean;
  hasAnswerPermission: boolean;
}

export interface JssMicMuteResult {
  muted: boolean;
  mode: 'app' | 'os';
  /** App-mode only: the service can (once the matcher ships) hear "open your mic". */
  voiceUnmuteAvailable: boolean;
  osMuteApplied?: boolean;
  warning?: string;
  note?: string;
}

export interface JssMicMuteState extends JssMicMuteResult {
  appMuted: boolean;
  osMuted: boolean;
}

export interface JssSilentModeResult {
  enabled: boolean;
  previousRingerMode?: number;
  restoredRingerMode?: number;
  dndApplied: boolean;
  needsDndAccess: boolean;
  note?: string;
}

export interface JssSmsResult {
  queued: boolean;
  parts: number;
  note?: string;
}

export interface JssOffscreenResult {
  started?: boolean;
  stopped?: boolean;
  running?: boolean;
  optIn?: boolean;
  /** §AD: the lock-screen wake toggle as the native side stored it. */
  lockScreenWake?: boolean;
  /** §AD: true once the Heed ONNX session is loaded and scoring. */
  scorerReady?: boolean;
  engine: 'not-implemented' | string;
  detectionAvailable: boolean;
  warning?: string;
  note?: string;
}

/** Minimal shape of the Capacitor runtime the web build already ships. */
interface JssCapacitorPlugins {
  JssNative?: Record<string, (args?: Record<string, unknown>) => Promise<unknown>>;
}

function getPlugin(): JssCapacitorPlugins['JssNative'] | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: { Plugins?: JssCapacitorPlugins } }).Capacitor;
  return cap?.Plugins?.JssNative ?? null;
}

/** True only inside the APK with the S5 plugin registered. */
export function isJssNativeAvailable(): boolean {
  return getPlugin() !== null;
}

async function callPlugin<T>(method: string, args?: Record<string, unknown>): Promise<T> {
  const plugin = getPlugin();
  if (!plugin || typeof plugin[method] !== 'function') {
    const err = new Error('JssNative plugin is not available (web build or pre-S5 APK).') as Error & {
      code: JssNativeErrorCode;
    };
    err.code = 'NATIVE_UNAVAILABLE';
    throw err;
  }
  return (await plugin[method](args)) as T;
}

export const jssNative = {
  getCapabilities: () => callPlugin<JssNativeCapabilities>('getCapabilities'),
  openApp: (packageName: string) => callPlugin<JssOpenAppResult>('openApp', { packageName }),
  openAppSearch: (packageName: string, query: string) =>
    callPlugin<JssOpenAppResult>('openAppSearch', { packageName, query }),
  openPlayStoreSearch: (query: string) =>
    callPlugin<JssOpenAppResult>('openPlayStoreSearch', { query }),
  openPlayStoreInstall: (packageName: string) =>
    callPlugin<JssOpenAppResult>('openPlayStoreInstall', { packageName }),
  getCallState: () => callPlugin<JssCallState>('getCallState'),
  requestDefaultDialerRole: () =>
    callPlugin<{ roleRequested: boolean; note?: string }>('requestDefaultDialerRole'),
  attendCall: () => callPlugin<{ accepted: boolean }>('attendCall'),
  endCall: () => callPlugin<{ ended: boolean; note?: string }>('endCall'),
  rejectCallAsBusy: () =>
    callPlugin<{ rejected: boolean; presentedAs: string; busyTone: boolean; note?: string }>(
      'rejectCallAsBusy',
    ),
  openDialer: (phoneNumber?: string) =>
    callPlugin<{ opened: boolean }>('openDialer', phoneNumber ? { phoneNumber } : {}),
  setMicrophoneMute: (muted: boolean, mode: 'app' | 'os' = 'app') =>
    callPlugin<JssMicMuteResult>('setMicrophoneMute', { muted, mode }),
  getMicrophoneMute: () => callPlugin<JssMicMuteState>('getMicrophoneMute'),
  setSilentMode: (enabled: boolean) =>
    callPlugin<JssSilentModeResult>('setSilentMode', { enabled }),
  getSilentMode: () =>
    callPlugin<JssSilentModeResult & { currentRingerMode: number; dndAccessGranted: boolean }>(
      'getSilentMode',
    ),
  openDndSettings: () => callPlugin<{ opened: boolean }>('openDndSettings'),
  sendSms: (phoneNumber: string, message: string, confirmed: boolean) =>
    callPlugin<JssSmsResult>('sendSms', { phoneNumber, message, confirmed }),
  requestSmsPermission: () => callPlugin<{ granted: boolean }>('requestSmsPermission'),
  startOffscreenListening: (optIn: boolean) =>
    callPlugin<JssOffscreenResult>('startOffscreenListening', { optIn }),
  stopOffscreenListening: () => callPlugin<JssOffscreenResult>('stopOffscreenListening'),
  getOffscreenListeningState: () => callPlugin<JssOffscreenResult>('getOffscreenListeningState'),
  /** §AD: the lock-screen wake toggle — persists the choice natively and starts/stops the service. */
  setLockScreenWake: (enabled: boolean) =>
    callPlugin<JssOffscreenResult>('setLockScreenWake', { enabled }),
  getBatteryOptimizationState: () => callPlugin<{ ignoring: boolean }>('getBatteryOptimizationState'),
  requestIgnoreBatteryOptimizations: () =>
    callPlugin<{ requested: boolean; note?: string }>('requestIgnoreBatteryOptimizations'),
  /** §AL Stream 2: first-run permission flow — best-effort native
   *  permission requests. The Android plugin may not implement these
   *  methods yet; a missing method rejects with NATIVE_UNAVAILABLE
   *  and the caller falls back to the web permission prompt. */
  requestMicrophonePermission: () => callPlugin<{ granted: boolean }>('requestMicrophonePermission'),
  requestNotificationPermission: () => callPlugin<{ granted: boolean }>('requestNotificationPermission'),
  /** §AD: deep-link to the app's system settings (mic permission, battery) — the user grants there. */
  openAppSettings: () => callPlugin<{ opened: boolean }>('openAppSettings'),
  requestAudioFocus: () => callPlugin<{ requested: boolean; focusGranted: boolean }>('requestAudioFocus'),
  abandonAudioFocus: () => callPlugin<{ abandoned: boolean }>('abandonAudioFocus'),
};

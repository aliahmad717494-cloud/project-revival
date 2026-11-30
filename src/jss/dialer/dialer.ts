// @ts-nocheck
/**
 * Default-dialer bridge — TypeScript side of the Android InCallService
 * (backlog §AA, 19 Nov 2026).
 *
 * The native side is the Capacitor plugin `JssDialer`
 * (android/app/src/main/java/com/ali/voiceagent/JssDialerPlugin.java)
 * over `JssInCallService`. This file is the typed wrapper around that
 * contract plus the honest gates the web side enforces before any
 * native call:
 *
 *   - No native plugin (web build / old APK) → every call resolves
 *     `nativeAvailable: false` — never throws, never fakes a call.
 *   - Not the default dialer → the native side refuses with
 *     NOT_DEFAULT_DIALER; dialling falls back to the system dialer
 *     (tel: / ACTION_DIAL) — the §Z dictated-number flow's fallback.
 *   - Emergency numbers bypass the role gate in the native plugin
 *     (PhoneNumberUtils.isEmergencyNumber, checked FIRST); this file
 *     never blocks them either.
 *
 * Port seam (mirrors src/modules/scroll/scroll-service.ts): the
 * harness tests inject a mock `DialerNativePort`; production uses
 * `window.Capacitor.Plugins.JssDialer`. The plugin is reached through
 * the same `window.Capacitor.Plugins` lookup the other bridges use
 * (duplicated here deliberately — one small lookup, no fork of the
 * S5 bridge in src/modules/jss-native-bridge.ts).
 *
 * The agent NEVER speaks into a SIM call and NEVER hears the caller
 * through the app — the bridge only carries call CONTROL (answer /
 * reject / end / hold / mute / speaker / DTMF) and call STATE (who is
 * calling, missed calls). The voice wiring (parser kinds +
 * dialer-control action) is the integration patch
 * (docs/DIALER-INTEGRATION-PATCH.md), applied after §Z lands.
 */

import type { CallLogEntry, LiveCall, MissedCallNote } from './call-log';
import { getDialerString, type DialerLangVariant } from './dialer-strings';

export type { CallLogEntry, LiveCall, MissedCallNote } from './call-log';

export type DialerCallState = LiveCall['state'];

/** Machine-readable refusal codes from the native plugin. */
export type DialerGateCode =
  | 'NOT_DEFAULT_DIALER'
  | 'PERMISSION_NOT_GRANTED'
  | 'NO_RINGING_CALL'
  | 'NO_ACTIVE_CALL'
  | 'UNAVAILABLE'
  | 'SECURITY_EXCEPTION'
  | 'INVALID_ARGUMENT';

/** Which string key a refusal maps to (the action layer renders it
 *  in the user's language via getDialerString). */
export function dialerRefusalKey(code: DialerGateCode): string {
  switch (code) {
    case 'NOT_DEFAULT_DIALER': return 'notDefaultRefusal';
    case 'NO_RINGING_CALL': return 'noRingingCall';
    case 'NO_ACTIVE_CALL': return 'noActiveCall';
    case 'PERMISSION_NOT_GRANTED': return 'permissionNeeded';
    default: return 'unavailable';
  }
}

export interface DialerState {
  /** False on the web build / pre-§AA APK (no plugin at all). */
  nativeAvailable: boolean;
  /** True when the user chose JSS as the default Phone app. */
  isDefaultDialer: boolean;
  hasCallPhonePermission: boolean;
  hasReadCallLogPermission: boolean;
  hasReadContactsPermission: boolean;
  hasAnswerPermission: boolean;
  currentCall: LiveCall | null;
  muted: boolean;
  speakerOn: boolean;
  missedCount: number;
}

export interface DialerContact {
  name: string | null;
  number: string | null;
}

export type DialMethod = 'native-place-call' | 'tel-fallback' | 'system-dialer';

export interface DialResult {
  dialled: boolean;
  method: DialMethod | null;
  emergency: boolean;
  /** The tel: URL that was opened for a tel-fallback dial. */
  telUrl?: string;
  /** Honest refusal code when dialled is false. */
  code?: DialerGateCode;
  note?: string;
}

/** The native port — the seam the harness tests mock. */
export interface DialerNativePort {
  getState(): Promise<{
    isDefaultDialer: boolean;
    hasCallPhonePermission?: boolean;
    hasReadCallLogPermission?: boolean;
    hasReadContactsPermission?: boolean;
    hasAnswerPermission?: boolean;
    currentCall?: LiveCall | null;
    muted?: boolean;
    speakerOn?: boolean;
    missedCount?: number;
  }>;
  requestDefaultDialer(): Promise<{ roleRequested: boolean }>;
  openDefaultAppsSettings(): Promise<{ opened: boolean }>;
  answerCall(): Promise<{ answered: boolean }>;
  rejectCall(): Promise<{ rejected: boolean }>;
  endCall(): Promise<{ ended: boolean }>;
  holdCall(): Promise<{ held: boolean }>;
  resumeCall(): Promise<{ resumed: boolean }>;
  setMuted(muted: boolean): Promise<{ muted: boolean }>;
  setSpeakerphone(speaker: boolean): Promise<{ speakerOn: boolean }>;
  playDtmf(digit: string): Promise<{ played: boolean }>;
  dialNumber(phoneNumber: string): Promise<{
    dialled: boolean;
    emergency?: boolean;
    method?: string;
  }>;
  getCallLog(limit?: number): Promise<{ entries: CallLogEntry[] }>;
  getMissedCalls(): Promise<{ entries: MissedCallNote[]; count: number }>;
  clearMissedCalls(): Promise<{ cleared: boolean }>;
  getContacts(limit?: number): Promise<{ entries: DialerContact[] }>;
  openDialer(phoneNumber?: string): Promise<{ opened: boolean }>;
  requestCallPhonePermission(): Promise<{ granted: boolean }>;
  requestReadCallLogPermission(): Promise<{ granted: boolean }>;
  requestReadContactsPermission(): Promise<{ granted: boolean }>;
}

type CapacitorPlugin = Record<string, ((args?: Record<string, unknown>) => Promise<unknown>) | undefined> & {
  addListener?: (event: string, cb: (data: unknown) => void) => Promise<{ remove: () => void }> | { remove: () => void };
};

function getPlugin(): CapacitorPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: { Plugins?: { JssDialer?: CapacitorPlugin } } }).Capacitor;
  return cap?.Plugins?.JssDialer ?? null;
}

export function isDialerNativeAvailable(): boolean {
  const plugin = getPlugin();
  return !!plugin && typeof plugin.getDialerState === 'function';
}

/** Default port: the real Capacitor plugin. Absent on web → null. */
export function defaultDialerNativePort(): DialerNativePort | null {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.getDialerState !== 'function') return null;
  const call = async <T>(method: string, args?: Record<string, unknown>): Promise<T> => {
    const fn = plugin[method];
    if (typeof fn !== 'function') throw new Error(`JssDialer.${method} is not available in this APK.`);
    return (await fn(args)) as T;
  };
  return {
    getState: () => call<{
      isDefaultDialer: boolean;
      hasCallPhonePermission?: boolean;
      hasReadCallLogPermission?: boolean;
      hasReadContactsPermission?: boolean;
      hasAnswerPermission?: boolean;
      currentCall?: LiveCall | null;
      muted?: boolean;
      speakerOn?: boolean;
      missedCount?: number;
    }>('getDialerState'),
    requestDefaultDialer: () => call<{ roleRequested: boolean }>('requestDefaultDialer'),
    openDefaultAppsSettings: () => call<{ opened: boolean }>('openDefaultAppsSettings'),
    answerCall: () => call<{ answered: boolean }>('answerCall'),
    rejectCall: () => call<{ rejected: boolean }>('rejectCall'),
    endCall: () => call<{ ended: boolean }>('endCall'),
    holdCall: () => call<{ held: boolean }>('holdCall'),
    resumeCall: () => call<{ resumed: boolean }>('resumeCall'),
    setMuted: (muted) => call<{ muted: boolean }>('setMuted', { muted }),
    setSpeakerphone: (speaker) => call<{ speakerOn: boolean }>('setSpeakerphone', { speaker }),
    playDtmf: (digit) => call<{ played: boolean }>('playDtmf', { digit }),
    dialNumber: (phoneNumber) => call<{
      dialled: boolean;
      emergency?: boolean;
      method?: string;
    }>('dialNumber', { phoneNumber }),
    getCallLog: (limit) => call<{ entries: CallLogEntry[] }>('getCallLog', { limit }),
    getMissedCalls: () => call<{ entries: MissedCallNote[]; count: number }>('getMissedCalls'),
    clearMissedCalls: () => call<{ cleared: boolean }>('clearMissedCalls'),
    getContacts: (limit) => call<{ entries: DialerContact[] }>('getContacts', { limit }),
    openDialer: (phoneNumber) => call<{ opened: boolean }>('openDialer', { phoneNumber }),
    requestCallPhonePermission: () => call<{ granted: boolean }>('requestCallPhonePermission'),
    requestReadCallLogPermission: () => call<{ granted: boolean }>('requestReadCallLogPermission'),
    requestReadContactsPermission: () => call<{ granted: boolean }>('requestReadContactsPermission'),
  };
}

export interface DialerDeps {
  native?: DialerNativePort | null;
  /** Test seam / web fallback: how a tel: link is opened. Defaults
   *  to setting window.location.href. */
  openTelUrl?: (url: string) => void;
}

export function defaultDialerState(): DialerState {
  return {
    nativeAvailable: false,
    isDefaultDialer: false,
    hasCallPhonePermission: false,
    hasReadCallLogPermission: false,
    hasReadContactsPermission: false,
    hasAnswerPermission: false,
    currentCall: null,
    muted: false,
    speakerOn: false,
    missedCount: 0,
  };
}

/** Live state: plugin state + the web-build honest default. Never throws. */
export async function getDialerState(deps: DialerDeps = {}): Promise<DialerState> {
  const port = deps.native ?? defaultDialerNativePort();
  if (!port) return defaultDialerState();
  try {
    const s = await port.getState();
    return {
      nativeAvailable: true,
      isDefaultDialer: s.isDefaultDialer === true,
      hasCallPhonePermission: s.hasCallPhonePermission === true,
      hasReadCallLogPermission: s.hasReadCallLogPermission === true,
      hasReadContactsPermission: s.hasReadContactsPermission === true,
      hasAnswerPermission: s.hasAnswerPermission === true,
      currentCall: s.currentCall ?? null,
      muted: s.muted === true,
      speakerOn: s.speakerOn === true,
      missedCount: s.missedCount ?? 0,
    };
  } catch {
    return { ...defaultDialerState(), nativeAvailable: true };
  }
}

/** Extract the native refusal code from a thrown plugin error, if it
 *  carries one (Capacitor rejects with { code, message }). */
export function dialerErrorCode(e: unknown): DialerGateCode | null {
  if (e && typeof e === 'object') {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string') {
      const known: DialerGateCode[] = [
        'NOT_DEFAULT_DIALER', 'PERMISSION_NOT_GRANTED', 'NO_RINGING_CALL',
        'NO_ACTIVE_CALL', 'UNAVAILABLE', 'SECURITY_EXCEPTION', 'INVALID_ARGUMENT',
      ];
      if ((known as string[]).includes(code)) return code as DialerGateCode;
    }
    const message = (e as { message?: unknown }).message;
    if (typeof message === 'string') {
      for (const c of ['NOT_DEFAULT_DIALER', 'PERMISSION_NOT_GRANTED', 'NO_RINGING_CALL', 'NO_ACTIVE_CALL'] as const) {
        if (message.includes(c)) return c;
      }
    }
  }
  return null;
}

export interface DialerActionResult {
  ok: boolean;
  code?: DialerGateCode;
  /** Language-neutral note; the caller renders the refusal string
   *  for the code via getDialerString(dialerRefusalKey(code)). */
  note?: string;
}

async function runDialerAction(
  deps: DialerDeps,
  fn: (port: DialerNativePort) => Promise<unknown>,
  unavailableNote: string,
): Promise<DialerActionResult> {
  const port = deps.native ?? defaultDialerNativePort();
  if (!port) return { ok: false, code: 'UNAVAILABLE', note: unavailableNote };
  try {
    await fn(port);
    return { ok: true };
  } catch (e) {
    return { ok: false, code: dialerErrorCode(e) ?? 'UNAVAILABLE' };
  }
}

/** Answer the ringing call. The agent picks up; the USER talks. */
export function answerIncomingCall(deps: DialerDeps = {}): Promise<DialerActionResult> {
  return runDialerAction(deps, (p) => p.answerCall(), 'Dialer is not available on this device.');
}

/** Reject the ringing call. */
export function rejectIncomingCall(deps: DialerDeps = {}): Promise<DialerActionResult> {
  return runDialerAction(deps, (p) => p.rejectCall(), 'Dialer is not available on this device.');
}

/** End the live call. */
export function endLiveCall(deps: DialerDeps = {}): Promise<DialerActionResult> {
  return runDialerAction(deps, (p) => p.endCall(), 'Dialer is not available on this device.');
}

/** Hold / resume the live call. */
export function holdLiveCall(deps: DialerDeps = {}): Promise<DialerActionResult> {
  return runDialerAction(deps, (p) => p.holdCall(), 'Dialer is not available on this device.');
}

export function resumeLiveCall(deps: DialerDeps = {}): Promise<DialerActionResult> {
  return runDialerAction(deps, (p) => p.resumeCall(), 'Dialer is not available on this device.');
}

export function setCallMuted(muted: boolean, deps: DialerDeps = {}): Promise<DialerActionResult> {
  return runDialerAction(deps, (p) => p.setMuted(muted), 'Dialer is not available on this device.');
}

export function setCallSpeakerphone(speaker: boolean, deps: DialerDeps = {}): Promise<DialerActionResult> {
  return runDialerAction(deps, (p) => p.setSpeakerphone(speaker), 'Dialer is not available on this device.');
}

export function sendDtmf(digit: string, deps: DialerDeps = {}): Promise<DialerActionResult> {
  if (!/^[0-9*#]$/.test(digit)) {
    return Promise.resolve({ ok: false, code: 'INVALID_ARGUMENT' as DialerGateCode });
  }
  return runDialerAction(deps, (p) => p.playDtmf(digit), 'Dialer is not available on this device.');
}

/**
 * Build a tel: URL per RFC 3966: separators stripped, a leading '+'
 * kept literally (encodeURIComponent would turn it into %2B), and '#'
 * percent-encoded (an unencoded '#' would start a URL fragment and
 * truncate the number — e.g. USSD *123#). '*' is allowed as-is.
 *
 * Honesty sweep fix (25 Nov 2026): the old code wrapped the whole
 * number in encodeURIComponent, so '+92…' became 'tel:%2B92…'.
 */
export function buildTelUrl(phoneNumber: string): string {
  const cleaned = phoneNumber.trim().replace(/[\s\-().]/g, '');
  return `tel:${cleaned.replace(/#/g, '%23')}`;
}

/**
 * Default tel: opener: a real <a href="tel:..."> click — the same
 * mechanism as tapping a phone link. Unlike assigning
 * window.location.href, it never navigates the app itself away when
 * the device has no phone app: the page stays put and the user can
 * copy the number instead.
 *
 * Honesty sweep fix (25 Nov 2026): location.href = 'tel:…' silently
 * did nothing on desktop browsers and inside the app preview, while
 * the panel claimed the number had "opened in the system dialer".
 */
export function openTelUrlDefault(url: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const a = document.createElement('a');
  a.href = url;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Dial a number through the JSS dialer, with the honest fallback.
 *
 *   1. Native plugin present → dialNumber(): emergency numbers are
 *      handed to the system dialer at once (native, ungated);
 *      non-emergency numbers dial natively when JSS is the default
 *      dialer, and refuse NOT_DEFAULT_DIALER otherwise.
 *   2. NOT_DEFAULT_DIALER (or no native plugin at all — web build)
 *      → open the system dialer with the number prefilled (tel: /
 *      ACTION_DIAL) and return method 'tel-fallback'. The user taps
 *      Call there. This is the §Z dictated-number flow's fallback.
 *   3. Any other native refusal (permission, security) → dialled:
 *      false with the code, no fallback, no fake dial.
 *
 * The number must already be confirmed (the §Z read-back) — this
 * function never asks, it only dials.
 */
export async function dialNumberWithFallback(
  phoneNumber: string,
  deps: DialerDeps = {},
  lang: DialerLangVariant = 'ur-roman',
): Promise<DialResult> {
  const openTel = deps.openTelUrl ?? openTelUrlDefault;
  const telFallback = (): DialResult => {
    const telUrl = buildTelUrl(phoneNumber);
    openTel(telUrl);
    return {
      dialled: true,
      method: 'tel-fallback',
      emergency: false,
      telUrl,
      note: getDialerString(lang, 'dialledFallback', { number: phoneNumber }),
    };
  };
  const port = deps.native ?? defaultDialerNativePort();
  if (!port) return telFallback();
  try {
    const res = await port.dialNumber(phoneNumber);
    return {
      dialled: res.dialled === true,
      method: res.emergency ? 'system-dialer' : 'native-place-call',
      emergency: res.emergency === true,
      note: getDialerString(lang, 'dialledNative', {}),
    };
  } catch (e) {
    const code = dialerErrorCode(e);
    if (code === 'NOT_DEFAULT_DIALER') return telFallback();
    return { dialled: false, method: null, emergency: false, code: code ?? 'UNAVAILABLE' };
  }
}

/** Call log from the native provider (empty + honest on web). */
export async function getDialerCallLog(
  limit = 50,
  deps: DialerDeps = {},
): Promise<{ entries: CallLogEntry[]; available: boolean; code?: DialerGateCode }> {
  const port = deps.native ?? defaultDialerNativePort();
  if (!port) return { entries: [], available: false, code: 'UNAVAILABLE' };
  try {
    const res = await port.getCallLog(limit);
    return { entries: res.entries ?? [], available: true };
  } catch (e) {
    return { entries: [], available: false, code: dialerErrorCode(e) ?? 'UNAVAILABLE' };
  }
}

/** Missed calls the service noted (empty + honest on web). */
export async function getDialerMissedCalls(
  deps: DialerDeps = {},
): Promise<{ entries: MissedCallNote[]; available: boolean }> {
  const port = deps.native ?? defaultDialerNativePort();
  if (!port) return { entries: [], available: false };
  try {
    const res = await port.getMissedCalls();
    return { entries: res.entries ?? [], available: true };
  } catch {
    return { entries: [], available: false };
  }
}

/** Contacts from the device address book (permission-gated). */
export async function getDialerContacts(
  limit = 500,
  deps: DialerDeps = {},
): Promise<{ entries: DialerContact[]; available: boolean; code?: DialerGateCode }> {
  const port = deps.native ?? defaultDialerNativePort();
  if (!port) return { entries: [], available: false, code: 'UNAVAILABLE' };
  try {
    const res = await port.getContacts(limit);
    return { entries: res.entries ?? [], available: true };
  } catch (e) {
    return { entries: [], available: false, code: dialerErrorCode(e) ?? 'UNAVAILABLE' };
  }
}

// ------------------------------------------------------------------
// Events from the native service (call-state changes + missed calls).
// Same subscribe pattern as scroll-service.ts: a no-op when the
// plugin (or addListener) is absent — the web build simply never
// receives native call events, which is the honest state.
// ------------------------------------------------------------------

export interface DialerCallStateEvent {
  state?: string;
  number?: string | null;
  name?: string | null;
  direction?: string;
  at?: number;
}

export interface DialerMissedCallEvent {
  number?: string | null;
  name?: string | null;
  at?: number;
}

const EVENT_DIALER_CALL_STATE = 'dialerCallState';
const EVENT_DIALER_MISSED_CALL = 'dialerMissedCall';

function subscribeDialerEvent(
  event: string,
  cb: (data: unknown) => void,
): () => void {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.addListener !== 'function') return () => {};
  let handle: { remove: () => void } | null = null;
  let removed = false;
  try {
    const maybe = plugin.addListener(event, cb);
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

export function subscribeDialerCallState(
  cb: (event: DialerCallStateEvent) => void,
): () => void {
  return subscribeDialerEvent(EVENT_DIALER_CALL_STATE, (data) => {
    cb((data ?? {}) as DialerCallStateEvent);
  });
}

export function subscribeDialerMissedCall(
  cb: (event: DialerMissedCallEvent) => void,
): () => void {
  return subscribeDialerEvent(EVENT_DIALER_MISSED_CALL, (data) => {
    cb((data ?? {}) as DialerMissedCallEvent);
  });
}

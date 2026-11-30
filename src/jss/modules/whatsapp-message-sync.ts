// @ts-nocheck
import { getApiBaseUrl } from './config';
/**
 * WhatsApp message reading — TypeScript side (§AC-D, 19 Nov 2026).
 *
 * The APK half is `WhatsAppNotificationListenerService.java` (captures
 * WhatsApp notifications ONLY — sender + text as shown — when
 * notification access is enabled AND the user consented in-app) plus
 * the `JssNative` plugin methods `getWhatsAppNotificationState` /
 * `getPendingWhatsAppMessages` / `clearPendingWhatsAppMessages` /
 * `setWhatsAppMessageConsent` / `openNotificationAccessSettings`.
 * The server half already exists (server/lib/messages.js, migration
 * v17): POST /api/v1/messages/sync, GET /api/v1/messages/digest,
 * /lookup, /status. This module is the typed wrapper around both
 * sides plus the reply formatting for the voice action.
 *
 * NOTE on `src/modules/jss-native-bridge.ts`: that file is owned by
 * another track and is NOT edited here, so this module reaches the
 * plugin through the same `window.Capacitor.Plugins.JssNative`
 * lookup the scroll module uses (duplicated here, deliberately — one
 * small lookup, no fork of the bridge). When the coordinator next
 * touches the bridge, these methods can move into it.
 *
 * HONEST BOUNDARY (binding, same as server/lib/messages.js): the web
 * CANNOT read WhatsApp; there is NO third-party WhatsApp
 * message-reading API; full chat history can NEVER be read — only
 * notifications the APK saw (with permission + consent) and synced.
 * Every read here answers from SYNCED data only; without permission
 * or synced data it says so honestly and NEVER invents a message.
 *
 * On the web (or an APK without the plugin) every native call
 * resolves `nativeAvailable: false` — never throws synchronously,
 * never fakes a capture or a sync.
 */

export const WHATSAPP_MESSAGE_CONSENT_KEY = 'ali-ai-voice-agent.whatsapp-message-consent.v1';

/** WhatsApp packages the listener captures (nothing else, ever). */
export const WHATSAPP_PACKAGES = ['com.whatsapp', 'com.whatsapp.w4b'] as const;

/** Honest unavailable strings, in the user's reply language. */
export const WHATSAPP_UNAVAILABLE_EN =
  'WhatsApp has no third-party message-reading API. Only WhatsApp notifications the APK saw (with your permission) can appear here — never full chat history.';
export const WHATSAPP_UNAVAILABLE_ROMAN =
  'WhatsApp ka koi third-party message-reading API nahi hai. Sirf woh WhatsApp notifications dikh sakti hain jo APK ne aap ki ijazat se dekhi hon — poori chat history kabhi nahi.';
export const WHATSAPP_UNAVAILABLE_URDU =
  'واٹس ایپ کا کوئی تھرڈ پارٹی میسج ریڈنگ API نہیں ہے۔ صرف وہ واٹس ایپ نوٹیفکیشنز دکھ سکتی ہیں جو APK نے آپ کی اجازت سے دیکھی ہوں — پوری چیٹ ہسٹری کبھی نہیں۔';

export function isWhatsAppMessageConsentGranted(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(WHATSAPP_MESSAGE_CONSENT_KEY) === 'granted';
  } catch {
    return false;
  }
}

export function setWhatsAppMessageConsent(granted: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (granted) localStorage.setItem(WHATSAPP_MESSAGE_CONSENT_KEY, 'granted');
    else localStorage.removeItem(WHATSAPP_MESSAGE_CONSENT_KEY);
  } catch {
    /* storage blocked — consent simply does not persist */
  }
}

export interface PendingWhatsAppMessage {
  channel: 'whatsapp';
  sender: string;
  text: string;
  receivedAt: number;
}

export interface WhatsAppNotificationState {
  /** False on the web build / pre-§AC-D APK (no plugin at all). */
  nativeAvailable: boolean;
  /** True when the listener is enabled in Android Settings. */
  notificationAccessGranted: boolean;
  /** True when the user granted the in-app consent (native flag). */
  consentGranted: boolean;
  /** Captured messages still waiting to be synced. */
  pendingCount: number;
  /** Messages ever captured by the listener on this device. */
  capturedCount: number;
}

/** The native port — the seam the harness tests mock. */
export interface WhatsAppNativePort {
  getState(): Promise<{
    notificationAccessGranted: boolean;
    consentGranted: boolean;
    pendingCount?: number;
    capturedCount?: number;
  }>;
  getPending(): Promise<{ messages: PendingWhatsAppMessage[]; count?: number }>;
  clearPending(): Promise<{ cleared: boolean }>;
  setConsent(granted: boolean): Promise<{ consentGranted: boolean }>;
  openNotificationAccessSettings(): Promise<{ opened: boolean }>;
}

type CapacitorPlugin = Record<string, ((args?: Record<string, unknown>) => Promise<unknown>) | undefined> & {
  addListener?: (event: string, cb: (data: unknown) => void) => Promise<{ remove: () => void }> | { remove: () => void };
};

function getPlugin(): CapacitorPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: { Plugins?: { JssNative?: CapacitorPlugin } } }).Capacitor;
  return cap?.Plugins?.JssNative ?? null;
}

export function isWhatsAppNativeAvailable(): boolean {
  const plugin = getPlugin();
  return !!plugin && typeof plugin.getWhatsAppNotificationState === 'function';
}

/** Default port: the real Capacitor plugin. Absent on web → null. */
export function defaultWhatsAppNativePort(): WhatsAppNativePort | null {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.getWhatsAppNotificationState !== 'function') return null;
  const call = async <T>(method: string, args?: Record<string, unknown>): Promise<T> => {
    const fn = plugin[method];
    if (typeof fn !== 'function') throw new Error(`JssNative.${method} is not available in this APK.`);
    return (await fn(args)) as T;
  };
  return {
    getState: () =>
      call<{
        notificationAccessGranted: boolean;
        consentGranted: boolean;
        pendingCount?: number;
        capturedCount?: number;
      }>('getWhatsAppNotificationState'),
    getPending: () =>
      call<{ messages: PendingWhatsAppMessage[]; count?: number }>('getPendingWhatsAppMessages'),
    clearPending: () => call<{ cleared: boolean }>('clearPendingWhatsAppMessages'),
    setConsent: (granted) =>
      call<{ consentGranted: boolean }>('setWhatsAppMessageConsent', { granted }),
    openNotificationAccessSettings: () =>
      call<{ opened: boolean }>('openNotificationAccessSettings'),
  };
}

export function defaultWhatsAppNotificationState(): WhatsAppNotificationState {
  return {
    nativeAvailable: false,
    notificationAccessGranted: false,
    consentGranted: isWhatsAppMessageConsentGranted(),
    pendingCount: 0,
    capturedCount: 0,
  };
}

/** Live native state: plugin state + local consent flag. Never throws. */
export async function getWhatsAppNotificationState(
  native?: WhatsAppNativePort | null,
): Promise<WhatsAppNotificationState> {
  const port = native ?? defaultWhatsAppNativePort();
  if (!port) return defaultWhatsAppNotificationState();
  try {
    const state = await port.getState();
    return {
      nativeAvailable: true,
      notificationAccessGranted: state.notificationAccessGranted === true,
      // BOTH flags must agree: the web flag is the disclosure tick,
      // the native flag is what the listener service actually reads.
      consentGranted: state.consentGranted === true && isWhatsAppMessageConsentGranted(),
      pendingCount: state.pendingCount ?? 0,
      capturedCount: state.capturedCount ?? 0,
    };
  } catch {
    return { ...defaultWhatsAppNotificationState(), nativeAvailable: true };
  }
}

/** Mirror the consent tick to the native side (listener reads it). */
export async function setWhatsAppMessageConsentNative(
  granted: boolean,
  native?: WhatsAppNativePort | null,
): Promise<boolean> {
  setWhatsAppMessageConsent(granted);
  const port = native ?? defaultWhatsAppNativePort();
  if (!port) return false;
  try {
    const res = await port.setConsent(granted);
    return res.consentGranted === granted;
  } catch {
    return false;
  }
}

/** Open the system notification-listener settings (user enables JSS there). */
export async function openNotificationAccessSettings(
  native?: WhatsAppNativePort | null,
): Promise<boolean> {
  const port = native ?? defaultWhatsAppNativePort();
  if (!port) return false;
  try {
    const res = await port.openNotificationAccessSettings();
    return res.opened === true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Sync: pending queue → POST /api/v1/messages/sync (existing endpoint)
// ---------------------------------------------------------------------------

export type WhatsAppSyncStatus =
  | 'synced'
  | 'nothing_pending'
  | 'not_available' // web build / pre-§AC-D APK — no native queue at all
  | 'consent_required'
  | 'access_not_granted'
  | 'permission_not_granted' // server refused: 'whatsapp' permission not granted server-side
  | 'unauthenticated'
  | 'failed';

export interface WhatsAppSyncResult {
  status: WhatsAppSyncStatus;
  /** Messages uploaded in this sync (0 unless status is 'synced'). */
  synced: number;
  skippedDuplicates: number;
  /** Human-readable note in the caller's language (see format helpers). */
  message: string;
}

export interface WhatsAppSyncDeps {
  native?: WhatsAppNativePort | null;
  fetchFn?: typeof fetch;
  baseUrl?: string;
  csrfToken?: string | null;
  /** Reply language for status messages (7 tables); defaults to Roman Urdu. */
  language?: string;
  variant?: string;
}

/**
 * Sync the listener's pending WhatsApp notifications to the server.
 * Gates, in order — each failure returns a status, never a fake sync:
 *  1. No native plugin → 'not_available' (web cannot capture).
 *  2. No consent (web flag AND native flag) → 'consent_required'.
 *  3. Notification access not enabled → 'access_not_granted'.
 *  4. Empty queue → 'nothing_pending'.
 *  5. Server 401 / 403 / other failure → reported honestly.
 * On success the native queue is cleared exactly once, so a message
 * is never uploaded twice from the queue (the server also dedupes).
 */
export async function syncPendingWhatsAppMessages(
  deps: WhatsAppSyncDeps = {},
): Promise<WhatsAppSyncResult> {
  const s = whatsappStrings(resolveReplyLanguage(deps.language ?? 'ur', deps.variant ?? 'roman'));
  const port = deps.native ?? defaultWhatsAppNativePort();
  if (!port) {
    return {
      status: 'not_available', synced: 0, skippedDuplicates: 0,
      message: s.syncNotAvailable,
    };
  }
  if (!isWhatsAppMessageConsentGranted()) {
    return {
      status: 'consent_required', synced: 0, skippedDuplicates: 0,
      message: s.syncConsentRequired,
    };
  }
  let state: WhatsAppNotificationState;
  try {
    state = await getWhatsAppNotificationState(port);
  } catch {
    return { status: 'failed', synced: 0, skippedDuplicates: 0, message: s.syncFailed };
  }
  if (!state.notificationAccessGranted) {
    return {
      status: 'access_not_granted', synced: 0, skippedDuplicates: 0,
      message: s.syncAccessNotGranted,
    };
  }
  if (!state.consentGranted) {
    return {
      status: 'consent_required', synced: 0, skippedDuplicates: 0,
      message: s.syncConsentRequired,
    };
  }
  let pending: PendingWhatsAppMessage[];
  try {
    const res = await port.getPending();
    pending = Array.isArray(res.messages) ? res.messages : [];
  } catch {
    return { status: 'failed', synced: 0, skippedDuplicates: 0, message: s.syncFailed };
  }
  // Only well-formed WhatsApp items go up — a corrupt queue entry is
  // dropped, never repaired into an invented message.
  const messages = pending
    .filter((m) => m && typeof m.sender === 'string' && m.sender.trim()
      && typeof m.text === 'string' && m.text.trim()
      && Number.isFinite(m.receivedAt))
    .map((m) => ({
      channel: 'whatsapp' as const,
      sender: m.sender.trim(),
      text: m.text.trim(),
      receivedAt: m.receivedAt,
    }));
  if (messages.length === 0) {
    return { status: 'nothing_pending', synced: 0, skippedDuplicates: 0, message: s.syncNothingPending };
  }
  const fetchFn = deps.fetchFn ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchFn) {
    return { status: 'failed', synced: 0, skippedDuplicates: 0, message: s.serverUnreachableDigest };
  }
  const baseUrl = deps.baseUrl ?? getApiBaseUrl();
  let res: Response;
  try {
    res = await fetchFn(`${baseUrl}/messages/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(deps.csrfToken ? { 'X-CSRF-Token': deps.csrfToken } : {}),
      },
      body: JSON.stringify({ consent: true, messages }),
    });
  } catch {
    return { status: 'failed', synced: 0, skippedDuplicates: 0, message: s.serverUnreachableDigest };
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  if (res.status === 401) {
    return { status: 'unauthenticated', synced: 0, skippedDuplicates: 0, message: s.syncUnauthenticated };
  }
  if (res.status === 403) {
    const msg = typeof body?.error === 'object' && body.error !== null
      && typeof (body.error as { message?: unknown }).message === 'string'
      ? (body.error as { message: string }).message
      : s.syncPermissionNotGranted;
    return { status: 'permission_not_granted', synced: 0, skippedDuplicates: 0, message: msg };
  }
  if (!res.ok) {
    const msg = typeof body?.error === 'object' && body.error !== null
      && typeof (body.error as { message?: unknown }).message === 'string'
      ? (body.error as { message: string }).message
      : s.syncFailed;
    return { status: 'failed', synced: 0, skippedDuplicates: 0, message: msg };
  }
  const synced = (body?.synced as { messages?: unknown } | undefined)?.messages;
  const syncedCount = typeof synced === 'number' ? synced : 0;
  const skipped = typeof body?.skippedDuplicates === 'number' ? body.skippedDuplicates : 0;
  // Success → clear the native queue exactly once, so the same
  // notifications are never uploaded twice.
  try {
    await port.clearPending();
  } catch {
    /* queue stays — the server dedupes on re-sync, so nothing is invented */
  }
  return {
    status: 'synced', synced: syncedCount, skippedDuplicates: skipped,
    message: s.syncDone(syncedCount),
  };
}

// ---------------------------------------------------------------------------
// Reads — synced data only (GET /api/v1/messages/*)
// ---------------------------------------------------------------------------

export interface MessageDigestGroup {
  sender: string;
  senderPhone?: string | null;
  count: number;
  messages: Array<{ id: string; channel: string; text: string; receivedAt: number }>;
}

export interface MessageDigestBody {
  ok?: boolean;
  available?: boolean;
  reason?: string;
  date?: string;
  total?: number;
  callsToday?: number;
  groups?: MessageDigestGroup[];
  message?: string;
}

export interface MessageLookupBody {
  ok?: boolean;
  available?: boolean;
  reason?: string;
  found?: boolean;
  ambiguous?: boolean;
  contact?: string;
  contactPhone?: string | null;
  messageCount?: number;
  callCount?: number;
  messages?: Array<{ id: string; channel: string; text: string; receivedAt: number }>;
  calls?: Array<{ id: string; direction: string; startedAt: number; durationSeconds?: number | null }>;
  matches?: string[];
  message?: string;
}

export interface MessagesStatusBody {
  ok?: boolean;
  available?: boolean;
  permissions?: { messages: boolean; whatsapp: boolean; emails: boolean; calls: boolean };
  synced?: { messages: number; calls: number };
  note?: string;
  whatsappNote?: string;
}

export interface MessagesReadDeps {
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

async function getJson(
  fetchFn: typeof fetch | null,
  url: string,
): Promise<{ res: Response; body: Record<string, unknown> } | { res: null; body: null }> {
  if (!fetchFn) return { res: null, body: null };
  let res: Response;
  try {
    res = await fetchFn(url);
  } catch {
    return { res: null, body: null };
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  return { res, body };
}

export async function fetchMessageDigest(
  deps: MessagesReadDeps = {},
  date?: string,
): Promise<MessageDigestBody | null> {
  const fetchFn = deps.fetchFn ?? (typeof fetch === 'function' ? fetch : null);
  const baseUrl = deps.baseUrl ?? getApiBaseUrl();
  const url = date
    ? `${baseUrl}/messages/digest?date=${encodeURIComponent(date)}`
    : `${baseUrl}/messages/digest`;
  const { body } = await getJson(fetchFn, url);
  return body as MessageDigestBody | null;
}

export async function fetchMessageLookup(
  name: string,
  deps: MessagesReadDeps = {},
): Promise<MessageLookupBody | null> {
  const fetchFn = deps.fetchFn ?? (typeof fetch === 'function' ? fetch : null);
  const baseUrl = deps.baseUrl ?? getApiBaseUrl();
  const { body } = await getJson(fetchFn, `${baseUrl}/messages/lookup?name=${encodeURIComponent(name)}`);
  return body as MessageLookupBody | null;
}

export async function fetchMessagesStatus(
  deps: MessagesReadDeps = {},
): Promise<MessagesStatusBody | null> {
  const fetchFn = deps.fetchFn ?? (typeof fetch === 'function' ? fetch : null);
  const baseUrl = deps.baseUrl ?? getApiBaseUrl();
  const { body } = await getJson(fetchFn, `${baseUrl}/messages/status`);
  return body as MessagesStatusBody | null;
}

// ---------------------------------------------------------------------------
// Reply formatting — pure, synced data only, never an invented message.
// Times use the device-local clock; tests assert on sender/text/count
// substrings, never on an exact clock string (timezone-independent).
//
// SEVEN LANGUAGE TABLES (same set as src/modules/command-engine/
// replies.ts: EN, UR script, UR Roman, PA, HI, AR, IT). Every reply
// string below exists in all seven — a missing table falls back to
// EN, never to an empty string. PA/HI are Roman in this build (same
// convention as replies.ts), AR is Arabic script, IT/EN Latin.
// ---------------------------------------------------------------------------

/** Seven reply languages: en, ur-roman, ur (script), pa, hi, ar, it. */
export type ReplyLanguage = 'en' | 'ur-roman' | 'ur' | 'pa' | 'hi' | 'ar' | 'it';

/** Map the turn context language to a reply language (same shape as
 *  dialerLangOf in src/modules/actions/dialer-control.ts). */
export function resolveReplyLanguage(language: string, variant?: string): ReplyLanguage {
  if (language === 'ur' && variant === 'roman') return 'ur-roman';
  if (language === 'ur') return 'ur';
  if (language === 'pa') return 'pa';
  if (language === 'hi') return 'hi';
  if (language === 'ar') return 'ar';
  if (language === 'it') return 'it';
  return 'en';
}

export interface WhatsAppStrings {
  /** The binding honest boundary (also exported per-language above). */
  unavailable: string;
  permissionNotGranted: string;
  noSyncedData: string;
  noSyncedDataLookup: string;
  serverUnreachableDigest: string;
  serverUnreachableLookup: string;
  digestEmpty: string;
  digestHead: (total: number) => string;
  groupLine: (sender: string, count: number, latest: string) => string;
  lookupFound: (contact: string, msgCount: number, callCount: number, latest: string) => string;
  lookupNotFound: (name: string) => string;
  lookupAmbiguous: (name: string, matches: string) => string;
  lookupMissingName: string;
  syncNotAvailable: string;
  syncConsentRequired: string;
  syncAccessNotGranted: string;
  syncNothingPending: string;
  syncFailed: string;
  syncUnauthenticated: string;
  syncPermissionNotGranted: string;
  syncDone: (count: number) => string;
}

const EN_STRINGS: WhatsAppStrings = {
  unavailable: WHATSAPP_UNAVAILABLE_EN,
  permissionNotGranted: 'WhatsApp messages have not been synced — grant the WhatsApp permission in the APK first. The web version cannot read WhatsApp on its own.',
  noSyncedData: 'No WhatsApp messages have been synced yet. Sync from the APK (with your permission) and the digest will appear here.',
  noSyncedDataLookup: 'No WhatsApp messages have been synced yet. Sync from the APK (with your permission) first.',
  serverUnreachableDigest: 'The server could not be reached — no WhatsApp digest available.',
  serverUnreachableLookup: 'The server could not be reached — I cannot check WhatsApp messages right now.',
  digestEmpty: 'No WhatsApp messages were synced for that day.',
  digestHead: (total) => `Today ${total} WhatsApp message${total === 1 ? '' : 's'} synced:`,
  groupLine: (sender, count, latest) => `${sender} (${count} message${count === 1 ? '' : 's'})${latest}`,
  lookupFound: (contact, msgCount, callCount, latest) => {
    let out = `Yes — ${contact} sent ${msgCount} synced WhatsApp message${msgCount === 1 ? '' : 's'}`;
    if (callCount > 0) out += ` and ${callCount} call${callCount === 1 ? '' : 's'}`;
    out += '.';
    if (latest) out += ` Latest: ${latest}.`;
    out += ' Only notifications the APK saw are included — never full chat history.';
    return out;
  },
  lookupNotFound: (name) => `No synced WhatsApp message or call from "${name}" was found. Only messages the APK synced (with your permission) are checked — nothing else is claimed.`,
  lookupAmbiguous: (name, matches) => `Several contacts match "${name}" — ${matches}. Tell me which one you mean.`,
  lookupMissingName: 'Whose WhatsApp message? Say it again — for example "What did Ammi say on WhatsApp?".',
  syncNotAvailable: 'WhatsApp messages can only be read in the Android app (APK) — the web build cannot see WhatsApp notifications.',
  syncConsentRequired: 'First give consent in the WhatsApp Messages section — without your permission the agent does not read your WhatsApp messages.',
  syncAccessNotGranted: 'Notification access is off — turn on JSS in Settings → Notifications → Notification access, then sync.',
  syncNothingPending: 'No new WhatsApp message to sync.',
  syncFailed: 'Sync did not work — try again.',
  syncUnauthenticated: 'Sign in first — sign-in is needed to sync WhatsApp messages.',
  syncPermissionNotGranted: 'The server has no WhatsApp permission — grant the permission in the APK, then sync.',
  syncDone: (count) => `${count} WhatsApp message${count === 1 ? '' : 's'} synced.`,
};

const UR_ROMAN_STRINGS: WhatsAppStrings = {
  unavailable: WHATSAPP_UNAVAILABLE_ROMAN,
  permissionNotGranted: 'WhatsApp messages sync nahi hue — pehle APK mein WhatsApp permission dein. Web version khud WhatsApp nahi parh sakta.',
  noSyncedData: 'Abhi tak koi WhatsApp message sync nahi hua. APK se sync karein (aap ki ijazat se) — phir digest yahan dikhe ga.',
  noSyncedDataLookup: 'Abhi tak koi WhatsApp message sync nahi hua. Pehle APK se sync karein (aap ki ijazat se).',
  serverUnreachableDigest: 'Server se rabta nahi ho raha — WhatsApp digest nahi mil saka.',
  serverUnreachableLookup: 'Server se rabta nahi ho raha — abhi WhatsApp messages check nahi kar sakta.',
  digestEmpty: 'Us din ka koi WhatsApp message sync nahi hua.',
  digestHead: (total) => `Aaj ${total} WhatsApp messages sync hue:`,
  groupLine: (sender, count, latest) => `${sender} (${count} message)${latest}`,
  lookupFound: (contact, msgCount, callCount, latest) => {
    let out = `Ji — ${contact} ne ${msgCount} synced WhatsApp message bheje`;
    if (callCount > 0) out += ` aur ${callCount} call`;
    out += '.';
    if (latest) out += ` Aakhri: ${latest}.`;
    out += ' Sirf woh notifications shamil hain jo APK ne dekhi thin — poori chat history kabhi nahi.';
    return out;
  },
  lookupNotFound: (name) => `"${name}" ka koi synced WhatsApp message ya call nahi mila. Sirf woh messages check kiye gaye jo APK ne aap ki ijazat se sync kiye thay — is ke ilawa kuch claim nahi karta.`,
  lookupAmbiguous: (name, matches) => `"${name}" se kai contacts milte hain — ${matches}. Batain kis ki baat ho rahi hai?`,
  lookupMissingName: 'Kis ka WhatsApp message? Dobara kahen — jaisay "Ammi ne WhatsApp par kya kaha".',
  syncNotAvailable: 'WhatsApp messages sirf Android app (APK) mein parhe ja sakte hain — web build WhatsApp notifications nahi dekh sakta.',
  syncConsentRequired: 'Pehle WhatsApp Messages section mein consent dein — bina aap ki ijazat ke agent aap ke WhatsApp messages nahi parhta.',
  syncAccessNotGranted: 'Notification access band hai — Settings → Notifications → Notification access mein JSS on karein, phir sync karein.',
  syncNothingPending: 'Koi naya WhatsApp message sync karne ke liye nahi hai.',
  syncFailed: 'Sync nahi ho saka — dobara koshish karain.',
  syncUnauthenticated: 'Sign in karain — WhatsApp messages sync karne ke liye sign in zaroori hai.',
  syncPermissionNotGranted: 'Server par WhatsApp permission nahi mili — APK mein permission dein, phir sync karein.',
  syncDone: (count) => `${count} WhatsApp message${count === 1 ? '' : 's'} sync ho gaye.`,
};

const UR_STRINGS: WhatsAppStrings = {
  unavailable: WHATSAPP_UNAVAILABLE_URDU,
  permissionNotGranted: 'واٹس ایپ میسجز سنک نہیں ہوئے — پہلے APK میں واٹس ایپ اجازت دیں۔ ویب ورژن خود واٹس ایپ نہیں پڑھ سکتا۔',
  noSyncedData: 'ابھی تک کوئی واٹس ایپ میسج سنک نہیں ہوا۔ APK سے سنک کریں (آپ کی اجازت سے) — پھر ڈائجسٹ یہاں دکھے گا۔',
  noSyncedDataLookup: 'ابھی تک کوئی واٹس ایپ میسج سنک نہیں ہوا۔ پہلے APK سے سنک کریں (آپ کی اجازت سے)۔',
  serverUnreachableDigest: 'سرور سے رابطہ نہیں ہو رہا — واٹس ایپ ڈائجسٹ نہیں مل سکا۔',
  serverUnreachableLookup: 'سرور سے رابطہ نہیں ہو رہا — ابھی واٹس ایپ میسجز چیک نہیں کر سکتا۔',
  digestEmpty: 'اس دن کا کوئی واٹس ایپ میسج سنک نہیں ہوا۔',
  digestHead: (total) => `آج ${total} واٹس ایپ میسجز سنک ہوئے:`,
  groupLine: (sender, count, latest) => `${sender} (${count} میسج)${latest}`,
  lookupFound: (contact, msgCount, callCount, latest) => {
    let out = `جی — ${contact} نے ${msgCount} سنک شدہ واٹس ایپ میسج بھیجے`;
    if (callCount > 0) out += ` اور ${callCount} کال`;
    out += '۔';
    if (latest) out += ` آخری: ${latest}۔`;
    out += ' صرف وہ نوٹیفکیشنز شامل ہیں جو APK نے دیکھی تھیں — پوری چیٹ ہسٹری کبھی نہیں۔';
    return out;
  },
  lookupNotFound: (name) => `«${name}» کا کوئی سنک شدہ واٹس ایپ میسج یا کال نہیں ملا۔ صرف وہ میسجز چیک کیے گئے جو APK نے آپ کی اجازت سے سنک کیے تھے — اس کے علاوہ کچھ کلیم نہیں کرتا۔`,
  lookupAmbiguous: (name, matches) => `«${name}» سے کئی کانٹیکٹس ملتے ہیں — ${matches}۔ بتائیں کس کی بات ہو رہی ہے؟`,
  lookupMissingName: 'کس کا واٹس ایپ میسج؟ دوبارہ کہیں — جیسے "امی نے واٹس ایپ پر کیا کہا"۔',
  syncNotAvailable: 'واٹس ایپ میسجز صرف اینڈرائیڈ ایپ (APK) میں پڑھے جا سکتے ہیں — ویب بلڈ واٹس ایپ نوٹیفکیشنز نہیں دیکھ سکتا۔',
  syncConsentRequired: 'پہلے واٹس ایپ میسجز سیکشن میں رضامندی دیں — آپ کی اجازت کے بغیر ایجنٹ آپ کے واٹس ایپ میسجز نہیں پڑھتا۔',
  syncAccessNotGranted: 'نوٹیفکیشن رسائی بند ہے — سیٹنگز → نوٹیفکیشنز → نوٹیفکیشن رسائی میں JSS آن کریں، پھر سنک کریں۔',
  syncNothingPending: 'سنک کرنے کے لیے کوئی نیا واٹس ایپ میسج نہیں ہے۔',
  syncFailed: 'سنک نہیں ہو سکا — دوبارہ کوشش کریں۔',
  syncUnauthenticated: 'سائن ان کریں — واٹس ایپ میسجز سنک کرنے کے لیے سائن ان ضروری ہے۔',
  syncPermissionNotGranted: 'سرور پر واٹس ایپ اجازت نہیں ملی — APK میں اجازت دیں، پھر سنک کریں۔',
  syncDone: (count) => `${count} واٹس ایپ میسجز سنک ہو گئے۔`,
};

const PA_STRINGS: WhatsAppStrings = {
  unavailable: 'WhatsApp da koi third-party message-reading API nahi hai. Sirf oh WhatsApp notifications dikh sakdiyan ne jo APK ne tuhadi ijazat naal dekhiyan hon — poori chat history kadey nahi.',
  permissionNotGranted: 'WhatsApp messages sync nahi hoye — pehlan APK vich WhatsApp permission deyo. Web version khud WhatsApp nahi parh sakda.',
  noSyncedData: 'Haje tak koi WhatsApp message sync nahi hoya. APK ton sync karo (tuhadi ijazat naal) — phir digest ethe dikhega.',
  noSyncedDataLookup: 'Haje tak koi WhatsApp message sync nahi hoya. Pehlan APK ton sync karo (tuhadi ijazat naal).',
  serverUnreachableDigest: 'Server naal rabta nahi ho reha — WhatsApp digest nahi mil sakeya.',
  serverUnreachableLookup: 'Server naal rabta nahi ho reha — hun WhatsApp messages check nahi kar sakda.',
  digestEmpty: 'Us din da koi WhatsApp message sync nahi hoya.',
  digestHead: (total) => `Ajj ${total} WhatsApp messages sync hoye:`,
  groupLine: (sender, count, latest) => `${sender} (${count} message)${latest}`,
  lookupFound: (contact, msgCount, callCount, latest) => {
    let out = `Ji — ${contact} ne ${msgCount} synced WhatsApp message bheje`;
    if (callCount > 0) out += ` te ${callCount} call`;
    out += '.';
    if (latest) out += ` Aakhri: ${latest}.`;
    out += ' Sirf oh notifications shamil ne jo APK ne dekhiyan — poori chat history kadey nahi.';
    return out;
  },
  lookupNotFound: (name) => `"${name}" da koi synced WhatsApp message ya call nahi mileya. Sirf oh messages check kite gaye jo APK ne tuhadi ijazat naal sync kite si — is ton ilawa kuch claim nahi karda.`,
  lookupAmbiguous: (name, matches) => `"${name}" naal kai contacts milde ne — ${matches}. Daso kis di gal ho rahi hai?`,
  lookupMissingName: 'Kis da WhatsApp message? Dobara kaho — jivein "Ammi ne WhatsApp te ki keha".',
  syncNotAvailable: 'WhatsApp messages sirf Android app (APK) vich parhe ja sakde ne — web build WhatsApp notifications nahi dekh sakda.',
  syncConsentRequired: 'Pehlan WhatsApp Messages section vich consent deyo — bina tuhadi ijazat ton agent tuhade WhatsApp messages nahi parhda.',
  syncAccessNotGranted: 'Notification access band hai — Settings → Notifications → Notification access vich JSS on karo, phir sync karo.',
  syncNothingPending: 'Sync karan layi koi nava WhatsApp message nahi hai.',
  syncFailed: 'Sync nahi ho sakeya — dobara koshish karo.',
  syncUnauthenticated: 'Sign in karo — WhatsApp messages sync karan layi sign in zaroori hai.',
  syncPermissionNotGranted: 'Server te WhatsApp permission nahi mili — APK vich permission deyo, phir sync karo.',
  syncDone: (count) => `${count} WhatsApp messages sync ho gaye.`,
};

const HI_STRINGS: WhatsAppStrings = {
  unavailable: 'WhatsApp ka koi third-party message-reading API nahi hai. Sirf woh WhatsApp notifications dikh sakti hain jo APK ne aap ki ijazat se dekhi hon — poori chat history kabhi nahi.',
  permissionNotGranted: 'WhatsApp messages sync nahi hue — pehle APK mein WhatsApp permission dein. Web version khud WhatsApp nahi parh sakta.',
  noSyncedData: 'Abhi tak koi WhatsApp message sync nahi hua. APK se sync karein (aap ki ijazat se) — phir digest yahan dikhe ga.',
  noSyncedDataLookup: 'Abhi tak koi WhatsApp message sync nahi hua. Pehle APK se sync karein (aap ki ijazat se).',
  serverUnreachableDigest: 'Server se sampark nahi ho raha — WhatsApp digest nahi mil saka.',
  serverUnreachableLookup: 'Server se sampark nahi ho raha — abhi WhatsApp messages check nahi kar sakta.',
  digestEmpty: 'Us din ka koi WhatsApp message sync nahi hua.',
  digestHead: (total) => `Aaj ${total} WhatsApp messages sync hue:`,
  groupLine: (sender, count, latest) => `${sender} (${count} message)${latest}`,
  lookupFound: (contact, msgCount, callCount, latest) => {
    let out = `Ji — ${contact} ne ${msgCount} synced WhatsApp message bheje`;
    if (callCount > 0) out += ` aur ${callCount} call`;
    out += '.';
    if (latest) out += ` Aakhri: ${latest}.`;
    out += ' Sirf woh notifications shamil hain jo APK ne dekhi thin — poori chat history kabhi nahi.';
    return out;
  },
  lookupNotFound: (name) => `"${name}" ka koi synced WhatsApp message ya call nahi mila. Sirf woh messages check kiye gaye jo APK ne aap ki ijazat se sync kiye thay — is ke ilawa kuch claim nahi karta.`,
  lookupAmbiguous: (name, matches) => `"${name}" se kai contacts milte hain — ${matches}. Batain kis ki baat ho rahi hai?`,
  lookupMissingName: 'Kis ka WhatsApp message? Dobara kahen — jaise "Ammi ne WhatsApp par kya kaha".',
  syncNotAvailable: 'WhatsApp messages sirf Android app (APK) mein parhe ja sakte hain — web build WhatsApp notifications nahi dekh sakta.',
  syncConsentRequired: 'Pehle WhatsApp Messages section mein consent dein — bina aap ki ijazat ke agent aap ke WhatsApp messages nahi parhta.',
  syncAccessNotGranted: 'Notification access band hai — Settings → Notifications → Notification access mein JSS on karein, phir sync karein.',
  syncNothingPending: 'Sync karne ke liye koi naya WhatsApp message nahi hai.',
  syncFailed: 'Sync nahi ho saka — dobara koshish karein.',
  syncUnauthenticated: 'Sign in karein — WhatsApp messages sync karne ke liye sign in zaroori hai.',
  syncPermissionNotGranted: 'Server par WhatsApp permission nahi mili — APK mein permission dein, phir sync karein.',
  syncDone: (count) => `${count} WhatsApp messages sync ho gaye.`,
};

const AR_STRINGS: WhatsAppStrings = {
  unavailable: 'لا توجد واجهة برمجية خارجية لقراءة رسائل واتساب. لا تظهر هنا إلا إشعارات واتساب التي رآها التطبيق بإذنك — وليس سجل المحادثة الكامل أبدًا.',
  permissionNotGranted: 'لم تتم مزامنة رسائل واتساب — امنح إذن واتساب في التطبيق أولًا. نسخة الويب لا تستطيع قراءة واتساب وحدها.',
  noSyncedData: 'لم تتم مزامنة أي رسائل واتساب بعد. زامن من التطبيق (بإذنك) وسيظهر الملخص هنا.',
  noSyncedDataLookup: 'لم تتم مزامنة أي رسائل واتساب بعد. زامن من التطبيق (بإذنك) أولًا.',
  serverUnreachableDigest: 'تعذّر الوصول إلى الخادم — لا يوجد ملخص واتساب متاح.',
  serverUnreachableLookup: 'تعذّر الوصول إلى الخادم — لا أستطيع التحقق من رسائل واتساب الآن.',
  digestEmpty: 'لم تتم مزامنة أي رسائل واتساب في ذلك اليوم.',
  digestHead: (total) => `تمت مزامنة ${total} رسالة واتساب اليوم:`,
  groupLine: (sender, count, latest) => `${sender} (${count} رسالة)${latest}`,
  lookupFound: (contact, msgCount, callCount, latest) => {
    let out = `نعم — أرسل ${contact} عدد ${msgCount} رسالة واتساب متزامنة`;
    if (callCount > 0) out += ` و${callCount} مكالمة`;
    out += '.';
    if (latest) out += ` الأخيرة: ${latest}.`;
    out += ' تشمل فقط الإشعارات التي رآها التطبيق — وليس سجل المحادثة الكامل أبدًا.';
    return out;
  },
  lookupNotFound: (name) => `لم يتم العثور على أي رسالة واتساب أو مكالمة متزامنة من «${name}». يتم التحقق فقط من الرسائل التي زامنها التطبيق بإذنك — ولا ندّعي شيئًا آخر.`,
  lookupAmbiguous: (name, matches) => `عدة جهات اتصال تطابق «${name}» — ${matches}. أخبرني أيّ واحدة تقصد.`,
  lookupMissingName: 'رسالة واتساب لمن؟ قلها مرة أخرى — مثلًا "ماذا قالت أمي على واتساب؟".',
  syncNotAvailable: 'لا يمكن قراءة رسائل واتساب إلا في تطبيق أندرويد (APK) — نسخة الويب لا تستطيع رؤية إشعارات واتساب.',
  syncConsentRequired: 'امنح الموافقة أولًا في قسم رسائل واتساب — بدون إذنك لا يقرأ الوكيل رسائل واتساب الخاصة بك.',
  syncAccessNotGranted: 'الوصول إلى الإشعارات متوقف — فعّل JSS في الإعدادات ← الإشعارات ← الوصول إلى الإشعارات، ثم زامن.',
  syncNothingPending: 'لا توجد رسالة واتساب جديدة للمزامنة.',
  syncFailed: 'تعذّرت المزامنة — حاول مرة أخرى.',
  syncUnauthenticated: 'سجّل الدخول أولًا — تسجيل الدخول ضروري لمزامنة رسائل واتساب.',
  syncPermissionNotGranted: 'لا يوجد إذن واتساب على الخادم — امنح الإذن في التطبيق، ثم زامن.',
  syncDone: (count) => `تمت مزامنة ${count} رسالة واتساب.`,
};

const IT_STRINGS: WhatsAppStrings = {
  unavailable: 'WhatsApp non ha API di terze parti per leggere i messaggi. Qui compaiono solo le notifiche WhatsApp viste dall\u2019app con il tuo permesso — mai l\u2019intera cronologia chat.',
  permissionNotGranted: 'I messaggi WhatsApp non sono stati sincronizzati — concedi prima il permesso WhatsApp nell\u2019app. La versione web non può leggere WhatsApp da sola.',
  noSyncedData: 'Nessun messaggio WhatsApp è stato ancora sincronizzato. Sincronizza dall\u2019app (con il tuo permesso) e il riepilogo apparirà qui.',
  noSyncedDataLookup: 'Nessun messaggio WhatsApp è stato ancora sincronizzato. Sincronizza prima dall\u2019app (con il tuo permesso).',
  serverUnreachableDigest: 'Impossibile raggiungere il server — nessun riepilogo WhatsApp disponibile.',
  serverUnreachableLookup: 'Impossibile raggiungere il server — non posso controllare i messaggi WhatsApp ora.',
  digestEmpty: 'Nessun messaggio WhatsApp sincronizzato per quel giorno.',
  digestHead: (total) => `Oggi ${total} messaggi WhatsApp sincronizzati:`,
  groupLine: (sender, count, latest) => `${sender} (${count} messaggi)${latest}`,
  lookupFound: (contact, msgCount, callCount, latest) => {
    let out = `Sì — ${contact} ha inviato ${msgCount} messaggi WhatsApp sincronizzati`;
    if (callCount > 0) out += ` e ${callCount} chiamate`;
    out += '.';
    if (latest) out += ` Ultimo: ${latest}.`;
    out += ' Sono incluse solo le notifiche viste dall\u2019app — mai l\u2019intera cronologia chat.';
    return out;
  },
  lookupNotFound: (name) => `Nessun messaggio o chiamata WhatsApp sincronizzata da «${name}» trovata. Vengono controllati solo i messaggi sincronizzati dall\u2019app con il tuo permesso — nient\u2019altro viene affermato.`,
  lookupAmbiguous: (name, matches) => `Diversi contatti corrispondono a «${name}» — ${matches}. Dimmi quale intendi.`,
  lookupMissingName: 'Il messaggio WhatsApp di chi? Ripeti — per esempio "Cosa ha detto Ammi su WhatsApp?".',
  syncNotAvailable: 'I messaggi WhatsApp si possono leggere solo nell\u2019app Android (APK) — la versione web non vede le notifiche WhatsApp.',
  syncConsentRequired: 'Dai prima il consenso nella sezione Messaggi WhatsApp — senza il tuo permesso l\u2019assistente non legge i tuoi messaggi WhatsApp.',
  syncAccessNotGranted: 'L\u2019accesso alle notifiche è disattivato — attiva JSS in Impostazioni → Notifiche → Accesso alle notifiche, poi sincronizza.',
  syncNothingPending: 'Nessun nuovo messaggio WhatsApp da sincronizzare.',
  syncFailed: 'Sincronizzazione non riuscita — riprova.',
  syncUnauthenticated: 'Accedi prima — l\u2019accesso è necessario per sincronizzare i messaggi WhatsApp.',
  syncPermissionNotGranted: 'Il server non ha il permesso WhatsApp — concedi il permesso nell\u2019app, poi sincronizza.',
  syncDone: (count) => `${count} messaggi WhatsApp sincronizzati.`,
};

/** All seven tables; a missing language falls back to EN (never empty). */
export const WHATSAPP_STRINGS_TABLES: Record<ReplyLanguage, WhatsAppStrings> = {
  en: EN_STRINGS,
  'ur-roman': UR_ROMAN_STRINGS,
  ur: UR_STRINGS,
  pa: PA_STRINGS,
  hi: HI_STRINGS,
  ar: AR_STRINGS,
  it: IT_STRINGS,
};

export function whatsappStrings(lang: ReplyLanguage): WhatsAppStrings {
  return WHATSAPP_STRINGS_TABLES[lang] ?? EN_STRINGS;
}

function formatTime(receivedAt: number): string {
  const d = new Date(receivedAt);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function latestQuoted(latest: { text: string; receivedAt: number } | undefined): string {
  return latest ? ` — “${latest.text}” (${formatTime(latest.receivedAt)})` : '';
}

/** Digest → spoken reply. `available: false` → the honest reason, never a made-up digest. */
export function formatDigestReply(digest: MessageDigestBody | null, lang: ReplyLanguage): string {
  const s = whatsappStrings(lang);
  if (!digest) return s.serverUnreachableDigest;
  if (digest.available !== true) {
    if (digest.reason === 'permission_not_granted') return s.permissionNotGranted;
    return s.noSyncedData;
  }
  const groups = Array.isArray(digest.groups) ? digest.groups : [];
  if (groups.length === 0 || (digest.total ?? 0) === 0) return s.digestEmpty;
  const lines: string[] = [];
  for (const g of groups) {
    const latest = g.messages[g.messages.length - 1];
    lines.push(s.groupLine(g.sender, g.count, latestQuoted(latest)));
  }
  return `${s.digestHead(digest.total ?? 0)}\n${lines.join('\n')}`;
}

/** Lookup → spoken reply. Found / not-found / ambiguous — never a guessed contact. */
export function formatLookupReply(lookup: MessageLookupBody | null, name: string, lang: ReplyLanguage): string {
  const s = whatsappStrings(lang);
  if (!lookup) return s.serverUnreachableLookup;
  if (lookup.available === false) {
    if (lookup.reason === 'permission_not_granted') return s.permissionNotGranted;
    return s.noSyncedDataLookup;
  }
  if (lookup.ambiguous === true) {
    const matches = Array.isArray(lookup.matches) ? lookup.matches : [];
    return s.lookupAmbiguous(name, matches.join(', '));
  }
  if (lookup.found !== true) return s.lookupNotFound(name);
  const contact = lookup.contact ?? name;
  const msgCount = lookup.messageCount ?? 0;
  const callCount = lookup.callCount ?? 0;
  const messages = Array.isArray(lookup.messages) ? lookup.messages : [];
  const latest = messages[messages.length - 1];
  return s.lookupFound(contact, msgCount, callCount, latest ? latestQuoted(latest).replace(/^ — /, '') : '');
}

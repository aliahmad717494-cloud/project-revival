// @ts-nocheck
/**
 * D2 (Final Website Completion, item 3) — Web Push, client side.
 *
 * Server contract (D1, server/lib/push-routes.js — implemented, verified
 * by reading the route):
 *   GET    /api/v1/push/vapid-public-key  → { publicKey } or { publicKey: null }
 *   POST   /api/v1/push/subscribe         { endpoint, keys: { p256dh, auth } } → 201
 *   DELETE /api/v1/push/subscribe         { endpoint } → 200
 *   POST   /api/v1/admin/push/send        { userId | email, title, body } → honest counts
 *
 * Service worker: public/sw.js at the site root handles 'push' →
 * showNotification and 'notificationclick' → focus/open the app.
 *
 * Honesty rules (binding):
 * - Every state is shown as it is: unsupported / denied /
 *   not-yet-asked / not-configured (no VAPID key, no backend, or the
 *   endpoint missing) / subscribed / error. A missing backend or a
 *   missing VAPID key is NEVER shown as a success — Lovable's
 *   no-backend preview shows "needs the live backend", never a fake
 *   subscription.
 * - Registration + subscription are what this client can verify.
 *   Actual delivery to a CLOSED browser is NOT claimed: it needs the
 *   hosted HTTPS origin and a live push service, and loopback testing
 *   cannot prove it. The UI says so wherever push is shown.
 * - Nothing here requests Notification permission silently: enabling
 *   push is always an explicit user action (a button), and a denied
 *   permission means in-app-only delivery, stated, never silent.
 */

import { getUserCsrfToken } from '../ai/settings-api';
import {
  notificationPermissionState,
  type WebNotificationPermission,
} from './notifications';

export type WebPushState =
  | 'unsupported'
  | 'denied'
  | 'default'
  | 'not-configured'
  | 'subscribed'
  | 'not-subscribed'
  | 'error';

export interface WebPushStatus {
  /** False when this browser has no service worker / PushManager / Notification API. */
  supported: boolean;
  /** Live browser Notification permission (granted / denied / default / unsupported). */
  permission: WebNotificationPermission;
  /** Overall state for the settings UI. */
  state: WebPushState;
  /** True when the server answered with a VAPID public key (null = unknown / fetch failed). */
  vapidConfigured: boolean | null;
  /** Push endpoint when subscribed, else null. */
  endpoint: string | null;
  /** Human-readable detail for the error state (null otherwise). */
  message: string | null;
}

export interface WebPushOptions {
  fetchFn?: typeof fetch;
  baseUrl?: string;
  /** User-session CSRF token for the subscribe/unsubscribe mutations. Defaults to getUserCsrfToken(). */
  csrfToken?: string | null;
  /** Service-worker URL (default '/sw.js'). Test seam only. */
  serviceWorkerUrl?: string;
  /** Timeout (ms) for the browser push-service calls (register /
   * activate / subscribe). Default 30,000. Test seam only — the
   * production default bounds a hang: Playwright's Chromium has no
   * Google API key for the push service, so subscribe() never
   * resolves there; a real browser answers in well under this. */
  subscribeTimeoutMs?: number;
}

/** Race a browser-service promise against a timeout so a hung push
 * service never leaves the UI on "Turning on…" forever. */
function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  const settled = promise.then(
    (value) => { if (timer !== undefined) clearTimeout(timer); return value; },
    (error: unknown) => { if (timer !== undefined) clearTimeout(timer); throw error; },
  );
  return Promise.race([settled, timeout]);
}

/** "Web push is not available here — the live backend has no push configured (or this preview has no backend)." */
export const WEB_PUSH_NOT_CONFIGURED_COPY =
  'Web push is not available here — the live backend has no push configured, or this preview has no backend. ' +
  'Announcements and reminders are recorded in your inbox, not pushed.';

/** Verified-vs-unverified delivery note, shown wherever push state is shown. */
export const WEB_PUSH_DELIVERY_NOTE =
  'Verified here: service-worker registration and push subscription. Not verified: delivery to a closed ' +
  'browser — that needs the hosted HTTPS site and a live push service, and local testing cannot prove it.';

export function webPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/** Decode a URL-safe base64 VAPID key to the Uint8Array PushManager wants. Throws on bad input. */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

interface VapidKeyResult {
  configured: boolean | null;
  publicKey: string | null;
}

/**
 * GET /api/v1/push/vapid-public-key. `configured: false` when the
 * server says push is not set up (or the endpoint is missing — the
 * no-backend case); `configured: null` when the fetch itself failed
 * and nothing can be concluded.
 */
export async function fetchVapidPublicKey(
  baseUrl: string,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<VapidKeyResult> {
  try {
    const res = await fetchFn(`${baseUrl}/push/vapid-public-key`, { credentials: 'same-origin' });
    if (!res.ok) {
      // 404 / 501 = the backend has no push endpoint (incl. the
      // no-backend Lovable preview). Anything else is inconclusive.
      if (res.status === 404 || res.status === 501) return { configured: false, publicKey: null };
      return { configured: null, publicKey: null };
    }
    const body: unknown = await res.json().catch(() => null);
    if (!body || typeof body !== 'object') return { configured: null, publicKey: null };
    const b = body as Record<string, unknown>;
    if (b.configured === false) return { configured: false, publicKey: null };
    const key =
      typeof b.publicKey === 'string' ? b.publicKey
      : typeof b.vapidPublicKey === 'string' ? b.vapidPublicKey
      : typeof b.key === 'string' ? b.key
      : null;
    if (!key) return { configured: false, publicKey: null };
    return { configured: true, publicKey: key };
  } catch {
    return { configured: null, publicKey: null };
  }
}

/**
 * The current push subscription, if any. Uses getRegistration() — NOT
 * `serviceWorker.ready`, which never resolves while no worker is
 * registered yet and would hang the status read on "checking…"
 * forever on a first visit (found by the headed Xvfb probe).
 */
async function existingSubscription(): Promise<PushSubscription | null> {
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return null;
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

/**
 * Non-prompting status read: never requests permission, never
 * registers the worker, never subscribes. Safe to call on mount.
 */
export async function getWebPushStatus(opts: WebPushOptions = {}): Promise<WebPushStatus> {
  const baseUrl = opts.baseUrl ?? '/api/v1';
  const fetchFn = opts.fetchFn ?? globalThis.fetch;
  const permission = notificationPermissionState();
  if (!webPushSupported()) {
    return { supported: false, permission, state: 'unsupported', vapidConfigured: null, endpoint: null, message: null };
  }
  if (permission === 'denied') {
    return { supported: true, permission, state: 'denied', vapidConfigured: null, endpoint: null, message: null };
  }
  const subscription = await existingSubscription();
  const vapid = await fetchVapidPublicKey(baseUrl, fetchFn);
  if (subscription) {
    return {
      supported: true, permission, state: 'subscribed',
      vapidConfigured: vapid.configured, endpoint: subscription.endpoint, message: null,
    };
  }
  if (vapid.configured === false) {
    return { supported: true, permission, state: 'not-configured', vapidConfigured: false, endpoint: null, message: null };
  }
  if (permission === 'default') {
    return { supported: true, permission, state: 'default', vapidConfigured: vapid.configured, endpoint: null, message: null };
  }
  return { supported: true, permission, state: 'not-subscribed', vapidConfigured: vapid.configured, endpoint: null, message: null };
}

export interface WebPushActionResult {
  ok: boolean;
  state: WebPushState;
  endpoint: string | null;
  message: string | null;
}

/**
 * Enable web push (explicit user action only): register the service
 * worker, request Notification permission, fetch the VAPID public
 * key, subscribe, and POST the subscription to the server. Any step
 * failing returns its honest state — never a fake subscription.
 */
export async function enableWebPush(opts: WebPushOptions = {}): Promise<WebPushActionResult> {
  const baseUrl = opts.baseUrl ?? '/api/v1';
  const fetchFn = opts.fetchFn ?? globalThis.fetch;
  const csrfToken = opts.csrfToken !== undefined ? opts.csrfToken : getUserCsrfToken();
  if (!webPushSupported()) {
    return { ok: false, state: 'unsupported', endpoint: null, message: 'This browser has no service worker or push support.' };
  }
  if (typeof Notification !== 'undefined' && Notification.permission === 'denied') {
    return { ok: false, state: 'denied', endpoint: null, message: 'Browser notifications are blocked for this site — allow them in your browser site settings first.' };
  }
  let registration: ServiceWorkerRegistration;
  const timeoutMs = opts.subscribeTimeoutMs ?? 30_000;
  try {
    registration = await withTimeout(
      navigator.serviceWorker.register(opts.serviceWorkerUrl ?? '/sw.js'),
      timeoutMs,
      'Service worker registration timed out — the browser did not answer.',
    );
    // PushManager.subscribe() needs an ACTIVE worker; register() can
    // return while the worker is still installing. Wait for activation
    // (safe now — a registration exists, so `ready` resolves), then
    // re-read the registration. Without this, subscribe() fails with
    // "no active Service Worker" (found by the headed Xvfb probe).
    if (!registration.active) {
      await withTimeout(
        navigator.serviceWorker.ready,
        timeoutMs,
        'Service worker did not activate in time.',
      );
      registration = (await navigator.serviceWorker.getRegistration()) ?? registration;
    }
  } catch (e) {
    return { ok: false, state: 'error', endpoint: null, message: e instanceof Error ? `Could not register the service worker: ${e.message}` : 'Could not register the service worker.' };
  }
  if (typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
    let permission: NotificationPermission;
    try {
      permission = await Notification.requestPermission();
    } catch {
      return { ok: false, state: 'error', endpoint: null, message: 'The browser would not ask for notification permission.' };
    }
    if (permission !== 'granted') {
      return { ok: false, state: permission === 'denied' ? 'denied' : 'default', endpoint: null, message: 'Notifications were not allowed — reminders will only appear inside the app while it is open.' };
    }
  }
  const vapid = await fetchVapidPublicKey(baseUrl, fetchFn);
  if (vapid.configured !== true || !vapid.publicKey) {
    return {
      ok: false, state: 'not-configured', endpoint: null,
      message: vapid.configured === false ? WEB_PUSH_NOT_CONFIGURED_COPY : 'Could not reach the push setup on the server — try again when the backend is available.',
    };
  }
  let subscription: PushSubscription;
  try {
    subscription = await withTimeout(
      registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid.publicKey),
      }),
      timeoutMs,
      'The browser push service did not answer — this browser may not support web push here (Playwright Chromium has no push-service key, so it never answers).',
    );
  } catch (e) {
    return { ok: false, state: 'error', endpoint: null, message: e instanceof Error ? `Push subscription failed: ${e.message}` : 'Push subscription failed.' };
  }
  try {
    const res = await fetchFn(`${baseUrl}/push/subscribe`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
      },
      // D1's route takes the FLAT shape { endpoint, keys }, not a
      // nested { subscription } object (push-routes.js).
      body: JSON.stringify({ endpoint: subscription.endpoint, keys: subscription.toJSON().keys }),
    });
    if (!res.ok) {
      // The browser subscription exists but the server did not store
      // it — do not claim success. Best-effort cleanup of the local
      // subscription so a retry starts clean.
      try { await subscription.unsubscribe(); } catch { /* best effort */ }
      const detail = await res.json().catch(() => null) as { error?: { message?: string } } | null;
      return {
        ok: false, state: 'error', endpoint: null,
        message: detail?.error?.message ?? `The server refused the push subscription (HTTP ${res.status}).`,
      };
    }
  } catch {
    try { await subscription.unsubscribe(); } catch { /* best effort */ }
    return { ok: false, state: 'error', endpoint: null, message: 'Could not reach the server to store the push subscription.' };
  }
  return { ok: true, state: 'subscribed', endpoint: subscription.endpoint, message: null };
}

/**
 * Turn web push off: unsubscribe in the browser, then DELETE the
 * stored subscription on the server (best effort — if the server
 * cannot be reached, the browser is still unsubscribed and the
 * result says so honestly instead of failing the whole action).
 */
export async function disableWebPush(opts: WebPushOptions = {}): Promise<WebPushActionResult> {
  const baseUrl = opts.baseUrl ?? '/api/v1';
  const fetchFn = opts.fetchFn ?? globalThis.fetch;
  const csrfToken = opts.csrfToken !== undefined ? opts.csrfToken : getUserCsrfToken();
  if (!webPushSupported()) {
    return { ok: false, state: 'unsupported', endpoint: null, message: 'This browser has no service worker or push support.' };
  }
  const subscription = await existingSubscription();
  if (!subscription) {
    return { ok: true, state: 'not-subscribed', endpoint: null, message: null };
  }
  const endpoint = subscription.endpoint;
  try { await subscription.unsubscribe(); } catch { /* keep going — the server delete below still runs */ }
  try {
    const res = await fetchFn(`${baseUrl}/push/subscribe`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
      },
      body: JSON.stringify({ endpoint }),
    });
    if (!res.ok) {
      return {
        ok: true, state: 'not-subscribed', endpoint: null,
        message: 'Turned off in this browser, but the server could not be reached to remove the stored subscription — it will stop being used once it expires.',
      };
    }
  } catch {
    return {
      ok: true, state: 'not-subscribed', endpoint: null,
      message: 'Turned off in this browser, but the server could not be reached to remove the stored subscription — it will stop being used once it expires.',
    };
  }
  return { ok: true, state: 'not-subscribed', endpoint: null, message: null };
}

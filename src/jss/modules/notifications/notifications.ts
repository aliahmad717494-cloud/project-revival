// @ts-nocheck
/** Notifications module — Phase 1: in-app only.
 *  Browser Notification permission is NOT requested in Phase 1 (no background
 *  service, no push provider). `canNotify` reports the real Notification API state. */
export type NotificationSupport = 'supported' | 'unsupported' | 'denied-by-browser';

export function notificationSupport(): NotificationSupport {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied-by-browser';
  return 'supported';
}

/** Show an in-app notice (the app's own message list). Never claims a system notification was sent. */
export function inAppNotice(message: string): { delivered: 'in-app'; message: string } {
  return { delivered: 'in-app', message };
}

/**
 * Stage C3 (§2) — real browser Notification permission state.
 * 'granted' | 'denied' | 'default' (not yet asked) | 'unsupported'
 * (no Notification API in this browser). The UI shows this state and
 * explains what happens when it is denied — it never silently fails
 * and never claims a system notification was sent while denied.
 */
export type WebNotificationPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export function notificationPermissionState(): WebNotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  const p = Notification.permission;
  if (p === 'granted' || p === 'denied' || p === 'default') return p;
  return 'default';
}

/** Ask the browser for Notification permission. Returns the real outcome. */
export async function requestNotificationPermission(): Promise<WebNotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    const result = await Notification.requestPermission();
    return result === 'granted' || result === 'denied' ? result : 'default';
  } catch {
    return notificationPermissionState();
  }
}

/** Plain-language explanation of the web permission state (UI copy). */
export function notificationPermissionNote(state: WebNotificationPermission): string {
  switch (state) {
    case 'granted':
      return 'Browser notifications are allowed — reminders ring with a system notification while this app is open.';
    case 'denied':
      return 'Browser notifications are blocked for this site — reminders will only appear inside the app while it is open. Allow notifications in your browser site settings to get system notifications.';
    case 'default':
      return 'Browser notifications have not been allowed yet — reminders appear inside the app while it is open. Allow notifications to also get a system notification.';
    case 'unsupported':
      return 'This browser has no Notification API — reminders appear inside the app while it is open.';
    default:
      return 'Reminders appear inside the app while it is open.';
  }
}

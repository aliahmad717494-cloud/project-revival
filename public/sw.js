/**
 * JSS service worker — Web Push (D2, Final Website Completion).
 *
 * Installed by the web-push client (src/modules/notifications/web-push.ts)
 * when the user explicitly enables web push. Handles:
 *   'push'              → showNotification(title, body, icon)
 *   'notificationclick' → focus the open app tab, or open the app
 *
 * It does NOT fetch, cache, or serve the app (no offline cache in
 * this phase), and it never invents a notification: a push with no
 * payload shows a generic "You have a new notification from JSS"
 * message so the event is never silently dropped.
 *
 * NOTE (honest limit): closed-browser delivery needs the hosted HTTPS
 * origin + a live push service. Registration + subscription can be
 * verified on loopback; actual closed-browser delivery cannot.
 */

self.addEventListener('install', (event) => {
  // Take over immediately so the push handler is live without a reload.
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let title = 'JSS';
  let body = 'You have a new notification from JSS.';
  let icon = '/logos/jss-logo.png';
  let url = '/';
  let tag = 'jss-push';
  try {
    if (event.data) {
      const data = event.data.json();
      if (data && typeof data === 'object') {
        if (typeof data.title === 'string' && data.title.trim() !== '') title = data.title;
        if (typeof data.body === 'string' && data.body.trim() !== '') body = data.body;
        if (typeof data.icon === 'string' && data.icon.trim() !== '') icon = data.icon;
        if (typeof data.url === 'string' && data.url.trim() !== '') url = data.url;
        if (typeof data.tag === 'string' && data.tag.trim() !== '') tag = data.tag;
      }
    }
  } catch {
    // A non-JSON payload still shows the generic notification above.
  }
  const options = { body, icon, tag, data: { url } };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        // Focus the app tab if one is already open (same origin).
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(url);
      }
      return undefined;
    }),
  );
});

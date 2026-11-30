// @ts-nocheck
/**
 * Stage C3 (§2) — Notification Center (client inbox).
 *
 * Reads the signed-in client's OWN notifications (GET
 * /api/v1/me/notifications) with read/unread state and history. After
 * rendering, it reports the shown rows back (POST
 * /api/v1/me/notifications/shown) so the admin delivery report can
 * honestly count them 'shown-in-inbox' — a plain inbox read never
 * claims delivery by itself.
 *
 * Delivery honesty (binding): a row with deliveryStatus 'queued' +
 * channel 'none' is labelled "Recorded — not pushed", never "sent".
 * Web push exists when the server has it configured (D2: VAPID +
 * service worker + subscribe endpoints); when it is not configured —
 * or this preview has no backend — the UI says so honestly and never
 * claims a push was sent. Closed-browser delivery is never claimed:
 * only registration + subscription are verified locally.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { createControlCenterApi, type MyNotification } from '../modules/admin/control-center-api';
import {
  notificationPermissionState, requestNotificationPermission, notificationPermissionNote,
  type WebNotificationPermission,
} from '../modules/notifications/notifications';
import {
  disableWebPush, enableWebPush, getWebPushStatus,
  WEB_PUSH_DELIVERY_NOTE, WEB_PUSH_NOT_CONFIGURED_COPY,
  type WebPushStatus,
} from '../modules/notifications/web-push';
import { useRealtime } from '../modules/community/useRealtime';

interface Props {
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

function deliveryLabel(n: MyNotification): string {
  if (n.delivered) return 'Delivered';
  if (n.deliveryStatus === 'shown-in-inbox') return 'Shown in your inbox';
  if (n.deliveryStatus === 'scheduled-alarm') return 'Alarm scheduled on your device';
  if (n.deliveryStatus === 'failed') return 'Delivery failed';
  return 'Recorded — not pushed';
}

/**
 * MASTER UPGRADE (26 Nov 2026, Phase 7) — social event label for
 * an inbox row. The server carries `kind`/`eventType` on community
 * rows ('like' | 'comment' | 'reply' | 'moderation' |
 * 'badge_granted' | 'badge_revoked'); rows without a kind fall back
 * to matching the title/body the server wrote. A row is never
 * labelled a community event on a guess — unknown rows render
 * without a Community tag. Delivery is never re-labelled here:
 * an inbox row stays "Recorded — not pushed" unless push delivery
 * was actually confirmed (see deliveryLabel above).
 */
export type SocialEventKind = 'like' | 'comment' | 'reply' | 'moderation' | 'badge_granted' | 'badge_revoked' | 'follow' | 'jamaat';

export function socialEventKindOf(n: MyNotification): SocialEventKind | null {
  const raw = (n.kind ?? n.eventType ?? '').trim().toLowerCase();
  if (raw === 'like' || raw === 'post_like' || raw === 'post-like') return 'like';
  if (raw === 'comment' || raw === 'post_comment' || raw === 'post-comment') return 'comment';
  if (raw === 'reply' || raw === 'comment_reply' || raw === 'comment-reply') return 'reply';
  if (raw === 'moderation' || raw === 'moderation_decision' || raw === 'moderation-decision') return 'moderation';
  if (raw === 'badge_granted' || raw === 'badge-granted' || raw === 'verification_granted') return 'badge_granted';
  if (raw === 'badge_revoked' || raw === 'badge-revoked' || raw === 'verification_revoked') return 'badge_revoked';
  if (raw === 'follow' || raw === 'user_follow' || raw === 'user-follow') return 'follow';
  // FINAL REMAINING WORK (27 Nov 2026, Worker 2): jamaat inbox rows
  // carry payload type 'jamaat' — a mosque-time notification, not a
  // community event, but labelled the same way so it is recognisable.
  if (raw === 'jamaat' || raw === 'prayer_jamaat' || raw === 'prayer-jamaat') return 'jamaat';
  if (raw !== '') return null;
  const text = `${n.title} ${n.body}`.toLowerCase();
  if (/jamaat at \d{2}:\d{2}/.test(text)) return 'jamaat';
  if (/liked your post/.test(text)) return 'like';
  if (/replied to your comment/.test(text)) return 'reply';
  if (/commented on your post/.test(text)) return 'comment';
  if (/moderation|your post was (removed|approved|restricted|restored)/.test(text)) return 'moderation';
  if (/badge.*granted|verified by jss/.test(text)) return 'badge_granted';
  if (/badge.*revoked/.test(text)) return 'badge_revoked';
  if (/started following you/.test(text)) return 'follow';
  return null;
}

const SOCIAL_EVENT_LABELS: Record<SocialEventKind, string> = {
  like: 'Community: someone liked your post',
  comment: 'Community: someone commented on your post',
  reply: 'Community: someone replied to your comment',
  moderation: 'Community: a moderation decision on your post',
  badge_granted: 'Community: you were granted the Verified by JSS badge',
  badge_revoked: 'Community: your Verified by JSS badge was revoked',
  follow: 'Community: someone started following you',
  jamaat: 'Prayer: jamaat time at your mosque',
};

export default function NotificationCenter({ fetchFn, baseUrl = getApiBaseUrl() }: Props) {
  const [items, setItems] = useState<MyNotification[]>([]);
  const [total, setTotal] = useState(0);
  const [unread, setUnread] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [permission, setPermission] = useState<WebNotificationPermission>(() => notificationPermissionState());
  // D2 (item 3): web-push state, read without prompting on mount.
  // null = not checked yet (backend / browser state unknown).
  const [pushStatus, setPushStatus] = useState<WebPushStatus | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const api = createControlCenterApi({ fetchFn, baseUrl });
      const res = await api.listMyNotifications({ unread: unreadOnly, limit: 50, offset: 0 });
      if (!res.ok) { setError(res.error ?? 'Could not load notifications.'); setItems([]); return; }
      const list = res.data?.notifications ?? [];
      setItems(list);
      setTotal(res.data?.total ?? 0);
      setUnread(res.data?.unread ?? 0);
      // Report the rows this inbox actually rendered, so the admin
      // delivery report can count them shown-in-inbox. Best-effort:
      // a failure here never blocks the inbox itself.
      const queuedIds = list.filter((n) => n.deliveryStatus === 'queued' && n.channel === 'none').map((n) => n.id);
      if (queuedIds.length > 0) {
        try {
          const shown = await api.markNotificationsShown(queuedIds);
          // Only relabel when the server actually recorded them shown —
          // a failed report leaves the honest "Recorded" label in place.
          if (shown.ok) {
            setItems((prev) => prev.map((n) => (queuedIds.includes(n.id) ? { ...n, deliveryStatus: 'shown-in-inbox', channel: 'inbox' } : n)));
          }
        } catch { /* shown-reporting is best-effort */ }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load notifications.');
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [fetchFn, baseUrl, unreadOnly]);

  useEffect(() => { void load(); }, [load]);

  // Real-time updates (§4, 27 Nov 2026): a `notification` event
  // means the server recorded a new inbox row for this user (like /
  // comment / reply / follow / moderation / badge — already
  // prefs- and block-filtered server-side); re-fetch the inbox so
  // it appears without a manual Refresh. Other event types are the
  // feed's business, not the inbox's. The Refresh button stays as
  // the fallback.
  const realtime = useRealtime({
    baseUrl,
    onEvent: (event) => {
      if (event.type === 'notification') void load();
    },
  });

  useEffect(() => {
    let cancelled = false;
    void getWebPushStatus({ baseUrl }).then((status) => {
      if (!cancelled) setPushStatus(status);
    }).catch(() => { /* push status is best-effort; the inbox still works */ });
    return () => { cancelled = true; };
  }, [baseUrl]);

  const onEnablePush = async () => {
    setPushBusy(true);
    setPushMessage(null);
    try {
      const result = await enableWebPush({ baseUrl });
      setPushMessage(result.message);
      setPushStatus(await getWebPushStatus({ baseUrl }));
      // Enabling push also settles the browser notification permission.
      setPermission(notificationPermissionState());
    } catch (e) {
      setPushMessage(e instanceof Error ? e.message : 'Could not turn on web push.');
    } finally {
      setPushBusy(false);
    }
  };

  const onDisablePush = async () => {
    setPushBusy(true);
    setPushMessage(null);
    try {
      const result = await disableWebPush({ baseUrl });
      setPushMessage(result.message);
      setPushStatus(await getWebPushStatus({ baseUrl }));
    } catch (e) {
      setPushMessage(e instanceof Error ? e.message : 'Could not turn off web push.');
    } finally {
      setPushBusy(false);
    }
  };

  const onMarkRead = async (id: string) => {
    try {
      const api = createControlCenterApi({ fetchFn, baseUrl });
      const res = await api.markNotificationRead(id);
      if (!res.ok) { setNotice(res.error ?? 'Could not mark as read.'); return; }
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: true, readAt: Date.now() } : n)));
      setUnread((u) => Math.max(0, u - 1));
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not mark as read.');
    }
  };

  const onAskPermission = async () => {
    const next = await requestNotificationPermission();
    setPermission(next);
  };

  return (
    <section aria-label="Notification Center" data-testid="notification-center">
      <h2>Notification Center</h2>
      <p>Your notifications — admin announcements, reminders and community activity (likes, comments, replies, moderation decisions, badge changes), newest first.</p>
      <p>
        Choose which community notifications you get — likes, comments and replies, new followers, moderation
        decisions, badge changes — in Prayer notifications → Community notifications. Turning one off there
        stops that notification from being created at all.
      </p>
      <p>
        <strong>How delivery works here:</strong>{' '}
        {pushStatus?.state === 'subscribed'
          ? 'admin announcements are recorded in your inbox, and web push is ON for this browser, so they can also arrive as browser notifications.'
          : pushStatus?.state === 'not-configured'
            ? `${WEB_PUSH_NOT_CONFIGURED_COPY} There is no email or SMS delivery in this version.`
            : 'admin announcements are recorded in your inbox — they are not pushed to your phone or email. There is no push service, email or SMS delivery in this version unless web push below says it is on.'}{' '}
        On the Android app, reminders and prayers can also ring as alarms even when the app is closed.
      </p>
      <div>
        <h3>Web push</h3>
        <p>
          Web push: <strong>{pushStatus ? pushStatus.state : 'checking…'}</strong>
          {pushStatus?.state === 'subscribed' ? ' — announcements can also arrive as browser notifications on this device.' : ''}
          {pushStatus?.state === 'not-configured' ? ` — ${WEB_PUSH_NOT_CONFIGURED_COPY}` : ''}
          {pushStatus?.state === 'unsupported' ? ' — this browser has no service worker or push support, so notifications only appear inside the app while it is open.' : ''}
          {pushStatus?.state === 'denied' ? ' — browser notifications are blocked for this site, so reminders only appear inside the app while it is open. Allow notifications in your browser site settings to turn push on.' : ''}
          {(pushStatus?.state === 'default' || pushStatus?.state === 'not-subscribed') ? ' — web push is available but not turned on. Turn it on below to also get browser notifications.' : ''}
        </p>
        <p>{WEB_PUSH_DELIVERY_NOTE}</p>
        {pushStatus?.state === 'subscribed' ? (
          <button type="button" onClick={() => void onDisablePush()} disabled={pushBusy}>
            {pushBusy ? 'Turning off…' : 'Turn off web push'}
          </button>
        ) : pushStatus && pushStatus.state !== 'unsupported' && pushStatus.state !== 'denied' && pushStatus.state !== 'not-configured' ? (
          <button type="button" onClick={() => void onEnablePush()} disabled={pushBusy}>
            {pushBusy ? 'Turning on…' : 'Turn on web push'}
          </button>
        ) : null}
        {pushMessage ? <p role="status">{pushMessage}</p> : null}
      </div>
      <div>
        <p>
          Browser notifications: <strong>{permission}</strong> — {notificationPermissionNote(permission)}
        </p>
        {permission !== 'granted' && permission !== 'unsupported' ? (
          <button type="button" onClick={() => void onAskPermission()}>Allow browser notifications</button>
        ) : null}
        <p>
          Android (APK): reminders ring via exact alarms — your phone needs the notification permission and
          the exact-alarm permission for JSS. If either is denied, alarms will not ring and reminders only
          appear inside the app. No background delivery exists on the web: a closed browser tab cannot ring.
        </p>
      </div>
      <div>
        <button type="button" onClick={() => setUnreadOnly(false)} aria-pressed={!unreadOnly}>All ({total})</button>{' '}
        <button type="button" onClick={() => setUnreadOnly(true)} aria-pressed={unreadOnly}>Unread ({unread})</button>{' '}
        <button type="button" onClick={() => void load()}>Refresh</button>
      </div>
      <p role="status" data-testid="realtime-status">
        {realtime.status === 'connected'
          ? 'Live updates: connected — new notifications appear automatically.'
          : realtime.status === 'connecting'
            ? 'Live updates: connecting…'
            : 'Live updates unavailable — use Refresh to see new notifications.'}
      </p>
      {notice ? <p role="alert">{notice}</p> : null}
      {loading ? <p>Loading notifications…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {!loading && !error && items.length === 0 ? (
        <p>{unreadOnly ? 'No unread notifications.' : 'No notifications yet.'}</p>
      ) : null}
      <ul>
        {items.map((n) => {
          const socialKind = socialEventKindOf(n);
          return (
          <li key={n.id}>
            <strong>{n.read ? n.title : `${n.title} (unread)`}</strong>
            {socialKind ? <p>{SOCIAL_EVENT_LABELS[socialKind]}</p> : null}
            <p>{n.body}</p>
            {/* FINAL RELEASE (28 Nov 2026 — Worker 5): a moderation
                decision about the reader's own post can be appealed
                in the Moderation appeals section just below this
                inbox — the notification itself carries no decision
                id, so this points at the entry point. */}
            {socialKind === 'moderation' ? <p>If this decision was about your post, you can appeal it in the Moderation appeals section just below.</p> : null}
            <p>
              {deliveryLabel(n)}
              {n.createdAt ? ` · ${new Date(n.createdAt).toLocaleString()}` : ''}
              {n.audience ? ` · for ${n.audience}` : ''}
            </p>
            {!n.read ? <button type="button" onClick={() => void onMarkRead(n.id)}>Mark as read</button> : null}
          </li>
          );
        })}
      </ul>
    </section>
  );
}

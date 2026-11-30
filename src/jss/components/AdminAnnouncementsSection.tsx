// @ts-nocheck
/**
 * Stage C3 (§2) — Admin announcements.
 *
 * Compose an announcement with audience targeting (all / plan / group
 * / single user) and see honest delivery reporting per announcement
 * batch: recipients, read/unread, and delivery counts. Delivery
 * statuses are only ever 'queued' (recorded, not delivered) and
 * 'shown-in-inbox' (the owning client reported it rendered in their
 * inbox). Nothing is ever shown as "sent": there is no push, email or
 * SMS channel in this phase (D8 pending — each needs a provider +
 * credentials + Ali's approval).
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import {
  createControlCenterApi, CONTROL_CENTER_PLANS,
  type AnnouncementBatch, type AnnouncementBatchDetail,
} from '../modules/admin/control-center-api';

interface Props {
  csrfToken?: string;
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

export default function AdminAnnouncementsSection({ csrfToken, fetchFn, baseUrl = getApiBaseUrl() }: Props) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState('all');
  const [plan, setPlan] = useState('free');
  const [group, setGroup] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);
  const [batches, setBatches] = useState<AnnouncementBatch[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<AnnouncementBatchDetail | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const api = createControlCenterApi({ csrfToken, fetchFn, baseUrl });
      const res = await api.listAnnouncementBatches({ limit: 50, offset: 0 });
      if (!res.ok) { setError(res.error ?? 'Could not load announcements.'); setBatches([]); return; }
      setBatches(res.data?.batches ?? []);
      setTotal(res.data?.total ?? 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load announcements.');
    } finally {
      setLoading(false);
    }
  }, [csrfToken, fetchFn, baseUrl]);

  useEffect(() => { void load(); }, [load]);

  const onSend = async () => {
    setNotice('');
    if (!title.trim() || !body.trim()) { setNotice('A title and a message are required.'); return; }
    if (audience === 'group' && !group.trim()) { setNotice('A group name is required for group announcements.'); return; }
    if (audience === 'user' && !userEmail.trim()) { setNotice('A client email is required for a single-user announcement.'); return; }
    setSending(true);
    try {
      const api = createControlCenterApi({ csrfToken, fetchFn, baseUrl });
      const res = await api.sendNotification({
        title: title.trim(), body: body.trim(), audience,
        plan: audience === 'plan' ? plan : undefined,
        group: audience === 'group' ? group.trim() : undefined,
        userEmail: audience === 'user' ? userEmail.trim() : undefined,
      });
      if (!res.ok) { setNotice(res.error ?? 'Could not send the announcement.'); return; }
      const data = res.data as unknown as { created?: number; batchId?: string; deliveryNote?: string };
      setNotice(
        `Recorded for ${data.created ?? 0} recipient${data.created === 1 ? '' : 's'}. `
        + 'Not pushed — announcements appear in each client’s Notification Center inbox; there is no push, email or SMS channel in this version.',
      );
      setTitle(''); setBody(''); setGroup(''); setUserEmail('');
      await load();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not send the announcement.');
    } finally {
      setSending(false);
    }
  };

  const onViewBatch = async (batchId: string) => {
    try {
      const api = createControlCenterApi({ csrfToken, fetchFn, baseUrl });
      const res = await api.getAnnouncementBatch(batchId);
      if (!res.ok) { setNotice(res.error ?? 'Could not load the batch.'); return; }
      setDetail(res.data?.batch ?? null);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not load the batch.');
    }
  };

  return (
    <section aria-label="Admin announcements" data-testid="admin-announcements">
      <h2>Announcements</h2>
      <p>
        Announcements are recorded in each recipient’s Notification Center inbox. They are <strong>not</strong> pushed,
        emailed or texted — no push service, email provider or SMS provider is configured in this version.
        Delivery is reported honestly: “recorded” until a client’s inbox reports the announcement shown.
      </p>
      {notice ? <p role="status">{notice}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      <fieldset>
        <legend>New announcement</legend>
        <label>
          Title
          <input type="text" aria-label="Announcement title" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          Message
          <textarea aria-label="Announcement message" value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
        <label>
          Audience
          <select aria-label="Announcement audience" value={audience} onChange={(e) => setAudience(e.target.value)}>
            <option value="all">All clients</option>
            <option value="plan">One plan</option>
            <option value="group">One group</option>
            <option value="user">Single user</option>
          </select>
        </label>
        {audience === 'plan' ? (
          <label>
            Plan
            <select aria-label="Announcement plan" value={plan} onChange={(e) => setPlan(e.target.value)}>
              {CONTROL_CENTER_PLANS.map((p) => (<option key={p} value={p}>{p}</option>))}
            </select>
          </label>
        ) : null}
        {audience === 'group' ? (
          <label>
            Group name
            <input type="text" aria-label="Announcement group" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="e.g. beta-testers" />
          </label>
        ) : null}
        {audience === 'user' ? (
          <label>
            Client email
            <input type="email" aria-label="Announcement user email" value={userEmail} onChange={(e) => setUserEmail(e.target.value)} />
          </label>
        ) : null}
        <button type="button" onClick={() => void onSend()} disabled={sending}>
          {sending ? 'Recording…' : 'Record announcement'}
        </button>
      </fieldset>

      <h3>Sent announcements ({total})</h3>
      {loading ? <p>Loading announcements…</p> : null}
      {!loading && batches.length === 0 ? <p>No announcements yet.</p> : null}
      <ul>
        {batches.map((b) => (
          <li key={b.batchId}>
            <strong>{b.title}</strong>
            <p>
              {b.audience} · {b.recipients} recipient{b.recipients === 1 ? '' : 's'} · {b.read} read · {b.unread} unread
              {Object.entries(b.byDeliveryStatus).map(([s, n]) => ` · ${s}: ${n}`).join('')}
            </p>
            <button type="button" onClick={() => void onViewBatch(b.batchId)}>View delivery</button>
          </li>
        ))}
      </ul>
      {detail ? (
        <div>
          <h4>Delivery — {detail.title}</h4>
          <p>
            {detail.recipients} recipient{detail.recipients === 1 ? '' : 's'} · {detail.read} read · {detail.unread} unread ·{' '}
            {Object.entries(detail.byDeliveryStatus).map(([s, n]) => `${s}: ${n}`).join(', ')}
          </p>
          <ul>
            {detail.recipientsList.map((r) => (
              <li key={r.id}>
                {r.userEmail} — {r.deliveryStatus} ({r.channel}){r.read ? ' · read' : ' · unread'}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

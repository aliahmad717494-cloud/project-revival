// @ts-nocheck
/**
 * WhatsAppPostsPanel — WhatsApp group/channel post preparation +
 * one-tap posting (migration v24, 19 Nov 2026; backlog §T2 — Ali
 * approved: the agent PREPARES the post and the client posts it in
 * ONE TAP).
 *
 * HONESTY (binding): there is NO official API to post into WhatsApp
 * groups or channels. Meta's Groups API only covers Official
 * Business Accounts, max 8 people, invite-only — NOT existing
 * groups. WhatsApp Channels have NO public posting API at all.
 * Unofficial linked-device tools (Baileys / whatsapp-web.js / WAHA)
 * violate WhatsApp ToS and risk a ban — none of them is used here.
 * The agent NEVER posts directly. At the scheduled time the post
 * becomes READY and the client taps "WhatsApp kholain" — WhatsApp
 * opens with the text prefilled (wa.me share link); the client
 * picks the group/channel, attaches the named media file from their
 * own phone if the post has one, sends it, then taps "Maine post
 * kar diya". The group/channel name is typed by the client: no API
 * can list the client's groups/channels.
 *
 * Server contract (server/lib/social-routes.js):
 *   GET  /api/v1/social/whatsapp-posts
 *   POST /api/v1/social/whatsapp-posts
 *   GET  /api/v1/social/whatsapp-posts/:id
 *   PUT  /api/v1/social/whatsapp-posts/:id
 *   DELETE /api/v1/social/whatsapp-posts/:id
 *   POST /api/v1/social/whatsapp-posts/:id/posted  { confirm: true }
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface WhatsAppPost {
  id: string;
  userEmail: string;
  targetType: string;
  targetName: string;
  text: string;
  mediaRef: string | null;
  mediaKind: string | null;
  scheduleKind: string;
  scheduledAt: number;
  timeOfDay: string | null;
  weekday: number | null;
  status: string;
  statusLabel: string;
  readyAt: number | null;
  postedAt: number | null;
  missedAt: number | null;
  createdAt: number;
  updatedAt: number;
  shareUrl: string | null;
  honestNote: string;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function formatTime(ms: number | null): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return String(ms);
  }
}

export function WhatsAppPostsPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: SectionProps) {
  const [posts, setPosts] = useState<WhatsAppPost[]>([]);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [acting, setActing] = useState<string | null>(null);

  const [targetType, setTargetType] = useState('group');
  const [targetName, setTargetName] = useState('');
  const [text, setText] = useState('');
  const [mediaRef, setMediaRef] = useState('');
  const [mediaKind, setMediaKind] = useState('image');
  const [scheduleKind, setScheduleKind] = useState('once');
  const [scheduledAtLocal, setScheduledAtLocal] = useState('');
  const [timeOfDay, setTimeOfDay] = useState('09:00');
  const [weekday, setWeekday] = useState('1');

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/social/whatsapp-posts`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? `WhatsApp posts load nahi ho sake (server answered ${res.status}).`);
      } else {
        setPosts(Array.isArray(body?.posts) ? body.posts : []);
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function createPost() {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    setNotice(null);
    if (!targetName.trim()) {
      setError('Group/channel ka naam likhain — naam khud likhain, koi API groups ki list nahi de sakti.');
      return;
    }
    if (!text.trim()) {
      setError('Post ka text likhain.');
      return;
    }
    const body: Record<string, unknown> = {
      targetType,
      targetName: targetName.trim(),
      text: text.trim(),
      scheduleKind,
    };
    if (mediaRef.trim()) {
      body.mediaRef = mediaRef.trim();
      body.mediaKind = mediaKind;
    }
    if (scheduleKind === 'once') {
      if (!scheduledAtLocal) {
        setError('Ek dafa wali post ke liye date aur waqt chunein.');
        return;
      }
      const ms = new Date(scheduledAtLocal).getTime();
      if (!Number.isFinite(ms)) {
        setError('Date aur waqt theek nahi hai — dobara chunein.');
        return;
      }
      body.scheduledAt = ms;
    } else {
      if (!timeOfDay) {
        setError('Rozana / haftawar post ke liye waqt (HH:MM) chunein.');
        return;
      }
      body.timeOfDay = timeOfDay;
      if (scheduleKind === 'weekly') body.weekday = Number(weekday);
    }
    setSaving(true);
    try {
      const res = await doFetch(`${baseUrl}/social/whatsapp-posts`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify(body),
      });
      const resBody = await readBody(res);
      if (!res.ok || resBody?.ok === false) {
        setError(resBody?.error?.message ?? 'WhatsApp post ban nahi saka.');
        return;
      }
      setNotice(resBody?.message ?? 'WhatsApp post tayyar hai.');
      setTargetName('');
      setText('');
      setMediaRef('');
      setScheduledAtLocal('');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(false);
    }
  }

  async function markPosted(id: string) {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    setNotice(null);
    setActing(`posted:${id}`);
    try {
      const res = await doFetch(`${baseUrl}/social/whatsapp-posts/${id}/posted`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ confirm: true }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Post mark nahi ho saka.');
        return;
      }
      setNotice(body?.message ?? 'Post "posted-by-client" mark ho gayi.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setActing(null);
    }
  }

  async function deletePost(id: string) {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    setNotice(null);
    setActing(`delete:${id}`);
    try {
      const res = await doFetch(`${baseUrl}/social/whatsapp-posts/${id}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Post delete nahi ho saka.');
        return;
      }
      setNotice('Post delete ho gayi.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setActing(null);
    }
  }

  return (
    <section className="social-section" data-testid="whatsapp-posts-panel">
      <h3>WhatsApp Groups &amp; Channels — post tayyar karain</h3>
      <p className="privacy-note">
        Agent post <strong>tayyar</strong> karta hai — WhatsApp mein post karne ka koi official API nahi hai, is liye post <strong>aap khud</strong> karte hain.
      </p>
      {loading && <p>Loading…</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
      {notice && <p className="notice-text" role="status">{notice}</p>}

      <div className="field-group">
        <label className="field">
          <span>Target — group ya channel</span>
          <select value={targetType} onChange={(e) => setTargetType(e.target.value)}>
            <option value="group">Group</option>
            <option value="channel">Channel</option>
          </select>
        </label>
        <label className="field">
          <span>Group / channel ka naam</span>
          <input
            type="text"
            value={targetName}
            onChange={(e) => setTargetName(e.target.value)}
            placeholder="e.g. Family Group"
            maxLength={120}
          />
        </label>
        <label className="field">
          <span>Post ka text</span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Assalam-o-Alaikum…" maxLength={4096} rows={3} />
        </label>
        <label className="field">
          <span>Media ka naam (optional)</span>
          <input
            type="text"
            value={mediaRef}
            onChange={(e) => setMediaRef(e.target.value)}
            placeholder="e.g. salam-video.mp4"
            maxLength={200}
          />
        </label>
        {mediaRef.trim() !== '' && (
          <label className="field">
            <span>Media kind</span>
            <select value={mediaKind} onChange={(e) => setMediaKind(e.target.value)}>
              <option value="image">Image</option>
              <option value="video">Video</option>
            </select>
          </label>
        )}
        <label className="field">
          <span>Schedule</span>
          <select value={scheduleKind} onChange={(e) => setScheduleKind(e.target.value)}>
            <option value="once">Ek dafa</option>
            <option value="daily">Rozana</option>
            <option value="weekly">Haftawar</option>
          </select>
        </label>
        {scheduleKind === 'once' && (
          <label className="field">
            <span>Date aur waqt</span>
            <input type="datetime-local" value={scheduledAtLocal} onChange={(e) => setScheduledAtLocal(e.target.value)} />
          </label>
        )}
        {scheduleKind !== 'once' && (
          <label className="field">
            <span>Waqt (rozana / haftawar)</span>
            <input type="time" value={timeOfDay} onChange={(e) => setTimeOfDay(e.target.value)} />
          </label>
        )}
        {scheduleKind === 'weekly' && (
          <label className="field">
            <span>Din</span>
            <select value={weekday} onChange={(e) => setWeekday(e.target.value)}>
              {WEEKDAYS.map((day, i) => (
                <option key={day} value={String(i)}>{day}</option>
              ))}
            </select>
          </label>
        )}
        <button type="button" onClick={() => void createPost()} disabled={saving}>
          {saving ? 'Save ho raha hai…' : 'WhatsApp post tayyar karain'}
        </button>
      </div>

      {!loading && posts.length === 0 && (
        <p className="privacy-note">Koi WhatsApp post nahi hai — upar form se pehli post banayen.</p>
      )}
      {posts.length > 0 && (
        <ul className="whatsapp-posts-list">
          {posts.map((post) => (
            <li key={post.id} className={`whatsapp-post whatsapp-post--${post.status}`}>
              <div>
                <strong>{post.targetType === 'channel' ? 'Channel' : 'Group'}: {post.targetName}</strong>
                {' — '}
                <span>{post.statusLabel}</span>
              </div>
              <p>{post.text}</p>
              <p className="privacy-note">
                Schedule: {post.scheduleKind}{post.scheduleKind !== 'once' && post.timeOfDay ? ` ${post.timeOfDay}` : ''}
                {post.scheduleKind === 'weekly' && post.weekday !== null ? ` (${WEEKDAYS[post.weekday]})` : ''}
                {' — '}agla waqt: {formatTime(post.scheduledAt)}
                {post.mediaRef ? ` — media: ${post.mediaRef} (${post.mediaKind}) — post karte waqt apne phone se attach karain` : ''}
                {post.missedAt && post.missedAt > (post.postedAt ?? 0) ? ` — pichli dafa miss hui: ${formatTime(post.missedAt)}` : ''}
              </p>
              {post.status === 'ready' && post.shareUrl && (
                <p>
                  <a href={post.shareUrl} target="_blank" rel="noreferrer">
                    WhatsApp kholain — aik tap mein post karain
                  </a>{' '}
                  <button type="button" onClick={() => void markPosted(post.id)} disabled={acting === `posted:${post.id}`}>
                    Maine post kar diya
                  </button>
                </p>
              )}
              <p>
                <button type="button" onClick={() => void deletePost(post.id)} disabled={acting === `delete:${post.id}`}>
                  Delete karain
                </button>
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default WhatsAppPostsPanel;

// @ts-nocheck
/**
 * WhatsAppPostsAdminSection — Admin view of all clients' scheduled
 * WhatsApp group/channel posts (migration v24, 19 Nov 2026; backlog
 * §T2).
 *
 * Read-only: the admin SEES every client's scheduled posts
 * (prepared → ready → posted-by-client / missed) but never posts
 * them — only the owning client posts, by their own tap. There is
 * NO official API to post into WhatsApp groups or channels, and no
 * unofficial tool (Baileys / whatsapp-web.js / WAHA) is used
 * anywhere in this project.
 *
 * Server contract (server/lib/social-routes.js):
 *   GET /api/v1/admin/social/whatsapp-posts
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';
import type { WhatsAppPost } from './WhatsAppPostsPanel';

function formatTime(ms: number | null): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return String(ms);
  }
}

export function WhatsAppPostsAdminSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: SectionProps) {
  const [posts, setPosts] = useState<WhatsAppPost[]>([]);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/social/whatsapp-posts`, { headers: authHeaders(csrfToken, 'GET') });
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

  return (
    <section className="admin-section" data-testid="whatsapp-posts-admin-section">
      <h3>WhatsApp Groups &amp; Channels — sab clients ki scheduled posts</h3>
      <p className="privacy-note">
        Ye posts agent ne tayyar ki hain — har post us ka client khud karta hai. Admin kabhi post nahi karta, sirf dekhta hai.
      </p>
      {loading && <p>Loading…</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
      {!loading && !error && posts.length === 0 && (
        <p className="privacy-note">Kisi client ki koi scheduled WhatsApp post nahi hai.</p>
      )}
      {posts.length > 0 && (
        <table className="admin-table">
          <thead>
            <tr>
              <th>Client</th>
              <th>Target</th>
              <th>Text</th>
              <th>Schedule</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {posts.map((post) => (
              <tr key={post.id}>
                <td>{post.userEmail}</td>
                <td>{post.targetType === 'channel' ? 'Channel' : 'Group'}: {post.targetName}</td>
                <td>{post.text.length > 80 ? `${post.text.slice(0, 80)}…` : post.text}{post.mediaRef ? ` [media: ${post.mediaRef}]` : ''}</td>
                <td>{post.scheduleKind} — {formatTime(post.scheduledAt)}</td>
                <td>{post.statusLabel}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default WhatsAppPostsAdminSection;

// @ts-nocheck
/**
 * MASTER UPGRADE (26 Nov 2026) — Community feed.
 *
 * Chronological feed (newest first) of permitted public posts from
 * real API records, with refresh + load-older pagination and an
 * honest empty state. No post is ever fabricated: an empty feed
 * says there are no posts yet.
 *
 * `authorUsername` narrows the feed to one author's posts. The
 * contract has no server-side author filter, so the filter runs
 * client-side over the pages loaded here — the heading says so
 * honestly ("from the newest posts loaded").
 *
 * Layout: fluid width, no fixed pixel widths, media capped at 100%
 * — 0px horizontal overflow at 390 / 768 / 1280.
 */
import { useCallback, useEffect, useState } from 'react';
import { createCommunityApi, type CommunityPost } from '../modules/community/community-api';
import { useRealtime, type RealtimeEvent } from '../modules/community/useRealtime';
import { getApiBaseUrl } from '../modules/config';
import { getUserCsrfToken } from '../modules/ai/settings-api';
import { CommunityComposer } from './CommunityComposer';
import { CommunityPostCard } from './CommunityPostCard';
import { useOwnUsername } from '../modules/community/use-own-username';

interface Props {
  fetchFn?: typeof fetch;
  baseUrl?: string;
  csrfToken?: string;
  /** Signed-in username — owns like state, edit/delete of own posts. */
  currentUsername?: string | null;
  /** Narrow to one author's posts (profile view). */
  authorUsername?: string | null;
  /** Heading shown above the feed. */
  heading?: string;
  /** Hide the composer (profile view of another user). */
  showComposer?: boolean;
  onAuthorClick?: (username: string) => void;
}

const PAGE_LIMIT = 20;

export function CommunityFeed({ fetchFn, baseUrl = getApiBaseUrl(), csrfToken, currentUsername, authorUsername, heading, showComposer = true, onAuthorClick }: Props) {
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [pagesLoaded, setPagesLoaded] = useState(0);
  // Own username (best-effort) so the feed can offer edit/delete on
  // the user's own posts when the caller did not pass one.
  const ownUsername = useOwnUsername({ fetchFn, baseUrl });
  const effectiveUsername = currentUsername ?? ownUsername;

  function api() {
    return createCommunityApi({ baseUrl, fetchFn, csrfToken: csrfToken ?? getUserCsrfToken() ?? undefined, csrfRefresh: 'user' });
  }

  const load = useCallback(async (nextCursor: string | null, append: boolean) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setError(null);
    try {
      const res = await api().listPosts({
        cursor: nextCursor,
        limit: PAGE_LIMIT,
        authorUsername: authorUsername ?? undefined,
      });
      if (!res.ok) {
        if (res.unavailable) setUnavailable(true);
        else setError(res.error ?? 'The feed could not be loaded — try again.');
        return;
      }
      setUnavailable(false);
      setPosts((prev) => (append ? [...prev, ...res.posts] : res.posts));
      setCursor(res.nextCursor);
      setPagesLoaded((n) => (append ? n + 1 : 1));
    } catch {
      setError('The feed could not be loaded — try again.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseUrl, fetchFn, csrfToken, authorUsername]);

  useEffect(() => {
    setPosts([]);
    setCursor(null);
    setPagesLoaded(0);
    void load(null, false);
  }, [load]);

  async function loadOlder() {
    if (!cursor) return;
    await load(cursor, true);
  }

  function onPosted(post: CommunityPost) {
    if (authorUsername && post.author.username.toLowerCase() !== authorUsername.toLowerCase()) return;
    setPosts((prev) => [post, ...prev]);
  }

  function onDeleted(postId: string) {
    setPosts((prev) => prev.filter((p) => p.id !== postId));
  }

  function onPostChange(next: CommunityPost) {
    setPosts((prev) => prev.map((p) => (p.id === next.id ? next : p)));
  }

  // Real-time updates (§4, 27 Nov 2026): the server pushes new /
  // changed / removed posts over SSE; this only applies what the
  // server sent (already visibility-filtered) — the manual Refresh
  // button below stays as the fallback. Own posts are already
  // prepended optimistically by onPosted; the id check here keeps a
  // reconnect replay from duplicating them.
  function onRealtimeEvent(event: RealtimeEvent) {
    if (event.type === 'post_created') {
      const post = (event.data.post as CommunityPost | undefined) ?? undefined;
      if (!post || typeof post.id !== 'string') return;
      if (authorUsername && post.author.username.toLowerCase() !== authorUsername.toLowerCase()) return;
      setPosts((prev) => (prev.some((p) => p.id === post.id) ? prev : [post, ...prev]));
      return;
    }
    if (event.type === 'post_updated' || event.type === 'comment_created') {
      const post = (event.data.post as CommunityPost | undefined) ?? undefined;
      if (!post || typeof post.id !== 'string') return;
      setPosts((prev) => (prev.some((p) => p.id === post.id) ? prev.map((p) => (p.id === post.id ? post : p)) : prev));
      return;
    }
    if (event.type === 'post_removed') {
      const postId = event.data.postId as string | undefined;
      if (typeof postId !== 'string') return;
      setPosts((prev) => prev.filter((p) => p.id !== postId));
    }
  }

  const realtime = useRealtime({ baseUrl, onEvent: onRealtimeEvent });

  const title = heading ?? (authorUsername ? `Posts by @${authorUsername}` : 'Community');

  return (
    <section aria-label={title} data-testid="community-feed" className="panel" style={{ maxWidth: '100%', boxSizing: 'border-box' }}>
      <h2>{title}</h2>
      <p>Posts from JSS clients, newest first. Only permitted public posts appear here.</p>
      <p role="status" data-testid="realtime-status">
        {realtime.status === 'connected'
          ? 'Live updates: connected — new posts appear automatically.'
          : realtime.status === 'connecting'
            ? 'Live updates: connecting…'
            : 'Live updates unavailable — use Refresh to see new posts.'}
      </p>
      {authorUsername ? (
        <p>Showing @{authorUsername}&apos;s posts from the newest posts loaded ({pagesLoaded} page{pagesLoaded === 1 ? '' : 's'}).</p>
      ) : null}
      {showComposer && !authorUsername ? (
        <CommunityComposer fetchFn={fetchFn} baseUrl={baseUrl} csrfToken={csrfToken} onPosted={onPosted} />
      ) : null}
      <div>
        <button type="button" className="btn small-btn" onClick={() => void load(null, false)} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
      {loading ? <p role="status">Loading posts…</p> : null}
      {unavailable ? (
        <p role="status">Community is not available yet — the server community endpoints are not live yet. No posts can be shown until they are.</p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {!loading && !unavailable && !error && posts.length === 0 ? (
        <p role="status">
          {authorUsername
            ? `No posts by @${authorUsername} in the newest posts loaded. Try the full Community feed.`
            : 'No posts yet — be the first to share something with the community.'}
        </p>
      ) : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: '100%' }}>
        {posts.map((p) => (
          <CommunityPostCard
            key={p.id}
            post={p}
            fetchFn={fetchFn}
            baseUrl={baseUrl}
            csrfToken={csrfToken}
            currentUsername={effectiveUsername}
            onAuthorClick={onAuthorClick}
            onDeleted={onDeleted}
            onPostChange={onPostChange}
          />
        ))}
      </div>
      {!loading && !unavailable && cursor ? (
        <button type="button" className="btn small-btn" onClick={() => void loadOlder()} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load older posts'}
        </button>
      ) : null}
      {!loading && !unavailable && !cursor && posts.length > 0 ? (
        <p role="status">You have reached the oldest posts loaded.</p>
      ) : null}
      {/* Author scan note: the client-side author filter can only see
          the pages loaded here — older posts by this author appear as
          you load more. */}
      {authorUsername ? <p className="privacy-note">Author view scans the newest posts page by page — older posts by this author appear as you load more.</p> : null}
    </section>
  );
}

export default CommunityFeed;

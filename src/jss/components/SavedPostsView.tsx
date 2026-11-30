// @ts-nocheck
/**
 * MASTER UPGRADE (26 Nov 2026) — Saved posts view.
 *
 * The signed-in user's bookmarked posts (GET
 * /api/v1/community/me/bookmarks), newest first. Un-bookmarking
 * from here removes the post from this list immediately; an empty
 * list says so honestly.
 *
 * PAGINATION (F4 fix, 27 Nov 2026 — Worker 3): cursor-based pages
 * following the existing CommunityFeed pattern — the API already
 * supported cursors (community.js listBookmarks, ordered by
 * bookmark time), the UI just never asked for page 2. Appended
 * pages are deduped by post id (a bookmark toggled mid-scroll can
 * otherwise re-appear), order stays the server's newest-first, and
 * loading / empty / error / end-of-list states are all rendered.
 */
import { useCallback, useEffect, useState } from 'react';
import { BOOKMARKS_CHANGED_EVENT, createCommunityApi, type CommunityPost } from '../modules/community/community-api';
import { getApiBaseUrl } from '../modules/config';
import { getUserCsrfToken } from '../modules/ai/settings-api';
import { CommunityPostCard } from './CommunityPostCard';
import { useOwnUsername } from '../modules/community/use-own-username';

interface Props {
  fetchFn?: typeof fetch;
  baseUrl?: string;
  csrfToken?: string;
  currentUsername?: string | null;
  onAuthorClick?: (username: string) => void;
}

const PAGE_LIMIT = 20;

export function SavedPostsView({ fetchFn, baseUrl = getApiBaseUrl(), csrfToken, currentUsername, onAuthorClick }: Props) {
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [pagesLoaded, setPagesLoaded] = useState(0);
  const ownUsername = useOwnUsername({ fetchFn, baseUrl });
  const effectiveUsername = currentUsername ?? ownUsername;

  function api() {
    return createCommunityApi({ baseUrl, fetchFn, csrfToken: csrfToken ?? getUserCsrfToken() ?? undefined, csrfRefresh: 'user' });
  }

  const load = useCallback(async (nextCursor: string | null, append: boolean) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setError(null);
    try {
      const res = await api().listBookmarks({ cursor: nextCursor, limit: PAGE_LIMIT });
      if (!res.ok) {
        if (res.unavailable) setUnavailable(true);
        else setError(res.error ?? 'Saved posts could not be loaded — try again.');
        return;
      }
      setUnavailable(false);
      setPosts((prev) => {
        if (!append) return res.posts;
        // Dedupe by id: a bookmark added/removed while paging can
        // shift the cursor window and re-surface a post already shown.
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...res.posts.filter((p) => !seen.has(p.id))];
      });
      setCursor(res.nextCursor);
      setPagesLoaded((n) => (append ? n + 1 : 1));
    } catch {
      setError('Saved posts could not be loaded — try again.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseUrl, fetchFn, csrfToken]);

  useEffect(() => { void load(null, false); }, [load]);

  // Phase 3B (26 Nov 2026): a bookmark toggled on a feed card (a
  // separate mounted component) re-fetches this list immediately —
  // the saved view used to update only on manual Refresh. A
  // bookmark change restarts from page 1: the saved order is by
  // bookmark time, so appending to a stale page 1 could miss the
  // newest save.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onBookmarksChanged = () => { void load(null, false); };
    window.addEventListener(BOOKMARKS_CHANGED_EVENT, onBookmarksChanged);
    return () => window.removeEventListener(BOOKMARKS_CHANGED_EVENT, onBookmarksChanged);
  }, [load]);

  async function loadOlder() {
    if (!cursor) return;
    await load(cursor, true);
  }

  function onPostChange(next: CommunityPost) {
    // Un-bookmarking removes the post from the saved list.
    if (!next.bookmarkedByMe) setPosts((prev) => prev.filter((p) => p.id !== next.id));
    else setPosts((prev) => prev.map((p) => (p.id === next.id ? next : p)));
  }

  return (
    <section aria-label="Saved posts" data-testid="saved-posts-view" className="panel" style={{ maxWidth: '100%', boxSizing: 'border-box' }}>
      <h2>Saved posts</h2>
      <p>Posts you bookmarked, newest first. Un-saving a post removes it from this list.</p>
      <div>
        <button type="button" className="btn small-btn" onClick={() => void load(null, false)} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
      {loading ? <p role="status">Loading saved posts…</p> : null}
      {unavailable ? (
        <p role="status">Saved posts are not available yet — the server bookmarks endpoint is not live yet.</p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {!loading && !unavailable && !error && posts.length === 0 ? (
        <p role="status">No saved posts yet — tap “Save” on a post to keep it here.</p>
      ) : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: '100%' }}>
        {posts.map((p) => (
          <CommunityPostCard
            key={p.id}
            post={{ ...p, bookmarkedByMe: true }}
            fetchFn={fetchFn}
            baseUrl={baseUrl}
            csrfToken={csrfToken}
            currentUsername={effectiveUsername}
            onAuthorClick={onAuthorClick}
            onDeleted={(id) => setPosts((prev) => prev.filter((x) => x.id !== id))}
            onPostChange={onPostChange}
          />
        ))}
      </div>
      {!loading && !unavailable && !error && cursor ? (
        <button type="button" className="btn small-btn" onClick={() => void loadOlder()} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load older saved posts'}
        </button>
      ) : null}
      {!loading && !unavailable && !error && !cursor && posts.length > 0 ? (
        <p role="status">You have reached the end of your saved posts{pagesLoaded > 1 ? ` (${pagesLoaded} pages)` : ''}.</p>
      ) : null}
    </section>
  );
}

export default SavedPostsView;

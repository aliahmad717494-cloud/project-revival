// @ts-nocheck
/**
 * FINAL REMAINING WORK (27 Nov 2026, Worker 5 — F2): community post
 * detail view for share deep links (/community/post/:id).
 *
 * Rendered by App.tsx (integration patch — see REPORT.md) when the
 * pathname matches a post deep link, on direct open, refresh, and
 * in-app navigation alike. The post is fetched with the same
 * GET /community/posts/:id the feed uses, so every visibility rule
 * is enforced server-side (server/lib/community.js postVisibleTo):
 * pending posts are visible only to their author/admin, removed
 * posts to nobody except admins, blocked/muted authors' posts are
 * hidden, and anything not visible answers 404 — which this view
 * renders as a generic "isn't available" message that never leaks
 * the post's text, author, or media. Anonymous visitors get the
 * 401 path (sign-in prompt), never content.
 *
 * The card inside reuses CommunityPostCard, so like / comment /
 * bookmark / share / edit / delete all behave exactly as in the
 * feed — including the F3 isMine ownership flag.
 */
import { useEffect, useState } from 'react';
import { createCommunityApi, dispatchCommunityPostClose, type CommunityPost } from '../modules/community/community-api';
import { getApiBaseUrl } from '../modules/config';
import { getUserCsrfToken } from '../modules/ai/settings-api';
import { CommunityPostCard } from './CommunityPostCard';

interface Props {
  postId: string;
  fetchFn?: typeof fetch;
  baseUrl?: string;
  csrfToken?: string;
  /** Signed-in username (fallback ownership signal; isMine is primary). */
  currentUsername?: string | null;
  onAuthorClick?: (username: string) => void;
  /** Called after Back / after the post is deleted. Defaults to
   *  navigating back to '/' (pushState + close event for App). */
  onBack?: () => void;
  onDeleted?: (postId: string) => void;
}

export function CommunityPostDetail({ postId, fetchFn, baseUrl = getApiBaseUrl(), csrfToken, currentUsername, onAuthorClick, onBack, onDeleted }: Props) {
  const [post, setPost] = useState<CommunityPost | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFound(false);
    setError(null);
    setPost(null);
    void (async () => {
      try {
        const api = createCommunityApi({ baseUrl, fetchFn, csrfToken: csrfToken ?? getUserCsrfToken() ?? undefined, csrfRefresh: 'user' });
        const res = await api.getPost(postId);
        if (cancelled) return;
        if (!res.ok) {
          if (res.status === 404) setNotFound(true);
          else if (res.status === 401) setError('Sign in to view this post.');
          else if (res.unavailable) setError('This post is not available right now — the server could not be reached.');
          else setError(res.error ?? 'This post could not be loaded — try again.');
          return;
        }
        if (!res.post) { setNotFound(true); return; }
        setPost(res.post);
      } catch {
        if (!cancelled) setError('This post could not be loaded — try again.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [postId, baseUrl, fetchFn, csrfToken]);

  function goBack() {
    if (onBack) { onBack(); return; }
    try {
      window.history.pushState(null, '', '/');
    } catch { /* non-browser render: ignore */ }
    dispatchCommunityPostClose();
  }

  function handleDeleted(id: string) {
    onDeleted?.(id);
    goBack();
  }

  return (
    <section aria-label="Shared post" data-testid="community-post-detail" className="panel" style={{ maxWidth: '100%', boxSizing: 'border-box' }}>
      <button type="button" className="btn small-btn" onClick={goBack}>← Back to Community</button>
      <h2>Post</h2>
      {loading ? <p role="status">Loading post…</p> : null}
      {notFound ? (
        <p role="status">This post isn&apos;t available — it may have been removed, or you may not have access to it.</p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {!loading && !notFound && !error && post ? (
        <CommunityPostCard
          post={post}
          fetchFn={fetchFn}
          baseUrl={baseUrl}
          csrfToken={csrfToken}
          currentUsername={currentUsername}
          onAuthorClick={onAuthorClick}
          onDeleted={handleDeleted}
          onPostChange={(next) => setPost(next)}
        />
      ) : null}
    </section>
  );
}

export default CommunityPostDetail;

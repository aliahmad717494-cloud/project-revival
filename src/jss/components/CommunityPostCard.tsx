// @ts-nocheck
/**
 * MASTER UPGRADE (26 Nov 2026) — Community post card.
 *
 * One permitted public post: author (photo, name, username, blue
 * Verified-by-JSS badge where verified), text, media, timestamps,
 * like/unlike, comment count, safe share link, bookmark/save,
 * edit/delete of your own post, report, and a link to the author's
 * profile. Media that is still moderation-pending is never shown as
 * published — the card says so honestly.
 */
import { useEffect, useState } from 'react';
import { createCommunityApi, dispatchBookmarksChanged, type CommunityPost } from '../modules/community/community-api';
import { getApiBaseUrl } from '../modules/config';
import { getUserCsrfToken } from '../modules/ai/settings-api';
import { VerifiedBadge } from './VerifiedBadge';
import { CommunityComments } from './CommunityComments';
import { CommunityReportDialog } from './CommunityReportDialog';
import { FollowButton } from './FollowButton';

interface Props {
  post: CommunityPost;
  fetchFn?: typeof fetch;
  baseUrl?: string;
  csrfToken?: string;
  /** Signed-in username — owns like state, edit/delete of own posts. */
  currentUsername?: string | null;
  onAuthorClick?: (username: string) => void;
  onDeleted?: (postId: string) => void;
  onPostChange?: (post: CommunityPost) => void;
}

export function CommunityPostCard({ post, fetchFn, baseUrl = getApiBaseUrl(), csrfToken, currentUsername, onAuthorClick, onDeleted, onPostChange }: Props) {
  const [current, setCurrent] = useState(post);
  const [likeBusy, setLikeBusy] = useState(false);
  const [bookmarkBusy, setBookmarkBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState('');
  const [showComments, setShowComments] = useState(false);
  const [loadedCommentCount, setLoadedCommentCount] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(post.text);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reporting, setReporting] = useState(false);

  // Keep the card's like/bookmark state in sync with the server payload
  // (likedByMe/bookmarkedByMe come from the server for the signed-in
  // user — see normalisePost). A feed refresh/reload re-mounts or
  // re-supplies the post, and the card must show the server's state,
  // not the stale state from before the refresh. Only the server-owned
  // fields are synced; local edit text is never clobbered.
  useEffect(() => {
    setCurrent((prev) => {
      if (prev.id !== post.id) return post;
      if (
        prev.likedByMe === post.likedByMe
        && prev.bookmarkedByMe === post.bookmarkedByMe
        && prev.likeCount === post.likeCount
        && prev.commentCount === post.commentCount
      ) return prev;
      return {
        ...prev,
        likedByMe: post.likedByMe,
        bookmarkedByMe: post.bookmarkedByMe,
        likeCount: post.likeCount,
        commentCount: post.commentCount,
      };
    });
  }, [post]);

  function api() {
    return createCommunityApi({ baseUrl, fetchFn, csrfToken: csrfToken ?? getUserCsrfToken() ?? undefined, csrfRefresh: 'user' });
  }

  function update(next: CommunityPost) {
    setCurrent(next);
    onPostChange?.(next);
  }

  async function toggleLike() {
    setLikeBusy(true);
    setActionError(null);
    try {
      const a = api();
      const res = current.likedByMe ? await a.unlikePost(current.id) : await a.likePost(current.id);
      if (!res.ok) {
        setActionError(res.unavailable
          ? 'Likes are not available yet — the server likes endpoint is not live yet.'
          : (res.error ?? 'Could not update the like — try again.'));
        return;
      }
      update({ ...current, likedByMe: res.liked, likeCount: res.likeCount ?? (current.likedByMe ? Math.max(0, current.likeCount - 1) : current.likeCount + 1) });
    } catch {
      setActionError('Could not update the like — try again.');
    } finally {
      setLikeBusy(false);
    }
  }

  async function toggleBookmark() {
    setBookmarkBusy(true);
    setActionError(null);
    try {
      const a = api();
      const res = current.bookmarkedByMe ? await a.unbookmarkPost(current.id) : await a.bookmarkPost(current.id);
      if (!res.ok) {
        setActionError(res.unavailable
          ? 'Saving is not available yet — the server bookmarks endpoint is not live yet.'
          : (res.error ?? 'Could not save this post — try again.'));
        return;
      }
      update({ ...current, bookmarkedByMe: !current.bookmarkedByMe });
      // Phase 3B: the saved-posts view is a separate mounted component
      // — tell it to re-fetch so the bookmark shows there immediately,
      // with no manual Refresh.
      dispatchBookmarksChanged(current.id, !current.bookmarkedByMe);
    } catch {
      setActionError('Could not save this post — try again.');
    } finally {
      setBookmarkBusy(false);
    }
  }

  async function share() {
    setShareNote('');
    setShareUrl(null);
    try {
      const res = await api().sharePost(current.id);
      if (!res.ok || !res.shareUrl) {
        setShareNote(res.unavailable
          ? 'Sharing is not available yet — the server share endpoint is not live yet.'
          : (res.error ?? 'Could not create a share link — try again.'));
        return;
      }
      setShareUrl(res.shareUrl);
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(res.shareUrl);
          setShareNote('Share link copied.');
        } else {
          setShareNote('Share link:');
        }
      } catch {
        setShareNote('Share link:');
      }
    } catch {
      setShareNote('Could not create a share link — try again.');
    }
  }

  async function saveEdit() {
    const trimmed = editText.trim();
    if (!trimmed) return;
    setSaving(true);
    setActionError(null);
    try {
      const res = await api().updatePost(current.id, { text: trimmed });
      if (!res.ok) {
        setActionError(res.error ?? 'Your edit could not be saved — try again.');
        return;
      }
      if (res.post) update(res.post);
      else update({ ...current, text: trimmed });
      setEditing(false);
    } catch {
      setActionError('Your edit could not be saved — try again.');
    } finally {
      setSaving(false);
    }
  }

  async function deletePost() {
    const res = await api().deletePost(current.id);
    if (!res.ok) {
      setActionError(res.error ?? 'Your post could not be deleted — try again.');
      return;
    }
    onDeleted?.(current.id);
  }

  // FINAL REMAINING WORK (27 Nov 2026, Worker 5 — F3): ownership is
  // the server-sent isMine flag (author user id vs session email).
  // The username match is only a fallback for payloads that predate
  // isMine. A user without a claimed username has author.username
  // 'unknown' and currentUsername null — the old `!!currentUsername
  // && ...` gate withheld Edit/Delete from them entirely.
  const mine = current.isMine === true
    || (!!currentUsername && current.author.username.toLowerCase() === currentUsername.toLowerCase());
  const commentCount = loadedCommentCount ?? current.commentCount;

  return (
    <article aria-label={`Post by @${current.author.username}`} data-testid="community-post-card" className="panel" style={{ maxWidth: '100%', overflowWrap: 'break-word' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        {current.author.photoUrl ? (
          <img src={current.author.photoUrl} alt="" style={{ width: 40, height: 40, borderRadius: '50%', objectFit: 'cover' }} />
        ) : (
          <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, fontWeight: 700, background: '#e8e8e8' }}>
            {(current.author.displayName || current.author.username || '?').trim().slice(0, 1).toUpperCase()}
          </span>
        )}
        <div>
          <p style={{ margin: 0 }}>
            {onAuthorClick ? (
              <button type="button" className="btn small-btn" onClick={() => onAuthorClick(current.author.username)} aria-label={`View @${current.author.username}'s profile`}>
                <strong>{current.author.displayName || current.author.username}</strong>
              </button>
            ) : (
              <strong>{current.author.displayName || current.author.username}</strong>
            )}
            {current.author.verified ? <>{' '}<VerifiedBadge /></> : null}
            {` · @${current.author.username}`}
            {' '}
            {current.author.username && current.author.username !== 'unknown' ? (
              <FollowButton username={current.author.username} fetchFn={fetchFn} baseUrl={baseUrl} csrfToken={csrfToken} currentUsername={currentUsername} />
            ) : null}
          </p>
          <p style={{ margin: 0 }}>
            {current.createdAt ? new Date(current.createdAt).toLocaleString() : 'Date unknown'}
            {current.updatedAt && current.createdAt && current.updatedAt !== current.createdAt ? ' · edited' : ''}
          </p>
        </div>
      </div>

      {editing ? (
        <div>
          <textarea
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            maxLength={2000}
            rows={4}
            aria-label="Edit post"
            style={{ maxWidth: '100%' }}
          />
          <button type="button" className="btn small-btn" onClick={() => void saveEdit()} disabled={saving || !editText.trim()}>
            {saving ? 'Saving…' : 'Save edit'}
          </button>{' '}
          <button type="button" className="btn small-btn" onClick={() => { setEditing(false); setEditText(current.text); }}>Cancel</button>
        </div>
      ) : (
        <p style={{ overflowWrap: 'break-word', whiteSpace: 'pre-wrap' }}>{current.text}</p>
      )}

      {current.pendingModeration ? (
        <p role="status">Waiting for moderation — your media is uploaded and being checked. This post is not publicly visible until the checks pass.</p>
      ) : null}
      {current.media.map((m) => (
        m.status === 'pending' ? (
          <p key={m.id} role="status">Media is waiting for moderation and is not shown yet.</p>
        ) : m.kind === 'video' ? (
          <video key={m.id} src={m.url} controls preload="metadata" style={{ maxWidth: '100%', width: '100%', borderRadius: 8 }} />
        ) : (
          <img key={m.id} src={m.url} alt="" style={{ maxWidth: '100%', height: 'auto', borderRadius: 8 }} />
        )
      ))}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="btn small-btn" onClick={() => void toggleLike()} disabled={likeBusy} aria-pressed={current.likedByMe}>
          {current.likedByMe ? '♥ Liked' : '♡ Like'} ({current.likeCount})
        </button>
        <button type="button" className="btn small-btn" onClick={() => setShowComments((v) => !v)} aria-expanded={showComments}>
          Comments ({commentCount})
        </button>
        <button type="button" className="btn small-btn" onClick={() => void toggleBookmark()} disabled={bookmarkBusy} aria-pressed={current.bookmarkedByMe}>
          {current.bookmarkedByMe ? '★ Saved' : '☆ Save'}
        </button>
        <button type="button" className="btn small-btn" onClick={() => void share()}>Share</button>
        {mine ? (
          <>
            <button type="button" className="btn small-btn" onClick={() => { setEditing(true); setEditText(current.text); }}>Edit</button>
            {confirmDelete ? (
              <>
                <button type="button" className="btn small-btn" onClick={() => void deletePost()}>Delete now</button>{' '}
                <button type="button" className="btn small-btn" onClick={() => setConfirmDelete(false)}>Keep it</button>
              </>
            ) : (
              <button type="button" className="btn small-btn" onClick={() => setConfirmDelete(true)}>Delete</button>
            )}
          </>
        ) : null}
        <button type="button" className="btn small-btn" onClick={() => setReporting(true)}>Report</button>
      </div>
      {actionError ? <p role="alert">{actionError}</p> : null}
      {shareUrl ? (
        <p role="status">{shareNote} <a href={shareUrl}>{shareUrl}</a></p>
      ) : shareNote ? (
        <p role="status">{shareNote}</p>
      ) : null}

      {showComments ? (
        <CommunityComments
          postId={current.id}
          fetchFn={fetchFn}
          baseUrl={baseUrl}
          csrfToken={csrfToken}
          currentUsername={currentUsername}
          onCountChange={(n) => setLoadedCommentCount(n)}
        />
      ) : null}
      {reporting ? (
        <CommunityReportDialog
          targetLabel={`post by @${current.author.username}`}
          postId={current.id}
          authorUsername={current.author.username}
          fetchFn={fetchFn}
          baseUrl={baseUrl}
          csrfToken={csrfToken}
          onClose={() => setReporting(false)}
        />
      ) : null}
    </article>
  );
}

export default CommunityPostCard;

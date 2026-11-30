// @ts-nocheck
/**
 * MASTER UPGRADE (26 Nov 2026) — Community comments + replies.
 *
 * Threaded comments under a post: top-level comments, one level of
 * replies, edit/delete of your own comments, report per comment.
 * Counts come from the server; an empty thread says so honestly.
 */
import { useCallback, useEffect, useState } from 'react';
import { createCommunityApi, type CommunityComment } from '../modules/community/community-api';
import { getApiBaseUrl } from '../modules/config';
import { getUserCsrfToken } from '../modules/ai/settings-api';
import { VerifiedBadge } from './VerifiedBadge';
import { CommunityReportDialog } from './CommunityReportDialog';

interface Props {
  postId: string;
  fetchFn?: typeof fetch;
  baseUrl?: string;
  csrfToken?: string;
  /** Signed-in username — owns edit/delete of own comments. */
  currentUsername?: string | null;
  onCountChange?: (count: number) => void;
}

const PAGE_LIMIT = 20;

export function CommunityComments({ postId, fetchFn, baseUrl = getApiBaseUrl(), csrfToken, currentUsername, onCountChange }: Props) {
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [reporting, setReporting] = useState<CommunityComment | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  function api() {
    return createCommunityApi({ baseUrl, fetchFn, csrfToken: csrfToken ?? getUserCsrfToken() ?? undefined, csrfRefresh: 'user' });
  }

  const load = useCallback(async (nextCursor: string | null, append: boolean) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setError(null);
    try {
      const res = await api().listComments(postId, { cursor: nextCursor, limit: PAGE_LIMIT });
      if (!res.ok) {
        if (res.unavailable) setUnavailable(true);
        else setError(res.error ?? 'Comments could not be loaded.');
        return;
      }
      setUnavailable(false);
      setComments((prev) => (append ? [...prev, ...res.comments] : res.comments));
      setCursor(res.nextCursor);
    } catch {
      setError('Comments could not be loaded — try again.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId, baseUrl, fetchFn, csrfToken]);

  useEffect(() => {
    setComments([]);
    setCursor(null);
    void load(null, false);
  }, [load]);

  // Keep the parent's comment count honest: it is the number of
  // comments actually loaded here, not a guessed total.
  useEffect(() => {
    onCountChange?.(comments.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comments.length]);

  async function send(parentCommentId: string | null, text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    setSending(true);
    setSendError(null);
    try {
      const res = await api().addComment(postId, { text: trimmed, parentCommentId });
      if (!res.ok) {
        setSendError(res.unavailable
          ? 'Comments are not available yet — the server comments endpoint is not live yet.'
          : (res.error ?? 'Your comment could not be posted — try again.'));
        return;
      }
      if (res.comment) setComments((prev) => [res.comment!, ...prev]);
      setDraft('');
      setReplyDraft('');
      setReplyTo(null);
    } catch {
      setSendError('Your comment could not be posted — try again.');
    } finally {
      setSending(false);
    }
  }

  async function saveEdit(comment: CommunityComment) {
    const trimmed = editDraft.trim();
    if (!trimmed) return;
    const res = await api().updateComment(comment.id, { text: trimmed });
    if (!res.ok) { setSendError(res.error ?? 'Your edit could not be saved — try again.'); return; }
    setComments((prev) => prev.map((c) => (c.id === comment.id ? { ...c, text: trimmed } : c)));
    setEditingId(null);
  }

  async function deleteComment(id: string) {
    const res = await api().deleteComment(id);
    if (!res.ok) { setSendError(res.error ?? 'Your comment could not be deleted — try again.'); return; }
    setComments((prev) => prev.filter((c) => c.id !== id && c.parentCommentId !== id));
    setConfirmDeleteId(null);
  }

  const topLevel = comments.filter((c) => !c.parentCommentId);
  const repliesFor = (parentId: string) => comments.filter((c) => c.parentCommentId === parentId);

  function renderComment(c: CommunityComment, isReply: boolean) {
    const mine = !!currentUsername && c.author.username.toLowerCase() === currentUsername.toLowerCase();
    return (
      <li key={c.id} data-testid="community-comment" style={isReply ? { marginInlineStart: 24 } : undefined}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {c.author.photoUrl ? (
            <img src={c.author.photoUrl} alt="" style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'cover' }} />
          ) : null}
          <strong>{c.author.displayName || c.author.username}</strong>
          {c.author.verified ? <VerifiedBadge size={14} /> : null}
          <span>@{c.author.username}</span>
          {c.createdAt ? <span>{new Date(c.createdAt).toLocaleString()}</span> : null}
        </div>
        {editingId === c.id ? (
          <div>
            <textarea
              value={editDraft}
              onChange={(e) => setEditDraft(e.target.value)}
              maxLength={1000}
              rows={2}
              aria-label="Edit comment"
              style={{ maxWidth: '100%' }}
            />
            <button type="button" className="btn small-btn" onClick={() => void saveEdit(c)}>Save</button>{' '}
            <button type="button" className="btn small-btn" onClick={() => setEditingId(null)}>Cancel</button>
          </div>
        ) : (
          <p style={{ overflowWrap: 'break-word' }}>{c.text}</p>
        )}
        <div>
          {!isReply ? (
            <button type="button" className="btn small-btn" onClick={() => { setReplyTo(replyTo === c.id ? null : c.id); setReplyDraft(''); }}>
              {replyTo === c.id ? 'Cancel reply' : 'Reply'}
            </button>
          ) : null}{' '}
          {mine && editingId !== c.id ? (
            <>
              <button type="button" className="btn small-btn" onClick={() => { setEditingId(c.id); setEditDraft(c.text); }}>Edit</button>{' '}
              {confirmDeleteId === c.id ? (
                <>
                  <button type="button" className="btn small-btn" onClick={() => void deleteComment(c.id)}>Delete now</button>{' '}
                  <button type="button" className="btn small-btn" onClick={() => setConfirmDeleteId(null)}>Keep it</button>
                </>
              ) : (
                <button type="button" className="btn small-btn" onClick={() => setConfirmDeleteId(c.id)}>Delete</button>
              )}{' '}
            </>
          ) : null}
          <button type="button" className="btn small-btn" onClick={() => setReporting(c)}>Report</button>
        </div>
        {replyTo === c.id ? (
          <div>
            <textarea
              value={replyDraft}
              onChange={(e) => setReplyDraft(e.target.value)}
              placeholder={`Reply to @${c.author.username}`}
              maxLength={1000}
              rows={2}
              aria-label="Write a reply"
              style={{ maxWidth: '100%' }}
            />
            <button type="button" className="btn small-btn" onClick={() => void send(c.id, replyDraft)} disabled={sending || !replyDraft.trim()}>
              {sending ? 'Posting…' : 'Post reply'}
            </button>
          </div>
        ) : null}
        {!isReply && repliesFor(c.id).length > 0 ? (
          <ul>
            {repliesFor(c.id).map((r) => renderComment(r, true))}
          </ul>
        ) : null}
      </li>
    );
  }

  if (loading) return <p role="status">Loading comments…</p>;
  if (unavailable) return <p>Comments are not available yet — the server comments endpoint is not live yet.</p>;

  return (
    <div aria-label="Comments" data-testid="community-comments">
      <h4>Comments</h4>
      {error ? <p role="alert">{error}</p> : null}
      {comments.length === 0 && !error ? <p>No comments yet — be the first to reply.</p> : null}
      <ul style={{ maxWidth: '100%' }}>
        {topLevel.map((c) => renderComment(c, false))}
      </ul>
      {cursor ? (
        <button type="button" className="btn small-btn" onClick={() => void load(cursor, true)} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load older comments'}
        </button>
      ) : null}
      <div>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Write a comment…"
          maxLength={1000}
          rows={2}
          aria-label="Write a comment"
          style={{ maxWidth: '100%' }}
        />
        <button type="button" className="btn small-btn" onClick={() => void send(null, draft)} disabled={sending || !draft.trim()}>
          {sending ? 'Posting…' : 'Post comment'}
        </button>
        {sendError ? <p role="alert">{sendError}</p> : null}
      </div>
      {reporting ? (
        <CommunityReportDialog
          targetLabel={`comment by @${reporting.author.username}`}
          commentId={reporting.id}
          authorUsername={reporting.author.username}
          fetchFn={fetchFn}
          baseUrl={baseUrl}
          csrfToken={csrfToken}
          onClose={() => setReporting(null)}
        />
      ) : null}
    </div>
  );
}

export default CommunityComments;

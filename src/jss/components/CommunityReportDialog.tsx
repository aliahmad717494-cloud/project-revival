// @ts-nocheck
/**
 * MASTER UPGRADE (26 Nov 2026) — Community report dialog.
 *
 * Report a post or a comment, with child-safety categories offered
 * first-class. Block / mute the author from the same dialog.
 *
 * Honesty (binding): reporting sends a real report to the JSS
 * moderators — it does NOT remove anything by itself, and the
 * confirmation says so. Nothing here is simulated moderation: the
 * dialog never claims a post was removed, hidden or reviewed until
 * the server says so.
 */
import { useState } from 'react';
import { COMMUNITY_REPORT_REASONS, createCommunityApi } from '../modules/community/community-api';
import { getApiBaseUrl } from '../modules/config';
import { getUserCsrfToken } from '../modules/ai/settings-api';

interface Props {
  /** Human label for what is being reported, e.g. "post by @alice". */
  targetLabel: string;
  postId?: string | null;
  commentId?: string | null;
  /** Author username, for block / mute actions. */
  authorUsername?: string | null;
  fetchFn?: typeof fetch;
  baseUrl?: string;
  csrfToken?: string;
  onClose: () => void;
  onReported?: () => void;
}

export function CommunityReportDialog({ targetLabel, postId, commentId, authorUsername, fetchFn, baseUrl = getApiBaseUrl(), csrfToken, onClose, onReported }: Props) {
  const [reason, setReason] = useState<string>(COMMUNITY_REPORT_REASONS[0]);
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [blockState, setBlockState] = useState('');
  const [muteState, setMuteState] = useState('');

  function api() {
    return createCommunityApi({ baseUrl, fetchFn, csrfToken: csrfToken ?? getUserCsrfToken() ?? undefined, csrfRefresh: 'user' });
  }

  async function submit() {
    setError(null);
    setSending(true);
    try {
      const a = api();
      const res = commentId
        ? await a.reportComment(commentId, { reason, details: details.trim() || undefined })
        : postId
          ? await a.reportPost(postId, { reason, details: details.trim() || undefined })
          : { ok: false, status: 0, error: 'Nothing to report.' };
      if (!res.ok) {
        setError(res.unavailable
          ? 'Reporting is not available yet — the server report endpoint is not live yet. Your report was not sent.'
          : (res.error ?? 'Your report could not be sent — try again.'));
        return;
      }
      setSent(true);
      onReported?.();
    } catch {
      setError('Your report could not be sent — try again.');
    } finally {
      setSending(false);
    }
  }

  async function block() {
    if (!authorUsername) return;
    setBlockState('');
    const res = await api().blockUser(authorUsername);
    setBlockState(res.ok
      ? `@${authorUsername} is blocked — their posts will be hidden from your feed.`
      : (res.error ?? 'Could not block this user — try again.'));
  }

  async function mute() {
    if (!authorUsername) return;
    setMuteState('');
    const res = await api().muteUser(authorUsername);
    setMuteState(res.ok
      ? `@${authorUsername} is muted — you will not see their posts in your feed.`
      : (res.error ?? 'Could not mute this user — try again.'));
  }

  return (
    <div role="dialog" aria-label={`Report ${targetLabel}`} data-testid="community-report-dialog" className="panel" style={{ maxWidth: '100%' }}>
      <h3>Report {targetLabel}</h3>
      {sent ? (
        <>
          <p role="status">Thank you — your report was sent to the JSS moderators. It will be reviewed by a human moderator; nothing is removed automatically. Child-safety reports are reviewed first.</p>
          <button type="button" className="btn small-btn" onClick={onClose}>Close</button>
        </>
      ) : (
        <>
          <p>Choose a reason. Your report goes to the JSS moderators — it does not remove the post by itself.</p>
          <fieldset>
            <legend>Reason</legend>
            {COMMUNITY_REPORT_REASONS.map((r) => (
              <label key={r} style={{ display: 'block' }}>
                <input type="radio" name="community-report-reason" value={r} checked={reason === r} onChange={() => setReason(r)} />
                {' '}{r}
              </label>
            ))}
          </fieldset>
          <label>
            Details (optional)
            <textarea
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Anything that helps a moderator understand the problem"
              maxLength={1000}
              rows={3}
              aria-label="Report details (optional)"
              style={{ maxWidth: '100%' }}
            />
          </label>
          {error ? <p role="alert">{error}</p> : null}
          <div>
            <button type="button" className="btn small-btn" onClick={() => void submit()} disabled={sending}>
              {sending ? 'Sending report…' : 'Send report'}
            </button>{' '}
            <button type="button" className="btn small-btn" onClick={onClose}>Cancel</button>
          </div>
          {authorUsername ? (
            <div>
              <p>About @{authorUsername}:</p>
              <button type="button" className="btn small-btn" onClick={() => void block()}>Block @{authorUsername}</button>{' '}
              <button type="button" className="btn small-btn" onClick={() => void mute()}>Mute @{authorUsername}</button>
              {blockState ? <p role="status">{blockState}</p> : null}
              {muteState ? <p role="status">{muteState}</p> : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

export default CommunityReportDialog;

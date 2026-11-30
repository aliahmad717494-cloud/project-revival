// @ts-nocheck
/**
 * MASTER UPGRADE (26 Nov 2026) — Admin moderation section.
 *
 * The report queue (GET /api/v1/admin/moderation/reports) with
 * approve / remove / restrict / restore actions and decision
 * history. Child-safety reports are listed first.
 *
 * Plus the pending-media review list (GET /api/v1/admin/moderation/
 * pending-media) with a metadata-only Approve button — INTEGRATION
 * FIX, 26 Nov 2026: video never auto-publishes, and without this
 * list a video post could never become visible at all.
 *
 * SAFETY (binding): this queue NEVER renders reported media. There
 * is no viewing pipeline for suspected illegal material — the queue
 * shows report metadata + post text only, and child-safety reports
 * are labelled quarantined. A decision is only ever shown as made
 * after the server confirms it; nothing here simulates moderation.
 */
import { useCallback, useEffect, useState } from 'react';
import { createCommunityApi, type CommunityReport, type ModerationAppeal, type PendingMediaItem } from '../modules/community/community-api';
import { getApiBaseUrl } from '../modules/config';

interface Props {
  csrfToken: string;
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

type Decision = 'approve' | 'remove' | 'restrict' | 'restore';

const DECISION_LABELS: Record<Decision, string> = {
  approve: 'Approve (keep the post)',
  remove: 'Remove the post',
  restrict: 'Restrict the post',
  restore: 'Restore the post',
};

function isChildSafety(report: CommunityReport): boolean {
  return /child|minor/i.test(report.reason);
}

function isDecided(report: CommunityReport): boolean {
  return report.status !== 'open' && report.status !== 'pending';
}

export function ModerationAdminSection({ csrfToken, fetchFn, baseUrl = getApiBaseUrl() }: Props) {
  const [reports, setReports] = useState<CommunityReport[]>([]);
  // Decision history (INTEGRATION FIX 26 Nov 2026): the queue lists
  // open reports only, so past decisions load from their own endpoint
  // — deriving "decided" rows from the queue left history empty.
  const [decisions, setDecisions] = useState<CommunityReport[]>([]);
  const [pendingMedia, setPendingMedia] = useState<PendingMediaItem[]>([]);
  // Moderation appeals (v48, FINAL REMAINING WORK 27 Nov 2026): users
  // challenge a remove/restrict decision; an admin upholds it or
  // overturns it (overturn restores the post only through the
  // server's guards — never quarantined media).
  const [appeals, setAppeals] = useState<ModerationAppeal[]>([]);
  const [appealNote, setAppealNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [approveNote, setApproveNote] = useState('');

  function api() {
    return createCommunityApi({ baseUrl, fetchFn, csrfToken, csrfRefresh: 'admin' });
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api().listReports();
      if (!res.ok) {
        if (res.unavailable) setUnavailable(true);
        else setError(res.error ?? 'The moderation queue could not be loaded — try again.');
        return;
      }
      setUnavailable(false);
      const sorted = [...res.reports].sort((a, b) => {
        const child = Number(isChildSafety(b)) - Number(isChildSafety(a));
        if (child !== 0) return child;
        return (b.createdAt ?? 0) - (a.createdAt ?? 0);
      });
      setReports(sorted);
      // Decision history loads with the reports — a failed list leaves
      // the previous history in place and never blocks the queue.
      try {
        const d = await api().listDecisions();
        if (d.ok) setDecisions(d.decisions);
      } catch { /* history is best-effort here */ }
      // Pending media (manual review queue) loads with the reports —
      // a failed list leaves the previous list in place and never
      // blocks the report queue.
      try {
        const pm = await api().listPendingMedia();
        if (pm.ok) setPendingMedia(pm.media);
      } catch { /* pending-media list is best-effort here */ }
      // Appeals load with the reports too — a failed list leaves the
      // previous list in place and never blocks the report queue.
      try {
        const ap = await api().listAppeals();
        if (ap.ok) setAppeals(ap.appeals);
      } catch { /* appeals list is best-effort here */ }
    } catch {
      setError('The moderation queue could not be loaded — try again.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseUrl, fetchFn, csrfToken]);

  useEffect(() => { void load(); }, [load]);

  async function decide(report: CommunityReport, action: Decision) {
    setBusyId(report.id);
    setActionError(null);
    try {
      const res = await api().decideReport(report.id, action, { note: actionNote.trim() || undefined });
      if (!res.ok) {
        setActionError(res.unavailable
          ? 'Moderation actions are not available yet — the server moderation endpoint is not live yet.'
          : (res.error ?? 'The decision could not be saved — try again.'));
        return;
      }
      setActionNote('');
      await load();
    } catch {
      setActionError('The decision could not be saved — try again.');
    } finally {
      setBusyId(null);
    }
  }

  async function decideAppeal(appeal: ModerationAppeal, outcome: 'uphold' | 'overturn') {
    setBusyId(appeal.id);
    setActionError(null);
    try {
      const res = await api().decideAppeal(appeal.id, outcome, { reason: appealNote.trim() || undefined });
      if (!res.ok) {
        setActionError(res.unavailable
          ? 'Appeal decisions are not available yet — the server moderation endpoint is not live yet.'
          : (res.error ?? 'The appeal decision could not be saved — try again.'));
        return;
      }
      setAppealNote('');
      await load();
    } catch {
      setActionError('The appeal decision could not be saved — try again.');
    } finally {
      setBusyId(null);
    }
  }

  async function approvePending(item: PendingMediaItem) {
    setBusyId(item.id);
    setActionError(null);
    try {
      const res = await api().approveMedia(item.id);
      if (!res.ok) {
        setActionError(res.unavailable
          ? 'Media approval is not available yet — the server moderation endpoint is not live yet.'
          : (res.error ?? 'The media could not be approved — try again.'));
        return;
      }
      setApproveNote(res.data && typeof res.data === 'object' && (res.data as { postStatus?: string }).postStatus === 'public'
        ? 'Video approved — its post is now public.'
        : 'Video approved — its post is still waiting for review.');
      await load();
    } catch {
      setActionError('The media could not be approved — try again.');
    } finally {
      setBusyId(null);
    }
  }

  const openReports = reports.filter((r) => !isDecided(r));
  const decidedReports = decisions;
  const openAppeals = appeals.filter((a) => a.status === 'pending');

  return (
    <section className="admin-section" id="admin-community-moderation" aria-label="Community moderation" data-testid="moderation-admin-section">
      <h3>Community moderation</h3>
      <p>Reports from clients, child-safety reports first. Reported media is never shown in this queue — quarantined content stays quarantined. Decisions are recorded in the audit log.</p>
      <div>
        <button type="button" className="btn small-btn" onClick={() => void load()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh queue'}
        </button>
      </div>
      {loading ? <p role="status">Loading the moderation queue…</p> : null}
      {unavailable ? (
        <p role="status">Moderation is not available yet — the server moderation endpoint is not live yet.</p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {actionError ? <p role="alert">{actionError}</p> : null}
      {approveNote ? <p role="status">{approveNote}</p> : null}
      {!loading && !unavailable && !error && reports.length === 0 ? (
        <p role="status">No reports — the moderation queue is empty.</p>
      ) : null}

      {/* INTEGRATION FIX (26 Nov 2026) — pending-media review. Video
          never auto-publishes, so without this list + Approve button
          a video post could never become visible. Metadata only: the
          admin approves on uploader + post text + kind/duration/size.
          No video is played, previewed or downloaded here. */}
      <div data-testid="pending-media-admin-section">
        <h4>Pending media ({pendingMedia.length})</h4>
        {pendingMedia.length === 0 ? (
          <p role="status">No media waiting for review.</p>
        ) : (
          <ul>
            {pendingMedia.map((m) => (
              <li key={m.id} data-testid="pending-media-item">
                <p>
                  <strong>{m.kind === 'video' ? 'Video' : 'Image'}</strong>
                  {m.postExcerpt ? ` — ${m.postExcerpt}` : ''}
                </p>
                {m.uploaderEmail ? <p>Uploaded by: {m.uploaderEmail}</p> : null}
                {m.postId ? <p>Post: {m.postId}</p> : null}
                <p>
                  {m.durationS !== null ? `Duration: ${Math.round(m.durationS)}s · ` : ''}
                  {m.size !== null ? `Size: ${(m.size / 1024).toFixed(1)} KB` : ''}
                  {m.createdAt ? ` · ${new Date(m.createdAt).toLocaleString()}` : ''}
                </p>
                <p>Media is not played or previewed here — approval is on the metadata above.</p>
                <button
                  type="button"
                  className="btn small-btn"
                  disabled={busyId === m.id}
                  onClick={() => void approvePending(m)}
                >
                  {busyId === m.id ? 'Saving…' : 'Approve'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Appeals (v48, FINAL REMAINING WORK 27 Nov 2026) — users
          challenge a remove/restrict decision. Uphold keeps the
          decision; overturn restores the post only through the
          server's guards (never quarantined media, never an open
          child-safety report). Metadata only: no media is shown. */}
      <div data-testid="moderation-appeals-admin-section">
        <h4>Appeals ({appeals.length}{openAppeals.length > 0 ? `, ${openAppeals.length} waiting` : ''})</h4>
        {appeals.length === 0 ? (
          <p role="status">No appeals — nobody has challenged a moderation decision.</p>
        ) : (
          <ul>
            {appeals.map((a) => (
              <li key={a.id} data-testid="moderation-appeal">
                <p>
                  <strong>Appeal of a {a.decisionAction ?? 'moderation'} decision</strong>
                  {a.reportReason ? ` — report reason: ${a.reportReason}` : ''}
                  {' · '}Status: {a.status}
                  {a.createdAt ? ` · ${new Date(a.createdAt).toLocaleString()}` : ''}
                </p>
                {a.postId ? <p>Post: {a.postId}</p> : null}
                {a.appellantEmail ? <p>Appellant: {a.appellantEmail}</p> : null}
                {a.reason ? <p>Appellant&apos;s reason: {a.reason}</p> : null}
                {a.postExcerpt ? <p>Post text: {a.postExcerpt}</p> : null}
                {a.status !== 'pending' ? (
                  <p>
                    Decided: {a.status}
                    {a.resolvedBy ? ` by ${a.resolvedBy}` : ''}
                    {a.resolvedAt ? ` · ${new Date(a.resolvedAt).toLocaleString()}` : ''}
                    {a.resolutionReason ? ` — ${a.resolutionReason}` : ''}
                  </p>
                ) : null}
                {a.status === 'pending' ? (
                  <>
                    <label>
                      Resolution note (optional)
                      <input
                        type="text"
                        value={appealNote}
                        onChange={(e) => setAppealNote(e.target.value)}
                        placeholder="Internal note for the audit log"
                        aria-label={`Resolution note for appeal ${a.id}`}
                        maxLength={500}
                      />
                    </label>
                    <div>
                      <button
                        type="button"
                        className="btn small-btn"
                        disabled={busyId === a.id}
                        onClick={() => void decideAppeal(a, 'uphold')}
                        aria-label={`Uphold the decision for appeal ${a.id}`}
                      >
                        {busyId === a.id ? 'Saving…' : 'Uphold decision'}
                      </button>
                      <button
                        type="button"
                        className="btn small-btn"
                        disabled={busyId === a.id}
                        onClick={() => void decideAppeal(a, 'overturn')}
                        aria-label={`Overturn the decision for appeal ${a.id}`}
                      >
                        {busyId === a.id ? 'Saving…' : 'Overturn + restore post'}
                      </button>
                    </div>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      {openReports.length > 0 ? (
        <>
          <h4>Open reports ({openReports.length})</h4>
          <ul>
            {openReports.map((r) => (
              <li key={r.id} data-testid="moderation-report">
                <p>
                  <strong>{r.reason}</strong>
                  {isChildSafety(r) ? ' — CHILD SAFETY (expedited, quarantined)' : ''}
                  {' · '}Status: {r.status}
                  {r.createdAt ? ` · ${new Date(r.createdAt).toLocaleString()}` : ''}
                </p>
                {r.postId ? <p>Post: {r.postId}{r.postAuthor ? ` by @${r.postAuthor}` : ''}</p> : null}
                {r.commentId ? <p>Comment: {r.commentId}</p> : null}
                {r.reporter ? <p>Reported by: {r.reporter}</p> : null}
                {r.details ? <p>Details: {r.details}</p> : null}
                {r.postText ? <p>Post text: {r.postText}</p> : null}
                {isChildSafety(r) ? (
                  <p>Content quarantined — media is hidden from this view and is not played, previewed or downloaded here.</p>
                ) : (
                  <p>Media is not shown in the moderation queue.</p>
                )}
                <label>
                  Decision note (optional)
                  <input
                    type="text"
                    value={actionNote}
                    onChange={(e) => setActionNote(e.target.value)}
                    placeholder="Internal note for the audit log"
                    aria-label={`Decision note for report ${r.id}`}
                    maxLength={500}
                  />
                </label>
                <div>
                  {(Object.keys(DECISION_LABELS) as Decision[]).map((action) => (
                    <button
                      key={action}
                      type="button"
                      className="btn small-btn"
                      disabled={busyId === r.id}
                      onClick={() => void decide(r, action)}
                      aria-label={`${DECISION_LABELS[action]} for report ${r.id}`}
                    >
                      {busyId === r.id ? 'Saving…' : DECISION_LABELS[action]}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {decidedReports.length > 0 ? (
        <>
          <h4>Decision history ({decidedReports.length})</h4>
          <ul>
            {decidedReports.map((r) => (
              <li key={r.id} data-testid="moderation-decision">
                <p>
                  <strong>{r.reason}</strong>{' · '}Decision: {r.decision ?? r.status}
                  {r.decidedBy ? ` by ${r.decidedBy}` : ''}
                  {r.decidedAt ? ` · ${new Date(r.decidedAt).toLocaleString()}` : ''}
                </p>
                {r.decisionNote ? <p>Note: {r.decisionNote}</p> : null}
                {r.postId ? <p>Post: {r.postId}</p> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

export default ModerationAdminSection;

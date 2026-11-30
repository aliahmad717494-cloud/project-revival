// @ts-nocheck
/**
 * FINAL RELEASE (28 Nov 2026 — Worker 5) — User-facing moderation
 * appeals section.
 *
 * The appeal entry point for the post author. Until this existed,
 * the appeal API (v48) had no user-facing surface: a removed post
 * is invisible everywhere, the inbox moderation notification
 * carries no decision id, and only the admin queue showed appeals.
 * This section lists the signed-in user's OWN moderation decisions
 * (GET /community/moderation/decisions/mine — author filter is in
 * the SQL, never the UI) with an appeal form on every decision that
 * can still be appealed, plus the user's own appeals with status
 * and history (GET /community/moderation/appeals/mine).
 *
 * SAFETY (binding, same as the admin queue): metadata only — a
 * 200-char post excerpt, decision action, report reason. No media
 * is ever rendered here, and submitting an appeal changes nothing
 * about the post: it stays removed/restricted until an admin
 * upholds or overturns it. The admin who resolved an appeal is
 * shown only as "an admin" — the resolving admin's email is never
 * rendered to the appellant.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  createCommunityApi,
  type ModerationAppeal,
  type MyModerationDecision,
} from '../modules/community/community-api';
import { getApiBaseUrl } from '../modules/config';
import { getUserCsrfToken } from '../modules/ai/settings-api';

interface Props {
  fetchFn?: typeof fetch;
  baseUrl?: string;
  csrfToken?: string;
}

const ACTION_LABELS: Record<string, string> = {
  approve: 'Approved — your post stayed public',
  remove: 'Removed — your post was taken down',
  restrict: 'Restricted — your post is hidden while it is reviewed',
  restore: 'Restored — your post is public again',
  dismiss: 'Dismissed — no action was taken on your post',
};

function actionLabel(action: string | null): string {
  if (!action) return 'Moderation decision';
  return ACTION_LABELS[action] ?? `Moderation decision: ${action}`;
}

function appealStatusLabel(status: string): string {
  if (status === 'upheld') return 'Reviewed — the decision stands';
  if (status === 'overturned') return 'Accepted — the decision was overturned';
  return 'Waiting for review';
}

function formatDate(ts: number | null): string {
  if (!ts) return 'unknown date';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return 'unknown date';
  }
}

export function ModerationAppealsSection({ fetchFn, baseUrl = getApiBaseUrl(), csrfToken }: Props) {
  const [decisions, setDecisions] = useState<MyModerationDecision[]>([]);
  const [appeals, setAppeals] = useState<ModerationAppeal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  function api() {
    return createCommunityApi({
      baseUrl,
      fetchFn,
      csrfToken: csrfToken ?? getUserCsrfToken() ?? undefined,
      csrfRefresh: 'user',
    });
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const d = await api().listMyDecisions();
      if (!d.ok) {
        setError(d.error ?? 'Your moderation decisions could not be loaded — try again.');
        return;
      }
      setDecisions(d.decisions);
      // My appeals load with the decisions — a failed list leaves the
      // previous list in place and never blocks the decisions.
      try {
        const a = await api().listMyAppeals();
        if (a.ok) setAppeals(a.appeals);
      } catch { /* appeals list is best-effort here */ }
    } catch {
      setError('Your moderation decisions could not be loaded — try again.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseUrl, fetchFn, csrfToken]);

  useEffect(() => { void load(); }, [load]);

  async function submitAppealFor(decision: MyModerationDecision) {
    const reason = (reasons[decision.id] ?? '').trim();
    if (!reason) {
      setActionError('Write a short reason for your appeal first.');
      return;
    }
    setBusyId(decision.id);
    setActionError(null);
    setNotice('');
    try {
      const res = await api().submitAppeal(decision.id, reason);
      if (!res.ok) {
        setActionError(res.error ?? 'Your appeal could not be sent — try again.');
        return;
      }
      setReasons((prev) => ({ ...prev, [decision.id]: '' }));
      setNotice('Appeal submitted. Your post stays removed or hidden while an admin reviews it — submitting an appeal does not publish anything.');
      await load();
    } catch {
      setActionError('Your appeal could not be sent — try again.');
    } finally {
      setBusyId(null);
    }
  }

  // Audit history for one decision: the appeal (if any) carries the
  // submit + resolve events — submitted date, decision, resolution
  // reason and resolved date. The decision row itself is the first
  // history entry (what was decided, when, and why).
  function appealFor(decision: MyModerationDecision): ModerationAppeal | null {
    if (decision.appealId) {
      const found = appeals.find((a) => a.id === decision.appealId);
      if (found) return found;
    }
    return appeals.find((a) => a.decisionId === decision.id) ?? null;
  }

  return (
    <section aria-label="Moderation appeals" data-testid="moderation-appeals-section" className="panel">
      <h2>Moderation appeals</h2>
      <p>
        If a moderator removed or restricted one of your posts, you can appeal that decision here.
        An admin reviews your appeal — upholding it keeps the decision, overturning it makes your
        post public again (unless quarantined media is attached to it). Submitting an appeal never
        publishes your post by itself.
      </p>
      {loading ? <p role="status">Loading your moderation decisions…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {actionError ? <p role="alert">{actionError}</p> : null}
      {!loading && !error && decisions.length === 0 ? (
        <p>No moderation decisions on your posts. If a post of yours is removed or restricted, the decision and your appeal option will appear here.</p>
      ) : null}
      {!loading && !error && decisions.length > 0 ? (
        <ul>
          {decisions.map((decision) => {
            const appeal = appealFor(decision);
            const status = appeal?.status ?? decision.appealStatus;
            return (
              <li key={decision.id} data-testid={`my-moderation-decision-${decision.id}`}>
                <p><strong>{actionLabel(decision.action)}</strong></p>
                {decision.postExcerpt ? <p>Post: “{decision.postExcerpt}”</p> : null}
                <p>
                  Decided {formatDate(decision.createdAt)}
                  {decision.reportReason ? ` · Reported as: ${decision.reportReason}` : ''}
                  {decision.reason ? ` · Moderator note: ${decision.reason}` : ''}
                </p>
                {decision.appealable ? (
                  <div>
                    <label>
                      Why should this decision be reviewed?
                      <textarea
                        value={reasons[decision.id] ?? ''}
                        onChange={(e) => setReasons((prev) => ({ ...prev, [decision.id]: e.target.value }))}
                        placeholder="Explain briefly why you think this decision was wrong."
                        rows={3}
                        data-testid={`appeal-reason-${decision.id}`}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn"
                      disabled={busyId === decision.id}
                      onClick={() => void submitAppealFor(decision)}
                      data-testid={`appeal-submit-${decision.id}`}
                    >
                      {busyId === decision.id ? 'Sending appeal…' : 'Appeal this decision'}
                    </button>
                  </div>
                ) : null}
                {status ? (
                  <div data-testid={`appeal-status-${decision.id}`}>
                    <p><strong>Appeal: {appealStatusLabel(status)}</strong></p>
                    {appeal ? (
                      <ul aria-label="Appeal history">
                        <li>Submitted {formatDate(appeal.createdAt)} — “{appeal.reason ?? ''}”</li>
                        {appeal.resolvedAt ? (
                          <li>
                            Decided {formatDate(appeal.resolvedAt)} by an admin
                            {appeal.resolutionReason ? ` — ${appeal.resolutionReason}` : ''}
                          </li>
                        ) : (
                          <li>Still waiting for an admin to review it.</li>
                        )}
                      </ul>
                    ) : (
                      <p>Submitted {formatDate(decision.appealCreatedAt)}.</p>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      <button type="button" className="btn small-btn" onClick={() => void load()} disabled={loading}>
        Refresh
      </button>
    </section>
  );
}

export default ModerationAppealsSection;

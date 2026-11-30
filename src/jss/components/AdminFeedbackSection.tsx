// @ts-nocheck
/**
 * Admin Feedback Management — Control Center (Stream B, UI, 24 Nov 2026).
 *
 * View/search feedback, filter by feature/date/rating/status, change
 * status (new/reviewing/planned/resolved/rejected), add internal
 * notes, identify repeated requests, and list common themes — through
 * the single adapter (GET /admin/feedback, PATCH /admin/feedback/:id,
 * POST /admin/feedback/:id/notes).
 *
 * D4 (26 Nov 2026, contract with D1): attachments per item —
 * GET /api/v1/feedback/:id/attachments (metadata) with download
 * links to GET /api/v1/feedback/attachments/:id/download. Until the
 * endpoints land the list answers 404/501 and the UI says so honestly.
 *
 * Measurement honesty: only transparent, measurable indicators are
 * used (repeat usage, voluntary ratings, feedback, retention, session
 * frequency, completion rates). Emotions and psychological traits are
 * NOT measured or inferred. Any theme shown below is counted from
 * voluntarily submitted feedback only and is labelled an estimate.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createControlCenterApi, type FeedbackAttachment, type FeedbackItem } from '../modules/admin/control-center-api';
import { EmptyState, PrimaryButton, SecondaryButton, SectionHeader, Select, Skeleton, TextField } from './_shared/premium-ui';
import type { SectionProps } from './_shared/SectionKit';

const STATUSES = ['new', 'reviewing', 'planned', 'resolved', 'rejected'];

export function AdminFeedbackSection({ csrfToken, fetchFn, baseUrl, skipInitialLoad = false }: SectionProps) {
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'down' | 'unavailable'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [featureFilter, setFeatureFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [ratingFilter, setRatingFilter] = useState('all');
  const [noteFor, setNoteFor] = useState<string | number | null>(null);
  const [noteText, setNoteText] = useState('');
  const [shareNote, setShareNote] = useState(false);
  const [busyId, setBusyId] = useState<string | number | null>(null);
  // Stage C6 — notes per item (loaded on demand) + which item's
  // notes are shown. Internal notes stay internal unless the admin
  // marks one visible to the client (the resolution note).
  const [notesById, setNotesById] = useState<Record<string, { text: string; createdAt?: string | number | null; visibleToClient?: boolean }[]>>({});
  const [notesFor, setNotesFor] = useState<string | number | null>(null);
  // D4 — attachments per item (loaded on demand; admin-only view).
  // Download links point at GET /api/v1/feedback/attachments/:id/download.
  const [attachmentsById, setAttachmentsById] = useState<Record<string, FeedbackAttachment[]>>({});
  const [attachmentsFor, setAttachmentsFor] = useState<string | number | null>(null);

  const api = () => createControlCenterApi({ baseUrl, csrfToken, fetchFn });

  const load = useCallback(async () => {
    setStatus('loading'); setError(null);
    const r = await api().listFeedback();
    if (!r.ok) { setStatus(r.unavailable ? 'unavailable' : 'down'); setError(r.error ?? 'Feedback could not be loaded.'); return; }
    setItems(r.data ?? []); setStatus('ready');
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => { if (!skipInitialLoad) void load(); }, [load, skipInitialLoad]);
  if (skipInitialLoad) return null;

  const features = useMemo(() => ['all', ...Array.from(new Set(items.map((i) => i.feature ?? 'General')))], [items]);
  const shown = items.filter((i) => {
    if (featureFilter !== 'all' && (i.feature ?? 'General') !== featureFilter) return false;
    if (statusFilter !== 'all' && (i.status ?? 'new') !== statusFilter) return false;
    if (ratingFilter !== 'all' && String(i.rating ?? '') !== ratingFilter) return false;
    if (search.trim() && !`${i.message} ${i.userEmail ?? ''} ${i.feature ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });
  const themes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const i of items) {
      const key = `${i.type ?? 'feedback'}: ${i.feature ?? 'General'}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [items]);
  const repeated = useMemo(() => {
    const counts = new Map<string, number>();
    for (const i of items) counts.set(i.message.trim().toLowerCase().slice(0, 80), (counts.get(i.message.trim().toLowerCase().slice(0, 80)) ?? 0) + 1);
    return [...counts.entries()].filter(([, n]) => n > 1);
  }, [items]);

  async function changeStatus(item: FeedbackItem, next: string) {
    setBusyId(item.id);
    const r = await api().updateFeedbackStatus(item.id, next);
    setBusyId(null);
    if (!r.ok) { setNotice(r.unavailable ? 'Status changes are not available yet on the server (only “resolved” has a fallback route).' : (r.error ?? 'Status change failed.')); return; }
    setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, status: next } : x)));
    setNotice(`Feedback marked ${next}.`);
  }

  async function addNote(item: FeedbackItem) {
    if (!noteText.trim()) return;
    setBusyId(item.id);
    const r = await api().addFeedbackNote(item.id, noteText.trim(), shareNote);
    setBusyId(null);
    if (!r.ok) { setNotice(r.unavailable ? 'Internal notes are not available yet on the server.' : (r.error ?? 'Note failed.')); return; }
    setNoteText(''); setShareNote(false); setNoteFor(null);
    setNotice(shareNote ? 'Note added and shared with the client as the resolution update.' : 'Internal note added.');
    void loadNotes(item);
  }

  async function loadNotes(item: FeedbackItem) {
    const r = await api().getFeedback(item.id);
    if (r.ok && r.data?.notes) {
      setNotesById((prev) => ({ ...prev, [String(item.id)]: r.data?.notes ?? [] }));
      setNotesFor(item.id);
    } else {
      setNotice(r.unavailable ? 'Notes are not available yet on the server.' : (r.error ?? 'Notes could not be loaded.'));
    }
  }

  async function loadAttachments(item: FeedbackItem) {
    const r = await api().listFeedbackAttachments(item.id);
    if (r.ok) {
      setAttachmentsById((prev) => ({ ...prev, [String(item.id)]: r.data ?? [] }));
      setAttachmentsFor(item.id);
    } else {
      setNotice(r.unavailable ? 'Attachments are not available yet on the server.' : (r.error ?? 'Attachments could not be loaded.'));
    }
  }

  return (
    <section className="admin-section" id="admin-control-feedback" aria-label="Feedback management" data-testid="admin-control-feedback">
      <SectionHeader title="Feedback Management" subtitle="Voluntary client feedback — counted, never emotion-inferred." />
      {notice ? <p role="status">{notice}</p> : null}
      <p className="privacy-note" role="note">
        Themes below are an estimate counted from voluntarily submitted feedback only.
        This product does not measure emotions or infer psychological traits.
      </p>
      <div className="premium-form-row">
        <TextField label="Search feedback" id="cc-feedback-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search message, email or feature" />
        <Select label="Feature" id="cc-feedback-feature" value={featureFilter} onChange={(e) => setFeatureFilter(e.target.value)} options={features.map((f) => ({ value: f, label: f === 'all' ? 'All features' : f }))} />
        <Select label="Status" id="cc-feedback-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} options={[{ value: 'all', label: 'All statuses' }, ...STATUSES.map((s) => ({ value: s, label: s }))]} />
        <Select label="Rating" id="cc-feedback-rating" value={ratingFilter} onChange={(e) => setRatingFilter(e.target.value)} options={[{ value: 'all', label: 'All ratings' }, { value: '1', label: '1 star' }, { value: '2', label: '2 stars' }, { value: '3', label: '3 stars' }, { value: '4', label: '4 stars' }, { value: '5', label: '5 stars' }]} />
      </div>
      {status === 'loading' ? (
        <div role="status" aria-label="Loading feedback"><Skeleton height={20} /><Skeleton height={20} /></div>
      ) : status !== 'ready' ? (
        <EmptyState
          title={status === 'unavailable' ? 'Feedback management not available yet' : 'Feedback could not be loaded'}
          body={status === 'unavailable' ? 'The feedback endpoint (GET /api/v1/admin/feedback) is not built on the server yet. This Control Center section is the single feedback admin view.' : (error ?? 'The chat backend did not answer.')}
          action={<button type="button" className="premium-btn premium-btn-secondary" onClick={() => void load()}>Retry</button>}
        />
      ) : (
        <>
          <p role="status">{shown.length} of {items.length} feedback items</p>
          {themes.length > 0 ? (
            <div className="premium-card">
              <h3>Common themes (estimate — voluntary feedback only)</h3>
              <ul>{themes.map(([t, n]) => <li key={t}>{t}: <strong>{n}</strong></li>)}</ul>
              {repeated.length > 0 ? <p className="privacy-note">Repeated requests: {repeated.map(([m, n]) => `“${m}” × ${n}`).join('; ')}</p> : <p className="privacy-note">No repeated request text found.</p>}
            </div>
          ) : null}
          {shown.length === 0 ? (
            <EmptyState title="No feedback matches" body="Try a different search or clear the filters." />
          ) : (
            <ul className="cc-list">
              {shown.map((item) => (
                <li key={String(item.id)}>
                  <div className="cc-row">
                    <div>
                      <strong>{item.feature ?? 'General'}</strong> · {item.type ?? 'feedback'} · Status: {item.status ?? 'new'}
                      {item.rating != null ? ` · Rating: ${item.rating}/5` : ''}{item.repeatCount != null && item.repeatCount > 1 ? ` · Requested ${item.repeatCount} times` : ''}
                      <p>{item.message}</p>
                      <p className="privacy-note">{item.userEmail ?? 'Anonymous'}{item.createdAt ? ` · ${typeof item.createdAt === 'number' ? new Date(item.createdAt).toLocaleString() : item.createdAt}` : ''}</p>
                    </div>
                    <div className="cc-actions">
                      <Select label="Change status" id={`cc-feedback-status-${String(item.id)}`} value={item.status ?? 'new'} onChange={(e) => void changeStatus(item, e.target.value)} options={STATUSES.map((s) => ({ value: s, label: s }))} />
                      <SecondaryButton disabled={busyId === item.id} onClick={() => setNoteFor(noteFor === item.id ? null : item.id)}>Internal note</SecondaryButton>
                      <SecondaryButton onClick={() => void loadNotes(item)}>View notes</SecondaryButton>
                      <SecondaryButton onClick={() => void loadAttachments(item)}>Attachments</SecondaryButton>
                    </div>
                  </div>
                  {attachmentsFor === item.id && attachmentsById[String(item.id)] ? (
                    <div>
                      <h4>Attachments</h4>
                      {attachmentsById[String(item.id)]!.length === 0 ? (
                        <p className="privacy-note">No attachments on this feedback.</p>
                      ) : (
                        <ul>
                          {attachmentsById[String(item.id)]!.map((a) => (
                            <li key={String(a.id)}>
                              <a href={api().feedbackAttachmentDownloadUrl(a.id)}>{a.filename}</a>
                              {a.sizeBytes != null ? ` (${(a.sizeBytes / 1024).toFixed(0)} KB)` : ''}
                              {a.mimeType ? ` · ${a.mimeType}` : ''}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : null}
                  {noteFor === item.id ? (
                    <div className="premium-form-row">
                      <TextField label="Internal note" id={`cc-feedback-note-${String(item.id)}`} value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Note for admins only" />
                      <label>
                        <input type="checkbox" checked={shareNote} onChange={(e) => setShareNote(e.target.checked)} aria-label="Share this note with the client" />
                        {' '}Share this note with the client (resolution update)
                      </label>
                      <PrimaryButton disabled={busyId === item.id || !noteText.trim()} onClick={() => void addNote(item)}>Save note</PrimaryButton>
                    </div>
                  ) : null}
                  {notesFor === item.id && notesById[String(item.id)] ? (
                    <div>
                      <h4>Notes</h4>
                      {notesById[String(item.id)]!.length === 0 ? (
                        <p className="privacy-note">No notes yet.</p>
                      ) : (
                        <ul>
                          {notesById[String(item.id)]!.map((n, i) => (
                            <li key={i}>{n.text} {n.visibleToClient ? <em>(shared with the client)</em> : <em>(internal only)</em>}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

export default AdminFeedbackSection;

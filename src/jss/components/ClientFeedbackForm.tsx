// @ts-nocheck
/**
 * Client feedback form (Finalization round, Worker C, 18 Nov 2026;
 * extended Control Center round, Stream B, 24 Nov 2026).
 *
 * Mounted in the Client Panel (SettingsPanel, section 15) so feedback
 * reaches the Admin inbox from every Client Panel. Submits through
 * the single Control Center adapter: POST /api/v1/feedback
 * { message, type, feature, rating, contactEmail? }, falling back to
 * the existing POST /me/feedback { message, contactEmail? } until
 * the contract route lands. The client must be signed in (user
 * session cookie); the server answers 401 when not. No data is
 * invented: a failed send shows the honest backend error, never a
 * fake "sent" state. Ratings are voluntary 1–5 stars for a feature.
 *
 * D4 (26 Nov 2026, contract with D1): an optional attachment
 * (image or PDF, ≤5 MB) may ride with the feedback — uploaded after
 * the message is accepted via POST /api/v1/feedback/:id/attachments
 * (multipart field `file`). The submitter sees their own
 * attachments under each of their feedback items (same metadata
 * endpoint, download links for their own files only — the server
 * enforces ownership). Until the endpoints land the upload/list
 * calls answer 404/501 and the UI says so honestly.
 */
import { useEffect, useRef, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { getUserCsrfToken } from '../modules/ai/settings-api';
import { createControlCenterApi, type FeedbackAttachment, type FeedbackItem } from '../modules/admin/control-center-api';
import { BACKEND_UNAVAILABLE, type SectionProps } from './_shared/SectionKit';

/** D4 (26 Nov 2026, contract with D1) — attachment limits, enforced here and re-checked server-side. */
export const FEEDBACK_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const FEEDBACK_ATTACHMENT_ACCEPT = 'image/*,.pdf';

export function attachmentError(file: File): string | null {
  if (file.size > FEEDBACK_ATTACHMENT_MAX_BYTES) return `“${file.name}” is larger than 5 MB — attach a smaller file.`;
  const type = (file.type || '').toLowerCase();
  const name = file.name.toLowerCase();
  const isImage = type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg)$/.test(name);
  const isPdf = type === 'application/pdf' || name.endsWith('.pdf');
  if (!isImage && !isPdf) return `“${file.name}” is not an image or a PDF — only images and PDF files can be attached.`;
  return null;
}

export interface ClientFeedbackFormProps extends SectionProps {}

export function ClientFeedbackForm({ baseUrl = getApiBaseUrl(), fetchFn, skipInitialLoad = false }: ClientFeedbackFormProps) {
  const [message, setMessage] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [feedbackType, setFeedbackType] = useState('feedback');
  const [feature, setFeature] = useState('');
  const [rating, setRating] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  // D4 — optional attachment (≤5 MB, images + PDF only) for this
  // feedback. Uploaded AFTER the feedback text is accepted, so a
  // failed upload never loses the message — and never claims success.
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  // D-2b (26 Nov 2026) — ref to the DOM file input. React state alone
  // cannot reset an uncontrolled <input type="file">: clearing only
  // `file` leaves the input's value in place, so re-selecting the SAME
  // file fires no `change` event and the second upload is silently
  // skipped. The input value must be cleared together with the state.
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [attachNotice, setAttachNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  // D4 — the submitter's own attachments, loaded on demand per item.
  const [attachmentsById, setAttachmentsById] = useState<Record<string, FeedbackAttachment[]>>({});
  const [attachmentsError, setAttachmentsError] = useState<string | null>(null);
  // Stage C6 — the submitter's own feedback with its client-visible
  // status + resolution note (GET /api/v1/feedback). Only the
  // submitter's own items are ever returned by the server.
  const [myFeedback, setMyFeedback] = useState<FeedbackItem[]>([]);
  const [myFeedbackLoaded, setMyFeedbackLoaded] = useState(false);

  // Defect-fix round (26 Nov 2026, D-2) — the feedback form is a CLIENT
  // surface, so its API client carries the CLIENT session's CSRF token
  // (login response / GET /me flow, settings-api.ts getUserCsrfToken)
  // and refreshes it from GET /me — never from the admin-only
  // /admin/session, which 403s for client sessions and made every UI
  // attachment upload fail 403 csrf_failed. The token is passed at
  // creation so the first attempt usually succeeds; a missing/stale
  // token is still recovered by the refresh-once-and-retry in the
  // adapter (first attempt 403s, GET /me refreshes, retry succeeds).
  function feedbackApi() {
    return createControlCenterApi({ baseUrl, fetchFn, csrfToken: getUserCsrfToken() ?? undefined, csrfRefresh: 'user' });
  }

  useEffect(() => {
    if (skipInitialLoad) return;
    let cancelled = false;
    void (async () => {
      try {
        const api = feedbackApi();
        const res = await api.listMyFeedback();
        if (!cancelled && res.ok) setMyFeedback(res.data ?? []);
      } catch { /* own-feedback list is best-effort; the form still works */ }
      finally { if (!cancelled) setMyFeedbackLoaded(true); }
    })();
    return () => { cancelled = true; };
  }, [baseUrl, fetchFn, skipInitialLoad]);

  async function submit() {
    setError(null);
    setSent(false);
    setAttachNotice(null);
    // Phase 3B (26 Nov 2026, O-1): a selection-time attachment error
    // (e.g. oversize file) must BLOCK the send and stay visible. The
    // old flow fell through here with `file === null` (an oversize
    // pick never sets `file`), sent the feedback without the
    // attachment, and then cleared the error on the success path —
    // a silent upload with the warning gone.
    if (fileError) return;
    if (!message.trim()) { setError('Please write your feedback first.'); return; }
    if (file) {
      const bad = attachmentError(file);
      if (bad) { setFileError(bad); return; }
    }
    setSending(true);
    try {
      const api = feedbackApi();
      const res = await api.submitFeedback({
        message: message.trim(),
        type: feedbackType,
        featureKey: feature.trim() || undefined,
        rating: rating ? Number(rating) : null,
        contactEmail: contactEmail.trim() || undefined,
      });
      if (!res.ok) {
        setError(res.error ?? `Feedback send nahi ho saka (server answered ${res.status}).`);
        return;
      }
      // The feedback text is sent. The attachment follows as its own
      // upload (POST /api/v1/feedback/:id/attachments, multipart
      // field `file`) — its failure is reported honestly and never
      // rewrites the sent state above.
      const created = (res.data as { feedback?: { id?: string | number } } | null)?.feedback;
      const feedbackId = created?.id;
      const attachedFile = file;
      setMessage('');
      setContactEmail('');
      setFeature('');
      setRating('');
      setFileError(null);
      setSent(true);
      // D-2b — the file selection is cleared ONLY once the upload
      // outcome is known. Clearing it here (as before) would discard
      // the user's file on an upload failure and would leave the DOM
      // input value uncleared on success, so re-selecting the same
      // file would fire no `change` event and the next upload would
      // be silently skipped.
      const clearFileSelection = () => {
        setFile(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
      };
      if (attachedFile && feedbackId !== undefined) {
        setUploading(true);
        try {
          const up = await api.uploadFeedbackAttachment(feedbackId, attachedFile);
          if (up.ok) {
            setAttachNotice(`Attachment “${attachedFile.name}” attached to your feedback.`);
            clearFileSelection();
          } else if (up.unavailable) {
            setAttachNotice('Your feedback was sent, but the attachment could not be saved yet — the server attachment endpoint is not available yet. Nothing was lost: your message is in the Admin inbox.');
            // D-2b: keep the file selected so the user can retry once the endpoint lands.
          } else {
            setAttachNotice(`Your feedback was sent, but the attachment could not be saved: ${up.error ?? 'server error'}.`);
            // D-2b: keep the file selected so the user can retry.
          }
        } catch {
          setAttachNotice('Your feedback was sent, but the attachment upload failed (backend unavailable).');
          // D-2b: keep the file selected so the user can retry.
        } finally {
          setUploading(false);
        }
      } else if (attachedFile && feedbackId === undefined) {
        setAttachNotice('Your feedback was sent, but the attachment could not be saved — the server did not return a feedback id to attach it to.');
        // D-2b: keep the file selected so the user can retry.
      } else {
        clearFileSelection();
      }
      try {
        const api = createControlCenterApi({ baseUrl, fetchFn });
        const res = await api.listMyFeedback();
        if (res.ok) setMyFeedback(res.data ?? []);
      } catch { /* best-effort refresh */ }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSending(false);
    }
  }

  async function loadMyAttachments(item: FeedbackItem) {
    setAttachmentsError(null);
    try {
      const api = createControlCenterApi({ baseUrl, fetchFn });
      const r = await api.listFeedbackAttachments(item.id);
      if (!r.ok) {
        setAttachmentsError(r.unavailable ? 'Attachments are not available yet on the server.' : (r.error ?? 'Attachments could not be loaded.'));
        return;
      }
      setAttachmentsById((prev) => ({ ...prev, [String(item.id)]: r.data ?? [] }));
    } catch {
      setAttachmentsError(BACKEND_UNAVAILABLE);
    }
  }

  if (skipInitialLoad) return null;

  return (
    <section aria-label="Send feedback to Admin" data-testid="client-feedback-form" className="final-fade-in">
      <h2>Feedback — Admin ko bhejein</h2>
      <p>Your message goes straight to the Admin inbox.</p>
      {error ? <p role="alert">{error}</p> : null}
      {sent ? <p role="status">Shukriya — your feedback was sent to the Admin.</p> : null}
      <label>
        Type
        <select value={feedbackType} onChange={(e) => setFeedbackType(e.target.value)} aria-label="Feedback type">
          <option value="feedback">Feedback</option>
          <option value="rating">Rate a feature</option>
          <option value="problem">Report a problem</option>
          <option value="feature_request">Request a new feature</option>
          <option value="improvement">Suggest an improvement</option>
        </select>
      </label>
      <label>
        Feature key (optional)
        <input
          type="text"
          value={feature}
          onChange={(e) => setFeature(e.target.value)}
          placeholder="Which feature is this about? e.g. chat"
          aria-label="Feature key (optional)"
        />
      </label>
      <label>
        Rate this feature (optional)
        <select value={rating} onChange={(e) => setRating(e.target.value)} aria-label="Rate this feature">
          <option value="">No rating</option>
          <option value="1">1 star</option>
          <option value="2">2 stars</option>
          <option value="3">3 stars</option>
          <option value="4">4 stars</option>
          <option value="5">5 stars</option>
        </select>
      </label>
      <label>
        Your feedback
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="What should we improve, or what feature do you need?"
          maxLength={2000}
          rows={4}
          aria-label="Your feedback"
        />
      </label>
      <label>
        Contact email (optional — so Admin can reply)
        <input
          type="email"
          value={contactEmail}
          onChange={(e) => setContactEmail(e.target.value)}
          placeholder="you@example.com"
          aria-label="Contact email (optional)"
        />
      </label>
      <label>
        Attachment (optional — image or PDF, max 5 MB)
        <input
          type="file"
          ref={fileInputRef}
          accept={FEEDBACK_ATTACHMENT_ACCEPT}
          onChange={(e) => {
            const picked = e.target.files?.[0] ?? null;
            setAttachNotice(null);
            if (!picked) { setFile(null); setFileError(null); return; }
            const bad = attachmentError(picked);
            setFileError(bad);
            setFile(bad ? null : picked);
          }}
          aria-label="Attachment (optional — image or PDF, max 5 MB)"
        />
        {file ? <small>{file.name} ({(file.size / 1024).toFixed(0)} KB) — will be attached after your message is sent.</small> : null}
      </label>
      {fileError ? <p role="alert">{fileError}</p> : null}
      {attachNotice ? <p role="status">{attachNotice}</p> : null}
      {uploading ? <p role="status">Uploading attachment…</p> : null}
      <button type="button" onClick={() => void submit()} disabled={sending || !message.trim()}>
        {sending ? 'Sending…' : 'Send feedback'}
      </button>
      <h3>Your feedback — status</h3>
      {!myFeedbackLoaded ? <p role="status">Loading your feedback…</p> : myFeedback.length === 0 ? (
        <p>You have not sent any feedback yet.</p>
      ) : (
        <ul>
          {myFeedback.map((item) => (
            <li key={String(item.id)}>
              <strong>{item.type ?? 'feedback'}</strong> · Status: {item.status ?? 'new'}
              {item.rating != null ? ` · Rating: ${item.rating}/5` : ''}
              <p>{item.message}</p>
              {item.resolutionNote ? (
                <p>Admin update: {item.resolutionNote}</p>
              ) : (
                <p className="privacy-note">No admin update yet — the status above is the latest.</p>
              )}
              {attachmentsById[String(item.id)] ? (
                attachmentsById[String(item.id)]!.length === 0 ? (
                  <p className="privacy-note">No attachments on this feedback.</p>
                ) : (
                  <ul>
                    {attachmentsById[String(item.id)]!.map((a) => (
                      <li key={String(a.id)}>
                        <a href={createControlCenterApi({ baseUrl, fetchFn }).feedbackAttachmentDownloadUrl(a.id)}>
                          {a.filename}
                        </a>
                        {a.sizeBytes != null ? ` (${(a.sizeBytes / 1024).toFixed(0)} KB)` : ''}
                      </li>
                    ))}
                  </ul>
                )
              ) : (
                <button type="button" onClick={() => void loadMyAttachments(item)}>Show my attachments</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {attachmentsError ? <p role="alert">{attachmentsError}</p> : null}
    </section>
  );
}

export default ClientFeedbackForm;

// @ts-nocheck
/**
 * MASTER UPGRADE (26 Nov 2026) — Community composer.
 *
 * Text + multi-image + video posts with live previews BEFORE
 * publish and honest upload states.
 *
 * Honesty (binding): a post is only ever shown as published after
 * the server actually stored it and returned it; a file is only
 * ever shown as attached after POST /api/v1/community/media
 * returned a real mediaId for it. A failed upload keeps the file
 * selected with a Retry button — it is never silently dropped.
 * Media that comes back `pending` is labelled "waiting for
 * moderation" — a pending post is never presented as publicly
 * visible. The same holds for a TEXT-flagged post: the create-post
 * response carries `post.status: 'pending'` and
 * `moderation.textFlagged`, and the toast must say the post is
 * waiting for moderation, never "published" (TOAST FIX, 26 Nov 2026). The D-2b clearFileSelection() pattern (ClientFeedbackForm)
 * is reused: the file input's DOM value is cleared together with
 * the React state, and only once the outcome is known.
 *
 * Size caps (contract, re-checked server-side): images ≤ 10 MB,
 * video ≤ 100 MB.
 */
import { useRef, useState } from 'react';
import { createCommunityApi, type CommunityMedia, type CommunityPost } from '../modules/community/community-api';
import { getApiBaseUrl } from '../modules/config';
import { getUserCsrfToken } from '../modules/ai/settings-api';

export const COMMUNITY_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const COMMUNITY_VIDEO_MAX_BYTES = 100 * 1024 * 1024;
const MAX_FILES = 10;
const TEXT_MAX = 2000;

interface PickedFile {
  key: string;
  file: File;
  previewUrl: string;
  kind: 'image' | 'video';
  status: 'selected' | 'uploading' | 'uploaded' | 'failed';
  mediaId: string | null;
  mediaStatus: CommunityMedia['status'] | null;
  error: string | null;
}

export function fileError(file: File): string | null {
  const type = (file.type || '').toLowerCase();
  const name = file.name.toLowerCase();
  const isImage = type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/.test(name);
  const isVideo = type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/.test(name);
  if (!isImage && !isVideo) return `“${file.name}” is not an image or a video — only images and video can be posted.`;
  if (isImage && file.size > COMMUNITY_IMAGE_MAX_BYTES) return `“${file.name}” is larger than 10 MB — attach a smaller image.`;
  if (isVideo && file.size > COMMUNITY_VIDEO_MAX_BYTES) return `“${file.name}” is larger than 100 MB — attach a smaller video.`;
  return null;
}

interface Props {
  fetchFn?: typeof fetch;
  baseUrl?: string;
  csrfToken?: string;
  onPosted?: (post: CommunityPost) => void;
}

export function CommunityComposer({ fetchFn, baseUrl = getApiBaseUrl(), csrfToken, onPosted }: Props) {
  const [text, setText] = useState('');
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [fileErrorText, setFileErrorText] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // D-2b (reused from ClientFeedbackForm): React state alone cannot
  // reset an uncontrolled <input type="file"> — the DOM value must be
  // cleared together with the state, and only once the outcome is known.
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function clearFileSelection() {
    setFiles((prev) => {
      for (const f of prev) safeRevoke(f.previewUrl);
      return [];
    });
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  /** jsdom has no createObjectURL — previews degrade to no src
   *  there (the browser path is unaffected). */
  function safeObjectUrl(file: File): string {
    try {
      return URL.createObjectURL(file);
    } catch {
      return '';
    }
  }

  function safeRevoke(url: string) {
    if (!url) return;
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Preview cleanup is best-effort.
    }
  }

  function pickFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    // A new pick replaces the previous file error (O-1 rule: the
    // oversize error stays visible until the next file pick, never
    // cleared by a Send attempt).
    setFileErrorText(null);
    setNotice(null);
    const incoming = Array.from(list);
    if (files.length + incoming.length > MAX_FILES) {
      setFileErrorText(`You can attach up to ${MAX_FILES} files per post.`);
      return;
    }
    const next: PickedFile[] = [];
    for (const file of incoming) {
      const bad = fileError(file);
      if (bad) {
        setFileErrorText(bad);
        continue;
      }
      const kind = (file.type || '').toLowerCase().startsWith('video/') || /\.(mp4|webm|mov|m4v)$/.test(file.name.toLowerCase())
        ? 'video' : 'image';
      next.push({
        key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        previewUrl: safeObjectUrl(file),
        kind,
        status: 'selected',
        mediaId: null,
        mediaStatus: null,
        error: null,
      });
    }
    if (next.length > 0) setFiles((prev) => [...prev, ...next]);
  }

  function removeFile(key: string) {
    setFiles((prev) => {
      const target = prev.find((f) => f.key === key);
      if (target) safeRevoke(target.previewUrl);
      return prev.filter((f) => f.key !== key);
    });
  }

  async function uploadOne(picked: PickedFile): Promise<PickedFile> {
    setFiles((prev) => prev.map((f) => (f.key === picked.key ? { ...f, status: 'uploading', error: null } : f)));
    const api = createCommunityApi({ baseUrl, fetchFn, csrfToken: csrfToken ?? getUserCsrfToken() ?? undefined, csrfRefresh: 'user' });
    try {
      const res = await api.uploadMedia(picked.file);
      if (!res.ok || !res.media) {
        const msg = res.unavailable
          ? 'Media upload is not available yet — the server media endpoint is not live yet.'
          : (res.error ?? 'Upload failed.');
        setFiles((prev) => prev.map((f) => (f.key === picked.key ? { ...f, status: 'failed', error: msg } : f)));
        return { ...picked, status: 'failed', error: msg };
      }
      const done: PickedFile = { ...picked, status: 'uploaded', mediaId: res.media.id, mediaStatus: res.media.status, error: null };
      setFiles((prev) => prev.map((f) => (f.key === picked.key ? done : f)));
      return done;
    } catch {
      const msg = 'Upload failed — check your connection and retry.';
      setFiles((prev) => prev.map((f) => (f.key === picked.key ? { ...f, status: 'failed', error: msg } : f)));
      return { ...picked, status: 'failed', error: msg };
    }
  }

  async function publish() {
    const trimmed = text.trim();
    if (!trimmed && files.length === 0) {
      setError('Write something or attach a photo or video first.');
      return;
    }
    setError(null);
    setNotice(null);
    setPublishing(true);
    try {
      // Upload every not-yet-uploaded file first. A failed upload
      // keeps the file selected (D-2b) so the user can retry — the
      // post is never created with a file that was not stored.
      let current = files;
      for (const picked of files) {
        if (picked.status === 'uploaded' && picked.mediaId) continue;
        const done = await uploadOne(picked);
        current = current.map((f) => (f.key === picked.key ? done : f));
      }
      const failed = current.filter((f) => f.status === 'failed');
      if (failed.length > 0) {
        setError(`${failed.length} file${failed.length === 1 ? '' : 's'} could not be uploaded. Fix or remove ${failed.length === 1 ? 'it' : 'them'} and try again — nothing was posted.`);
        return;
      }
      const mediaIds = current.map((f) => f.mediaId).filter((id): id is string => id !== null);
      const api = createCommunityApi({ baseUrl, fetchFn, csrfToken: csrfToken ?? getUserCsrfToken() ?? undefined, csrfRefresh: 'user' });
      const res = await api.createPost({ text: trimmed, mediaIds: mediaIds.length > 0 ? mediaIds : undefined });
      if (!res.ok) {
        setError(res.unavailable
          ? 'Posting is not available yet — the server posts endpoint is not live yet. Nothing was posted.'
          : (res.error ?? 'Your post could not be published — try again.'));
        return;
      }
      // TOAST FIX (26 Nov 2026): a post is pending when ANY signal says
      // so — an attached medium still pending, the returned post row
      // being 'pending' / pendingModeration (a text-only post whose text
      // was auto-flagged has no media at all), or the server's
      // moderation outcome (textFlagged). The old code checked media
      // only, so a blocklist-flagged text post got the "published"
      // toast while it sat pending and invisible to everyone else.
      // Never claim "published" for a post that is not public.
      const anyPending = current.some((f) => f.mediaStatus === 'pending')
        || (res.post?.pendingModeration ?? false)
        || res.post?.status === 'pending'
        || res.moderation?.textFlagged === true;
      if (res.post) onPosted?.(res.post);
      setText('');
      clearFileSelection();
      setNotice(anyPending
        ? 'Your post was saved and is waiting for moderation — it is not publicly visible until the checks pass.'
        : 'Your post was published.');
    } catch {
      setError('Your post could not be published — try again.');
    } finally {
      setPublishing(false);
    }
  }

  const canPublish = (text.trim() !== '' || files.length > 0) && !publishing;

  return (
    <section aria-label="Write a post" data-testid="community-composer" className="panel" style={{ maxWidth: '100%' }}>
      <h3>Write a post</h3>
      <p>Share text, photos and video with the JSS community. Your post text is the caption for your photos and video.</p>
      <label>
        What&apos;s happening?
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Write your post…"
          maxLength={TEXT_MAX}
          rows={4}
          aria-label="Write your post"
          style={{ maxWidth: '100%' }}
        />
      </label>
      <p>{text.length}/{TEXT_MAX}</p>
      <label>
        Photos or video (up to {MAX_FILES} files — images up to 10 MB, video up to 100 MB)
        <input
          type="file"
          ref={fileInputRef}
          accept="image/*,video/*"
          multiple
          onChange={(e) => pickFiles(e.target.files)}
          aria-label="Photos or video (up to 10 files — images up to 10 MB, video up to 100 MB)"
        />
      </label>
      {fileErrorText ? <p role="alert">{fileErrorText}</p> : null}
      {files.length > 0 ? (
        <ul>
          {files.map((f) => (
            <li key={f.key} data-testid="composer-preview">
              {f.kind === 'video' ? (
                <video src={f.previewUrl} controls preload="metadata" style={{ maxWidth: '100%', width: 320, borderRadius: 8 }} />
              ) : (
                <img src={f.previewUrl} alt={`Preview of ${f.file.name}`} style={{ maxWidth: '100%', width: 320, height: 'auto', borderRadius: 8 }} />
              )}
              <p style={{ overflowWrap: 'break-word' }}>
                {f.file.name} ({(f.file.size / 1024 / 1024).toFixed(1)} MB) —{' '}
                {f.status === 'selected' ? 'ready to upload' : null}
                {f.status === 'uploading' ? 'Uploading…' : null}
                {f.status === 'uploaded' ? (f.mediaStatus === 'pending' ? 'Uploaded — waiting for moderation' : 'Uploaded') : null}
                {f.status === 'failed' ? 'Upload failed' : null}
              </p>
              {f.error ? <p role="alert">{f.error}</p> : null}
              {f.status === 'failed' ? (
                <button type="button" className="btn small-btn" onClick={() => void uploadOne(f)}>Retry upload</button>
              ) : null}{' '}
              <button type="button" className="btn small-btn" onClick={() => removeFile(f.key)}>Remove</button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      <button type="button" className="btn small-btn" onClick={() => void publish()} disabled={!canPublish}>
        {publishing ? 'Publishing…' : 'Publish post'}
      </button>
    </section>
  );
}

export default CommunityComposer;

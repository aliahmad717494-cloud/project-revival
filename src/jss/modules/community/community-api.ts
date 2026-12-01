// @ts-nocheck
/**
 * MASTER UPGRADE (26 Nov 2026) — Community API client (Main tree).
 *
 * Typed fetch wrapper for the community endpoints the Social-Backend
 * worker implements (see ~/workspace/verify-logs/master-upgrade/phase1/
 * CHECKLIST.md §2–§4, §7): posts, likes, comments/replies, bookmarks,
 * shares, reports, blocks/mutes, media upload, admin verification and
 * admin moderation. Same conventions as the Control Center adapter
 * (src/modules/admin/control-center-api.ts): same-origin credentials,
 * X-CSRF-Token on writes, refresh-once-and-retry on 403 csrf_failed
 * (GET /me for client sessions, GET /admin/session for admin ones).
 *
 * Honesty rules (binding): a 404/501 means the endpoint is not live
 * yet — the caller reports `unavailable: true` and the UI says the
 * feature is not available yet, never a fake success. No post, like,
 * comment or badge is ever invented client-side; every list comes
 * from a real API record (an empty list renders an honest empty
 * state). Response shapes are normalised defensively, but unknown
 * fields are never treated as verified data.
 *
 * Supabase path (Batch B, Lovable-repo completion round): when the API
 * base IS the Supabase Edge Functions URL (same-origin
 * /api/public/functions/v1), every request also carries the Supabase
 * access token as `Authorization: Bearer <token>` (getSupabaseAuthHeaders
 * — the same pattern as the AI HTTP client, src/modules/ai/http-client.ts).
 * The token is attached ONLY on that base and only when a Supabase
 * session exists; Node/self-hosted bases get no Authorization header,
 * and the cookie/CSRF behaviour for the Node base is unchanged.
 */
import { getApiBaseUrl } from '../config';
import { getSupabaseAuthHeaders } from '../auth/supabase-auth';

export interface CommunityApiResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  /** True when the server answered 404/501 or the fetch threw: the
   *  endpoint is not live / the backend is down — not a user error. */
  unavailable?: boolean;
}

export interface CommunityAuthor {
  username: string;
  displayName: string | null;
  photoUrl: string | null;
  /** Admin-granted JSS badge — NOT an external identity-provider
   *  verification. The UI labels it "Verified by JSS" wherever shown. */
  verified: boolean;
}

export interface CommunityMedia {
  id: string;
  url: string;
  kind: 'image' | 'video';
  /** 'pending' = uploaded, waiting for moderation checks — never
   *  shown as publicly visible until the server says 'ready'. */
  status: 'pending' | 'ready';
}

/**
 * Phase 3B (26 Nov 2026) — bookmark-change event. CommunityFeed and
 * SavedPostsView are mounted side by side in App (same Community
 * section) with independent state, so a bookmark toggled on a feed
 * card must reach the saved view without a manual Refresh. The card
 * dispatches this window event after a successful bookmark /
 * unbookmark; SavedPostsView re-fetches on it. Plain window event
 * (not a shared store) so the two views stay decoupled and the event
 * is a no-op wherever only one of them is mounted.
 */
export const BOOKMARKS_CHANGED_EVENT = 'jss:bookmarks-changed';

export function dispatchBookmarksChanged(postId: string, bookmarked: boolean): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent(BOOKMARKS_CHANGED_EVENT, { detail: { postId, bookmarked } }));
}

/**
 * FINAL REMAINING WORK (27 Nov 2026, Worker 5 — F2): share deep links.
 *
 * A share URL is `/community/post/<id>`. The server serves the SPA
 * `index.html` for that path (app.js serveStatic SPA fallback), and
 * App.tsx (integration patch — see REPORT.md) parses the pathname on
 * mount / popstate and renders CommunityPostDetail for the id. These
 * helpers are the single source of truth for that path shape, shared
 * by the card, the detail view and the App patch.
 */
export const COMMUNITY_POST_PATH_PREFIX = '/community/post/';

/** Extract the post id from a pathname, or null when it is not a post deep link. */
export function parseCommunityPostDeepLink(pathname: string | null | undefined): string | null {
  if (typeof pathname !== 'string' || !pathname.startsWith(COMMUNITY_POST_PATH_PREFIX)) return null;
  const id = pathname.slice(COMMUNITY_POST_PATH_PREFIX.length).split('/')[0].split('?')[0].split('#')[0];
  try {
    const decoded = decodeURIComponent(id);
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

/** Relative share path for a post id (what the server returns). */
export function communityPostSharePath(postId: string): string {
  return `${COMMUNITY_POST_PATH_PREFIX}${encodeURIComponent(postId)}`;
}

/** Absolute share URL (origin + path) — the string users copy/paste. */
export function communityPostShareUrl(postId: string, origin?: string): string {
  const path = communityPostSharePath(postId);
  if (typeof origin === 'string' && origin.length > 0) return `${origin}${path}`;
  if (typeof window !== 'undefined' && window.location?.origin) return `${window.location.origin}${path}`;
  return path;
}

/**
 * Dispatched on window when the app should open a post deep link
 * (detail view) — the App.tsx integration patch listens for this
 * (fired by the detail view's Back action in reverse, as
 * COMMUNITY_POST_CLOSE_EVENT). Plain window event, same pattern as
 * BOOKMARKS_CHANGED_EVENT.
 */
export const COMMUNITY_POST_OPEN_EVENT = 'jss:community-post-open';
export const COMMUNITY_POST_CLOSE_EVENT = 'jss:community-post-close';

export function dispatchCommunityPostOpen(postId: string): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent(COMMUNITY_POST_OPEN_EVENT, { detail: { postId } }));
}

export function dispatchCommunityPostClose(): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent(COMMUNITY_POST_CLOSE_EVENT));
}
export const FOLLOW_CHANGED_EVENT = 'jss:follow-changed';

export function dispatchFollowChanged(username: string, following: boolean): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent(FOLLOW_CHANGED_EVENT, { detail: { username, following } }));
}

export interface CommunityPost {
  id: string;
  author: CommunityAuthor;
  text: string;
  media: CommunityMedia[];
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  bookmarkedByMe: boolean;
  createdAt: number | null;
  updatedAt: number | null;
  visibility: string;
  /**
   * Row status as sent by the server — ONLY for the post's owner (or an
   * admin); other readers get no `status` key at all (server/lib/
   * community.js postRowToPublic). 'pending' = text-flagged or media
   * unreviewed: held for moderation, never publicly visible.
   */
  status?: 'public' | 'pending' | 'removed';
  /**
   * FINAL REMAINING WORK (27 Nov 2026, Worker 5 — F3): true when the
   * signed-in requester is the post's author (server-derived from the
   * author user id, NOT from a claimed username). The card uses this
   * — not the username match — to gate Edit/Delete, so owners without
   * a claimed username still get their controls. Absent/false on
   * older payloads; the username match remains as a fallback.
   */
  isMine?: boolean;
  /** True when at least one attached medium is still moderation-pending,
   *  OR the post row itself is 'pending' (e.g. a text-only post whose
   *  text was auto-flagged — no media involved at all). */
  pendingModeration: boolean;
}

export interface CommunityComment {
  id: string;
  postId: string;
  parentCommentId: string | null;
  author: CommunityAuthor;
  text: string;
  createdAt: number | null;
  replyCount: number;
}

export interface CommunityReport {
  id: string;
  postId: string | null;
  commentId: string | null;
  reporter: string | null;
  reason: string;
  details: string | null;
  status: string;
  createdAt: number | null;
  decidedAt: number | null;
  decidedBy: string | null;
  decision: string | null;
  decisionNote: string | null;
  /** Post text as stored at report time (media is NEVER rendered in
   *  the moderation queue — see ModerationAdminSection). */
  postText: string | null;
  postAuthor: string | null;
}

/**
 * One pending media item (manual review queue). Metadata ONLY — no
 * file URL, no thumbnail, no viewing pipeline (INTEGRATION FIX,
 * 26 Nov 2026 — see server/lib/moderation.js).
 */
export interface PendingMediaItem {
  id: string;
  postId: string | null;
  kind: 'image' | 'video';
  mime: string | null;
  size: number | null;
  width: number | null;
  height: number | null;
  durationS: number | null;
  uploaderEmail: string | null;
  postAuthorEmail: string | null;
  postStatus: string | null;
  postExcerpt: string | null;
  createdAt: number | null;
}

/**
 * One moderation appeal (v48, FINAL REMAINING WORK 27 Nov 2026).
 * Metadata ONLY — decision action, report reason, 200-char post
 * excerpt. No media fields: appeals never expose quarantined
 * material and never auto-publish anything.
 */
export interface ModerationAppeal {
  id: string;
  decisionId: string | null;
  reportId: string | null;
  postId: string | null;
  appellantEmail: string | null;
  reason: string | null;
  status: 'pending' | 'upheld' | 'overturned';
  createdAt: number | null;
  resolvedAt: number | null;
  resolvedBy: string | null;
  resolutionReason: string | null;
  decisionAction: string | null;
  reportReason: string | null;
  postExcerpt: string | null;
}

/**
 * One moderation decision on the signed-in user's OWN post (FINAL
 * RELEASE, 28 Nov 2026 — Worker 5): the appeal entry point. The
 * author can see what was decided about their post, whether it can
 * still be appealed, and the appeal's status when one exists.
 * Metadata only — 200-char post excerpt, no media.
 */
export interface MyModerationDecision {
  id: string;
  reportId: string | null;
  postId: string | null;
  action: string | null;
  reason: string | null;
  reportReason: string | null;
  postExcerpt: string | null;
  createdAt: number | null;
  appealable: boolean;
  appealId: string | null;
  appealStatus: 'pending' | 'upheld' | 'overturned' | null;
  appealCreatedAt: number | null;
  appealResolvedAt: number | null;
}

export interface VerifiedUserEntry {
  email: string;
  username: string | null;
  displayName: string | null;
  verified: boolean;
  grantedBy: string | null;
  grantedAt: number | null;
  revokedBy: string | null;
  revokedAt: number | null;
  reason: string | null;
}

export interface VerificationAuditEntry {
  email: string;
  action: 'grant' | 'revoke';
  by: string | null;
  at: number | null;
  reason: string | null;
}

/** One follow-list entry (v47) — allow-list fields only, never email. */
export interface FollowEntry {
  username: string | null;
  displayName: string | null;
  photoUrl: string | null;
  verified: boolean;
  createdAt: number | null;
}

export interface CommunityApiOptions {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  csrfToken?: string;
  csrfRefresh?: 'user' | 'admin' | 'none';
  /**
   * Supabase path (Batch B): resolves the Authorization headers for
   * this client's base URL. Defaults to `getSupabaseAuthHeaders`,
   * which returns `{ Authorization: 'Bearer <Supabase JWT>' }` ONLY
   * when the base IS the Supabase Edge Functions URL and a Supabase
   * session exists — `{}` for every Node/self-hosted/same-origin
   * base, so the token never leaks to another backend. A throwing
   * resolver is treated as "no headers" (the call still goes out;
   * the Edge Function answers 401 honestly). Test seam: inject a stub.
   */
  authHeadersFn?: (baseUrl: string) => Promise<Record<string, string>>;
}

/** Report reasons offered to clients — child-safety categories first-class. */
export const COMMUNITY_REPORT_REASONS = [
  'Child safety concern',
  'Sexual content involving a minor',
  'Harassment or bullying',
  'Hate speech',
  'Violence or threats',
  'Spam or scam',
  'Misinformation',
  'Self-harm content',
  'Something else',
] as const;

/**
 * Map the report dialog's human labels to the server's report-reason
 * codes (INTEGRATION FIX 26 Nov 2026: the dialog sent labels such as
 * 'Spam or scam' while the server only accepts codes such as 'spam',
 * so EVERY report from the UI failed with 400 validation_failed and
 * no report ever reached the moderation queue. Codes pass through
 * unchanged). Server codes: spam, harassment, hate, violence,
 * sexual_content, child_safety, self_harm, misinformation, other
 * (server/lib/moderation.js REPORT_REASONS).
 */
export const COMMUNITY_REPORT_REASON_CODES: Record<string, string> = {
  'Child safety concern': 'child_safety',
  'Sexual content involving a minor': 'sexual_content',
  'Harassment or bullying': 'harassment',
  'Hate speech': 'hate',
  'Violence or threats': 'violence',
  'Spam or scam': 'spam',
  'Misinformation': 'misinformation',
  'Self-harm content': 'self_harm',
  'Something else': 'other',
};

export function toReportReasonCode(reason: string): string {
  return COMMUNITY_REPORT_REASON_CODES[reason] ?? reason;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const parsed = Date.parse(v);
    if (Number.isFinite(parsed)) return parsed;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function firstList(data: unknown, keys: string[]): unknown[] {
  if (Array.isArray(data)) return data;
  if (!isRecord(data)) return [];
  for (const key of keys) {
    if (Array.isArray(data[key])) return data[key] as unknown[];
  }
  return [];
}

function normaliseAuthor(raw: unknown): CommunityAuthor {
  const o = isRecord(raw) ? raw : {};
  return {
    username: str(o.username) ?? str(o.authorUsername) ?? 'unknown',
    displayName: str(o.displayName) ?? str(o.display_name) ?? null,
    photoUrl: str(o.photoUrl) ?? str(o.photo_url) ?? null,
    verified: o.verified === true,
  };
}

/** Follow-list entries (v47): server sends allow-list fields only. */
function normaliseFollowEntries(data: unknown, key: 'followers' | 'following'): FollowEntry[] {
  return firstList(data, [key]).map((x): FollowEntry | null => {
    if (!isRecord(x)) return null;
    return {
      username: str(x.username) ?? null,
      displayName: str(x.displayName) ?? str(x.display_name) ?? null,
      photoUrl: str(x.photoUrl) ?? str(x.photo_url) ?? null,
      verified: x.verified === true,
      createdAt: num(x.createdAt ?? x.created_at),
    };
  }).filter((x): x is FollowEntry => x !== null);
}

function normaliseMedia(raw: unknown): CommunityMedia[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map((m): CommunityMedia => ({
    id: String(m.id ?? ''),
    url: str(m.url) ?? '',
    kind: m.kind === 'video' ? 'video' : 'image',
    status: m.status === 'ready' ? 'ready' : 'pending',
  })).filter((m) => m.id !== '' && m.url !== '');
}

/**
 * Moderation outcome for a just-created post, as returned by
 * POST /community/posts (server/lib/community.js createPost):
 * `moderation: { textFlagged, textReasons, mediaPending }`.
 * The client must honour it — a text-flagged post is 'pending', never
 * published, even though the HTTP status is 201.
 */
export interface CommunityPostModeration {
  textFlagged: boolean;
  textReasons: string[];
  mediaPending: boolean;
}

function normaliseModeration(raw: unknown): CommunityPostModeration | null {
  if (!isRecord(raw)) return null;
  return {
    textFlagged: raw.textFlagged === true,
    textReasons: Array.isArray(raw.textReasons) ? raw.textReasons.filter((r): r is string => typeof r === 'string') : [],
    mediaPending: raw.mediaPending === true,
  };
}

export function normalisePost(raw: unknown): CommunityPost | null {
  if (!isRecord(raw) || (raw.id === undefined && raw.postId === undefined)) return null;
  const media = normaliseMedia(raw.media);
  // TOAST FIX (26 Nov 2026): the server sends the row `status` for the
  // owner — 'pending' for a text-flagged post. The old code dropped it
  // and derived pendingModeration from media only, so a text-only
  // flagged post looked published (wrong toast, no waiting note on the
  // card). A missing status (other readers) leaves pendingModeration
  // media-derived, exactly as before.
  const status = raw.status === 'pending' || raw.status === 'public' || raw.status === 'removed' ? raw.status : undefined;
  return {
    id: String(raw.id ?? raw.postId ?? ''),
    author: normaliseAuthor(raw.author ?? raw),
    text: str(raw.text) ?? str(raw.body) ?? '',
    media,
    likeCount: typeof raw.likeCount === 'number' ? raw.likeCount : (typeof raw.likes === 'number' ? raw.likes : 0),
    commentCount: typeof raw.commentCount === 'number' ? raw.commentCount : (typeof raw.comments === 'number' ? raw.comments : 0),
    likedByMe: raw.likedByMe === true || raw.liked === true,
    bookmarkedByMe: raw.bookmarkedByMe === true || raw.bookmarked === true,
    createdAt: num(raw.createdAt ?? raw.created_at),
    updatedAt: num(raw.updatedAt ?? raw.updated_at),
    visibility: str(raw.visibility) ?? 'public',
    status,
    // F3: server-sent ownership flag (see CommunityPost.isMine).
    isMine: raw.isMine === true ? true : undefined,
    pendingModeration: media.some((m) => m.status === 'pending') || status === 'pending',
  };
}

function normaliseComment(raw: unknown, postId: string): CommunityComment | null {
  if (!isRecord(raw) || raw.id === undefined) return null;
  return {
    id: String(raw.id),
    postId: str(raw.postId) ?? str(raw.post_id) ?? postId,
    parentCommentId: str(raw.parentCommentId) ?? str(raw.parent_comment_id) ?? null,
    author: normaliseAuthor(raw.author ?? raw),
    text: str(raw.text) ?? str(raw.body) ?? '',
    createdAt: num(raw.createdAt ?? raw.created_at),
    replyCount: typeof raw.replyCount === 'number' ? raw.replyCount : 0,
  };
}

function normaliseReport(raw: unknown): CommunityReport | null {
  if (!isRecord(raw) || raw.id === undefined) return null;
  return {
    id: String(raw.id),
    postId: str(raw.postId) ?? str(raw.post_id) ?? null,
    commentId: str(raw.commentId) ?? str(raw.comment_id) ?? null,
    reporter: str(raw.reporter) ?? str(raw.reporterEmail) ?? str(raw.reportedBy) ?? null,
    reason: str(raw.reason) ?? 'Something else',
    details: str(raw.details) ?? null,
    status: str(raw.status) ?? 'open',
    createdAt: num(raw.createdAt ?? raw.created_at),
    decidedAt: num(raw.decidedAt ?? raw.decided_at ?? raw.resolvedAt ?? raw.resolved_at),
    decidedBy: str(raw.decidedBy) ?? str(raw.decided_by) ?? str(raw.resolvedBy) ?? str(raw.resolved_by) ?? null,
    decision: str(raw.decision) ?? str(raw.action) ?? null,
    decisionNote: str(raw.decisionNote) ?? str(raw.note) ?? null,
    // INTEGRATION FIX 26 Nov 2026: the server sends the reported
    // post's excerpt as `postExcerpt` (listOpenReports) and the author
    // as `postAuthorEmail` — it never sends `postText`/`postAuthor`.
    // Without these fallbacks the queue row showed only a post UUID
    // and the moderator could not tell what was reported.
    postText: str(raw.postText) ?? str(raw.post_text) ?? str(raw.postExcerpt) ?? str(raw.post_excerpt) ?? null,
    postAuthor: str(raw.postAuthor) ?? str(raw.post_author) ?? str(raw.postAuthorEmail) ?? str(raw.post_author_email) ?? null,
  };
}

/** One moderation decision, normalised to the report shape the admin
 * history section renders (INTEGRATION FIX 26 Nov 2026 — the queue
 * endpoint returns open reports only, so history needs its own
 * endpoint; see listDecisions). */
function normaliseDecision(raw: unknown): CommunityReport | null {
  if (!isRecord(raw) || raw.id === undefined) return null;
  return {
    id: String(raw.id),
    postId: str(raw.postId) ?? str(raw.post_id) ?? null,
    commentId: null,
    reporter: null,
    reason: str(raw.reportReason) ?? str(raw.report_reason) ?? str(raw.reason) ?? 'Something else',
    details: null,
    status: 'actioned',
    createdAt: num(raw.createdAt ?? raw.created_at),
    decidedAt: num(raw.createdAt ?? raw.created_at),
    decidedBy: str(raw.adminEmail) ?? str(raw.admin_email) ?? null,
    decision: str(raw.action) ?? null,
    decisionNote: str(raw.reason) ?? null,
    postText: str(raw.postExcerpt) ?? str(raw.post_excerpt) ?? null,
    postAuthor: null,
  };
}

function normalisePendingMedia(raw: unknown): PendingMediaItem | null {
  if (!isRecord(raw) || raw.id === undefined) return null;
  return {
    id: String(raw.id),
    postId: str(raw.postId) ?? str(raw.post_id) ?? null,
    kind: raw.kind === 'video' ? 'video' : 'image',
    mime: str(raw.mime) ?? null,
    size: typeof raw.size === 'number' ? raw.size : null,
    width: typeof raw.width === 'number' ? raw.width : null,
    height: typeof raw.height === 'number' ? raw.height : null,
    durationS: typeof raw.durationS === 'number' ? raw.durationS : (typeof raw.duration_s === 'number' ? raw.duration_s : null),
    uploaderEmail: str(raw.uploaderEmail) ?? str(raw.uploader_email) ?? null,
    postAuthorEmail: str(raw.postAuthorEmail) ?? str(raw.post_author_email) ?? null,
    postStatus: str(raw.postStatus) ?? str(raw.post_status) ?? null,
    postExcerpt: str(raw.postExcerpt) ?? str(raw.post_excerpt) ?? null,
    createdAt: num(raw.createdAt ?? raw.created_at),
  };
}

/** Normalise one moderation appeal (v48) — metadata only. */
export function normaliseAppeal(raw: unknown): ModerationAppeal | null {
  if (!isRecord(raw) || raw.id === undefined) return null;
  const status = raw.status === 'upheld' || raw.status === 'overturned' ? raw.status : 'pending';
  return {
    id: String(raw.id),
    decisionId: str(raw.decisionId) ?? str(raw.decision_id) ?? null,
    reportId: str(raw.reportId) ?? str(raw.report_id) ?? null,
    postId: str(raw.postId) ?? str(raw.post_id) ?? null,
    appellantEmail: str(raw.appellantEmail) ?? str(raw.appellant_email) ?? null,
    reason: str(raw.reason) ?? null,
    status,
    createdAt: num(raw.createdAt ?? raw.created_at),
    resolvedAt: num(raw.resolvedAt ?? raw.resolved_at),
    resolvedBy: str(raw.resolvedBy) ?? str(raw.resolved_by) ?? null,
    resolutionReason: str(raw.resolutionReason) ?? str(raw.resolution_reason) ?? null,
    decisionAction: str(raw.decisionAction) ?? str(raw.decision_action) ?? null,
    reportReason: str(raw.reportReason) ?? str(raw.report_reason) ?? null,
    postExcerpt: str(raw.postExcerpt) ?? str(raw.post_excerpt) ?? null,
  };
}

/** Normalise one of the signed-in user's own moderation decisions (v48 + FINAL RELEASE). */
export function normaliseMyDecision(raw: unknown): MyModerationDecision | null {
  if (!isRecord(raw) || raw.id === undefined) return null;
  const appealStatus = raw.appealStatus === 'upheld' || raw.appealStatus === 'overturned'
    ? raw.appealStatus
    : raw.appealStatus === 'pending' ? 'pending' : null;
  return {
    id: String(raw.id),
    reportId: str(raw.reportId) ?? str(raw.report_id) ?? null,
    postId: str(raw.postId) ?? str(raw.post_id) ?? null,
    action: str(raw.action) ?? str(raw.decisionAction) ?? str(raw.decision_action) ?? null,
    reason: str(raw.reason) ?? null,
    reportReason: str(raw.reportReason) ?? str(raw.report_reason) ?? null,
    postExcerpt: str(raw.postExcerpt) ?? str(raw.post_excerpt) ?? null,
    createdAt: num(raw.createdAt ?? raw.created_at),
    appealable: raw.appealable === true,
    appealId: str(raw.appealId) ?? str(raw.appeal_id) ?? null,
    appealStatus,
    appealCreatedAt: num(raw.appealCreatedAt ?? raw.appeal_created_at),
    appealResolvedAt: num(raw.appealResolvedAt ?? raw.appeal_resolved_at),
  };
}

export function createCommunityApi(opts: CommunityApiOptions = {}) {
  const base = opts.baseUrl ?? getApiBaseUrl();
  const doFetch: typeof fetch = opts.fetchFn ?? fetch;
  const csrfRefresh = opts.csrfRefresh ?? 'none';
  let csrf = opts.csrfToken ?? null;
  const authHeadersFn = opts.authHeadersFn ?? getSupabaseAuthHeaders;

  const refreshPath = csrfRefresh === 'user' ? '/me' : csrfRefresh === 'admin' ? '/admin/session' : null;

  async function refreshCsrf(): Promise<boolean> {
    if (!refreshPath) return false;
    try {
      const res = await doFetch(`${base}${refreshPath}`, { credentials: 'same-origin' });
      if (!res.ok) return false;
      const body = (await res.json()) as { csrfToken?: string };
      if (typeof body?.csrfToken !== 'string' || body.csrfToken.length === 0) return false;
      csrf = body.csrfToken;
      return true;
    } catch {
      return false;
    }
  }

  function jsonHeaders(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (csrf) h['X-CSRF-Token'] = csrf;
    return h;
  }

  /**
   * Supabase path — attach the Supabase JWT when (and only when) this
   * base is the Edge Functions URL and a session exists (same pattern
   * as the AI HTTP client). Node/self-hosted bases get no Authorization
   * header. A throwing resolver means "no headers", never a failed send.
   */
  async function authHeaders(): Promise<Record<string, string>> {
    try {
      return await authHeadersFn(base);
    } catch {
      return {};
    }
  }

  async function call<T>(path: string, init?: RequestInit, retried = false): Promise<CommunityApiResult<T>> {
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        credentials: 'same-origin',
        ...init,
        headers: { ...jsonHeaders(), ...(await authHeaders()) },
      });
    } catch {
      return { ok: false, status: 0, unavailable: true, error: 'Community is not available right now — the server could not be reached.' };
    }
    let body: unknown = null;
    try { body = await res.json(); } catch { body = null; }
    if (!res.ok) {
      const errCode = (body as { error?: { code?: string } } | null)?.error?.code;
      if (!retried && res.status === 403 && errCode === 'csrf_failed' && (await refreshCsrf())) {
        return call<T>(path, init, true);
      }
      const msg = (body as { error?: { message?: string } } | null)?.error?.message
        ?? (body as { message?: string } | null)?.message;
      return {
        ok: false,
        status: res.status,
        unavailable: res.status === 404 || res.status === 501,
        error: msg ?? `The server answered ${res.status}.`,
      };
    }
    return { ok: true, status: res.status, data: body as T };
  }

  async function callMultipart<T>(path: string, form: FormData, retried = false): Promise<CommunityApiResult<T>> {
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        credentials: 'same-origin',
        method: 'POST',
        headers: { ...(csrf ? { 'X-CSRF-Token': csrf } : {}), ...(await authHeaders()) },
        body: form,
      });
    } catch {
      return { ok: false, status: 0, unavailable: true, error: 'Community is not available right now — the server could not be reached.' };
    }
    let body: unknown = null;
    try { body = await res.json(); } catch { body = null; }
    if (!res.ok) {
      const errCode = (body as { error?: { code?: string } } | null)?.error?.code;
      if (!retried && res.status === 403 && errCode === 'csrf_failed' && (await refreshCsrf())) {
        return callMultipart<T>(path, form, true);
      }
      const msg = (body as { error?: { message?: string } } | null)?.error?.message
        ?? (body as { message?: string } | null)?.message;
      return {
        ok: false,
        status: res.status,
        unavailable: res.status === 404 || res.status === 501,
        error: msg ?? `The server answered ${res.status}.`,
      };
    }
    return { ok: true, status: res.status, data: body as T };
  }

  const get = <T,>(path: string) => call<T>(path);
  const post = <T,>(path: string, payload?: unknown) =>
    call<T>(path, { method: 'POST', body: payload === undefined ? undefined : JSON.stringify(payload) });
  const patch = <T,>(path: string, payload?: unknown) =>
    call<T>(path, { method: 'PATCH', body: JSON.stringify(payload ?? {}) });
  const del = <T,>(path: string) => call<T>(path, { method: 'DELETE' });

  return {
    /** Chronological feed, newest first. `authorUsername` filters
     *  client-side over the loaded pages (the contract has no
     *  author filter); callers label that honestly. */
    listPosts: async (params: { cursor?: string | null; limit?: number; authorUsername?: string } = {}) => {
      const q = new URLSearchParams();
      if (params.cursor) q.set('cursor', params.cursor);
      q.set('limit', String(params.limit ?? 20));
      const suffix = q.toString() ? `?${q.toString()}` : '';
      const r = await get<unknown>(`/community/posts${suffix}`);
      if (!r.ok) return { ...r, posts: [] as CommunityPost[], nextCursor: null as string | null };
      const data = r.data as Record<string, unknown>;
      let posts = firstList(r.data, ['posts']).map(normalisePost).filter((p): p is CommunityPost => p !== null);
      if (params.authorUsername) {
        const want = params.authorUsername.toLowerCase();
        posts = posts.filter((p) => p.author.username.toLowerCase() === want);
      }
      const nextCursor = str(data.nextCursor ?? data.next_cursor ?? data.cursor) ?? null;
      return { ...r, posts, nextCursor };
    },
    getPost: async (id: string) => {
      const r = await get<unknown>(`/community/posts/${encodeURIComponent(id)}`);
      if (!r.ok) return { ...r, post: null as CommunityPost | null };
      const raw = isRecord(r.data) ? (r.data.post ?? r.data) : null;
      return { ...r, post: normalisePost(raw) };
    },
    createPost: async (payload: { text: string; mediaIds?: string[] }) => {
      const r = await post<unknown>('/community/posts', payload);
      if (!r.ok) return { ...r, post: null as CommunityPost | null, moderation: null as CommunityPostModeration | null };
      const raw = isRecord(r.data) ? (r.data.post ?? r.data) : null;
      // TOAST FIX (26 Nov 2026): surface the server's moderation
      // outcome — the composer must not call a text-flagged post
      // "published". normalisePost already derives pendingModeration
      // from post.status; this is the second, independent signal.
      const moderation = isRecord(r.data) ? normaliseModeration(r.data.moderation) : null;
      return { ...r, post: normalisePost(raw), moderation };
    },
    updatePost: async (id: string, payload: { text: string }) => {
      const r = await patch<unknown>(`/community/posts/${encodeURIComponent(id)}`, payload);
      if (!r.ok) return { ...r, post: null as CommunityPost | null };
      const raw = isRecord(r.data) ? (r.data.post ?? r.data) : null;
      return { ...r, post: normalisePost(raw) };
    },
    deletePost: (id: string) => del<unknown>(`/community/posts/${encodeURIComponent(id)}`),
    likePost: async (id: string): Promise<CommunityApiResult<unknown> & { liked: boolean; likeCount: number | null }> => {
      const r = await post<unknown>(`/community/posts/${encodeURIComponent(id)}/like`, {});
      if (!r.ok) return { ...r, liked: false, likeCount: null };
      const d = isRecord(r.data) ? r.data : {};
      return { ...r, liked: d.liked === true, likeCount: typeof d.likeCount === 'number' ? d.likeCount : null };
    },
    unlikePost: async (id: string): Promise<CommunityApiResult<unknown> & { liked: boolean; likeCount: number | null }> => {
      const r = await del<unknown>(`/community/posts/${encodeURIComponent(id)}/like`);
      if (!r.ok) return { ...r, liked: true, likeCount: null };
      const d = isRecord(r.data) ? r.data : {};
      return { ...r, liked: d.liked === true, likeCount: typeof d.likeCount === 'number' ? d.likeCount : null };
    },
    listComments: async (postId: string, params: { cursor?: string | null; limit?: number } = {}) => {
      const q = new URLSearchParams();
      if (params.cursor) q.set('cursor', params.cursor);
      q.set('limit', String(params.limit ?? 20));
      const r = await get<unknown>(`/community/posts/${encodeURIComponent(postId)}/comments?${q.toString()}`);
      if (!r.ok) return { ...r, comments: [] as CommunityComment[], nextCursor: null as string | null };
      const data = r.data as Record<string, unknown>;
      return {
        ...r,
        comments: firstList(r.data, ['comments']).map((c) => normaliseComment(c, postId)).filter((c): c is CommunityComment => c !== null),
        nextCursor: str(data.nextCursor ?? data.next_cursor ?? data.cursor) ?? null,
      };
    },
    addComment: async (postId: string, payload: { text: string; parentCommentId?: string | null }) => {
      const r = await post<unknown>(`/community/posts/${encodeURIComponent(postId)}/comments`, payload);
      if (!r.ok) return { ...r, comment: null as CommunityComment | null };
      const raw = isRecord(r.data) ? (r.data.comment ?? r.data) : null;
      return { ...r, comment: normaliseComment(raw, postId) };
    },
    updateComment: async (id: string, payload: { text: string }) => {
      const r = await patch<unknown>(`/community/comments/${encodeURIComponent(id)}`, payload);
      if (!r.ok) return { ...r, comment: null as CommunityComment | null };
      const raw = isRecord(r.data) ? (r.data.comment ?? r.data) : null;
      return { ...r, comment: normaliseComment(raw, '') };
    },
    deleteComment: (id: string) => del<unknown>(`/community/comments/${encodeURIComponent(id)}`),
    bookmarkPost: (id: string) => post<unknown>(`/community/posts/${encodeURIComponent(id)}/bookmark`, {}),
    unbookmarkPost: (id: string) => del<unknown>(`/community/posts/${encodeURIComponent(id)}/bookmark`),
    listBookmarks: async (params: { cursor?: string | null; limit?: number } = {}) => {
      // Cursor pagination (F4, 27 Nov 2026): the server already
      // supports ?cursor=&limit= (community.js listBookmarks) — the
      // old client never sent them, so the UI could only ever show
      // page 1. The query string is omitted entirely for a default
      // first page so existing callers/mocks matching the bare path
      // keep working; the server default limit is 20 either way.
      const q = new URLSearchParams();
      if (params.cursor) q.set('cursor', params.cursor);
      if (params.limit !== undefined && params.limit !== 20) q.set('limit', String(params.limit));
      const suffix = q.toString() ? `?${q.toString()}` : '';
      const r = await get<unknown>(`/community/me/bookmarks${suffix}`);
      if (!r.ok) return { ...r, posts: [] as CommunityPost[], nextCursor: null as string | null };
      const data = r.data as Record<string, unknown>;
      return {
        ...r,
        posts: firstList(r.data, ['posts', 'bookmarks']).map(normalisePost).filter((p): p is CommunityPost => p !== null),
        nextCursor: str(data.nextCursor ?? data.next_cursor ?? data.cursor) ?? null,
      };
    },
    sharePost: async (id: string) => {
      const r = await post<unknown>(`/community/posts/${encodeURIComponent(id)}/share`, {});
      if (!r.ok) return { ...r, shareUrl: null as string | null };
      const d = isRecord(r.data) ? r.data : {};
      const raw = str(d.shareUrl ?? d.url) ?? null;
      // F2: the server returns a RELATIVE path (/community/post/<id>).
      // A copied link must be a complete URL — resolve a relative
      // path against the page origin so pasting it anywhere opens
      // the post. An already-absolute URL passes through unchanged.
      const shareUrl = raw && raw.startsWith('/') ? communityPostShareUrl(id) : raw;
      return { ...r, shareUrl };
    },
    reportPost: (id: string, payload: { reason: string; details?: string }) =>
      post<unknown>(`/community/posts/${encodeURIComponent(id)}/report`, { ...payload, reason: toReportReasonCode(payload.reason) }),
    reportComment: (id: string, payload: { reason: string; details?: string }) =>
      post<unknown>(`/community/comments/${encodeURIComponent(id)}/report`, { ...payload, reason: toReportReasonCode(payload.reason) }),
    // --- Moderation appeals (v48, FINAL REMAINING WORK 27 Nov 2026):
    // the post author appeals a remove/restrict decision; submitting
    // never changes the post — only an admin's uphold/overturn does.
    submitAppeal: (decisionId: string, reason: string) =>
      post<unknown>('/community/moderation/appeals', { decisionId, reason }),
    listMyAppeals: async () => {
      const r = await get<unknown>('/community/moderation/appeals/mine');
      if (!r.ok) return { ...r, appeals: [] as ModerationAppeal[] };
      return { ...r, appeals: firstList(r.data, ['appeals']).map(normaliseAppeal).filter((x): x is ModerationAppeal => x !== null) };
    },
    // --- Own moderation decisions (FINAL RELEASE, 28 Nov 2026): the
    // appeal entry point — decisions on the signed-in user's own
    // posts, with appeal state, so the author can find and appeal a
    // remove/restrict decision. No decision id to memorise.
    listMyDecisions: async () => {
      const r = await get<unknown>('/community/moderation/decisions/mine');
      if (!r.ok) return { ...r, decisions: [] as MyModerationDecision[] };
      return { ...r, decisions: firstList(r.data, ['decisions']).map(normaliseMyDecision).filter((x): x is MyModerationDecision => x !== null) };
    },
    blockUser: (username: string) => post<unknown>(`/community/users/${encodeURIComponent(username)}/block`, {}),
    unblockUser: (username: string) => del<unknown>(`/community/users/${encodeURIComponent(username)}/block`),
    muteUser: (username: string) => post<unknown>(`/community/users/${encodeURIComponent(username)}/mute`, {}),
    unmuteUser: (username: string) => del<unknown>(`/community/users/${encodeURIComponent(username)}/mute`),
    listBlocks: async () => {
      const r = await get<unknown>('/community/me/blocks');
      if (!r.ok) return { ...r, usernames: [] as string[] };
      // FIX (26 Nov 2026, same class as Verifier-1 §9): the server
      // sends {userEmail, username, displayName, createdAt}
      // (server/lib/community.js listBlocks) and username is null
      // when the blocked user has no profile row — reading only
      // `username` silently dropped those rows. Fall back to the
      // email so no blocked user disappears from the list.
      return { ...r, usernames: firstList(r.data, ['blocks', 'usernames']).map((x) => (isRecord(x) ? (str(x.username) ?? str(x.userEmail) ?? str(x.email)) : typeof x === 'string' ? x : null)).filter((x): x is string => x !== null) };
    },
    listMutes: async () => {
      const r = await get<unknown>('/community/me/mutes');
      if (!r.ok) return { ...r, usernames: [] as string[] };
      // Same fix as listBlocks (server/lib/community.js listMutes).
      return { ...r, usernames: firstList(r.data, ['mutes', 'usernames']).map((x) => (isRecord(x) ? (str(x.username) ?? str(x.userEmail) ?? str(x.email)) : typeof x === 'string' ? x : null)).filter((x): x is string => x !== null) };
    },
    // --- Follows (v47, SOCIAL AUDIT 27 Nov 2026) ---
    followUser: (username: string) => post<unknown>(`/community/users/${encodeURIComponent(username)}/follow`, {}),
    unfollowUser: (username: string) => del<unknown>(`/community/users/${encodeURIComponent(username)}/follow`),
    getFollowStatus: async (username: string) => {
      const r = await get<unknown>(`/community/users/${encodeURIComponent(username)}/follow-status`);
      if (!r.ok) return { ...r, following: false, followerCount: 0, followingCount: 0 };
      const d = isRecord(r.data) ? r.data : {};
      return {
        ...r,
        username: str(d.username) ?? username,
        following: d.following === true,
        followerCount: num(d.followerCount ?? d.follower_count) ?? 0,
        followingCount: num(d.followingCount ?? d.following_count) ?? 0,
      };
    },
    listFollowers: async (username: string) => {
      const r = await get<unknown>(`/community/users/${encodeURIComponent(username)}/followers`);
      if (!r.ok) return { ...r, followers: [] as FollowEntry[], total: 0, nextCursor: null as string | null };
      return { ...r, followers: normaliseFollowEntries(r.data, 'followers'), total: num((r.data as Record<string, unknown>).total) ?? 0, nextCursor: str((r.data as Record<string, unknown>).nextCursor) ?? null };
    },
    listFollowing: async (username: string) => {
      const r = await get<unknown>(`/community/users/${encodeURIComponent(username)}/following`);
      if (!r.ok) return { ...r, following: [] as FollowEntry[], total: 0, nextCursor: null as string | null };
      return { ...r, following: normaliseFollowEntries(r.data, 'following'), total: num((r.data as Record<string, unknown>).total) ?? 0, nextCursor: str((r.data as Record<string, unknown>).nextCursor) ?? null };
    },
    listMyFollowers: async () => {
      const r = await get<unknown>('/community/me/followers');
      if (!r.ok) return { ...r, followers: [] as FollowEntry[], total: 0, nextCursor: null as string | null };
      return { ...r, followers: normaliseFollowEntries(r.data, 'followers'), total: num((r.data as Record<string, unknown>).total) ?? 0, nextCursor: str((r.data as Record<string, unknown>).nextCursor) ?? null };
    },
    listMyFollowing: async () => {
      const r = await get<unknown>('/community/me/following');
      if (!r.ok) return { ...r, following: [] as FollowEntry[], total: 0, nextCursor: null as string | null };
      return { ...r, following: normaliseFollowEntries(r.data, 'following'), total: num((r.data as Record<string, unknown>).total) ?? 0, nextCursor: str((r.data as Record<string, unknown>).nextCursor) ?? null };
    },
    uploadMedia: async (file: File) => {
      const form = new FormData();
      form.append('file', file);
      const r = await callMultipart<unknown>('/community/media', form);
      if (!r.ok) return { ...r, media: null as CommunityMedia | null };
      const d = isRecord(r.data) ? (r.data.media ?? r.data) : null;
      const media: CommunityMedia | null = isRecord(d) && str(d.mediaId ?? d.id) && str(d.url)
        ? { id: String(d.mediaId ?? d.id), url: str(d.url)!, kind: d.kind === 'video' ? 'video' : 'image', status: d.status === 'ready' ? 'ready' : 'pending' }
        : null;
      return { ...r, media };
    },
    // --- Admin: verification ---
    listVerified: async () => {
      const r = await get<unknown>('/admin/verification');
      if (!r.ok) return { ...r, users: [] as VerifiedUserEntry[], history: [] as VerificationAuditEntry[] };
      const data = isRecord(r.data) ? r.data : {};
      const users = firstList(r.data, ['users', 'verified']).map((u) => {
        if (!isRecord(u)) return null;
        return {
          // FIX (26 Nov 2026, Verifier-1 §9): the server sends
          // `userEmail` / `grantedBy` / `grantedAt` (see
          // server/lib/verification.js listVerifiedUsers) — it never
          // sends `email`. Reading `u.email` made every email '' and
          // the empty-email filter below dropped every row, so the
          // admin lists were always empty. `username`/`displayName`
          // are not sent either; they stay null and the row renders
          // the email.
          email: str(u.userEmail) ?? str(u.email) ?? '',
          username: str(u.username) ?? null,
          displayName: str(u.displayName) ?? str(u.display_name) ?? null,
          verified: u.verified === true || (u.revokedAt ?? u.revoked_at) == null,
          grantedBy: str(u.grantedBy) ?? str(u.granted_by) ?? null,
          grantedAt: num(u.grantedAt ?? u.granted_at),
          revokedBy: str(u.revokedBy) ?? str(u.revoked_by) ?? null,
          revokedAt: num(u.revokedAt ?? u.revoked_at),
          reason: str(u.reason) ?? null,
        } satisfies VerifiedUserEntry;
      }).filter((u): u is VerifiedUserEntry => u !== null && u.email !== '');
      const history = firstList(r.data, ['history', 'audit']).map((h) => {
        if (!isRecord(h)) return null;
        const action = str(h.action);
        return {
          // FIX (26 Nov 2026, Verifier-1 §9): the server sends
          // `userEmail` / `adminEmail` / `createdAt` (see
          // server/lib/verification.js listVerificationHistory) — it
          // never sends `email` / `by` / `at`. Same always-empty
          // defect as the users list above.
          email: str(h.userEmail) ?? str(h.email) ?? '',
          action: action === 'revoke' ? 'revoke' : 'grant',
          by: str(h.adminEmail) ?? str(h.by) ?? str(h.grantedBy) ?? str(h.actor) ?? null,
          at: num(h.createdAt ?? h.at ?? h.created_at),
          reason: str(h.reason) ?? null,
        } satisfies VerificationAuditEntry;
      }).filter((h): h is VerificationAuditEntry => h !== null && h.email !== '');
      void data;
      return { ...r, users, history };
    },
    grantBadge: (email: string, payload: { reason?: string }) =>
      post<unknown>(`/admin/verification/${encodeURIComponent(email)}/grant`, payload),
    revokeBadge: (email: string, payload: { reason?: string }) =>
      post<unknown>(`/admin/verification/${encodeURIComponent(email)}/revoke`, payload),
    // --- Admin: moderation ---
    listReports: async () => {
      const r = await get<unknown>('/admin/moderation/reports');
      if (!r.ok) return { ...r, reports: [] as CommunityReport[] };
      return { ...r, reports: firstList(r.data, ['reports']).map(normaliseReport).filter((x): x is CommunityReport => x !== null) };
    },
    decideReport: (id: string, action: 'approve' | 'remove' | 'restrict' | 'restore', payload: { note?: string } = {}) =>
      post<unknown>(`/admin/moderation/reports/${encodeURIComponent(id)}/${action}`, payload),
    // --- Admin: moderation decision history (INTEGRATION FIX, 26 Nov
    // 2026) — the queue lists open reports only; past decisions come
    // from their own endpoint or the history section stays empty.
    listDecisions: async () => {
      const r = await get<unknown>('/admin/moderation/decisions');
      if (!r.ok) return { ...r, decisions: [] as CommunityReport[] };
      return { ...r, decisions: firstList(r.data, ['decisions']).map(normaliseDecision).filter((x): x is CommunityReport => x !== null) };
    },
    // --- Admin: pending-media review (INTEGRATION FIX, 26 Nov 2026) ---
    listPendingMedia: async () => {
      const r = await get<unknown>('/admin/moderation/pending-media');
      if (!r.ok) return { ...r, media: [] as PendingMediaItem[] };
      return { ...r, media: firstList(r.data, ['media']).map(normalisePendingMedia).filter((x): x is PendingMediaItem => x !== null) };
    },
    approveMedia: (id: string) =>
      post<unknown>(`/admin/moderation/media/${encodeURIComponent(id)}/approve`, {}),
    // --- Admin: moderation appeals (v48) — pending first, oldest
    // first; uphold keeps the decision, overturn restores the post
    // only through the server's guards (never quarantined media).
    listAppeals: async (status?: 'pending' | 'upheld' | 'overturned') => {
      const suffix = status ? `?status=${encodeURIComponent(status)}` : '';
      const r = await get<unknown>(`/admin/moderation/appeals${suffix}`);
      if (!r.ok) return { ...r, appeals: [] as ModerationAppeal[] };
      return { ...r, appeals: firstList(r.data, ['appeals']).map(normaliseAppeal).filter((x): x is ModerationAppeal => x !== null) };
    },
    decideAppeal: (id: string, outcome: 'uphold' | 'overturn', payload: { reason?: string } = {}) =>
      post<unknown>(`/admin/moderation/appeals/${encodeURIComponent(id)}/${outcome}`, payload),
  };
}

export type CommunityApi = ReturnType<typeof createCommunityApi>;

// @ts-nocheck — matches repo edge files (loose compiler settings in src/lib/edge).
// Community Edge Function — Batch B (Lovable-repo completion round).
//
// ONE multiplexed function named `community` (design decision): the
// community frontend calls {base}/community/posts, /community/posts/:id/like,
// /community/users/:username/follow, /admin/verification and
// /admin/moderation/..., and the dispatcher routes on the FIRST path
// segment, so this single handler routes internally on the rest path.
// Do NOT split it into community-posts / community-users functions, and
// do NOT change the frontend URL paths. The handler accepts both mounts:
//   /functions/v1/community/<rest>  and  /functions/v1/admin/<rest>
// (the admin mount is needed because the frontend's verification and
// moderation calls start with /admin/...; see the dispatcher snippet in
// the Batch B report). The mount prefix is stripped; the rest path below
// is matched the same way under either.
//
// Ported from Main (server/lib/):
//   community.js (posts/likes/comments/bookmarks/shares/reports/blocks/mutes/follows),
//   moderation.js (reports/decisions/appeals/pending-media/quarantine),
//   verification.js + verification-routes.js (badges),
//   community-media.js (upload/serve) and media-moderation.js (moderateText).
//
// Postgres mapping (drizzle/migrations/0001): Main's SQLite *_email
// columns are *_id UUIDs here (author_id, uploader_id, reporter_id,
// reported_id, blocker_id/blocked_id, muter_id/muted_id,
// follower_id/followed_id, appellant_id, admin_id, granted_by,
// resolved_by). Timestamps are timestamptz; responses carry
// ms-since-epoch numbers (Main's shape), converted with Date.parse.
// IDs are uuid strings. community_media.size_bytes maps to Main's size;
// community_media.storage_path is the Storage object path.
//
// Access model — the function is the gate (same as feedback):
//   * Every route except media serve requires a validated Supabase JWT
//     (requireAuth — S-1 suspension applies). Identity comes ONLY from
//     the JWT, never from a body/query email or username claim.
//   * All reads/writes go through the SERVICE-ROLE client built here
//     from clients.env() (the handler context exposes no raw client;
//     _shared/* is untouched). That is deliberate: RLS on post_likes /
//     user_follows / verification_badges (drizzle/migrations/
//     0003_scope_social_reads.sql) restricts reads to owner-or-admin
//     through anon, so the function reads through service and enforces
//     visibility itself — like counts come from community_posts
//     .like_count, never raw liker lists; follow lists carry allow-list
//     fields only (username/displayName/photoUrl/verified/createdAt),
//     never emails.
//   * Invisible content answers 404 (never a 403 that confirms it exists).
//   * Admin routes require app_admins membership (requireAdminUser).
//
// Media:
//   * Upload POST /media (multipart `file`, up to 10 files): magic-byte
//     type check (the declared type is never trusted), images ≤10 MB,
//     video ≤100 MB. Bytes go to Supabase Storage buckets
//     community-images / community-videos at <mediaId>/<mediaId>.<ext>;
//     the community_media row is created status 'pending' with
//     storage_path set.
//   * No nsfwjs image scan and no ffprobe/ffmpeg exist on this path, so
//     EVERY upload stays 'pending' for manual admin review (approveMedia)
//     — no automated scan is claimed. Image dimensions are parsed
//     best-effort from PNG/GIF/JPEG headers; video width/height/duration
//     are null (no probe available). Video is served as the original
//     file: no transcode and no generated thumbnail exist here.
//   * Serve GET /media/:id/file and /thumbnail re-checks on EVERY
//     request: media status 'ready' AND its post status 'public' (or the
//     requester is the uploader/admin) — then a 302 to a SHORT-LIVED
//     signed URL (120 s) with Cache-Control: private, no-store. No
//     stable public URL is ever issued, so unpublish/remove/quarantine
//     stops serving immediately (a signed URL issued before the change
//     stays valid for at most its remaining lifetime, ≤120 s).
//     /thumbnail for images redirects to the same signed original (no
//     separate thumbnail file is generated); video thumbnails answer
//     501 thumbnail_unavailable.
//   * Owner delete removes the Storage objects; a moderation-removed
//     post's files are KEPT (evidence) — its media rows cascade away
//     with the post and the objects become unreferenced orphans in
//     Storage (same as Main, where the files stay on disk).
//
// NOT implemented here (honest limits):
//   * SSE realtime (GET /community/realtime) — Edge Functions are
//     request/response only; the frontend already has manual Refresh as
//     fallback. Answers 501 realtime_unavailable.
//   * Push/inbox notifications (follow/like/comment/moderation/badge):
//     Main writes inbox rows + push attempts; this path records the
//     action/decision + an admin_audit_log row only. No notification
//     is claimed.
//   * Feature-flag gates (Main's enforceCommunityFeature): not enforced
//     on this path; the features table is not consulted.
//   * Rate limits are per-process in-memory buckets mirroring Main's
//     caps; they reset when the server instance restarts.
//
// DEPLOYMENT (do NOT run without Ali's approval): same hold as the other
// Edge Functions — source only until authorised. No dashboard SQL is
// needed (tables exist in migration 0001, buckets/policies in 0002).
import { createClient } from "@supabase/supabase-js";
import { CORS_HEADERS, err, errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { requireAdminUser, requireAuth } from "../_shared/auth.ts";
import type { Clients } from "../_shared/entry.ts";

const POST_TEXT_MAX = 2000;
const COMMENT_TEXT_MAX = 1000;
const REPORT_DETAILS_MAX = 1000;
const APPEAL_REASON_MAX = 1000;
const VERIFICATION_REASON_MAX = 500;
const FEED_PAGE_MAX = 50;
const FEED_PAGE_DEFAULT = 20;
const ADMIN_PAGE_MAX = 200;
const ADMIN_PAGE_DEFAULT = 100;
const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const VIDEO_MAX_BYTES = 100 * 1024 * 1024;
const MAX_FILES_PER_UPLOAD = 10;
const MAX_MEDIA_PER_POST = 10;
/** Signed-URL lifetime for media serve: short-lived by design (60–300 s band). */
const SIGNED_URL_TTL_SECONDS = 120;
/**
 * Public media URL base. The handler only ever runs behind the
 * same-origin dispatcher route /api/public/functions/v1/<function>
 * (src/routes/api/public/functions/v1/$.tsx), so the media URLs the
 * payloads carry are that same-origin path — never a Storage URL.
 */
const MEDIA_URL_BASE = "/api/public/functions/v1/community/media";

const REPORT_REASONS = ["spam", "harassment", "hate", "violence", "sexual_content", "child_safety", "self_harm", "misinformation", "other"];
const MODERATION_ACTIONS = ["approve", "remove", "restrict", "restore"];
const APPEALABLE_ACTIONS = ["remove", "restrict"];
const APPEAL_OUTCOMES = ["uphold", "overturn"];
const APPEAL_STATUSES = ["pending", "upheld", "overturned"];

// ---------------------------------------------------------------------------
// Per-user rate limits (in-memory, per process — same caps as Main's
// community-routes.js; they reset on restart, documented not hidden).
// ---------------------------------------------------------------------------
const rateBuckets = new Map();
const RATE_LIMITS = {
  post: { max: 30, windowMs: 60 * 60 * 1000 },
  comment: { max: 120, windowMs: 60 * 60 * 1000 },
  like: { max: 300, windowMs: 60 * 60 * 1000 },
  report: { max: 20, windowMs: 60 * 60 * 1000 },
  media: { max: 20, windowMs: 60 * 60 * 1000 },
  block: { max: 60, windowMs: 60 * 60 * 1000 },
  follow: { max: 60, windowMs: 60 * 60 * 1000 },
  appeal: { max: 10, windowMs: 60 * 60 * 1000 },
};

function checkRateLimit(userId, action, now = Date.now()) {
  const rule = RATE_LIMITS[action];
  if (!rule) return { allowed: true };
  const key = `${userId}:${action}`;
  const bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.windowStart >= rule.windowMs) {
    rateBuckets.set(key, { windowStart: now, count: 1 });
    return { allowed: true };
  }
  if (bucket.count >= rule.max) return { allowed: false, retryAfterMs: rule.windowMs - (now - bucket.windowStart) };
  bucket.count += 1;
  return { allowed: true };
}

function enforceRateLimit(userId, action) {
  const rl = checkRateLimit(userId, action);
  if (!rl.allowed) throw err(429, "rate_limited", "Too many requests — try again later.", { retryAfterMs: rl.retryAfterMs });
}

// ---------------------------------------------------------------------------
// Text moderation — port of Main server/lib/media-moderation.js
// moderateText (real local checks: blocklist, links, PII, spam).
// Unflagged text only passed these checks; it is NOT proof of safety.
// ---------------------------------------------------------------------------
const TEXT_BLOCKLIST = [
  "fuck", "shit", "bitch", "bastard", "damn", "cunt", "dick", "pussy",
  "porn", "xxx", "sex chat", "escort service", "buy followers",
];
const URL_RE = /https?:\/\/[^\s]+|www\.[^\s]+\.[a-z]{2,}/i;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s()-]{7,}\d)/;
const REPEATED_CHAR_RE = /(.)\1{7,}/;
const REPEATED_WORD_RE = /\b(\w+)(\s+\1\b){4,}/i;

function moderateText(raw) {
  const text = typeof raw === "string" ? raw : "";
  const reasons = [];
  const lower = text.toLowerCase();
  for (const word of TEXT_BLOCKLIST) {
    const re = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    if (re.test(lower)) { reasons.push("blocklist"); break; }
  }
  if (URL_RE.test(text)) reasons.push("link");
  if (EMAIL_RE.test(text) || PHONE_RE.test(text)) reasons.push("pii");
  if (REPEATED_CHAR_RE.test(text) || REPEATED_WORD_RE.test(text)) reasons.push("spam");
  if (text.length >= 40) {
    const letters = text.replace(/[^A-Za-z]/g, "");
    const caps = letters.replace(/[^A-Z]/g, "").length;
    if (letters.length >= 20 && caps / letters.length > 0.8) reasons.push("spam");
  }
  return { flagged: reasons.length > 0, reasons: [...new Set(reasons)] };
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
function cleanText(raw, max, field) {
  if (typeof raw !== "string") throw err(400, "validation_failed", `${field} must be a string.`);
  const text = raw.trim();
  if (!text) throw err(400, "validation_failed", `${field} is required.`);
  if (text.length > max) throw err(400, "validation_failed", `${field} must be ${max} characters or fewer.`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    throw err(400, "validation_failed", `${field} must not contain control characters.`);
  }
  return text;
}

function cleanOptionalText(raw, max) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") return null;
  const text = raw.trim().slice(0, max);
  return text || null;
}

function parseLimit(limit, def = FEED_PAGE_DEFAULT) {
  const n = Number(limit);
  if (!Number.isInteger(n) || n <= 0) return def;
  return Math.min(n, FEED_PAGE_MAX);
}

function parseAdminLimit(limit, def = ADMIN_PAGE_DEFAULT) {
  const n = Number(limit);
  if (!Number.isInteger(n) || n <= 0) return def;
  return Math.min(n, ADMIN_PAGE_MAX);
}

/** Opaque cursor: base64url of "<created_at ms>:<id>". */
function encodeCursor(createdAtMs, id) {
  const raw = `${createdAtMs}:${id}`;
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeCursor(cursor) {
  if (typeof cursor !== "string" || !cursor) return null;
  try {
    const decoded = atob(cursor.replace(/-/g, "+").replace(/_/g, "/"));
    const idx = decoded.indexOf(":");
    if (idx <= 0) return null;
    const createdAt = Number(decoded.slice(0, idx));
    const id = decoded.slice(idx + 1);
    if (!Number.isInteger(createdAt) || createdAt <= 0 || !id) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

function toMs(iso) {
  if (!iso) return null;
  const n = Date.parse(iso);
  return Number.isFinite(n) ? n : null;
}

function toIso(ms) {
  return new Date(ms).toISOString();
}

function excerpt(text, len = 200) {
  if (typeof text !== "string") return null;
  return text.slice(0, len);
}

/**
 * The service-role client. The handler context (Clients) exposes no
 * raw Supabase client, so one is built here from the same env the
 * entrypoint uses (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY) — the
 * key never leaves the runtime. All data + Storage access goes
 * through it: the function is the access gate (see header).
 */
function serviceClient(clients) {
  const url = clients.env("SUPABASE_URL");
  const key = clients.env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw err(500, "internal_error", "Supabase is not configured.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Unwrap a PostgREST result: on error log the detail server-side and answer a generic 500. */
function mustData(res, what) {
  if (res.error) {
    console.error(`community ${what}:`, res.error.message);
    throw err(500, "internal_error", "Something went wrong.");
  }
  return res.data;
}

async function mustCount(sb, table, what, build) {
  // Select "*" (not a named column): several counted tables
  // (post_likes, post_bookmarks, user_follows) have no `id` column.
  let q = sb.from(table).select("*", { count: "exact", head: true });
  q = build(q);
  const res = await q;
  if (res.error) {
    console.error(`community ${what}:`, res.error.message);
    throw err(500, "internal_error", "Something went wrong.");
  }
  return res.count ?? 0;
}

/**
 * Admin audit, best-effort: an audit write must never fail the user's
 * action (there is no multi-statement transaction over PostgREST), so
 * a failure is logged server-side and swallowed.
 */
async function auditBestEffort(db, actorEmail, action, target, after) {
  try {
    await db.insertAdminAudit(actorEmail, action, target, after ?? null, "ok");
  } catch (e) {
    console.error(`community audit ${action}:`, e && e.message ? e.message : e);
  }
}

// ---------------------------------------------------------------------------
// Media type detection — port of Main community-media.js detectMediaType.
// Magic bytes only; the declared content type is never trusted.
// ---------------------------------------------------------------------------
function detectMediaType(bytes) {
  if (!bytes || bytes.length < 12) return null;
  const b = bytes;
  // JPEG: FF D8 FF
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", mime: "image/jpeg", kind: "image" };
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: "png", mime: "image/png", kind: "image" };
  // WebP: RIFF....WEBP
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
    return { ext: "webp", mime: "image/webp", kind: "image" };
  }
  // GIF87a / GIF89a
  const head6 = String.fromCharCode(b[0], b[1], b[2], b[3], b[4], b[5]);
  if (head6 === "GIF87a" || head6 === "GIF89a") return { ext: "gif", mime: "image/gif", kind: "image" };
  // MP4 / QuickTime: 'ftyp' box at offset 4.
  if (String.fromCharCode(b[4], b[5], b[6], b[7]) === "ftyp") {
    const brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
    if (brand === "qt  ") return { ext: "mov", mime: "video/quicktime", kind: "video" };
    return { ext: "mp4", mime: "video/mp4", kind: "video" };
  }
  // WebM / MKV: EBML header.
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { ext: "webm", mime: "video/webm", kind: "video" };
  return null;
}

/**
 * Image dimensions, best-effort, from the file headers (no decoder
 * available here). PNG: IHDR at bytes 16–24 (BE). GIF: bytes 6–10 (LE).
 * JPEG: scan segments for a SOF0/SOF2 marker. Returns {width,height}
 * or {width:null,height:null} — never throws.
 */
function imageDimensions(bytes, mime) {
  try {
    if (mime === "image/png" && bytes.length >= 24) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return { width: view.getUint32(16), height: view.getUint32(20) };
    }
    if (mime === "image/gif" && bytes.length >= 10) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
    }
    if (mime === "image/jpeg" && bytes.length > 4) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      let off = 2;
      while (off + 9 < bytes.length) {
        if (bytes[off] !== 0xff) break;
        const marker = bytes[off + 1];
        const len = view.getUint16(off + 2);
        if (len < 2) break;
        // SOF0 (0xC0), SOF1 (0xC1), SOF2 (0xC2) — not DHT/DAC/JPGn.
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          return { width: view.getUint16(off + 7), height: view.getUint16(off + 5) };
        }
        off += 2 + len;
      }
    }
  } catch {
    /* fall through to nulls */
  }
  return { width: null, height: null };
}

function cleanFilename(name) {
  const base = typeof name === "string" ? name.split(/[\\/]/).pop().trim() : "";
  const cleaned = base.replace(/[^\w.\-() ]/g, "").slice(0, 120);
  return cleaned || "upload";
}

function bucketForKind(kind) {
  return kind === "video" ? "community-videos" : "community-images";
}

// ---------------------------------------------------------------------------
// Identity resolution (all through the service role; emails are never
// taken from the request — the JWT gives the user id, profiles give
// the email).
// ---------------------------------------------------------------------------
async function loadEmails(sb, userIds) {
  const map = new Map();
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!ids.length) return map;
  const rows = mustData(await sb.from("profiles").select("id, email").in("id", ids), "loadEmails");
  for (const r of rows || []) map.set(r.id, r.email ?? null);
  return map;
}

/**
 * Public author payloads for a set of user ids, batched (one query
 * per table, never N+1). Verified comes from an active
 * verification_badges row (revoked_at IS NULL). Display name falls
 * back profile name → email local-part → 'User' (Main's authorFor).
 */
async function loadAuthors(sb, userIds) {
  const map = new Map();
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!ids.length) return map;
  const [profiles, userProfiles, badges] = await Promise.all([
    mustData(await sb.from("profiles").select("id, email, name").in("id", ids), "loadAuthors profiles"),
    mustData(await sb.from("user_profiles").select("user_id, username, display_name, photo_url").in("user_id", ids), "loadAuthors user_profiles"),
    mustData(await sb.from("verification_badges").select("user_id").in("user_id", ids).is("revoked_at", null), "loadAuthors badges"),
  ]);
  const byId = new Map((profiles || []).map((p) => [p.id, p]));
  const upById = new Map((userProfiles || []).map((p) => [p.user_id, p]));
  const verified = new Set((badges || []).map((b) => b.user_id));
  for (const id of ids) {
    const p = byId.get(id);
    const up = upById.get(id);
    const email = p?.email ?? null;
    const displayName = up?.display_name ?? p?.name ?? (email ? email.split("@")[0] || "User" : "User");
    map.set(id, {
      username: up?.username ?? null,
      displayName: displayName || "User",
      photoUrl: up?.photo_url ?? null,
      verified: verified.has(id),
    });
  }
  return map;
}

function escapeIlike(value) {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

/**
 * Resolve a username (with or without a leading @) — or an email, for
 * admin convenience — to { userId, username, email }. Main's
 * resolveUserByUsername; a user with no claimed username resolves
 * only by email. Returns null when unknown.
 */
async function resolveUserByUsername(sb, raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const clean = raw.trim();
  if (clean.includes("@")) {
    const email = clean.toLowerCase();
    const row = mustData(await sb.from("profiles").select("id, email").ilike("email", escapeIlike(email)).maybeSingle(), "resolveUser email");
    if (!row) return null;
    const up = mustData(await sb.from("user_profiles").select("username").eq("user_id", row.id).maybeSingle(), "resolveUser profile");
    return { userId: row.id, username: up?.username ?? null, email: row.email };
  }
  const username = clean.replace(/^@/, "").toLowerCase();
  if (!username) return null;
  const up = mustData(await sb.from("user_profiles").select("user_id, username").ilike("username", escapeIlike(username)).maybeSingle(), "resolveUser username");
  if (!up) return null;
  const emails = await loadEmails(sb, [up.user_id]);
  return { userId: up.user_id, username: up.username ?? null, email: emails.get(up.user_id) ?? null };
}

async function blockedMutedSets(sb, requesterId) {
  const [blocked, muted] = await Promise.all([
    mustData(await sb.from("user_blocks").select("blocked_id").eq("blocker_id", requesterId), "blockedSet"),
    mustData(await sb.from("user_mutes").select("muted_id").eq("muter_id", requesterId), "mutedSet"),
  ]);
  return {
    blocked: new Set((blocked || []).map((r) => r.blocked_id)),
    muted: new Set((muted || []).map((r) => r.muted_id)),
  };
}

/** Feed visibility for one post row + requester (admin sees everything) — Main's postVisibleTo. */
function postVisibleTo(row, ctx) {
  if (!row) return false;
  if (ctx.isAdmin) return true;
  const isOwner = ctx.requesterId === row.author_id;
  if (row.status === "removed") return false;
  if (row.status === "pending") return isOwner;
  if (ctx.blocked.has(row.author_id)) return false;
  if (ctx.muted.has(row.author_id)) return false;
  return row.status === "public";
}

async function getPostRowOr404(sb, id) {
  if (typeof id !== "string" || !id) throw err(404, "not_found", "Post not found.");
  const row = mustData(await sb.from("community_posts").select("*").eq("id", id).maybeSingle(), "getPostRow");
  if (!row) throw err(404, "not_found", "Post not found.");
  return row;
}

// ---------------------------------------------------------------------------
// Public payloads
// ---------------------------------------------------------------------------
function mediaToPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    url: `${MEDIA_URL_BASE}/${row.id}/file`,
    kind: row.kind,
    status: row.status,
    mime: row.mime,
    size: row.size_bytes ?? row.size ?? null,
    width: row.width ?? null,
    height: row.height ?? null,
    durationS: row.duration_s ?? null,
    // No thumbnail file is generated on this path (no ffmpeg): the
    // field stays null and the frontend hides the thumbnail slot.
    thumbnailUrl: null,
    createdAt: toMs(row.created_at),
  };
}

/** Media rows for a post the requester may see (ready only, unless owner/admin) — Main's visibleMediaForPost. */
function visibleMediaForPost(mediaRows, post, ctx) {
  const isOwner = ctx.requesterId === post.author_id;
  return (mediaRows || [])
    .filter((r) => r.status === "ready" || isOwner || ctx.isAdmin)
    .map(mediaToPublic);
}

function postToPublic(row, ctx) {
  if (!row) return null;
  const author = ctx.authors.get(row.author_id) || { username: null, displayName: "User", photoUrl: null, verified: false };
  const isOwner = ctx.requesterId === row.author_id;
  return {
    id: row.id,
    author,
    text: row.text,
    media: visibleMediaForPost(ctx.mediaByPost.get(row.id) || [], row, ctx),
    likeCount: row.like_count,
    commentCount: row.comment_count,
    likedByMe: ctx.likedIds.has(row.id),
    bookmarkedByMe: ctx.bookmarkedIds.has(row.id),
    createdAt: toMs(row.created_at),
    updatedAt: toMs(row.updated_at),
    visibility: row.visibility,
    // Row status is sent ONLY to the owner or an admin (Main's postRowToPublic).
    ...(isOwner || ctx.isAdmin ? { status: row.status } : {}),
    isMine: !!ctx.requesterId && ctx.requesterId === row.author_id,
  };
}

/**
 * Batch context for a page of posts: authors, media grouped by post,
 * and the requester's like/bookmark flags (single queries each).
 */
async function buildPostCtx(sb, rows, ctx) {
  const ids = rows.map((r) => r.id);
  const authorIds = [...new Set(rows.map((r) => r.author_id))];
  const authors = await loadAuthors(sb, authorIds);
  let mediaByPost = new Map();
  if (ids.length) {
    const mediaRows = mustData(
      await sb.from("community_media").select("*").in("post_id", ids).order("created_at", { ascending: true }),
      "postCtx media",
    );
    for (const m of mediaRows || []) {
      if (!mediaByPost.has(m.post_id)) mediaByPost.set(m.post_id, []);
      mediaByPost.get(m.post_id).push(m);
    }
  }
  let likedIds = new Set();
  let bookmarkedIds = new Set();
  if (ctx.requesterId && ids.length) {
    const [likes, bookmarks] = await Promise.all([
      mustData(await sb.from("post_likes").select("post_id").eq("user_id", ctx.requesterId).in("post_id", ids), "postCtx likes"),
      mustData(await sb.from("post_bookmarks").select("post_id").eq("user_id", ctx.requesterId).in("post_id", ids), "postCtx bookmarks"),
    ]);
    likedIds = new Set((likes || []).map((r) => r.post_id));
    bookmarkedIds = new Set((bookmarks || []).map((r) => r.post_id));
  }
  return { ...ctx, authors, mediaByPost, likedIds, bookmarkedIds };
}

function commentToPublic(row, ctx, replyCounts) {
  const author = ctx.authors.get(row.author_id) || { username: null, displayName: "User", photoUrl: null, verified: false };
  return {
    id: row.id,
    postId: row.post_id,
    author,
    text: row.text,
    parentCommentId: row.parent_comment_id ?? null,
    createdAt: toMs(row.created_at),
    updatedAt: toMs(row.updated_at),
    replyCount: replyCounts ? (replyCounts.get(row.id) ?? 0) : 0,
  };
}

/** Recompute denormalised like/comment counts from the source tables (Main's recomputeCounts). */
async function recomputeCounts(sb, postId) {
  const likes = await mustCount(sb, "post_likes", "recompute likes", (q) => q.eq("post_id", postId));
  const comments = await mustCount(sb, "post_comments", "recompute comments", (q) => q.eq("post_id", postId).eq("status", "public"));
  mustData(await sb.from("community_posts").update({ like_count: likes, comment_count: comments }).eq("id", postId), "recompute update");
  return { likes, comments };
}

/**
 * Open an AUTOMATED moderation report (Main moderation.js FIXUP D1):
 * a text-flagged post must reach the admin queue — without this it
 * would sit 'pending' forever with no decision path. Idempotent per
 * (post, reason): an already-open auto report is returned, never
 * duplicated. The reporter is the author (the details say plainly no
 * user filed a report).
 */
async function openAutoFlagReport(sb, db, { postId, reporterId, reportedId, reason, details, now }) {
  const existing = mustData(
    await sb.from("post_reports")
      .select("id").eq("post_id", postId).eq("reason", reason).eq("status", "open")
      .like("details", "Auto-flagged%").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    "autoFlag dedupe",
  );
  if (existing) return { id: existing.id, created: false };
  const emails = await loadEmails(sb, [reporterId]);
  // No explicit id: post_reports.id is uuid with a DB default.
  const inserted = mustData(
    await sb.from("post_reports").insert({
      post_id: postId, reporter_id: reporterId, reported_id: reportedId ?? null,
      reason, details, status: "open",
    }).select("id").single(),
    "autoFlag insert",
  );
  const id = inserted.id;
  await auditBestEffort(db, emails.get(reporterId) ?? reporterId, "community.moderation.auto_flag", postId ? `post:${postId}` : `report:${id}`, { reportId: id, postId: postId ?? null, reason });
  return { id, created: true };
}

// ---------------------------------------------------------------------------
// Posts
// ---------------------------------------------------------------------------
async function listPosts(sb, user, url) {
  const { blocked, muted } = await blockedMutedSets(sb, user.userId);
  const ctx = { requesterId: user.userId, isAdmin: user.isAdmin, blocked, muted };
  const lim = parseLimit(url.searchParams.get("limit"));
  const cursor = decodeCursor(url.searchParams.get("cursor"));
  let q = sb.from("community_posts").select("*")
    .order("created_at", { ascending: false }).order("id", { ascending: false });
  if (!user.isAdmin) q = q.eq("status", "public");
  if (blocked.size || muted.size) {
    q = q.not("author_id", "in", `(${[...blocked, ...muted].join(",")})`);
  }
  if (cursor) {
    const iso = toIso(cursor.createdAt);
    q = q.or(`created_at.lt.${iso},and(created_at.eq.${iso},id.lt.${cursor.id})`);
  }
  const rows = mustData(await q.limit(lim + 1), "listPosts");
  const page = (rows || []).slice(0, lim);
  const nextCursor = (rows || []).length > lim && page.length
    ? encodeCursor(toMs(page[page.length - 1].created_at), page[page.length - 1].id)
    : null;
  const fullCtx = await buildPostCtx(sb, page, ctx);
  return json(200, { posts: page.map((r) => postToPublic(r, fullCtx)), nextCursor });
}

async function getPost(sb, user, postId) {
  const { blocked, muted } = await blockedMutedSets(sb, user.userId);
  const ctx = { requesterId: user.userId, isAdmin: user.isAdmin, blocked, muted };
  const row = await getPostRowOr404(sb, postId);
  if (!postVisibleTo(row, ctx)) throw err(404, "not_found", "Post not found.");
  const fullCtx = await buildPostCtx(sb, [row], ctx);
  return json(200, { post: postToPublic(row, fullCtx) });
}

async function createPost(sb, db, user, body) {
  enforceRateLimit(user.userId, "post");
  const text = cleanText(body.text, POST_TEXT_MAX, "text");
  const ids = Array.isArray(body.mediaIds) ? [...new Set(body.mediaIds.filter((v) => typeof v === "string" && v))] : [];
  if (ids.length > MAX_MEDIA_PER_POST) throw err(400, "validation_failed", `At most ${MAX_MEDIA_PER_POST} media items per post.`);
  const now = Date.now();
  const mediaRows = [];
  if (ids.length) {
    const rows = mustData(await sb.from("community_media").select("*").in("id", ids), "createPost media");
    const byId = new Map((rows || []).map((r) => [r.id, r]));
    for (const mediaId of ids) {
      const m = byId.get(mediaId);
      if (!m) throw err(400, "validation_failed", `Unknown media item: ${mediaId}.`);
      if (m.uploader_id !== user.userId) throw err(400, "validation_failed", "Media items must be your own uploads.");
      if (m.post_id !== null) throw err(400, "validation_failed", "A media item is already attached to a post.");
      if (m.status === "quarantined" || m.status === "removed") {
        throw err(400, "validation_failed", "A media item is unavailable (quarantined or removed).");
      }
      mediaRows.push(m);
    }
  }
  const textCheck = moderateText(text);
  const mediaPending = mediaRows.some((m) => m.status !== "ready");
  const status = (textCheck.flagged || mediaPending) ? "pending" : "public";
  const row = mustData(
    await sb.from("community_posts").insert({
      author_id: user.userId, text, status, visibility: "public",
      like_count: 0, comment_count: 0,
    }).select("*").single(),
    "createPost insert",
  );
  if (ids.length) {
    mustData(await sb.from("community_media").update({ post_id: row.id }).in("id", ids), "createPost attach");
  }
  if (textCheck.flagged) {
    await openAutoFlagReport(sb, db, {
      postId: row.id, reporterId: user.userId, reportedId: user.userId, reason: "other",
      details: `Auto-flagged by text moderation (reasons: ${textCheck.reasons.join(", ")}). No user report was filed — held for review automatically; never auto-published.`,
      now,
    });
  }
  const fresh = await getPostRowOr404(sb, row.id);
  const ctx = await buildPostCtx(sb, [fresh], { requesterId: user.userId, isAdmin: user.isAdmin, blocked: new Set(), muted: new Set() });
  return json(201, {
    post: postToPublic(fresh, ctx),
    moderation: { textFlagged: textCheck.flagged, textReasons: textCheck.reasons, mediaPending },
  });
}

async function updatePost(sb, db, user, postId, body) {
  enforceRateLimit(user.userId, "post");
  const row = await getPostRowOr404(sb, postId);
  if (row.author_id !== user.userId) throw err(404, "not_found", "Post not found.");
  if (row.status === "removed") throw err(404, "not_found", "Post not found.");
  const text = cleanText(body.text, POST_TEXT_MAX, "text");
  const textCheck = moderateText(text);
  const now = Date.now();
  let status = row.status;
  if (textCheck.flagged) status = "pending";
  else if (status === "pending") {
    const pendingMedia = mustData(
      await sb.from("community_media").select("id").eq("post_id", postId).neq("status", "ready").limit(1),
      "updatePost pendingMedia",
    );
    if (!pendingMedia || pendingMedia.length === 0) status = "public";
  }
  mustData(
    await sb.from("community_posts").update({ text, status, updated_at: toIso(now) }).eq("id", postId),
    "updatePost update",
  );
  if (textCheck.flagged) {
    await openAutoFlagReport(sb, db, {
      postId, reporterId: user.userId, reportedId: user.userId, reason: "other",
      details: `Auto-flagged by text moderation (reasons: ${textCheck.reasons.join(", ")}). No user report was filed — held for review automatically; never auto-published.`,
      now,
    });
  }
  const fresh = await getPostRowOr404(sb, postId);
  const ctx = await buildPostCtx(sb, [fresh], { requesterId: user.userId, isAdmin: user.isAdmin, blocked: new Set(), muted: new Set() });
  return json(200, { post: postToPublic(fresh, ctx) });
}

async function deletePost(sb, db, user, postId) {
  const row = await getPostRowOr404(sb, postId);
  if (row.author_id !== user.userId && !user.isAdmin) throw err(404, "not_found", "Post not found.");
  const mediaKept = row.status === "removed";
  const mediaRows = mustData(await sb.from("community_media").select("id, kind, storage_path").eq("post_id", postId), "deletePost media");
  mustData(await sb.from("community_posts").delete().eq("id", postId), "deletePost delete");
  if (!mediaKept) {
    // Owner delete removes the Storage objects (moderation-removed
    // posts keep theirs for evidence — see header).
    for (const m of mediaRows || []) {
      if (!m.storage_path) continue;
      try { await sb.storage.from(bucketForKind(m.kind)).remove([m.storage_path]); } catch { /* best-effort */ }
    }
  }
  await auditBestEffort(db, user.email, "community.post.delete", `post:${postId}`, { mediaKept });
  return json(200, { deleted: true, mediaKept });
}

// ---------------------------------------------------------------------------
// Likes
// ---------------------------------------------------------------------------
async function likePost(sb, user, postId) {
  enforceRateLimit(user.userId, "like");
  const row = await getPostRowOr404(sb, postId);
  const { blocked, muted } = await blockedMutedSets(sb, user.userId);
  if (!postVisibleTo(row, { requesterId: user.userId, isAdmin: false, blocked, muted })) {
    throw err(404, "not_found", "Post not found.");
  }
  mustData(
    await sb.from("post_likes").upsert({ post_id: postId, user_id: user.userId }, { onConflict: "post_id,user_id", ignoreDuplicates: true }),
    "likePost upsert",
  );
  const counts = await recomputeCounts(sb, postId);
  return json(200, { liked: true, likeCount: counts.likes });
}

async function unlikePost(sb, user, postId) {
  const row = await getPostRowOr404(sb, postId);
  const { blocked, muted } = await blockedMutedSets(sb, user.userId);
  if (!postVisibleTo(row, { requesterId: user.userId, isAdmin: false, blocked, muted })) {
    throw err(404, "not_found", "Post not found.");
  }
  mustData(await sb.from("post_likes").delete().eq("post_id", postId).eq("user_id", user.userId), "unlikePost delete");
  const counts = await recomputeCounts(sb, postId);
  return json(200, { liked: false, likeCount: counts.likes });
}

// ---------------------------------------------------------------------------
// Comments / replies
// ---------------------------------------------------------------------------
async function listComments(sb, user, postId, url) {
  const row = await getPostRowOr404(sb, postId);
  const { blocked, muted } = await blockedMutedSets(sb, user.userId);
  const ctx = { requesterId: user.userId, isAdmin: user.isAdmin, blocked, muted };
  if (!postVisibleTo(row, ctx)) throw err(404, "not_found", "Post not found.");
  const lim = parseLimit(url.searchParams.get("limit"));
  const cursor = decodeCursor(url.searchParams.get("cursor"));
  let q = sb.from("post_comments").select("*").eq("post_id", postId).eq("status", "public")
    .order("created_at", { ascending: true }).order("id", { ascending: true });
  if (cursor) {
    const iso = toIso(cursor.createdAt);
    q = q.or(`created_at.gt.${iso},and(created_at.eq.${iso},id.gt.${cursor.id})`);
  }
  const rows = mustData(await q.limit(lim + 1), "listComments");
  const page = (rows || []).slice(0, lim);
  const nextCursor = (rows || []).length > lim && page.length
    ? encodeCursor(toMs(page[page.length - 1].created_at), page[page.length - 1].id)
    : null;
  const authors = await loadAuthors(sb, [...new Set(page.map((r) => r.author_id))]);
  let replyCounts = new Map();
  if (page.length) {
    const children = mustData(
      await sb.from("post_comments").select("parent_comment_id").in("parent_comment_id", page.map((r) => r.id)).eq("status", "public"),
      "listComments replyCounts",
    );
    for (const c of children || []) replyCounts.set(c.parent_comment_id, (replyCounts.get(c.parent_comment_id) ?? 0) + 1);
  }
  return json(200, { comments: page.map((r) => commentToPublic(r, { authors }, replyCounts)), nextCursor });
}

async function addComment(sb, user, postId, body) {
  enforceRateLimit(user.userId, "comment");
  const row = await getPostRowOr404(sb, postId);
  const { blocked, muted } = await blockedMutedSets(sb, user.userId);
  if (!postVisibleTo(row, { requesterId: user.userId, isAdmin: false, blocked, muted })) {
    throw err(404, "not_found", "Post not found.");
  }
  const text = cleanText(body.text, COMMENT_TEXT_MAX, "text");
  let parent = null;
  const parentId = body.parentCommentId ?? null;
  if (parentId !== null && parentId !== undefined) {
    parent = mustData(await sb.from("post_comments").select("*").eq("id", parentId).maybeSingle(), "addComment parent");
    if (!parent || parent.post_id !== postId || parent.status !== "public") {
      throw err(400, "validation_failed", "parentCommentId must be a visible comment on this post.");
    }
  }
  const textCheck = moderateText(text);
  const now = Date.now();
  // A flagged comment is stored as 'removed' (hidden) — it never
  // appears in the thread; the author sees the 201 with flagged:true.
  const status = textCheck.flagged ? "removed" : "public";
  const created = mustData(
    await sb.from("post_comments").insert({
      post_id: postId, author_id: user.userId, parent_comment_id: parent ? parent.id : null,
      text, status,
    }).select("*").single(),
    "addComment insert",
  );
  await recomputeCounts(sb, postId);
  const authors = await loadAuthors(sb, [user.userId]);
  return json(201, {
    comment: commentToPublic(created, { authors }, new Map()),
    flagged: textCheck.flagged,
    reasons: textCheck.reasons,
  });
}

async function updateComment(sb, user, commentId, body) {
  enforceRateLimit(user.userId, "comment");
  const row = mustData(await sb.from("post_comments").select("*").eq("id", commentId).maybeSingle(), "updateComment get");
  if (!row || row.author_id !== user.userId || row.status !== "public") throw err(404, "not_found", "Comment not found.");
  const text = cleanText(body.text, COMMENT_TEXT_MAX, "text");
  const textCheck = moderateText(text);
  const status = textCheck.flagged ? "removed" : "public";
  const now = Date.now();
  const updated = mustData(
    await sb.from("post_comments").update({ text, status, updated_at: toIso(now) }).eq("id", commentId).select("*").single(),
    "updateComment update",
  );
  await recomputeCounts(sb, row.post_id);
  const authors = await loadAuthors(sb, [user.userId]);
  return json(200, { comment: commentToPublic(updated, { authors }, new Map()), flagged: textCheck.flagged });
}

async function deleteComment(sb, user, commentId) {
  const row = mustData(await sb.from("post_comments").select("*").eq("id", commentId).maybeSingle(), "deleteComment get");
  if (!row || (row.author_id !== user.userId && !user.isAdmin)) throw err(404, "not_found", "Comment not found.");
  mustData(await sb.from("post_comments").delete().eq("id", commentId), "deleteComment delete");
  await recomputeCounts(sb, row.post_id);
  return json(200, { deleted: true });
}

// ---------------------------------------------------------------------------
// Bookmarks / share
// ---------------------------------------------------------------------------
async function bookmarkPost(sb, user, postId) {
  const row = await getPostRowOr404(sb, postId);
  const { blocked, muted } = await blockedMutedSets(sb, user.userId);
  if (!postVisibleTo(row, { requesterId: user.userId, isAdmin: false, blocked, muted })) {
    throw err(404, "not_found", "Post not found.");
  }
  mustData(
    await sb.from("post_bookmarks").upsert({ post_id: postId, user_id: user.userId }, { onConflict: "post_id,user_id", ignoreDuplicates: true }),
    "bookmarkPost upsert",
  );
  return json(200, { bookmarked: true });
}

async function unbookmarkPost(sb, user, postId) {
  const row = await getPostRowOr404(sb, postId);
  const { blocked, muted } = await blockedMutedSets(sb, user.userId);
  if (!postVisibleTo(row, { requesterId: user.userId, isAdmin: false, blocked, muted })) {
    throw err(404, "not_found", "Post not found.");
  }
  mustData(await sb.from("post_bookmarks").delete().eq("post_id", postId).eq("user_id", user.userId), "unbookmarkPost delete");
  return json(200, { bookmarked: false });
}

async function listBookmarks(sb, user, url) {
  const { blocked, muted } = await blockedMutedSets(sb, user.userId);
  const ctx = { requesterId: user.userId, isAdmin: user.isAdmin, blocked, muted };
  const lim = parseLimit(url.searchParams.get("limit"));
  const cursor = decodeCursor(url.searchParams.get("cursor"));
  let q = sb.from("post_bookmarks").select("post_id, created_at").eq("user_id", user.userId)
    .order("created_at", { ascending: false }).order("post_id", { ascending: false });
  if (cursor) {
    const iso = toIso(cursor.createdAt);
    q = q.or(`created_at.lt.${iso},and(created_at.eq.${iso},post_id.lt.${cursor.id})`);
  }
  const marks = mustData(await q.limit(lim + 1), "listBookmarks");
  const pageMarks = (marks || []).slice(0, lim);
  const nextCursor = (marks || []).length > lim && pageMarks.length
    ? encodeCursor(toMs(pageMarks[pageMarks.length - 1].created_at), pageMarks[pageMarks.length - 1].post_id)
    : null;
  let posts = [];
  if (pageMarks.length) {
    const postIds = pageMarks.map((m) => m.post_id);
    const rows = mustData(await sb.from("community_posts").select("*").in("id", postIds), "listBookmarks posts");
    const byId = new Map((rows || []).map((r) => [r.id, r]));
    // Only public posts whose author is not blocked/muted (Main's listBookmarks).
    const visible = postIds.map((id) => byId.get(id)).filter((r) => r && postVisibleTo(r, ctx));
    const fullCtx = await buildPostCtx(sb, visible, ctx);
    const ordered = new Map(visible.map((r) => [r.id, postToPublic(r, fullCtx)]));
    posts = postIds.map((id) => ordered.get(id)).filter(Boolean);
  }
  return json(200, { posts, nextCursor });
}

async function sharePost(sb, user, postId) {
  const row = await getPostRowOr404(sb, postId);
  const { blocked, muted } = await blockedMutedSets(sb, user.userId);
  if (!postVisibleTo(row, { requesterId: user.userId, isAdmin: false, blocked, muted })) {
    throw err(404, "not_found", "Post not found.");
  }
  return json(200, { shareUrl: `/community/post/${postId}` });
}

// ---------------------------------------------------------------------------
// Reports / blocks / mutes
// ---------------------------------------------------------------------------
function reportToPublic(row, ctx) {
  return {
    id: row.id,
    postId: row.post_id ?? null,
    commentId: ctx?.commentId ?? null,
    reporterEmail: ctx?.emails?.get(row.reporter_id) ?? null,
    reportedEmail: ctx?.emails?.get(row.reported_id) ?? null,
    reason: row.reason,
    details: ctx?.details ?? row.details ?? null,
    status: row.status,
    createdAt: toMs(row.created_at),
    resolvedAt: toMs(row.resolved_at),
    resolvedBy: ctx?.emails?.get(row.resolved_by) ?? null,
  };
}

async function reportPost(sb, user, postId, body) {
  enforceRateLimit(user.userId, "report");
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!REPORT_REASONS.includes(reason)) {
    throw err(400, "validation_failed", `reason must be one of: ${REPORT_REASONS.join(", ")}.`);
  }
  const details = cleanOptionalText(body.details, REPORT_DETAILS_MAX);
  const row = await getPostRowOr404(sb, postId);
  const now = Date.now();
  const report = mustData(
    await sb.from("post_reports").insert({
      post_id: postId, reporter_id: user.userId, reported_id: row.author_id,
      reason, details, status: "open",
    }).select("*").single(),
    "reportPost insert",
  );
  let postHidden = false;
  if (reason === "child_safety" && row.status === "public") {
    // Expedited child-safety rule: hide immediately pending review.
    mustData(await sb.from("community_posts").update({ status: "pending", updated_at: toIso(now) }).eq("id", postId), "reportPost hide");
    postHidden = true;
  }
  const emails = await loadEmails(sb, [user.userId, row.author_id]);
  return json(201, { report: { ...reportToPublic(report, { emails }), postHidden } });
}

/**
 * POST /comments/:id/report — the frontend calls this; Main has no
 * comment-report route (it 404s there), so this is new surface built
 * on the same post_reports table. The schema has NO comment_id column,
 * so the comment id travels in `details` as a "Comment <id>: ..." prefix
 * (parsed back by listOpenReports) and in the response payload.
 * A child-safety report hides the COMMENT (status 'removed') instead
 * of the whole post.
 */
async function reportComment(sb, user, commentId, body) {
  enforceRateLimit(user.userId, "report");
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!REPORT_REASONS.includes(reason)) {
    throw err(400, "validation_failed", `reason must be one of: ${REPORT_REASONS.join(", ")}.`);
  }
  const userDetails = cleanOptionalText(body.details, REPORT_DETAILS_MAX - 60);
  const comment = mustData(await sb.from("post_comments").select("*").eq("id", commentId).maybeSingle(), "reportComment get");
  if (!comment || comment.status !== "public") throw err(404, "not_found", "Comment not found.");
  const post = await getPostRowOr404(sb, comment.post_id);
  const { blocked, muted } = await blockedMutedSets(sb, user.userId);
  if (!postVisibleTo(post, { requesterId: user.userId, isAdmin: false, blocked, muted })) {
    throw err(404, "not_found", "Comment not found.");
  }
  const details = `Comment ${commentId}:${userDetails ? ` ${userDetails}` : ""}`;
  const report = mustData(
    await sb.from("post_reports").insert({
      post_id: comment.post_id, reporter_id: user.userId, reported_id: comment.author_id,
      reason, details, status: "open",
    }).select("*").single(),
    "reportComment insert",
  );
  let commentHidden = false;
  if (reason === "child_safety") {
    mustData(await sb.from("post_comments").update({ status: "removed" }).eq("id", commentId), "reportComment hide");
    await recomputeCounts(sb, comment.post_id);
    commentHidden = true;
  }
  const emails = await loadEmails(sb, [user.userId, comment.author_id]);
  return json(201, { report: { ...reportToPublic(report, { emails, commentId }), commentHidden } });
}

async function blockUser(sb, user, username) {
  enforceRateLimit(user.userId, "block");
  const target = await resolveUserByUsername(sb, username);
  if (!target) throw err(404, "not_found", "User not found.");
  if (target.userId === user.userId) throw err(400, "validation_failed", "You cannot block yourself.");
  mustData(
    await sb.from("user_blocks").upsert({ blocker_id: user.userId, blocked_id: target.userId }, { onConflict: "blocker_id,blocked_id", ignoreDuplicates: true }),
    "blockUser upsert",
  );
  return json(200, { blocked: true, username: target.username });
}

async function unblockUser(sb, user, username) {
  const target = await resolveUserByUsername(sb, username);
  if (!target) throw err(404, "not_found", "User not found.");
  mustData(await sb.from("user_blocks").delete().eq("blocker_id", user.userId).eq("blocked_id", target.userId), "unblockUser delete");
  return json(200, { blocked: false, username: target.username });
}

async function muteUser(sb, user, username) {
  enforceRateLimit(user.userId, "block");
  const target = await resolveUserByUsername(sb, username);
  if (!target) throw err(404, "not_found", "User not found.");
  if (target.userId === user.userId) throw err(400, "validation_failed", "You cannot mute yourself.");
  mustData(
    await sb.from("user_mutes").upsert({ muter_id: user.userId, muted_id: target.userId }, { onConflict: "muter_id,muted_id", ignoreDuplicates: true }),
    "muteUser upsert",
  );
  return json(200, { muted: true, username: target.username });
}

async function unmuteUser(sb, user, username) {
  const target = await resolveUserByUsername(sb, username);
  if (!target) throw err(404, "not_found", "User not found.");
  mustData(await sb.from("user_mutes").delete().eq("muter_id", user.userId).eq("muted_id", target.userId), "unmuteUser delete");
  return json(200, { muted: false, username: target.username });
}

async function listBlocks(sb, user) {
  const rows = mustData(
    await sb.from("user_blocks").select("blocked_id, created_at").eq("blocker_id", user.userId).order("created_at", { ascending: false }),
    "listBlocks",
  );
  const ids = (rows || []).map((r) => r.blocked_id);
  const [emails, authors] = await Promise.all([loadEmails(sb, ids), loadAuthors(sb, ids)]);
  return json(200, {
    blocks: (rows || []).map((r) => ({
      userEmail: emails.get(r.blocked_id) ?? null,
      username: authors.get(r.blocked_id)?.username ?? null,
      displayName: authors.get(r.blocked_id)?.displayName ?? null,
      createdAt: toMs(r.created_at),
    })),
  });
}

async function listMutes(sb, user) {
  const rows = mustData(
    await sb.from("user_mutes").select("muted_id, created_at").eq("muter_id", user.userId).order("created_at", { ascending: false }),
    "listMutes",
  );
  const ids = (rows || []).map((r) => r.muted_id);
  const [emails, authors] = await Promise.all([loadEmails(sb, ids), loadAuthors(sb, ids)]);
  return json(200, {
    mutes: (rows || []).map((r) => ({
      userEmail: emails.get(r.muted_id) ?? null,
      username: authors.get(r.muted_id)?.username ?? null,
      displayName: authors.get(r.muted_id)?.displayName ?? null,
      createdAt: toMs(r.created_at),
    })),
  });
}

// ---------------------------------------------------------------------------
// Follows
// ---------------------------------------------------------------------------
async function followCounts(sb, userId) {
  const [followers, following] = await Promise.all([
    mustCount(sb, "user_follows", "followCounts followers", (q) => q.eq("followed_id", userId)),
    mustCount(sb, "user_follows", "followCounts following", (q) => q.eq("follower_id", userId)),
  ]);
  return { followerCount: followers, followingCount: following };
}

async function isBlockedEitherWay(sb, aId, bId) {
  const rows = mustData(
    await sb.from("user_blocks").select("blocker_id").or(`and(blocker_id.eq.${aId},blocked_id.eq.${bId}),and(blocker_id.eq.${bId},blocked_id.eq.${aId})`).limit(1),
    "isBlockedEitherWay",
  );
  return (rows || []).length > 0;
}

function followEntry(author, createdAt) {
  return {
    username: author?.username ?? null,
    displayName: author?.displayName ?? null,
    photoUrl: author?.photoUrl ?? null,
    verified: author?.verified === true,
    createdAt: toMs(createdAt),
  };
}

async function followUser(sb, user, username) {
  enforceRateLimit(user.userId, "follow");
  const target = await resolveUserByUsername(sb, username);
  if (!target) throw err(404, "not_found", "User not found.");
  if (target.userId === user.userId) throw err(400, "validation_failed", "You cannot follow yourself.");
  if (await isBlockedEitherWay(sb, user.userId, target.userId)) {
    throw err(400, "validation_failed", "You cannot follow this user.");
  }
  const preExisting = mustData(
    await sb.from("user_follows").select("follower_id").eq("follower_id", user.userId).eq("followed_id", target.userId).limit(1),
    "followUser preExisting",
  );
  const res = await sb.from("user_follows").upsert(
    { follower_id: user.userId, followed_id: target.userId },
    { onConflict: "follower_id,followed_id", ignoreDuplicates: true },
  ).select("follower_id");
  if (res.error) {
    console.error("community followUser:", res.error.message);
    throw err(500, "internal_error", "Something went wrong.");
  }
  const counts = await followCounts(sb, target.userId);
  return json(200, { followed: true, created: (preExisting || []).length === 0, username: target.username, ...counts });
}

async function unfollowUser(sb, user, username) {
  const target = await resolveUserByUsername(sb, username);
  if (!target) throw err(404, "not_found", "User not found.");
  if (target.userId === user.userId) throw err(400, "validation_failed", "You cannot unfollow yourself.");
  mustData(await sb.from("user_follows").delete().eq("follower_id", user.userId).eq("followed_id", target.userId), "unfollowUser delete");
  const counts = await followCounts(sb, target.userId);
  return json(200, { followed: false, username: target.username, ...counts });
}

async function getFollowStatus(sb, user, username) {
  const target = await resolveUserByUsername(sb, username);
  if (!target) throw err(404, "not_found", "User not found.");
  const rows = mustData(
    await sb.from("user_follows").select("follower_id").eq("follower_id", user.userId).eq("followed_id", target.userId).limit(1),
    "getFollowStatus",
  );
  const counts = await followCounts(sb, target.userId);
  return json(200, { username: target.username, following: (rows || []).length > 0, ...counts });
}

async function listFollowsPage(sb, column, otherColumn, userId, url, key) {
  const lim = parseLimit(url.searchParams.get("limit"));
  const cursor = decodeCursor(url.searchParams.get("cursor"));
  let q = sb.from("user_follows").select(`${otherColumn}, created_at`).eq(column, userId)
    .order("created_at", { ascending: false }).order(otherColumn, { ascending: false });
  if (cursor) {
    const iso = toIso(cursor.createdAt);
    q = q.or(`created_at.lt.${iso},and(created_at.eq.${iso},${otherColumn}.lt.${cursor.id})`);
  }
  const rows = mustData(await q.limit(lim + 1), "listFollowsPage");
  const page = (rows || []).slice(0, lim);
  const nextCursor = (rows || []).length > lim && page.length
    ? encodeCursor(toMs(page[page.length - 1].created_at), page[page.length - 1][otherColumn])
    : null;
  const total = await mustCount(sb, "user_follows", "listFollowsPage total", (qq) => qq.eq(column, userId));
  const authors = await loadAuthors(sb, page.map((r) => r[otherColumn]));
  return { entries: page.map((r) => followEntry(authors.get(r[otherColumn]), r.created_at)), total, nextCursor, key };
}

async function listFollowers(sb, user, username, url) {
  const target = await resolveUserByUsername(sb, username);
  if (!target) throw err(404, "not_found", "User not found.");
  const { entries, total, nextCursor } = await listFollowsPage(sb, "followed_id", "follower_id", target.userId, url);
  return json(200, { username: target.username, followers: entries, total, nextCursor });
}

async function listFollowing(sb, user, username, url) {
  const target = await resolveUserByUsername(sb, username);
  if (!target) throw err(404, "not_found", "User not found.");
  const { entries, total, nextCursor } = await listFollowsPage(sb, "follower_id", "followed_id", target.userId, url);
  return json(200, { username: target.username, following: entries, total, nextCursor });
}

async function listMyFollowers(sb, user, url) {
  const { entries, total, nextCursor } = await listFollowsPage(sb, "followed_id", "follower_id", user.userId, url);
  return json(200, { followers: entries, total, nextCursor });
}

async function listMyFollowing(sb, user, url) {
  const { entries, total, nextCursor } = await listFollowsPage(sb, "follower_id", "followed_id", user.userId, url);
  return json(200, { following: entries, total, nextCursor });
}

// ---------------------------------------------------------------------------
// Media upload + serve (Storage buckets community-images / community-videos)
// ---------------------------------------------------------------------------
async function uploadMedia(sb, db, user, req) {
  enforceRateLimit(user.userId, "media");
  let form;
  try {
    form = await req.formData();
  } catch {
    throw err(400, "validation_failed", "A multipart form with a `file` field is required.");
  }
  const files = form.getAll("file").filter((f) => f && typeof f.arrayBuffer === "function");
  if (!files.length) throw err(400, "validation_failed", "No file was uploaded (multipart field `file`).");
  if (files.length > MAX_FILES_PER_UPLOAD) {
    throw err(400, "validation_failed", `At most ${MAX_FILES_PER_UPLOAD} files per upload.`);
  }
  const now = Date.now();
  const results = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!bytes.length) throw err(400, "validation_failed", "File content is empty.");
    const detected = detectMediaType(bytes);
    if (!detected) {
      throw err(400, "validation_failed", "Only JPEG, PNG, WebP, GIF images and MP4, WebM, QuickTime videos are accepted.");
    }
    const cap = detected.kind === "image" ? IMAGE_MAX_BYTES : VIDEO_MAX_BYTES;
    if (bytes.length > cap) {
      throw err(400, "validation_failed", `${detected.kind === "image" ? "Images" : "Videos"} must be ${cap / (1024 * 1024)} MB or smaller.`);
    }
    const dims = detected.kind === "image" ? imageDimensions(bytes, detected.mime) : { width: null, height: null };
    // Row first (status 'pending'), then the bytes — the Storage
    // insert policy keys the object path off the media row.
    const row = mustData(
      await sb.from("community_media").insert({
        uploader_id: user.userId,
        filename: cleanFilename(file.name),
        mime: detected.mime,
        kind: detected.kind,
        size_bytes: bytes.length,
        status: "pending",
        width: dims.width,
        height: dims.height,
        duration_s: null,
        thumbnail: null,
      }).select("*").single(),
      "uploadMedia insert",
    );
    const storagePath = `${row.id}/${row.id}.${detected.ext}`;
    const bucket = bucketForKind(detected.kind);
    const { error: uploadError } = await sb.storage.from(bucket).upload(
      storagePath,
      new Blob([bytes], { type: detected.mime }),
      { contentType: detected.mime, upsert: false },
    );
    if (uploadError) {
      // No half-stored row pretending to be a valid upload.
      try { await sb.from("community_media").delete().eq("id", row.id); } catch { /* best-effort */ }
      console.error("community uploadMedia storage:", uploadError.message);
      throw err(500, "storage_error", "Media storage failed — please try again.");
    }
    mustData(await sb.from("community_media").update({ storage_path: storagePath }).eq("id", row.id), "uploadMedia path");
    // HONEST CHECKS (no scanner on this path): magic-byte type +
    // size were verified; no nsfw image scan, no ffprobe and no
    // thumbnail/transcode ran. The item stays 'pending' for manual
    // admin review (approveMedia) — it is never auto-published.
    const checks = { typeChecked: true, sizeChecked: true, probed: false, thumbnail: false, transcoded: false, nsfw: { checked: false, reason: "nsfw_unavailable" } };
    const media = { ...mediaToPublic({ ...row, storage_path: storagePath }), checks };
    results.push({ media, mediaId: row.id, url: media.url, kind: detected.kind, status: "pending", mime: detected.mime, size: bytes.length, width: dims.width, height: dims.height, durationS: null, thumbnailUrl: null, createdAt: toMs(row.created_at), checks });
  }
  if (results.length === 1) {
    // Flat contract shape (Main): {mediaId, url, kind, status, ...}
    // plus the `media` object the frontend also reads.
    return json(201, { ...results[0], media: results[0].media });
  }
  return json(201, { media: results.map((r) => r.media), mediaIds: results.map((r) => r.mediaId), count: results.length });
}

/**
 * Serve one media item. Auth is OPTIONAL here (unlike every other
 * route): a public post's ready media is viewable without signing in,
 * exactly as in Main. The access check runs on EVERY request and the
 * answer is a 302 to a short-lived signed URL — never the bytes, never
 * a stable public URL — with Cache-Control: private, no-store on the
 * redirect, so a later unpublish/remove/quarantine is honoured on the
 * next request instead of serving a cached copy.
 */
async function serveMediaInner(req, clients, sb, mediaId, thumbnail) {
  // Optional auth: a valid JWT identifies owner/admin for pending
  // media; an absent/invalid token means anonymous (public only).
  let requester = null;
  try {
    requester = await requireAuth(req, clients.auth, clients.db);
  } catch {
    requester = null;
  }
  const row = mustData(await sb.from("community_media").select("*").eq("id", mediaId).maybeSingle(), "serveMedia get");
  if (!row) throw err(404, "not_found", "Media not found.");
  if (row.status === "quarantined" || row.status === "removed") throw err(404, "not_found", "Media not found.");
  const isOwner = !!requester && requester.userId === row.uploader_id;
  const isAdmin = !!requester && requester.isAdmin;
  let publicOk = false;
  if (row.status === "ready" && row.post_id) {
    const post = mustData(await sb.from("community_posts").select("status").eq("id", row.post_id).maybeSingle(), "serveMedia post");
    publicOk = !!post && post.status === "public";
  }
  if (!publicOk && !isOwner && !isAdmin) throw err(404, "not_found", "Media not found.");
  if (!row.storage_path) throw err(404, "not_found", "Media not found.");
  if (thumbnail) {
    if (row.kind !== "image") {
      // Video thumbnails need ffmpeg (unavailable here) and none was
      // generated at upload; the original is served only via /file.
      throw err(501, "thumbnail_unavailable", "Video thumbnails are not available on this path.");
    }
    // No separate thumbnail file exists (no ffmpeg at upload): the
    // signed original is the thumbnail. Documented, not hidden.
  }
  const { data: signed, error } = await sb.storage.from(bucketForKind(row.kind)).createSignedUrl(row.storage_path, SIGNED_URL_TTL_SECONDS);
  if (error || !signed?.signedUrl) {
    console.error("community serveMedia signedUrl:", error?.message);
    throw err(500, "internal_error", "Media could not be served.");
  }
  return new Response(null, {
    status: 302,
    headers: { ...CORS_HEADERS, Location: signed.signedUrl, "Cache-Control": "private, no-store" },
  });
}

// ---------------------------------------------------------------------------
// Moderation (admin) + appeals
// ---------------------------------------------------------------------------
function parseCommentReportDetails(details) {
  // Comment reports store "Comment <uuid>: <user details>" (see
  // reportComment — post_reports has no comment_id column).
  if (typeof details !== "string") return { commentId: null, details: null };
  const m = details.match(/^Comment ([0-9a-fA-F-]{36}): ?(.*)$/s);
  if (!m) return { commentId: null, details: details || null };
  return { commentId: m[1], details: m[2] || null };
}

async function listOpenReports(sb) {
  const rows = mustData(
    await sb.from("post_reports").select("*").eq("status", "open").order("created_at", { ascending: true }).limit(ADMIN_PAGE_DEFAULT),
    "listOpenReports",
  );
  // Child-safety first, then oldest first (Main's listOpenReports).
  const sorted = [...(rows || [])].sort((a, b) => {
    const ac = a.reason === "child_safety" ? 0 : 1;
    const bc = b.reason === "child_safety" ? 0 : 1;
    if (ac !== bc) return ac - bc;
    return (toMs(a.created_at) ?? 0) - (toMs(b.created_at) ?? 0) || (a.id < b.id ? -1 : 1);
  });
  const postIds = [...new Set(sorted.map((r) => r.post_id).filter(Boolean))];
  const posts = postIds.length
    ? mustData(await sb.from("community_posts").select("id, author_id, status, text").in("id", postIds), "listOpenReports posts")
    : [];
  const postById = new Map((posts || []).map((p) => [p.id, p]));
  const userIds = [...new Set([
    ...sorted.map((r) => r.reporter_id),
    ...sorted.map((r) => r.reported_id),
    ...sorted.map((r) => r.resolved_by),
    ...(posts || []).map((p) => p.author_id),
  ].filter(Boolean))];
  const emails = await loadEmails(sb, userIds);
  return json(200, {
    reports: sorted.map((r) => {
      const post = r.post_id ? postById.get(r.post_id) : null;
      const parsed = parseCommentReportDetails(r.details);
      return {
        ...reportToPublic(r, { emails, commentId: parsed.commentId, details: parsed.details }),
        postAuthorEmail: post ? emails.get(post.author_id) ?? null : null,
        postStatus: post?.status ?? null,
        postExcerpt: post ? excerpt(post.text) : null,
      };
    }),
  });
}

async function listDecisions(sb, url) {
  const lim = parseAdminLimit(url.searchParams.get("limit"));
  const rows = mustData(
    await sb.from("moderation_decisions").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }).limit(lim),
    "listDecisions",
  );
  const reportIds = [...new Set((rows || []).map((r) => r.report_id).filter(Boolean))];
  const postIds = [...new Set((rows || []).map((r) => r.post_id).filter(Boolean))];
  const [reports, posts, emails] = await Promise.all([
    reportIds.length ? mustData(await sb.from("post_reports").select("id, reason").in("id", reportIds), "listDecisions reports") : [],
    postIds.length ? mustData(await sb.from("community_posts").select("id, text").in("id", postIds), "listDecisions posts") : [],
    loadEmails(sb, (rows || []).map((r) => r.admin_id)),
  ]);
  const reportById = new Map((reports || []).map((r) => [r.id, r]));
  const postById = new Map((posts || []).map((p) => [p.id, p]));
  return json(200, {
    decisions: (rows || []).map((r) => ({
      id: r.id,
      reportId: r.report_id ?? null,
      postId: r.post_id ?? null,
      adminEmail: emails.get(r.admin_id) ?? null,
      action: r.action,
      reason: r.reason ?? null,
      createdAt: toMs(r.created_at),
      reportReason: r.report_id ? reportById.get(r.report_id)?.reason ?? null : null,
      postExcerpt: r.post_id ? excerpt(postById.get(r.post_id)?.text) : null,
    })),
  });
}

async function decideReport(sb, db, user, reportId, action, body) {
  if (!MODERATION_ACTIONS.includes(action)) {
    throw err(400, "validation_failed", `action must be one of: ${MODERATION_ACTIONS.join(", ")}.`);
  }
  const report = mustData(await sb.from("post_reports").select("*").eq("id", reportId).maybeSingle(), "decideReport get");
  if (!report) throw err(404, "not_found", "Report not found.");
  if (report.status !== "open") throw err(400, "validation_failed", "This report is already closed.");
  const reason = cleanOptionalText(body.reason, REPORT_DETAILS_MAX);
  const now = Date.now();
  const post = report.post_id ? mustData(await sb.from("community_posts").select("*").eq("id", report.post_id).maybeSingle(), "decideReport post") : null;
  let newPostStatus = post ? post.status : null;
  if (post) {
    if (action === "remove") newPostStatus = "removed";
    else if (action === "restrict") newPostStatus = "pending";
    else if (action === "approve" && post.status === "pending") newPostStatus = "public";
    else if (action === "restore") newPostStatus = "public";
    if (newPostStatus !== post.status) {
      mustData(await sb.from("community_posts").update({ status: newPostStatus, updated_at: toIso(now) }).eq("id", post.id), "decideReport postStatus");
    }
    if (action === "remove") {
      // Evidence retention: media rows are marked removed; the FILES
      // are kept. 'quarantined' media is EXCLUDED — quarantine is
      // terminal, and a later restore must never re-publish it
      // sight-unseen (Main's SAFETY FIX, 27 Nov 2026).
      mustData(
        await sb.from("community_media").update({ status: "removed" }).eq("post_id", post.id).neq("status", "removed").neq("status", "quarantined"),
        "decideReport mediaRemove",
      );
    }
    if (action === "restore" || (action === "approve" && newPostStatus === "public")) {
      mustData(
        await sb.from("community_media").update({ status: "ready" }).eq("post_id", post.id).eq("status", "removed"),
        "decideReport mediaRestore",
      );
    }
  }
  const decision = mustData(
    await sb.from("moderation_decisions").insert({
      report_id: report.id, post_id: report.post_id ?? null,
      admin_id: user.userId, action, reason,
    }).select("*").single(),
    "decideReport decision",
  );
  mustData(
    await sb.from("post_reports").update({ status: "actioned", resolved_at: toIso(now), resolved_by: user.userId }).eq("id", report.id),
    "decideReport close",
  );
  await auditBestEffort(db, user.email, `community.moderation.${action}`, report.post_id ? `post:${report.post_id}` : `report:${report.id}`, {
    decisionId: decision.id, action, postStatus: newPostStatus, reason,
  });
  const emails = await loadEmails(sb, [report.reporter_id, report.reported_id, user.userId, post?.author_id].filter(Boolean));
  const freshReport = mustData(await sb.from("post_reports").select("*").eq("id", report.id).maybeSingle(), "decideReport fresh");
  const parsed = parseCommentReportDetails(freshReport.details);
  return json(200, {
    decision: {
      id: decision.id, reportId: decision.report_id, postId: decision.post_id,
      adminEmail: user.email, action: decision.action, reason: decision.reason ?? null,
      createdAt: toMs(decision.created_at),
    },
    report: reportToPublic(freshReport, { emails, commentId: parsed.commentId, details: parsed.details }),
    postAuthorEmail: post ? emails.get(post.author_id) ?? null : (emails.get(report.reported_id) ?? null),
    postStatus: newPostStatus,
  });
}

async function appealsWithContext(sb, appealRows) {
  const decisionIds = [...new Set((appealRows || []).map((a) => a.decision_id).filter(Boolean))];
  const reportIds = [...new Set((appealRows || []).map((a) => a.report_id).filter(Boolean))];
  const postIds = [...new Set((appealRows || []).map((a) => a.post_id).filter(Boolean))];
  const [decisions, reports, posts] = await Promise.all([
    decisionIds.length ? mustData(await sb.from("moderation_decisions").select("id, action").in("id", decisionIds), "appeals decisions") : [],
    reportIds.length ? mustData(await sb.from("post_reports").select("id, reason").in("id", reportIds), "appeals reports") : [],
    postIds.length ? mustData(await sb.from("community_posts").select("id, text").in("id", postIds), "appeals posts") : [],
  ]);
  const decisionById = new Map((decisions || []).map((d) => [d.id, d]));
  const reportById = new Map((reports || []).map((r) => [r.id, r]));
  const postById = new Map((posts || []).map((p) => [p.id, p]));
  const userIds = [...new Set([
    ...(appealRows || []).map((a) => a.appellant_id),
    ...(appealRows || []).map((a) => a.resolved_by),
  ].filter(Boolean))];
  const emails = await loadEmails(sb, userIds);
  return (appealRows || []).map((a) => ({
    id: a.id,
    decisionId: a.decision_id,
    reportId: a.report_id ?? null,
    postId: a.post_id ?? null,
    appellantEmail: emails.get(a.appellant_id) ?? null,
    reason: a.reason,
    status: a.status,
    createdAt: toMs(a.created_at),
    resolvedAt: toMs(a.resolved_at),
    resolvedBy: emails.get(a.resolved_by) ?? null,
    resolutionReason: a.resolution_reason ?? null,
    decisionAction: decisionById.get(a.decision_id)?.action ?? null,
    reportReason: a.report_id ? reportById.get(a.report_id)?.reason ?? null : null,
    postExcerpt: a.post_id ? excerpt(postById.get(a.post_id)?.text) : null,
  }));
}

async function submitAppeal(sb, db, user, body) {
  enforceRateLimit(user.userId, "appeal");
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!reason || reason.length > APPEAL_REASON_MAX) {
    throw err(400, "validation_failed", "An appeal needs a short reason (1–1000 characters).");
  }
  const decisionId = typeof body.decisionId === "string" ? body.decisionId : null;
  const decision = decisionId
    ? mustData(await sb.from("moderation_decisions").select("*").eq("id", decisionId).maybeSingle(), "submitAppeal decision")
    : null;
  if (!decision) throw err(404, "not_found", "Moderation decision not found.");
  if (!APPEALABLE_ACTIONS.includes(decision.action)) {
    throw err(400, "validation_failed", `Only 'remove' / 'restrict' decisions can be appealed (this decision is '${decision.action}').`);
  }
  if (!decision.post_id) throw err(400, "validation_failed", "This decision has no post attached, so there is nothing to appeal.");
  const post = mustData(await sb.from("community_posts").select("*").eq("id", decision.post_id).maybeSingle(), "submitAppeal post");
  if (!post) throw err(404, "not_found", "The appealed post no longer exists.");
  if (post.author_id !== user.userId) throw err(403, "forbidden", "Only the author of the post can appeal this decision.");
  const existing = mustData(
    await sb.from("moderation_appeals").select("id, status").eq("decision_id", decision.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    "submitAppeal existing",
  );
  if (existing && existing.status === "pending") {
    throw err(400, "validation_failed", "An appeal for this decision is already waiting for review.");
  }
  if (existing) throw err(400, "validation_failed", "This decision has already been appealed and decided.");
  const now = Date.now();
  const inserted = mustData(
    await sb.from("moderation_appeals").insert({
      decision_id: decision.id, report_id: decision.report_id ?? null,
      post_id: decision.post_id, appellant_id: user.userId, reason, status: "pending",
    }).select("*").single(),
    "submitAppeal insert",
  );
  const id = inserted.id;
  await auditBestEffort(db, user.email, "community.appeal.submit", `appeal:${id}`, { decisionId: decision.id, decisionAction: decision.action, postStatus: post.status });
  const [appeal] = await appealsWithContext(sb, [inserted]);
  return json(201, { appeal });
}

async function listMyAppeals(sb, user, url) {
  const lim = parseAdminLimit(url.searchParams.get("limit"));
  const rows = mustData(
    await sb.from("moderation_appeals").select("*").eq("appellant_id", user.userId).order("created_at", { ascending: false }).limit(lim),
    "listMyAppeals",
  );
  return json(200, { appeals: await appealsWithContext(sb, rows || []) });
}

async function listAppeals(sb, url) {
  const status = url.searchParams.get("status");
  const lim = parseAdminLimit(url.searchParams.get("limit"));
  let q = sb.from("moderation_appeals").select("*");
  if (status && APPEAL_STATUSES.includes(status)) q = q.eq("status", status);
  const rows = mustData(await q.limit(lim), "listAppeals");
  // Pending first (oldest first), then decided newest first (Main's listAppeals).
  const sorted = [...(rows || [])].sort((a, b) => {
    const ap = a.status === "pending" ? 0 : 1;
    const bp = b.status === "pending" ? 0 : 1;
    if (ap !== bp) return ap - bp;
    const d = (toMs(a.created_at) ?? 0) - (toMs(b.created_at) ?? 0);
    return a.status === "pending" ? d : -d;
  });
  return json(200, { appeals: await appealsWithContext(sb, sorted) });
}

async function decideAppeal(sb, db, user, appealId, outcome, body) {
  if (!APPEAL_OUTCOMES.includes(outcome)) {
    throw err(400, "validation_failed", `outcome must be one of: ${APPEAL_OUTCOMES.join(", ")}.`);
  }
  const appeal = mustData(await sb.from("moderation_appeals").select("*").eq("id", appealId).maybeSingle(), "decideAppeal get");
  if (!appeal) throw err(404, "not_found", "Appeal not found.");
  if (appeal.status !== "pending") throw err(400, "validation_failed", "This appeal has already been decided.");
  const reason = cleanOptionalText(body.reason, REPORT_DETAILS_MAX);
  const now = Date.now();
  const post = appeal.post_id
    ? mustData(await sb.from("community_posts").select("*").eq("id", appeal.post_id).maybeSingle(), "decideAppeal post")
    : null;
  let postStatus = post ? post.status : null;
  let restored = false;
  if (outcome === "overturn" && post) {
    // Guard (a): quarantined media must never be restored through an
    // appeal — there is no viewing pipeline and an admin must never
    // publish flagged media sight-unseen.
    const quarantined = mustData(
      await sb.from("community_media").select("id").eq("post_id", post.id).eq("status", "quarantined").limit(1),
      "decideAppeal guardA",
    );
    if (quarantined && quarantined.length) {
      throw err(400, "validation_failed", "Cannot restore: quarantined media is attached to this post. Resolve the quarantine first.");
    }
    // Guard (b): another open child-safety report still waits.
    const openChildSafety = mustData(
      await sb.from("post_reports").select("id").eq("post_id", post.id).eq("reason", "child_safety").eq("status", "open").limit(1),
      "decideAppeal guardB",
    );
    if (openChildSafety && openChildSafety.length) {
      throw err(400, "validation_failed", "Cannot restore: an open child-safety report for this post is still waiting for review.");
    }
    if (post.status === "removed" || post.status === "pending") {
      mustData(await sb.from("community_posts").update({ status: "public", updated_at: toIso(now) }).eq("id", post.id), "decideAppeal restorePost");
      mustData(await sb.from("community_media").update({ status: "ready" }).eq("post_id", post.id).eq("status", "removed"), "decideAppeal restoreMedia");
      postStatus = "public";
      restored = true;
      mustData(
        await sb.from("moderation_decisions").insert({
          report_id: appeal.report_id ?? null, post_id: post.id,
          admin_id: user.userId, action: "restore", reason: reason ?? `Appeal ${appeal.id} overturned.`,
        }).select("id").single(),
        "decideAppeal restoreDecision",
      );
    }
  }
  const newStatus = outcome === "overturn" ? "overturned" : "upheld";
  mustData(
    await sb.from("moderation_appeals").update({
      status: newStatus, resolved_at: toIso(now), resolved_by: user.userId, resolution_reason: reason,
    }).eq("id", appeal.id),
    "decideAppeal update",
  );
  await auditBestEffort(db, user.email, `community.appeal.${outcome}`, `appeal:${appeal.id}`, {
    appealStatus: newStatus, postStatus, restored, reason,
  });
  const [appealOut] = await appealsWithContext(sb, [{ ...appeal, status: newStatus, resolved_at: toIso(now), resolved_by: user.userId, resolution_reason: reason }]);
  const emails = await loadEmails(sb, [appeal.appellant_id]);
  return json(200, { appeal: appealOut, postStatus, restored, appellantEmail: emails.get(appeal.appellant_id) ?? null, postId: appeal.post_id ?? null });
}

async function listMyDecisions(sb, user, url) {
  const lim = parseAdminLimit(url.searchParams.get("limit"));
  const myPosts = mustData(
    await sb.from("community_posts").select("id").eq("author_id", user.userId).limit(500),
    "listMyDecisions posts",
  );
  const postIds = (myPosts || []).map((p) => p.id);
  if (!postIds.length) return json(200, { decisions: [] });
  const rows = mustData(
    await sb.from("moderation_decisions").select("*").in("post_id", postIds).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(lim),
    "listMyDecisions",
  );
  const decisionIds = (rows || []).map((r) => r.id);
  const reportIds = [...new Set((rows || []).map((r) => r.report_id).filter(Boolean))];
  const [reports, posts, appeals] = await Promise.all([
    reportIds.length ? mustData(await sb.from("post_reports").select("id, reason").in("id", reportIds), "listMyDecisions reports") : [],
    mustData(await sb.from("community_posts").select("id, text").in("id", postIds), "listMyDecisions postText"),
    decisionIds.length ? mustData(await sb.from("moderation_appeals").select("*").in("decision_id", decisionIds), "listMyDecisions appeals") : [],
  ]);
  const reportById = new Map((reports || []).map((r) => [r.id, r]));
  const postById = new Map((posts || []).map((p) => [p.id, p]));
  const appealByDecision = new Map((appeals || []).map((a) => [a.decision_id, a]));
  return json(200, {
    decisions: (rows || []).map((r) => {
      const appeal = appealByDecision.get(r.id);
      return {
        id: r.id,
        reportId: r.report_id ?? null,
        postId: r.post_id ?? null,
        action: r.action,
        reason: r.reason ?? null,
        createdAt: toMs(r.created_at),
        reportReason: r.report_id ? reportById.get(r.report_id)?.reason ?? null : null,
        postExcerpt: r.post_id ? excerpt(postById.get(r.post_id)?.text) : null,
        appealable: APPEALABLE_ACTIONS.includes(r.action) && !appeal,
        appealId: appeal?.id ?? null,
        appealStatus: appeal?.status ?? null,
        appealCreatedAt: toMs(appeal?.created_at),
        appealResolvedAt: toMs(appeal?.resolved_at),
      };
    }),
  });
}

async function listPendingMedia(sb) {
  const rows = mustData(
    await sb.from("community_media").select("*").eq("status", "pending").order("created_at", { ascending: true }).limit(ADMIN_PAGE_DEFAULT),
    "listPendingMedia",
  );
  const postIds = [...new Set((rows || []).map((r) => r.post_id).filter(Boolean))];
  const posts = postIds.length
    ? mustData(await sb.from("community_posts").select("id, author_id, status, text").in("id", postIds), "listPendingMedia posts")
    : [];
  const postById = new Map((posts || []).map((p) => [p.id, p]));
  const emails = await loadEmails(sb, [
    ...(rows || []).map((r) => r.uploader_id),
    ...(posts || []).map((p) => p.author_id),
  ]);
  return json(200, {
    media: (rows || []).map((r) => {
      const post = r.post_id ? postById.get(r.post_id) : null;
      return {
        id: r.id,
        postId: r.post_id ?? null,
        kind: r.kind,
        mime: r.mime,
        size: r.size_bytes ?? null,
        width: r.width ?? null,
        height: r.height ?? null,
        durationS: r.duration_s ?? null,
        uploaderEmail: emails.get(r.uploader_id) ?? null,
        postAuthorEmail: post ? emails.get(post.author_id) ?? null : null,
        postStatus: post?.status ?? null,
        postExcerpt: post ? excerpt(post.text) : null,
        createdAt: toMs(r.created_at),
      };
    }),
  });
}

async function approveMedia(sb, db, user, mediaId) {
  const media = mustData(await sb.from("community_media").select("*").eq("id", mediaId).maybeSingle(), "approveMedia get");
  if (!media) throw err(404, "not_found", "Media not found.");
  if (media.status !== "pending") {
    throw err(400, "validation_failed", `Only pending media can be approved (this item is '${media.status}').`);
  }
  const now = Date.now();
  mustData(await sb.from("community_media").update({ status: "ready" }).eq("id", mediaId), "approveMedia update");
  let postStatus = null;
  let postAuthorEmail = null;
  if (media.post_id) {
    const post = mustData(await sb.from("community_posts").select("*").eq("id", media.post_id).maybeSingle(), "approveMedia post");
    if (post) {
      postStatus = post.status;
      const emails = await loadEmails(sb, [post.author_id]);
      postAuthorEmail = emails.get(post.author_id) ?? null;
      if (post.status === "pending") {
        const textFlagged = moderateText(post.text ?? "").flagged;
        const stillPending = mustData(
          await sb.from("community_media").select("id").eq("post_id", media.post_id).neq("status", "ready").limit(1),
          "approveMedia stillPending",
        );
        if (!textFlagged && (!stillPending || stillPending.length === 0)) {
          mustData(await sb.from("community_posts").update({ status: "public", updated_at: toIso(now) }).eq("id", media.post_id), "approveMedia publish");
          postStatus = "public";
        }
      }
    }
  }
  await auditBestEffort(db, user.email, "community.media.approve", `media:${mediaId}`, { status: "ready", postId: media.post_id ?? null, postStatus });
  return json(200, { approved: true, mediaId, postId: media.post_id ?? null, postStatus, postAuthorEmail });
}

async function quarantineMedia(sb, db, user, mediaId, body) {
  const media = mustData(await sb.from("community_media").select("*").eq("id", mediaId).maybeSingle(), "quarantineMedia get");
  if (!media) throw err(404, "not_found", "Media not found.");
  const now = Date.now();
  mustData(await sb.from("community_media").update({ status: "quarantined" }).eq("id", mediaId), "quarantineMedia update");
  if (media.post_id) {
    mustData(
      await sb.from("community_posts").update({ status: "pending", updated_at: toIso(now) }).eq("id", media.post_id).eq("status", "public"),
      "quarantineMedia hidePost",
    );
  }
  // Evidence hash, best-effort: download the stored bytes and SHA-256
  // them (Web Crypto). A failure leaves sha256 null — quarantine still
  // proceeds; the bytes themselves are never logged or returned.
  let fileSha256 = typeof body.sha256 === "string" ? body.sha256 : null;
  if (!fileSha256 && media.storage_path) {
    try {
      const { data: blob, error } = await sb.storage.from(bucketForKind(media.kind)).download(media.storage_path);
      if (!error && blob) {
        const buf = await blob.arrayBuffer();
        const digest = await crypto.subtle.digest("SHA-256", buf);
        fileSha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
      }
    } catch { /* hash is best-effort; quarantine still proceeds */ }
  }
  await auditBestEffort(db, user.email, "community.media.quarantine", `media:${mediaId}`, { postId: media.post_id ?? null, sha256: fileSha256 ?? null });
  const post = media.post_id
    ? mustData(await sb.from("community_posts").select("author_id").eq("id", media.post_id).maybeSingle(), "quarantineMedia postAuthor")
    : null;
  const report = mustData(
    await sb.from("post_reports").insert({
      post_id: media.post_id ?? null, reporter_id: user.userId,
      reported_id: post?.author_id ?? media.uploader_id,
      reason: "child_safety",
      details: "Quarantined media — hash recorded for evidence; no viewing pipeline.",
      status: "open",
    }).select("id").single(),
    "quarantineMedia report",
  );
  return json(200, { quarantined: true, reportId: report.id, sha256: fileSha256 ?? null });
}

// ---------------------------------------------------------------------------
// Verification (admin)
// ---------------------------------------------------------------------------
async function listVerified(sb) {
  const badges = mustData(
    await sb.from("verification_badges").select("*").is("revoked_at", null).order("granted_at", { ascending: false }),
    "listVerified badges",
  );
  const audit = mustData(
    await sb.from("verification_audit").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }).limit(ADMIN_PAGE_DEFAULT),
    "listVerified audit",
  );
  const userIds = [...new Set([
    ...(badges || []).map((b) => b.user_id),
    ...(badges || []).map((b) => b.granted_by),
    ...(audit || []).map((a) => a.user_id),
    ...(audit || []).map((a) => a.admin_id),
  ].filter(Boolean))];
  const [emails, authors] = await Promise.all([loadEmails(sb, userIds), loadAuthors(sb, userIds)]);
  return json(200, {
    verified: (badges || []).map((b) => ({
      userEmail: emails.get(b.user_id) ?? "",
      username: authors.get(b.user_id)?.username ?? null,
      displayName: authors.get(b.user_id)?.displayName ?? null,
      verified: true,
      grantedBy: emails.get(b.granted_by) ?? null,
      grantedAt: toMs(b.granted_at),
      revokedBy: null,
      revokedAt: null,
      reason: b.reason ?? null,
    })),
    history: (audit || []).map((a) => ({
      id: a.id,
      userEmail: emails.get(a.user_id) ?? "",
      adminEmail: emails.get(a.admin_id) ?? null,
      action: a.action,
      reason: a.reason ?? null,
      createdAt: toMs(a.created_at),
    })),
  });
}

async function grantBadge(sb, db, user, email, body) {
  const clean = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!clean) throw err(400, "validation_failed", "A valid user email is required.");
  const target = mustData(await sb.from("profiles").select("id, email").ilike("email", escapeIlike(clean)).maybeSingle(), "grantBadge user");
  if (!target) throw err(404, "not_found", "User not found.");
  const reason = cleanOptionalText(body?.reason, VERIFICATION_REASON_MAX);
  const existing = mustData(
    await sb.from("verification_badges").select("*").eq("user_id", target.id).is("revoked_at", null).order("granted_at", { ascending: false }).limit(1).maybeSingle(),
    "grantBadge existing",
  );
  if (existing) {
    const emails = await loadEmails(sb, [target.id, existing.granted_by]);
    return json(200, {
      granted: false,
      badge: { userEmail: emails.get(target.id) ?? target.email, grantedBy: emails.get(existing.granted_by) ?? null, grantedAt: toMs(existing.granted_at), reason: existing.reason ?? null },
      email: target.email,
    });
  }
  const badge = mustData(
    await sb.from("verification_badges").insert({
      user_id: target.id, granted_by: user.userId, reason,
    }).select("*").single(),
    "grantBadge insert",
  );
  mustData(
    await sb.from("verification_audit").insert({
      user_id: target.id, admin_id: user.userId, action: "grant", reason,
    }).select("id").single(),
    "grantBadge audit",
  );
  await auditBestEffort(db, user.email, "community.verification.grant", `user:${target.email}`, { granted: true, reason });
  return json(200, {
    granted: true,
    badge: { userEmail: target.email, grantedBy: user.email, grantedAt: toMs(badge.granted_at), reason: badge.reason ?? null },
    email: target.email,
  });
}

async function revokeBadge(sb, db, user, email, body) {
  const clean = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!clean) throw err(400, "validation_failed", "A valid user email is required.");
  const target = mustData(await sb.from("profiles").select("id, email").ilike("email", escapeIlike(clean)).maybeSingle(), "revokeBadge user");
  if (!target) throw err(404, "not_found", "User not found.");
  const reason = cleanOptionalText(body?.reason, VERIFICATION_REASON_MAX);
  const existing = mustData(
    await sb.from("verification_badges").select("*").eq("user_id", target.id).is("revoked_at", null).order("granted_at", { ascending: false }).limit(1).maybeSingle(),
    "revokeBadge existing",
  );
  if (!existing) return json(200, { revoked: false, badge: null, email: target.email });
  const now = Date.now();
  mustData(
    await sb.from("verification_badges").update({ revoked_at: toIso(now), reason }).eq("user_id", target.id).is("revoked_at", null),
    "revokeBadge update",
  );
  mustData(
    await sb.from("verification_audit").insert({
      user_id: target.id, admin_id: user.userId, action: "revoke", reason,
    }).select("id").single(),
    "revokeBadge audit",
  );
  await auditBestEffort(db, user.email, "community.verification.revoke", `user:${target.email}`, { revoked: true, reason });
  const emails = await loadEmails(sb, [existing.granted_by]);
  return json(200, {
    revoked: true,
    badge: { userEmail: target.email, grantedBy: emails.get(existing.granted_by) ?? null, grantedAt: toMs(existing.granted_at), reason: existing.reason ?? null },
    email: target.email,
  });
}

// ---------------------------------------------------------------------------
// Router — the rest path after /functions/v1/community (or /admin).
// ---------------------------------------------------------------------------
function restPath(req) {
  const url = new URL(req.url);
  let p = url.pathname.replace(/^\/functions\/v1\/?/, "");
  p = p.replace(/^(community|admin)\/?/, "");
  return p.replace(/^\/+|\/+$/g, "");
}

export async function handleCommunity(req, clients) {
  try {
    return await handleCommunityInner(req, clients);
  } catch (e) {
    return errorResponse(e);
  }
}

async function handleCommunityInner(req, clients) {
  const url = new URL(req.url);
  const suffix = restPath(req);
  const sb = serviceClient(clients);
  const db = clients.db;

  // SSE realtime is not available on Edge Functions (request/response
  // only). The frontend already has manual Refresh as fallback.
  if (suffix === "realtime") {
    throw err(501, "realtime_unavailable", "Realtime updates are not available on this path — use Refresh.");
  }

  // Media serve: public when ready + post public; auth is optional
  // (anonymous viewers get public media only — see serveMediaInner).
  const mediaServe = suffix.match(/^media\/([^/]+)\/(file|thumbnail)$/);
  if (mediaServe) {
    if (req.method !== "GET") return methodNotAllowed("GET");
    return serveMediaInner(req, clients, sb, decodeURIComponent(mediaServe[1]), mediaServe[2] === "thumbnail");
  }

  // Everything else needs a signed-in session (S-1 suspension applies).
  const user = await requireAuth(req, clients.auth, clients.db);
  const method = req.method;
  const readBody = () => readJson(req);

  // --- Media upload ---
  if (suffix === "media") {
    if (method !== "POST") return methodNotAllowed("POST");
    return uploadMedia(sb, db, user, req);
  }

  // --- Feed + single post ---
  if (suffix === "posts") {
    if (method === "GET") return listPosts(sb, user, url);
    if (method === "POST") return createPost(sb, db, user, await readBody());
    return methodNotAllowed("GET, POST");
  }

  // --- Own lists ---
  if (suffix === "me/bookmarks" && method === "GET") return listBookmarks(sb, user, url);
  if (suffix === "me/blocks" && method === "GET") return listBlocks(sb, user);
  if (suffix === "me/mutes" && method === "GET") return listMutes(sb, user);
  if (suffix === "me/followers" && method === "GET") return listMyFollowers(sb, user, url);
  if (suffix === "me/following" && method === "GET") return listMyFollowing(sb, user, url);
  if (suffix.startsWith("me/")) return methodNotAllowed("GET");

  // --- Moderation appeals (user side) ---
  if (suffix === "moderation/appeals") {
    if (method === "POST") return submitAppeal(sb, db, user, await readBody());
    if (method === "GET") {
      requireAdminUser(user);
      return listAppeals(sb, url);
    }
    return methodNotAllowed("GET, POST");
  }
  if (suffix === "moderation/appeals/mine" && method === "GET") return listMyAppeals(sb, user, url);
  if (suffix === "moderation/decisions/mine" && method === "GET") return listMyDecisions(sb, user, url);

  // --- Admin: moderation queue / decisions / pending media ---
  if (suffix === "moderation/reports" && method === "GET") {
    requireAdminUser(user);
    return listOpenReports(sb);
  }
  const decideMatch = suffix.match(/^moderation\/reports\/([^/]+)\/(approve|remove|restrict|restore)$/);
  if (decideMatch) {
    requireAdminUser(user);
    if (method !== "POST") return methodNotAllowed("POST");
    return decideReport(sb, db, user, decodeURIComponent(decideMatch[1]), decideMatch[2], await readBody());
  }
  if (suffix === "moderation/decisions" && method === "GET") {
    requireAdminUser(user);
    return listDecisions(sb, url);
  }
  if (suffix === "moderation/pending-media" && method === "GET") {
    requireAdminUser(user);
    return listPendingMedia(sb);
  }
  const mediaApproveMatch = suffix.match(/^moderation\/media\/([^/]+)\/approve$/);
  if (mediaApproveMatch) {
    requireAdminUser(user);
    if (method !== "POST") return methodNotAllowed("POST");
    return approveMedia(sb, db, user, decodeURIComponent(mediaApproveMatch[1]));
  }
  const mediaQuarantineMatch = suffix.match(/^moderation\/media\/([^/]+)\/quarantine$/);
  if (mediaQuarantineMatch) {
    requireAdminUser(user);
    if (method !== "POST") return methodNotAllowed("POST");
    return quarantineMedia(sb, db, user, decodeURIComponent(mediaQuarantineMatch[1]), await readBody());
  }
  const appealDecideMatch = suffix.match(/^moderation\/appeals\/([^/]+)\/(uphold|overturn)$/);
  if (appealDecideMatch) {
    requireAdminUser(user);
    if (method !== "POST") return methodNotAllowed("POST");
    return decideAppeal(sb, db, user, decodeURIComponent(appealDecideMatch[1]), appealDecideMatch[2], await readBody());
  }

  // --- Admin: verification ---
  if (suffix === "verification" && method === "GET") {
    requireAdminUser(user);
    return listVerified(sb);
  }
  const verificationMatch = suffix.match(/^verification\/([^/]+)\/(grant|revoke)$/);
  if (verificationMatch) {
    requireAdminUser(user);
    if (method !== "POST") return methodNotAllowed("POST");
    const email = decodeURIComponent(verificationMatch[1]);
    const body = await readBody();
    return verificationMatch[2] === "grant"
      ? grantBadge(sb, db, user, email, body)
      : revokeBadge(sb, db, user, email, body);
  }

  // --- Block / mute by username ---
  const blockMatch = suffix.match(/^users\/([^/]+)\/(block|mute)$/);
  if (blockMatch) {
    const username = decodeURIComponent(blockMatch[1]);
    const kind = blockMatch[2];
    if (method === "POST") return kind === "block" ? blockUser(sb, user, username) : muteUser(sb, user, username);
    if (method === "DELETE") return kind === "block" ? unblockUser(sb, user, username) : unmuteUser(sb, user, username);
    return methodNotAllowed("POST, DELETE");
  }

  // --- Follow / follow lists ---
  const followMatch = suffix.match(/^users\/([^/]+)\/(follow|follow-status|followers|following)$/);
  if (followMatch) {
    const username = decodeURIComponent(followMatch[1]);
    const sub = followMatch[2];
    if (sub === "follow" && method === "POST") return followUser(sb, user, username);
    if (sub === "follow" && method === "DELETE") return unfollowUser(sb, user, username);
    if (sub === "follow-status" && method === "GET") return getFollowStatus(sb, user, username);
    if (sub === "followers" && method === "GET") return listFollowers(sb, user, username, url);
    if (sub === "following" && method === "GET") return listFollowing(sb, user, username, url);
    return methodNotAllowed("GET, POST, DELETE");
  }

  // --- Single comment edit/delete/report ---
  const commentMatch = suffix.match(/^comments\/([^/]+)$/);
  if (commentMatch) {
    const commentId = decodeURIComponent(commentMatch[1]);
    if (method === "PATCH") return updateComment(sb, user, commentId, await readBody());
    if (method === "DELETE") return deleteComment(sb, user, commentId);
    return methodNotAllowed("PATCH, DELETE");
  }
  const commentReportMatch = suffix.match(/^comments\/([^/]+)\/report$/);
  if (commentReportMatch) {
    if (method !== "POST") return methodNotAllowed("POST");
    return reportComment(sb, user, decodeURIComponent(commentReportMatch[1]), await readBody());
  }

  // --- Post sub-routes ---
  const postSub = suffix.match(/^posts\/([^/]+)(?:\/(like|bookmark|comments|share|report))?$/);
  if (postSub) {
    const postId = decodeURIComponent(postSub[1]);
    const sub = postSub[2] || null;
    if (!sub && method === "GET") return getPost(sb, user, postId);
    if (!sub && method === "PATCH") return updatePost(sb, db, user, postId, await readBody());
    if (!sub && method === "DELETE") return deletePost(sb, db, user, postId);
    if (sub === "comments" && method === "GET") return listComments(sb, user, postId, url);
    if (sub === "comments" && method === "POST") return addComment(sb, user, postId, await readBody());
    if (sub === "like" && method === "POST") return likePost(sb, user, postId);
    if (sub === "like" && method === "DELETE") return unlikePost(sb, user, postId);
    if (sub === "bookmark" && method === "POST") return bookmarkPost(sb, user, postId);
    if (sub === "bookmark" && method === "DELETE") return unbookmarkPost(sb, user, postId);
    if (sub === "share" && method === "POST") return sharePost(sb, user, postId);
    if (sub === "report" && method === "POST") return reportPost(sb, user, postId, await readBody());
    return methodNotAllowed("GET, POST, PATCH, DELETE");
  }

  return json(404, { error: { code: "not_found", message: "Unknown API route." } });
}

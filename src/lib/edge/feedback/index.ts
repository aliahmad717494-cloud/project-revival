// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 follow-up — feedback Edge Function (P0-3, 28 Nov 2026,
// Product-gaps worker). SOURCE ONLY — NOT deployed, and it must NOT be
// deployed without Ali's explicit authorization (same hold as the
// other Edge Functions and migrations 0013-0022).
//
// Closes the P0-3 feedback gap: before this function, NO Edge Function
// touched client_feedback / feedback_notes on the Supabase path — the
// tables existed (migration 0011) with no writer of any kind, so a
// Supabase-path client could not submit feedback and an admin could
// not triage it. This function is the feedback writer for that path.
// It mirrors the Node lifecycle (server/lib/feedback.js +
// admin-control-center.js): submit -> admin triage (status) -> internal
// notes -> audit log. Attachments are NOT here: feedback attachments
// have no Storage bucket yet (0019 §7 — a future 5th private bucket);
// do not accept file uploads through this function.
//
// Routes (path suffix after /functions/v1/feedback):
//   POST /submit  { message, type?, rating?, featureKey?, contactEmail? }
//   GET  /mine?limit&offset
//   GET  /admin?status&type&limit&offset
//   GET  /admin/:id
//   PATCH /admin/:id  { status }
//   POST /admin/:id/notes  { note }
//
// RULES (Node parity, server/lib/feedback.js + admin-control-center.js):
// - JWT required on every route (requireAuth — S-1 suspension check
//   applies, so a suspended user cannot submit or read feedback).
// - Identity comes ONLY from the validated JWT — the Auth user id
//   (auth.uid()), never from a body `email` field and never from the
//   JWT email. Feedback rows and notes are keyed by user_id:
//   submit, the 20/day count, the 60 s dedupe, and /mine all filter
//   by the caller's user id. A user who changes their email keeps
//   their feedback; two accounts never share one feedback identity.
//   `contactEmail` in the submit body is only an optional
//   reply-to address the user supplies — it is never identity.
// - message required, 1..2000 chars (Node FEEDBACK_MESSAGE_MAX).
//   type in feedback|rating|problem|feature_request|improvement
//   (default feedback); rating 1..5, required for type=rating.
// - 20 submissions/day per user (Node FEEDBACK_DAILY_MAX); same user
//   + same body within 60 s returns the existing row with
//   duplicate:true and status 200 (no second row).
// - Admin routes require app_admins membership (requireAdminUser).
//   Status transitions: new|open|reviewing|planned|resolved|rejected;
//   resolving records resolved_at/resolved_by (the acting admin's
//   user id); any other status clears them. Every status change and
//   every note writes an admin_audit_log row.
// - Notes are INTERNAL-ONLY (feedback_notes has no visible_to_client
//   column in 0011); they are never returned on /mine or /submit.
//   A note's author is the acting admin's user id, not their email.
//
// BATCH A NOTE (1 Dec 2026, Lovable-repo completion round): the
// user_id keying above is staged in THIS handler, but it is NOT
// runnable until the coordinator adds the matching Db layer in
// _shared/types.ts + _shared/db.ts (this worker does not touch
// _shared): submitFeedbackByUser, countFeedbackTodayByUser,
// findRecentDuplicateFeedbackByUser, listOwnFeedbackByUser and
// addFeedbackNoteByUser, backed by a client_feedback.user_id column
// and a feedback_notes author user-id column (new migration +
// backfill from profiles by email — migration 0011 has user_email
// only). Until that lands, do NOT deploy this file: the old
// email-keyed Db methods it replaces no longer exist in this
// handler's calls. Admin notifications are NOT added here (they
// need a push channel that does not exist); attachments are NOT
// added here (another worker owns them).
//
// NOTIFICATIONS (honest limit, same as Node): submitting feedback does
// NOT notify the admin — there is no admin-directed notification
// channel on either path (client_notifications is client-directed;
// the admin signal is the inbox list + the open count in the admin
// overview). If Ali wants a proactive ping, that is a Notifications
// decision, not something this function invents.
//
// DEPLOYMENT (do NOT run without Ali's approval):
//   1. `supabase functions deploy feedback` (needs a project).
//   2. Set SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY
//      as Edge Function secrets (service key NEVER leaves the runtime).
//   3. `verify_jwt = true` in config.toml (already added in source).
// No dashboard SQL is needed: the tables exist in migration 0011.
// RLS note: 0011 enables RLS on client_feedback with ZERO policies,
// so direct PostgREST reads return 0 rows even for the owner — the
// function reads through the service role with a JWT-derived user id,
// which is the only read path. Do NOT "fix" this by adding a permissive
// policy without the RLS review; the function is the gate.
import { err, errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { requireAdminUser, requireAuth } from "../_shared/auth.ts";
import type { Clients } from "../_shared/entry.ts";
import type { FeedbackItem } from "../_shared/types.ts";

const MESSAGE_MAX = 2000;
const DAILY_MAX = 20;
const DEDUPE_WINDOW_MS = 60 * 1000;
const TYPES = ["feedback", "rating", "problem", "feature_request", "improvement"] as const;
const STATUSES = ["new", "open", "reviewing", "planned", "resolved", "rejected"] as const;
type FeedbackType = (typeof TYPES)[number];
type FeedbackStatus = (typeof STATUSES)[number];

function parseLimitOffset(url: URL): { limit: number; offset: number } {
  const limitRaw = Number(url.searchParams.get("limit") ?? "50");
  const offsetRaw = Number(url.searchParams.get("offset") ?? "0");
  return {
    limit: Number.isInteger(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 50,
    offset: Number.isInteger(offsetRaw) ? Math.max(offsetRaw, 0) : 0,
  };
}

function publicItem(item: FeedbackItem): Record<string, unknown> {
  const { notes: _notes, ...rest } = item as FeedbackItem & { notes?: unknown };
  void _notes;
  return rest;
}

function validateSubmit(body: Record<string, unknown>): {
  message: string;
  type: FeedbackType;
  rating: number | null;
  featureKey: string | null;
  contactEmail: string | null;
} {
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) throw err(400, "validation_failed", "message is required.");
  if (message.length > MESSAGE_MAX) {
    throw err(400, "validation_failed", `message must be ${MESSAGE_MAX} characters or fewer.`);
  }
  const typeRaw = typeof body.type === "string" ? body.type.trim() : "feedback";
  if (!(TYPES as readonly string[]).includes(typeRaw)) {
    throw err(400, "validation_failed", `type must be one of: ${TYPES.join(", ")}.`);
  }
  const type = typeRaw as FeedbackType;
  let rating: number | null = null;
  if (body.rating !== undefined && body.rating !== null) {
    const n = Number(body.rating);
    if (!Number.isInteger(n) || n < 1 || n > 5) {
      throw err(400, "validation_failed", "rating must be a whole number from 1 to 5.");
    }
    rating = n;
  }
  if (type === "rating" && rating === null) {
    throw err(400, "validation_failed", "rating is required when type is rating.");
  }
  const featureKey = typeof body.featureKey === "string" && body.featureKey.trim()
    ? body.featureKey.trim()
    : typeof body.feature_key === "string" && body.feature_key.trim()
    ? body.feature_key.trim()
    : null;
  let contactEmail: string | null = null;
  const rawEmail = body.contactEmail ?? body.email;
  if (rawEmail !== undefined && rawEmail !== null && rawEmail !== "") {
    const raw = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
      throw err(400, "validation_failed", "contactEmail must be a valid email address.");
    }
    contactEmail = raw;
  }
  return { message, type, rating, featureKey, contactEmail };
}

export async function handleFeedback(req: Request, clients: Clients): Promise<Response> {
  try {
    return await handleFeedbackInner(req, clients);
  } catch (e) {
    return errorResponse(e);
  }
}

async function handleFeedbackInner(req: Request, clients: Clients): Promise<Response> {
  const url = new URL(req.url);
  const suffix = url.pathname.replace(/^\/functions\/v1\/feedback\/?/, "").replace(/^\//, "");
  const user = await requireAuth(req, clients.auth, clients.db);
  const db = clients.db;

  if (req.method === "POST" && suffix === "submit") {
    const checked = validateSubmit((await readJson(req)) as Record<string, unknown>);
    const now = new Date();
    const dayStart = `${now.toISOString().slice(0, 10)}T00:00:00.000Z`;
    // Ownership is the Auth user id (auth.uid()) — never the email.
    if ((await db.countFeedbackTodayByUser(user.userId, dayStart)) >= DAILY_MAX) {
      throw err(429, "rate_limited", "Daily feedback limit reached (20 per day).");
    }
    const since = new Date(now.getTime() - DEDUPE_WINDOW_MS).toISOString();
    const duplicate = await db.findRecentDuplicateFeedbackByUser(user.userId, checked.message, since);
    if (duplicate) return json(200, { feedback: publicItem(duplicate), duplicate: true });
    const profile = await db.getProfile(user.userId);
    const item = await db.submitFeedbackByUser({
      userId: user.userId,
      clientUid: profile?.clientUid ?? null,
      message: checked.message,
      contactEmail: checked.contactEmail,
      type: checked.type,
      rating: checked.rating,
      featureKey: checked.featureKey,
    });
    return json(201, { feedback: publicItem(item), duplicate: false });
  }

  if (req.method === "GET" && suffix === "mine") {
    const { limit, offset } = parseLimitOffset(url);
    const { items, total } = await db.listOwnFeedbackByUser(user.userId, limit, offset);
    return json(200, { feedback: items.map(publicItem), total, limit, offset });
  }

  // ---- Admin routes ----
  if (suffix === "admin" || suffix.startsWith("admin/")) {
    requireAdminUser(user);
    if (req.method === "GET" && suffix === "admin") {
      const status = url.searchParams.get("status");
      const type = url.searchParams.get("type");
      if (status !== null && !(STATUSES as readonly string[]).includes(status)) {
        throw err(400, "validation_failed", `status must be one of: ${STATUSES.join(", ")}.`);
      }
      if (type !== null && !(TYPES as readonly string[]).includes(type)) {
        throw err(400, "validation_failed", `type must be one of: ${TYPES.join(", ")}.`);
      }
      const { limit, offset } = parseLimitOffset(url);
      const { items, total } = await db.listFeedbackAdmin({ status, type, limit, offset });
      return json(200, { feedback: items, total, limit, offset });
    }
    const rest = suffix.slice("admin/".length);
    const id = Number(rest.split("/")[0]);
    if (!Number.isInteger(id) || id <= 0) throw err(400, "validation_failed", "A numeric feedback id is required.");
    if (req.method === "GET" && rest === String(id)) {
      const item = await db.getFeedbackWithNotes(id);
      if (!item) throw err(404, "not_found", "Feedback not found.");
      return json(200, { feedback: item });
    }
    if (req.method === "PATCH" && rest === String(id)) {
      const body = (await readJson(req)) as Record<string, unknown>;
      const status = typeof body.status === "string" ? body.status.trim() : "";
      if (!(STATUSES as readonly string[]).includes(status)) {
        throw err(400, "validation_failed", `status must be one of: ${STATUSES.join(", ")}.`);
      }
      // resolved_by is the acting admin's user id, not their email.
      const item = await db.setFeedbackStatus(id, status as FeedbackStatus, user.userId);
      if (!item) throw err(404, "not_found", "Feedback not found.");
      await db.insertAdminAudit(user.userId, "admin.feedback_status", `feedback:${id}`, { status }, "ok");
      return json(200, { feedback: item });
    }
    if (req.method === "POST" && rest === `${id}/notes`) {
      const body = (await readJson(req)) as Record<string, unknown>;
      const note = typeof body.note === "string" ? body.note.trim() : "";
      if (!note) throw err(400, "validation_failed", "note is required.");
      if (note.length > MESSAGE_MAX) {
        throw err(400, "validation_failed", `note must be ${MESSAGE_MAX} characters or fewer.`);
      }
      const existing = await db.getFeedbackWithNotes(id);
      if (!existing) throw err(404, "not_found", "Feedback not found.");
      // Note author is the acting admin's user id, not their email.
      const created = await db.addFeedbackNoteByUser(id, note, user.userId);
      if (!created) throw err(404, "not_found", "Feedback not found.");
      await db.insertAdminAudit(user.userId, "admin.feedback_note", `feedback:${id}`, { noteId: created.id }, "ok");
      return json(201, { note: created });
    }
  }
  return methodNotAllowed("GET, POST, PATCH");
}

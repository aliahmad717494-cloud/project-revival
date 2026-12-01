// @ts-nocheck — coordinator (Lovable-repo completion round, 1 Dec 2026).
// usage-events Edge Function. SOURCE ONLY — NOT deployed, and it must
// NOT be deployed without Ali's explicit authorization (same hold as
// the other Edge Functions and migrations 0013-0022).
//
// Standalone companion to the admin function: the admin function only
// READS feature_usage_events (GET /admin/analytics/usage, per-client
// usage counts) and never writes it. The frontend's submitUsageEvent
// (control-center-api.ts) POSTs to /usage-events, whose first segment
// does NOT land in `admin`, so this tiny function is the writer.
//
// Route (path suffix after /functions/v1/usage-events):
//   POST /  { featureKey, eventType?, platform?, appVersion?, meta? }
//
// Identity comes ONLY from the validated JWT (requireAuth — S-1
// suspension applies). The table (drizzle 0001) is keyed by
// user_email, NOT user_id, and has NO meta column, so:
//   - user_email is the JWT email (requireAuth), never a body field.
//   - `meta`, when sent, is accepted and IGNORED — there is nowhere
//     to store it, and silently pretending otherwise would be fake.
//   - eventType is the table's event_type check set
//     (view | use | complete | error | abandon), default 'use'.
//     `action` is accepted as an alias for eventType.
//   - platform is NOT NULL with a website|android check; the
//     frontend always sends it. When absent it defaults to
//     'website' (this dispatcher serves the web route) rather than
//     failing the event.
//   - plan is the caller's current plan (best effort; 'free' when
//     the lookup fails), so the admin analytics byPlan breakdown
//     reads real values instead of the bare column default.
// created_at defaults to now() in the table; no other routes exist.
// GET (and any other method) returns 405. On any DB error the
// response is an honest 500 with a generic message — internals are
// never leaked.
import { err, errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { requireAuth } from "../_shared/auth.ts";
import type { Clients } from "../_shared/entry.ts";

const EVENT_TYPES = ["view", "use", "complete", "error", "abandon"] as const;
type EventType = (typeof EVENT_TYPES)[number];

export async function handleUsageEvents(req: Request, clients: Clients): Promise<Response> {
  try {
    return await handleUsageEventsInner(req, clients);
  } catch (e) {
    return errorResponse(e);
  }
}

async function handleUsageEventsInner(req: Request, clients: Clients): Promise<Response> {
  const url = new URL(req.url);
  const suffix = url.pathname.replace(/^\/functions\/v1\/usage-events\/?/, "").replace(/^\//, "");
  if (suffix !== "") {
    return json(404, { error: { code: "not_found", message: "Unknown usage-events route." } });
  }
  if (req.method !== "POST") return methodNotAllowed("POST");
  const user = await requireAuth(req, clients.auth, clients.db);
  const body = (await readJson(req)) as Record<string, unknown>;

  const featureKeyRaw = body.featureKey ?? body.feature_key;
  const featureKey = typeof featureKeyRaw === "string" ? featureKeyRaw.trim() : "";
  if (!featureKey) throw err(400, "validation_failed", "featureKey is required.");
  if (featureKey.length > 128) throw err(400, "validation_failed", "featureKey must be 128 characters or fewer.");

  const eventTypeRaw = body.eventType ?? body.event_type ?? body.action;
  const eventType = eventTypeRaw === undefined || eventTypeRaw === null || eventTypeRaw === ""
    ? "use"
    : typeof eventTypeRaw === "string"
      ? eventTypeRaw.trim().toLowerCase()
      : "";
  if (!(EVENT_TYPES as readonly string[]).includes(eventType)) {
    throw err(400, "validation_failed", `eventType must be one of: ${EVENT_TYPES.join(", ")}.`);
  }

  const platformRaw = body.platform;
  const platform = platformRaw === undefined || platformRaw === null || platformRaw === ""
    ? "website"
    : typeof platformRaw === "string"
      ? platformRaw.trim().toLowerCase()
      : "";
  if (platform !== "website" && platform !== "android") {
    throw err(400, "validation_failed", "platform must be 'website' or 'android'.");
  }

  const appVersionRaw = body.appVersion ?? body.app_version;
  const appVersion = typeof appVersionRaw === "string" && appVersionRaw.trim()
    ? appVersionRaw.trim().slice(0, 64)
    : null;
  // `meta` is deliberately not read: feature_usage_events has no
  // meta column. It is accepted and dropped, never stored.

  if (!user.email) throw err(500, "internal_error", "Something went wrong.");
  let plan = "free";
  try {
    const { planId } = await clients.db.getUserPlan(user.userId);
    if (planId) plan = planId;
  } catch {
    plan = "free";
  }

  try {
    await clients.db.recordUsageEvent({
      userEmail: user.email,
      featureKey,
      eventType: eventType as EventType,
      platform: platform as "website" | "android",
      appVersion,
      plan,
    });
  } catch {
    return json(500, { error: { code: "database_error", message: "Could not record the usage event." } });
  }
  return json(200, { ok: true });
}

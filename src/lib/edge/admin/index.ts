// @ts-nocheck — Batch C (Lovable-repo completion round).
// Multiplexed admin Edge Function. SOURCE ONLY — NOT deployed, and it
// must NOT be deployed without Ali's explicit authorization (same hold
// as the other Edge Functions and migrations 0013-0022).
//
// Why ONE function: the frontend admin callers use `{base}/admin/*`
// (src/jss/modules/admin/control-center-api.ts and the Admin*Section
// components) and the dispatcher routes on the FIRST path segment, so
// every /admin/* path lands here and this function routes internally
// on the rest path. Do NOT split it into one function per admin area.
//
// Auth: every route requires a validated JWT + app_admins membership
// (requireAuth + requireAdminUser) EXCEPT the two setup routes:
//   GET  /admin/setup  — public status only ({ setupNeeded: bool }).
//   POST /admin/setup  — one-time first-admin creation, gated by the
//                        ADMIN_BOOTSTRAP_TOKEN secret (same token
//                        discipline as admin-bootstrap) and refused
//                        with 403 once any admin exists.
// GET /admin/session answers an honest 501: there is no CSRF-cookie
// session on the Bearer-JWT Supabase path, so no token is issued.
//
// Data access: the shared Db interface (types.ts) only covers a
// subset of tables, and _shared/* must not be modified, so tables
// with no Db method are reached through PostgREST with the
// service-role key (clients.env) and Auth Admin reads/writes go
// through the GoTrue Admin REST API with the same key. The service
// key NEVER leaves the Edge Function runtime, is never logged and
// never appears in any response. All responses are honest about
// empty tables: an empty list, never an error and never fake rows.
//
// Tables that do NOT exist in the repo schema (drizzle 0000-0003)
// answer an honest 501 with a code — never fake data:
//   - POST /admin/features (custom-feature creation: no triggers
//     store in the schema), POST /admin/releases/:id/publish and
//     /rollback (no deployment target on this path), POST
//     /admin/releases/:id/artifacts (no Storage bucket for release
//     artifacts), PUT /admin/subscription* (no global/per-user chat
//     limit settings table — plan limits apply).
// Plan ASSIGNMENT stays in admin-accounts (POST there); this
// function only READS plans/subscriptions.
// Session lockout enforcement is NOT implemented here (open R2
// design decision): /admin/sessions lists sign-in activity and
// revokes via the Auth Admin API; it never claims a lockout.
// Push is not possible from an Edge Function: notifications are
// inbox rows (delivery_status 'queued', channel 'none') — recorded,
// never reported as sent.
import { err, errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { requireAdminUser, requireAuth } from "../_shared/auth.ts";
import type { Clients } from "../_shared/entry.ts";
import { ADMIN_EMAIL, validateAdminPassword } from "../_shared/types.ts";

type Row = Record<string, unknown>;

const PLAN_IDS = ["free", "basic", "standard", "premium"] as const;
const FEATURE_KINDS = ["system", "custom"] as const;
const FEATURE_STATUSES = ["new", "open", "reviewing", "planned", "resolved", "rejected"] as const;
const FEEDBACK_TYPES = ["feedback", "rating", "problem", "feature_request", "improvement"] as const;
const MODERATION_ACTIONS = ["approve", "remove", "restrict", "restore"] as const;
const PAGE_STATUSES = ["draft", "published", "archived"] as const;
const FREE_FEATURES = ["chat", "social_upload", "whatsapp_post", "whatsapp_1to1", "daily_post", "youtube_search", "automation_run"] as const;
const DEFAULT_API_CALL_LIMIT = 1;
const DEFAULT_FREE_FEATURE_LIMIT = 10;

/* ------------------------------------------------------------------ */
/* Service-role access (PostgREST + GoTrue Admin REST)                 */
/* ------------------------------------------------------------------ */

interface Svc { url: string; key: string; }

function svc(env: (name: string) => string | undefined): Svc {
  const url = (env("SUPABASE_URL") ?? "").replace(/\/$/, "");
  const key = env("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !key) {
    throw err(500, "supabase_not_configured", "Supabase is not configured: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set as Edge Function secrets.");
  }
  return { url, key };
}

const svcHeaders = (cfg: Svc): Record<string, string> => ({
  apikey: cfg.key,
  Authorization: `Bearer ${cfg.key}`,
  "Content-Type": "application/json",
});

function totalFrom(res: Response, fallback: number): number {
  const cr = res.headers.get("content-range") ?? "";
  const m = /\/(\d+)$/.exec(cr);
  return m ? Number(m[1]) : fallback;
}

async function pg(cfg: Svc, method: string, path: string, body?: unknown, prefer?: string): Promise<{ rows: Row[]; total: number | null; status: number }> {
  const headers: Record<string, string> = { ...svcHeaders(cfg) };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const msg = (data as { message?: string } | null)?.message ?? `PostgREST answered ${res.status}.`;
    throw err(502, "database_error", msg);
  }
  const rows = Array.isArray(data) ? (data as Row[]) : data ? [data as Row] : [];
  const total = res.headers.get("content-range") ? totalFrom(res, rows.length) : null;
  return { rows, total, status: res.status };
}

async function pgGet(cfg: Svc, table: string, params = ""): Promise<{ rows: Row[]; total: number }> {
  const { rows, total } = await pg(cfg, "GET", `${table}${params ? `?${params}` : ""}`, undefined, "count=exact");
  return { rows, total: total ?? rows.length };
}

async function pgCount(cfg: Svc, table: string, params = ""): Promise<number | null> {
  try {
    const sep = params ? "&" : "";
    const { total } = await pg(cfg, "GET", `${table}?select=id${sep}${params}`, undefined, "count=exact");
    return total ?? 0;
  } catch {
    return null; // Table (or the filter) does not exist on this schema: report "not reported", never fail the whole response.
  }
}

async function pgInsert(cfg: Svc, table: string, body: Row | Row[]): Promise<Row[]> {
  const { rows } = await pg(cfg, "POST", table, body, "return=representation");
  return rows;
}

async function pgUpsert(cfg: Svc, table: string, body: Row | Row[], onConflict: string): Promise<Row[]> {
  const { rows } = await pg(cfg, "POST", `${table}?on_conflict=${encodeURIComponent(onConflict)}`, body, "resolution=merge-duplicates,return=representation");
  return rows;
}

async function pgUpdate(cfg: Svc, table: string, params: string, patch: Row): Promise<Row[]> {
  const { rows } = await pg(cfg, "PATCH", `${table}?${params}`, patch, "return=representation");
  return rows;
}

async function pgDelete(cfg: Svc, table: string, params: string): Promise<number> {
  const { rows, total } = await pg(cfg, "DELETE", `${table}?${params}`, undefined, "return=representation,count=exact");
  void total;
  return rows.length;
}

async function authAdmin(cfg: Svc, path: string, method = "GET", body?: unknown): Promise<{ status: number; data: unknown }> {
  const res = await fetch(`${cfg.url}/auth/v1/admin${path}`, {
    method,
    headers: svcHeaders(cfg),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  return { status: res.status, data };
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function parseLimitOffset(url: URL, def = 50, max = 100): { limit: number; offset: number } {
  const limitRaw = Number(url.searchParams.get("limit") ?? String(def));
  const offsetRaw = Number(url.searchParams.get("offset") ?? "0");
  return {
    limit: Number.isInteger(limitRaw) ? Math.min(Math.max(limitRaw, 1), max) : def,
    offset: Number.isInteger(offsetRaw) ? Math.max(offsetRaw, 0) : 0,
  };
}

function utcDay(d = new Date()): string { return d.toISOString().slice(0, 10); }

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function notSupported(code: string, message: string): Response {
  return json(501, { error: { code, message } });
}

function asArray(v: unknown): Row[] { return Array.isArray(v) ? (v as Row[]) : []; }

function str(v: unknown): string | null { return typeof v === "string" && v.trim() ? v : null; }

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

function escCsv(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function validDailyLimit(v: unknown): number | null | undefined {
  // Returns: a number 0..10000, null (clear / fall back to default), or undefined (invalid).
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 10000) return undefined;
  return n;
}

async function audit(db: Clients["db"], actor: string, action: string, target: string | null, after: Record<string, unknown> | null): Promise<void> {
  try { await db.insertAdminAudit(actor, action, target, after, "ok"); } catch { /* audit must never fail the admin action itself */ }
}

/** Timing-safe check of a presented setup/bootstrap token against the
 * ADMIN_BOOTSTRAP_TOKEN secret (same pattern as admin-bootstrap:
 * SHA-256 both sides, constant-time compare). False when the secret
 * is unset — setup is then not configured and every call fails
 * closed. The token is NEVER a default, NEVER in code, NEVER logged
 * or returned. */
async function verifySetupToken(token: unknown, expected: string | undefined): Promise<boolean> {
  if (!expected || typeof token !== "string" || !token) return false;
  const data = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", data.encode(token)),
    crypto.subtle.digest("SHA-256", data.encode(expected)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function resolveUserId(cfg: Svc, db: Clients["db"], email: string): Promise<string | null> {
  const p = await db.getProfileByEmail(email);
  return p ? p.id : null;
}

function featureRow(r: Row, cfgRow: Row | null, vis: Row | null, plans: string[]): Row {
  const config = (cfgRow?.config_json ?? {}) as Row;
  return {
    key: r.key,
    id: r.key,
    name: r.name,
    description: r.description,
    kind: r.kind,
    enabled: r.enabled_global === true,
    enabledGlobal: r.enabled_global === true,
    config: { version: cfgRow?.version ?? 0, config },
    visibility: {
      plans: Array.isArray(vis?.plans_json) ? vis.plans_json : [],
      groups: Array.isArray(vis?.groups_json) ? vis.groups_json : [],
      availableFrom: vis?.available_from ?? null,
      availableUntil: vis?.available_until ?? null,
    },
    featurePlans: plans,
    planSources: {
      visibilityPlans: Array.isArray(vis?.plans_json) ? vis.plans_json : [],
      mappedPlans: plans,
      agree: JSON.stringify((vis?.plans_json ?? []).slice().sort()) === JSON.stringify(plans.slice().sort()),
    },
    updatedBy: r.updated_by ?? null,
    updatedAt: r.updated_at ?? null,
  };
}

async function latestConfig(cfg: Svc, key: string): Promise<Row | null> {
  const { rows } = await pgGet(cfg, "feature_config_versions", `select=*&feature_key=eq.${encodeURIComponent(key)}&order=version.desc&limit=1`);
  return rows[0] ?? null;
}

/* ------------------------------------------------------------------ */
/* Features                                                            */
/* ------------------------------------------------------------------ */

async function listFeatures(cfg: Svc): Promise<Response> {
  const { rows } = await pgGet(cfg, "features", "select=*&order=key.asc&limit=1000");
  if (rows.length === 0) return json(200, { features: [], seeded: false });
  const keys = rows.map((r) => String(r.key));
  const cfgs = await pgGet(cfg, "feature_config_versions", `select=*&feature_key=in.(${keys.map(encodeURIComponent).join(",")})&order=version.desc&limit=1000`);
  const latest = new Map<string, Row>();
  for (const c of cfgs.rows) {
    const k = String(c.feature_key);
    if (!latest.has(k)) latest.set(k, c);
  }
  const vis = await pgGet(cfg, "feature_visibility", `select=*&feature_key=in.(${keys.map(encodeURIComponent).join(",")})&limit=1000`);
  const visMap = new Map(vis.rows.map((v) => [String(v.feature_key), v]));
  const pls = await pgGet(cfg, "feature_plans", `select=*&feature_key=in.(${keys.map(encodeURIComponent).join(",")})&limit=5000`);
  const planMap = new Map<string, string[]>();
  for (const p of pls.rows) {
    const k = String(p.feature_key);
    planMap.set(k, [...(planMap.get(k) ?? []), String(p.plan_id)]);
  }
  return json(200, {
    features: rows.map((r) => featureRow(r, latest.get(String(r.key)) ?? null, visMap.get(String(r.key)) ?? null, planMap.get(String(r.key)) ?? [])),
    seeded: true,
  });
}

async function updateFeature(cfg: Svc, db: Clients["db"], actor: string, body: Row): Promise<Response> {
  const key = str(body.key);
  if (!key) throw err(400, "validation_failed", "key is required.");
  const { rows } = await pgGet(cfg, "features", `select=*&key=eq.${encodeURIComponent(key)}`);
  const row = rows[0];
  if (!row) throw err(404, "not_found", `Unknown feature: ${key}.`);
  const isCustom = String(row.kind) === "custom";
  // Seeded (system) feature names are audit names — only custom
  // features can be renamed (Main contract).
  if (body.name !== undefined && body.name !== null && String(body.name) !== String(row.name) && !isCustom) {
    throw err(400, "validation_failed", "Only custom features can be renamed.");
  }
  const patch: Row = { updated_by: actor, updated_at: new Date().toISOString() };
  if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim();
  if (typeof body.description === "string") patch.description = body.description;
  await pgUpdate(cfg, "features", `key=eq.${encodeURIComponent(key)}`, patch);
  let version = 0;
  if (body.config !== undefined && body.config !== null && typeof body.config === "object") {
    const prev = await latestConfig(cfg, key);
    version = (num(prev?.version) ?? 0) + 1;
    await pgInsert(cfg, "feature_config_versions", { feature_key: key, version, config_json: body.config, created_by: actor });
  } else {
    version = num((await latestConfig(cfg, key))?.version) ?? 0;
  }
  if (body.plans !== undefined || body.groups !== undefined || body.availableFrom !== undefined || body.availableUntil !== undefined) {
    const visPatch: Row = { updated_by: actor, updated_at: new Date().toISOString() };
    if (Array.isArray(body.plans)) visPatch.plans_json = body.plans.map(String);
    if (Array.isArray(body.groups)) visPatch.groups_json = body.groups.map(String);
    if (body.availableFrom !== undefined) visPatch.available_from = body.availableFrom || null;
    if (body.availableUntil !== undefined) visPatch.available_until = body.available_until || null;
    await pgUpsert(cfg, "feature_visibility", { feature_key: key, ...visPatch }, "feature_key");
  }
  await audit(db, actor, "admin.feature_update", `feature:${key}`, { key, version });
  const fresh = (await pgGet(cfg, "features", `select=*&key=eq.${encodeURIComponent(key)}`)).rows[0];
  const vis = (await pgGet(cfg, "feature_visibility", `select=*&feature_key=eq.${encodeURIComponent(key)}`)).rows[0] ?? null;
  const pls = await pgGet(cfg, "feature_plans", `select=*&feature_key=eq.${encodeURIComponent(key)}`);
  return json(200, { feature: featureRow(fresh, await latestConfig(cfg, key), vis, pls.rows.map((p) => String(p.plan_id))) });
}

async function toggleFeature(cfg: Svc, db: Clients["db"], actor: string, key: string, body: Row): Promise<Response> {
  if (typeof body.enabled !== "boolean") throw err(400, "validation_failed", "enabled (boolean) is required.");
  const updated = await pgUpdate(cfg, "features", `key=eq.${encodeURIComponent(key)}`, { enabled_global: body.enabled, updated_by: actor, updated_at: new Date().toISOString() });
  if (updated.length === 0) throw err(404, "not_found", `Unknown feature: ${key}.`);
  await audit(db, actor, "admin.feature_toggle", `feature:${key}`, { key, enabled: body.enabled });
  const vis = (await pgGet(cfg, "feature_visibility", `select=*&feature_key=eq.${encodeURIComponent(key)}`)).rows[0] ?? null;
  const pls = await pgGet(cfg, "feature_plans", `select=*&feature_key=eq.${encodeURIComponent(key)}`);
  return json(200, { feature: featureRow(updated[0], await latestConfig(cfg, key), vis, pls.rows.map((p) => String(p.plan_id))) });
}

async function listFeatureVersions(cfg: Svc, key: string): Promise<Response> {
  const { rows } = await pgGet(cfg, "features", `select=key&key=eq.${encodeURIComponent(key)}`);
  if (rows.length === 0) throw err(404, "not_found", `Unknown feature: ${key}.`);
  const { rows: versions } = await pgGet(cfg, "feature_config_versions", `select=*&feature_key=eq.${encodeURIComponent(key)}&order=version.desc&limit=100`);
  return json(200, {
    versions: versions.map((v) => ({
      version: v.version,
      config: v.config_json ?? {},
      changedBy: v.created_by ?? null,
      changedAt: v.created_at ?? null,
      updatedAt: v.created_at ?? null,
    })),
  });
}

async function rollbackFeatureConfig(cfg: Svc, db: Clients["db"], actor: string, key: string, body: Row): Promise<Response> {
  const version = num(body.version);
  if (version === null) throw err(400, "validation_failed", "version (number) is required.");
  const target = (await pgGet(cfg, "feature_config_versions", `select=*&feature_key=eq.${encodeURIComponent(key)}&version=eq.${version}`)).rows[0];
  if (!target) throw err(404, "not_found", `No config version ${version} for feature ${key}.`);
  const prev = await latestConfig(cfg, key);
  const next = (num(prev?.version) ?? 0) + 1;
  const created = await pgInsert(cfg, "feature_config_versions", { feature_key: key, version: next, config_json: target.config_json ?? {}, created_by: actor });
  await audit(db, actor, "admin.feature_rollback", `feature:${key}`, { key, fromVersion: version, toVersion: next });
  return json(200, { feature: { key }, config: { version: next, config: created[0]?.config_json ?? {} } });
}

async function getFeaturePlans(cfg: Svc, key: string): Promise<Response> {
  const { rows } = await pgGet(cfg, "features", `select=key&key=eq.${encodeURIComponent(key)}`);
  if (rows.length === 0) throw err(404, "not_found", `Unknown feature: ${key}.`);
  const { rows: pls } = await pgGet(cfg, "feature_plans", `select=*&feature_key=eq.${encodeURIComponent(key)}&order=plan_id.asc`);
  return json(200, { key, plans: pls.map((p) => String(p.plan_id)) });
}

async function setFeaturePlans(cfg: Svc, db: Clients["db"], actor: string, key: string, body: Row): Promise<Response> {
  if (!Array.isArray(body.plans)) throw err(400, "validation_failed", "plans (array) is required; an empty array means all plans.");
  const plans = body.plans.map(String);
  for (const p of plans) {
    if (!(PLAN_IDS as readonly string[]).includes(p)) throw err(400, "validation_failed", `Unknown plan: ${p}. Plans are free, basic, standard, premium.`);
  }
  const { rows } = await pgGet(cfg, "features", `select=key&key=eq.${encodeURIComponent(key)}`);
  if (rows.length === 0) throw err(404, "not_found", `Unknown feature: ${key}.`);
  await pgDelete(cfg, "feature_plans", `feature_key=eq.${encodeURIComponent(key)}`);
  if (plans.length > 0) {
    await pgInsert(cfg, "feature_plans", plans.map((planId) => ({ feature_key: key, plan_id: planId, added_by: actor })));
  }
  await audit(db, actor, "admin.feature_plans", `feature:${key}`, { key, plans });
  return json(200, { key, plans });
}

/* ------------------------------------------------------------------ */
/* Overview + analytics                                                */
/* ------------------------------------------------------------------ */

async function getOverview(cfg: Svc): Promise<Response> {
  const total = await pgCount(cfg, "profiles", "");
  const active30d = await pgCount(cfg, "profiles", `last_seen_at=gte.${encodeURIComponent(daysAgoIso(30))}`);
  const new30d = await pgCount(cfg, "profiles", `created_at=gte.${encodeURIComponent(daysAgoIso(30))}`);
  const admins = await pgCount(cfg, "app_admins", "");
  const subs = await pgGet(cfg, "user_subscriptions", "select=plan_id&limit=10000");
  const dist: Record<string, number> = { free: 0, basic: 0, standard: 0, premium: 0 };
  for (const s of subs.rows) {
    const p = String(s.plan_id);
    if (p in dist) dist[p] += 1;
  }
  const feedbackOpen = await pgCount(cfg, "client_feedback", "status=in.(new,open,reviewing,planned)");
  const pendingReleases = await pgCount(cfg, "releases", "status=eq.draft");
  const failedReleases = await pgCount(cfg, "releases", "status=eq.failed");
  const lastRelease = (await pgGet(cfg, "releases", "select=*&order=created_at.desc&limit=1")).rows[0] ?? null;
  const website = (await pgGet(cfg, "releases", "select=*&kind=eq.website&order=created_at.desc&limit=1")).rows[0] ?? null;
  const android = (await pgGet(cfg, "releases", "select=*&kind=eq.android&order=created_at.desc&limit=1")).rows[0] ?? null;
  const lockouts = await pgCount(cfg, "login_attempts", `locked_until=gte.${encodeURIComponent(daysAgoIso(30))}`);
  return json(200, {
    clients: { total: total ?? 0, active30d: active30d ?? 0, new30d: new30d ?? 0, admins: admins ?? 0 },
    subscriptionDistribution: dist,
    versions: {
      website: website ? String(website.version) : null,
      android: android ? { versionName: String(android.version), versionCode: android.version_code ?? null } : { versionName: null, versionCode: null },
    },
    releases: {
      pending: pendingReleases ?? 0,
      failed: failedReleases ?? 0,
      last: lastRelease ? { id: lastRelease.id, kind: lastRelease.kind, version: lastRelease.version, status: lastRelease.status, createdAt: lastRelease.created_at } : null,
    },
    feedback: { open: feedbackOpen ?? 0 },
    securityAlerts: { loginLockouts30d: lockouts, tamperEvents30d: null },
    androidSigning: { certMatchesExpected: null },
    systemHealth: { db: "ok" },
    generatedAt: new Date().toISOString(),
  });
}

async function getAnalytics(cfg: Svc, url: URL): Promise<Response> {
  const to = url.searchParams.get("to") ?? utcDay();
  const from = url.searchParams.get("from") ?? utcDay(new Date(Date.now() - 29 * 24 * 60 * 60 * 1000));
  const fromIso = `${from}T00:00:00Z`;
  const toIso = `${to}T23:59:59.999Z`;
  const { rows: events, total } = await pgGet(cfg, "feature_usage_events", `select=*&created_at=gte.${encodeURIComponent(fromIso)}&created_at=lte.${encodeURIComponent(toIso)}&order=created_at.asc&limit=5000`);
  const byFeature = new Map<string, number>();
  const byType = new Map<string, number>();
  const byPlan = new Map<string, number>();
  const byVersion = new Map<string, number>();
  const byDay = new Map<string, number>();
  const users = new Set<string>();
  const dayUsers = new Map<string, Set<string>>();
  const todayUsers = new Set<string>();
  const weekUsers = new Set<string>();
  const monthUsers = new Set<string>();
  const todayIso = daysAgoIso(0).slice(0, 10);
  for (const e of events) {
    const fk = String(e.feature_key ?? "unknown");
    byFeature.set(fk, (byFeature.get(fk) ?? 0) + 1);
    const et = String(e.event_type ?? "unknown");
    byType.set(et, (byType.get(et) ?? 0) + 1);
    const pl = String(e.plan ?? "free");
    byPlan.set(pl, (byPlan.get(pl) ?? 0) + 1);
    const ver = `${e.platform ?? ""} ${e.app_version ?? ""}`.trim() || "unknown";
    byVersion.set(ver, (byVersion.get(ver) ?? 0) + 1);
    const day = String(e.created_at ?? "").slice(0, 10);
    byDay.set(day, (byDay.get(day) ?? 0) + 1);
    const em = String(e.user_email ?? "").toLowerCase();
    if (em) {
      users.add(em);
      if (!dayUsers.has(day)) dayUsers.set(day, new Set());
      dayUsers.get(day)!.add(em);
      if (day === todayIso) todayUsers.add(em);
      if (day >= utcDay(new Date(Date.now() - 6 * 24 * 60 * 60 * 1000))) weekUsers.add(em);
      if (day >= utcDay(new Date(Date.now() - 29 * 24 * 60 * 60 * 1000))) monthUsers.add(em);
    }
  }
  const sorted = [...byFeature.entries()].sort((a, b) => b[1] - a[1]);
  const totalEvents = total ?? events.length;
  const abandon = byType.get("abandon") ?? 0;
  const errors = byType.get("error") ?? 0;
  // New vs returning: users with no usage event before `from`.
  let newUsers = 0;
  let returningUsers = 0;
  if (users.size > 0) {
    const before = await pgGet(cfg, "feature_usage_events", `select=user_email&created_at=lt.${encodeURIComponent(fromIso)}&limit=5000`);
    const beforeSet = new Set(before.rows.map((r) => String(r.user_email ?? "").toLowerCase()));
    for (const u of users) {
      if (beforeSet.has(u)) returningUsers += 1;
      else newUsers += 1;
    }
  }
  const userCount = await pgCount(cfg, "profiles", "");
  const mostActive = new Map<string, number>();
  for (const e of events) {
    const em = String(e.user_email ?? "").toLowerCase();
    if (em) mostActive.set(em, (mostActive.get(em) ?? 0) + 1);
  }
  const logical = await pgGet(cfg, "logical_requests", `select=answer_layer,status&created_at=gte.${encodeURIComponent(fromIso)}&created_at=lte.${encodeURIComponent(toIso)}&limit=5000`);
  const byLayer = new Map<string, number>();
  const byKind = new Map<string, number>();
  for (const r of logical.rows) {
    const layer = String(r.answer_layer ?? "unknown");
    byLayer.set(layer, (byLayer.get(layer) ?? 0) + 1);
    const st = String(r.status ?? "unknown");
    byKind.set(st, (byKind.get(st) ?? 0) + 1);
  }
  const releases = (await pgGet(cfg, "releases", `select=*&status=eq.published&order=created_at.desc&limit=20`)).rows;
  const adoptionAfterReleases = releases.map((rel) => {
    const publishedAt = String(rel.published_at ?? rel.created_at ?? "");
    const day = publishedAt.slice(0, 10);
    const before = events.filter((e) => String(e.created_at ?? "").slice(0, 10) >= utcDay(new Date(new Date(`${day}T00:00:00Z`).getTime() - 7 * 24 * 60 * 60 * 1000)) && String(e.created_at ?? "").slice(0, 10) < day).length;
    const after = events.filter((e) => String(e.created_at ?? "").slice(0, 10) >= day && String(e.created_at ?? "").slice(0, 10) < utcDay(new Date(new Date(`${day}T00:00:00Z`).getTime() + 7 * 24 * 60 * 60 * 1000))).length;
    return { releaseId: rel.id, kind: rel.kind, version: rel.version, eventsBefore7d: before, eventsAfter7d: after };
  });
  return json(200, {
    totals: { events: totalEvents, activeUsers: users.size, sessions: [...dayUsers.values()].reduce((n, s) => n + s.size, 0), returningUsers, newUsers },
    dau: todayUsers.size,
    wau: weekUsers.size,
    mau: monthUsers.size,
    mostUsed: sorted.slice(0, 10).map(([featureKey, ev]) => ({ featureKey, events: ev })),
    leastUsed: sorted.slice(-10).reverse().map(([featureKey, ev]) => ({ featureKey, events: ev })),
    trends: [...byDay.entries()].sort().map(([day, ev]) => ({ day, events: ev })),
    byPlan: [...byPlan.entries()].map(([plan, ev]) => ({ plan, events: ev, users: 0 })),
    byVersion: [...byVersion.entries()].map(([appVersion, ev]) => ({ appVersion, events: ev })),
    eventsByType: Object.fromEntries(byType),
    abandonmentRate: totalEvents ? abandon / totalEvents : 0,
    errorRate: totalEvents ? errors / totalEvents : 0,
    adoptionAfterReleases,
    // Legacy flat shape (GET /admin/analytics fallback readers).
    userCount: userCount ?? 0,
    totalEvents,
    topQuestions: [],
    topSearches: [],
    mostActiveUsers: [...mostActive.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([userEmail, count]) => ({ userEmail, count })),
    serviceUsage: {
      byLayer: [...byLayer.entries()].map(([layer, count]) => ({ layer, count })),
      byKind: [...byKind.entries()].map(([kind, count]) => ({ kind, count })),
    },
  });
}

/* ------------------------------------------------------------------ */
/* Clients + users                                                     */
/* ------------------------------------------------------------------ */

function publicClientRow(p: Row, cp: Row | null, planId: string | null): Row {
  return {
    id: p.id,
    email: p.email,
    name: p.name ?? cp?.name ?? null,
    username: null,
    role: p.role,
    plan: planId,
    status: p.status ?? "active",
    locationCountry: p.country ?? null,
    emailVerified: null,
    createdAt: p.created_at ?? null,
    lastSeenAt: p.last_seen_at ?? cp?.last_seen_at ?? null,
    clientUid: p.client_uid ?? cp?.client_uid ?? null,
    rating: cp?.rating ?? null,
  };
}

async function listClients(cfg: Svc, url: URL): Promise<Response> {
  const { limit, offset } = parseLimitOffset(url, 10);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const plan = url.searchParams.get("plan")?.trim() ?? "";
  const status = url.searchParams.get("status")?.trim() ?? "";
  const sort = url.searchParams.get("sort") ?? "last_seen_at";
  const order = url.searchParams.get("order") === "asc" ? "asc" : "desc";
  const sortCol = ["created_at", "email", "name", "last_seen_at"].includes(sort) ? sort : "last_seen_at";
  let ids: string[] | null = null;
  if (plan) {
    const subs = await pgGet(cfg, "user_subscriptions", `select=user_id&plan_id=eq.${encodeURIComponent(plan)}&limit=5000`);
    ids = subs.rows.map((s) => String(s.user_id));
    if (ids.length === 0) return json(200, { clients: [], total: 0, limit, offset });
  }
  const filters: string[] = [];
  if (q) {
    const like = `*${q.replace(/[%_*]/g, "")}*`;
    filters.push(`or=(email.ilike.${encodeURIComponent(like)},name.ilike.${encodeURIComponent(like)},client_uid.ilike.${encodeURIComponent(like)})`);
  }
  if (status) filters.push(`status=eq.${encodeURIComponent(status)}`);
  if (ids) filters.push(`id=in.(${ids.map(encodeURIComponent).join(",")})`);
  const params = [
    "select=*",
    ...filters,
    `order=${sortCol}.${order}`,
    `limit=${limit}`,
    `offset=${offset}`,
  ].join("&");
  const { rows, total } = await pgGet(cfg, "profiles", params);
  const profileIds = rows.map((r) => String(r.id));
  const subs = profileIds.length
    ? (await pgGet(cfg, "user_subscriptions", `select=user_id,plan_id&user_id=in.(${profileIds.map(encodeURIComponent).join(",")})&limit=1000`)).rows
    : [];
  const subMap = new Map(subs.map((s) => [String(s.user_id), String(s.plan_id)]));
  const cps = profileIds.length
    ? (await pgGet(cfg, "client_profiles", `select=*&user_id=in.(${profileIds.map(encodeURIComponent).join(",")})&limit=1000`)).rows
    : [];
  const cpMap = new Map(cps.map((c) => [String(c.user_id), c]));
  return json(200, {
    clients: rows.map((p) => publicClientRow(p, cpMap.get(String(p.id)) ?? null, subMap.get(String(p.id)) ?? null)),
    total,
    limit,
    offset,
  });
}

async function resolveClient(cfg: Svc, id: string): Promise<{ profile: Row; cp: Row | null } | null> {
  let profile: Row | null = null;
  let cp: Row | null = null;
  const byId = (await pgGet(cfg, "profiles", `select=*&id=eq.${encodeURIComponent(id)}`)).rows[0] ?? null;
  if (byId) {
    profile = byId;
    cp = (await pgGet(cfg, "client_profiles", `select=*&user_id=eq.${encodeURIComponent(id)}`)).rows[0] ?? null;
  } else {
    cp = (await pgGet(cfg, "client_profiles", `select=*&client_uid=eq.${encodeURIComponent(id)}`)).rows[0] ?? null;
    if (cp) {
      profile = (await pgGet(cfg, "profiles", `select=*&id=eq.${encodeURIComponent(String(cp.user_id))}`)).rows[0] ?? null;
    } else {
      profile = (await pgGet(cfg, "profiles", `select=*&client_uid=eq.${encodeURIComponent(id)}`)).rows[0] ?? null;
    }
  }
  if (!profile) return null;
  return { profile, cp };
}

async function getClient(cfg: Svc, db: Clients["db"], id: string): Promise<Response> {
  const found = await resolveClient(cfg, id);
  if (!found) throw err(404, "not_found", "Client not found.");
  const { profile, cp } = found;
  const { planId } = await db.getUserPlan(String(profile.id));
  const usageEvents = await pgCount(cfg, "feature_usage_events", `user_email=eq.${encodeURIComponent(String(profile.email))}`);
  const feedbackCount = await pgCount(cfg, "client_feedback", `user_email=eq.${encodeURIComponent(String(profile.email))}`);
  const notificationCount = await pgCount(cfg, "client_notifications", `user_email=eq.${encodeURIComponent(String(profile.email))}`);
  const client = publicClientRow(profile, cp, planId);
  return json(200, {
    client,
    account: client,
    usage: { events: usageEvents ?? 0 },
    feedbackCount: feedbackCount ?? 0,
    notificationCount: notificationCount ?? 0,
    features: [],
  });
}

async function suspendClient(cfg: Svc, db: Clients["db"], actor: { userId: string }, id: string, suspend: boolean): Promise<Response> {
  const found = await resolveClient(cfg, id);
  if (!found) throw err(404, "not_found", "Client not found.");
  const targetId = String(found.profile.id);
  const status = await db.getAccountStatus(targetId);
  if (suspend && status === "suspended") return json(200, { userId: targetId, status: "suspended", alreadySuspended: true });
  if (!suspend && status === "active") return json(200, { userId: targetId, status: "active", alreadyActive: true });
  if (suspend && ((await db.isAdmin(targetId)) || String(found.profile.role) === "admin")) {
    const adminCount = await db.countAdmins();
    if (adminCount <= 1) throw err(400, "last_admin", "Cannot suspend the last remaining admin.");
  }
  await db.setAccountStatus(targetId, suspend ? "suspended" : "active");
  await db.setAuthBan(targetId, suspend);
  await audit(db, actor.userId, suspend ? "admin.suspend" : "admin.unsuspend", targetId, { status: suspend ? "suspended" : "active" });
  return json(200, { userId: targetId, status: suspend ? "suspended" : "active" });
}

async function exportClients(cfg: Svc): Promise<Response> {
  const { rows, total } = await pgGet(cfg, "profiles", "select=id,email,name,role,status,client_uid,created_at,last_seen_at&order=created_at.desc&limit=5000");
  const lines = ["id,email,name,role,status,client_uid,created_at,last_seen_at"];
  for (const p of rows) {
    lines.push([p.id, p.email, p.name, p.role, p.status, p.client_uid, p.created_at, p.last_seen_at].map(escCsv).join(","));
  }
  return json(200, { filename: `clients-${utcDay()}.csv`, total, csv: lines.join("\n") });
}

async function getClientProfile(cfg: Svc, id: string): Promise<Response> {
  const found = await resolveClient(cfg, id);
  if (!found) throw err(404, "not_found", "Client not found.");
  const { profile } = found;
  const up = (await pgGet(cfg, "user_profiles", `select=*&user_id=eq.${encodeURIComponent(String(profile.id))}`)).rows[0] ?? null;
  return json(200, {
    email: profile.email,
    name: profile.name ?? null,
    role: profile.role ?? null,
    status: profile.status ?? "active",
    accountCreatedAt: profile.created_at ? Date.parse(String(profile.created_at)) : null,
    clientUid: profile.client_uid ?? null,
    profile: {
      username: up?.username ?? null,
      displayName: up?.display_name ?? null,
      bio: up?.bio ?? null,
      visibility: up?.visibility === "public" ? "public" : "private",
      photoUrl: up?.photo_url ?? null,
      coverUrl: up?.cover_url ?? null,
      createdAt: up?.created_at ? Date.parse(String(up.created_at)) : null,
      updatedAt: up?.updated_at ? Date.parse(String(up.updated_at)) : null,
      usernameChangedAt: up?.username_changed_at ? Date.parse(String(up.username_changed_at)) : null,
      usernameChangeAvailableAt: null,
    },
  });
}

async function updateClientProfile(cfg: Svc, db: Clients["db"], actor: string, id: string, body: Row): Promise<Response> {
  const found = await resolveClient(cfg, id);
  if (!found) throw err(404, "not_found", "Client not found.");
  const userId = String(found.profile.id);
  const patch: Row = { updated_at: new Date().toISOString() };
  if (body.displayName !== undefined) {
    const v = body.displayName === null ? null : String(body.displayName).trim();
    if (v !== null && (v.length < 1 || v.length > 50)) throw err(400, "validation_failed", "displayName must be 1-50 characters.");
    patch.display_name = v || null;
  }
  if (body.bio !== undefined) {
    const v = body.bio === null ? null : String(body.bio);
    if (v !== null && v.length > 500) throw err(400, "validation_failed", "bio must be 500 characters or fewer.");
    patch.bio = v || null;
  }
  if (body.visibility !== undefined) {
    if (body.visibility !== "private" && body.visibility !== "public") throw err(400, "validation_failed", "visibility must be private or public.");
    patch.visibility = body.visibility;
  }
  if (body.username !== undefined) {
    const v = body.username === null ? null : String(body.username).trim().toLowerCase();
    if (v !== null) {
      if (v.length < 3 || v.length > 30 || !/^[a-z0-9._-]+$/.test(v) || /^[._-]/.test(v) || /[._-]$/.test(v) || v.includes("..")) {
        throw err(400, "validation_failed", "username must be 3-30 characters: lowercase letters, digits, dot, underscore or hyphen, not starting or ending with a separator.");
      }
      const clash = (await pgGet(cfg, "user_profiles", `select=user_id&username=eq.${encodeURIComponent(v)}`)).rows[0];
      if (clash && String(clash.user_id) !== userId) throw err(409, "username_taken", "That username is already taken.");
      patch.username = v;
      patch.username_changed_at = new Date().toISOString();
    } else {
      patch.username = null;
    }
  }
  // Username-change cooldowns are NOT enforced here: the repo schema
  // has no cooldown column on user_profiles, so the check would be
  // invented. Format + uniqueness are the enforced rules.
  const rows = await pgUpsert(cfg, "user_profiles", { user_id: userId, ...patch }, "user_id");
  await audit(db, actor, "admin.client_profile_update", userId, { userId });
  return json(200, { profile: rows[0] ?? null });
}

async function listUsers(cfg: Svc, db: Clients["db"], url: URL): Promise<Response> {
  const { limit, offset } = parseLimitOffset(url, 50);
  const search = url.searchParams.get("search")?.trim() ?? url.searchParams.get("q")?.trim() ?? "";
  const filters: string[] = [];
  if (search) {
    const like = `*${search.replace(/[%_*]/g, "")}*`;
    filters.push(`or=(email.ilike.${encodeURIComponent(like)},name.ilike.${encodeURIComponent(like)})`);
  }
  const params = ["select=*", ...filters, "order=created_at.desc", `limit=${limit}`, `offset=${offset}`].join("&");
  const { rows, total } = await pgGet(cfg, "profiles", params);
  const ids = rows.map((r) => String(r.id));
  const subs = ids.length
    ? (await pgGet(cfg, "user_subscriptions", `select=user_id,plan_id&user_id=in.(${ids.map(encodeURIComponent).join(",")})&limit=1000`)).rows
    : [];
  const subMap = new Map(subs.map((s) => [String(s.user_id), String(s.plan_id)]));
  // Best-effort enrichment from the Auth Admin API (last sign-in).
  // If Auth Admin is unreachable the list still returns — the field
  // is simply null, never faked.
  const lastSignIn = new Map<string, string | null>();
  try {
    const page = Math.floor(offset / limit) + 1;
    const { status, data } = await authAdmin(cfg, `/users?page=${page}&per_page=${limit}`);
    if (status === 200 && data && typeof data === "object") {
      for (const u of asArray((data as Row).users)) {
        lastSignIn.set(String(u.id), typeof u.last_sign_in_at === "string" ? u.last_sign_in_at : null);
      }
    }
  } catch { /* enrichment only */ }
  return json(200, {
    users: rows.map((p) => ({
      userId: p.id,
      email: p.email,
      name: p.name ?? null,
      country: p.country ?? null,
      mobile: p.mobile ?? null,
      role: p.role,
      clientUid: p.client_uid ?? null,
      status: p.status ?? "active",
      planId: subMap.get(String(p.id)) ?? null,
      createdAt: p.created_at ?? null,
      lastSeenAt: p.last_seen_at ?? null,
      lastSignInAt: lastSignIn.get(String(p.id)) ?? null,
    })),
    total,
    limit,
    offset,
  });
}

async function getUser(cfg: Svc, db: Clients["db"], id: string): Promise<Response> {
  const p = await db.getProfile(id);
  if (!p) throw err(404, "not_found", "User not found.");
  const status = await db.getAccountStatus(id);
  const { planId, plan } = await db.getUserPlan(id);
  let lastSignInAt: string | null = null;
  try {
    const { status: st, data } = await authAdmin(cfg, `/users/${encodeURIComponent(id)}`);
    if (st === 200 && data && typeof data === "object") {
      lastSignInAt = typeof (data as Row).last_sign_in_at === "string" ? (data as Row).last_sign_in_at as string : null;
    }
  } catch { /* enrichment only */ }
  return json(200, {
    user: {
      userId: p.id,
      email: p.email,
      name: p.name,
      country: p.country,
      mobile: p.mobile,
      role: p.role,
      clientUid: p.clientUid,
      status,
      planId,
      plan: plan ? { id: plan.id, name: plan.name, dailyLimit: plan.dailyLimit } : null,
      lastSignInAt,
    },
  });
}

/* ------------------------------------------------------------------ */
/* Feedback admin, audit log, notifications, pages                     */
/* ------------------------------------------------------------------ */

async function listFeedbackAdmin(db: Clients["db"], url: URL): Promise<Response> {
  const { limit, offset } = parseLimitOffset(url, 50);
  const status = url.searchParams.get("status");
  const type = url.searchParams.get("type");
  if (status !== null && !(FEATURE_STATUSES as readonly string[]).includes(status)) {
    throw err(400, "validation_failed", `status must be one of: ${FEATURE_STATUSES.join(", ")}.`);
  }
  if (type !== null && !(FEEDBACK_TYPES as readonly string[]).includes(type)) {
    throw err(400, "validation_failed", `type must be one of: ${FEEDBACK_TYPES.join(", ")}.`);
  }
  const { items, total } = await db.listFeedbackAdmin({ status, type, limit, offset });
  return json(200, { feedback: items, total, limit, offset });
}

async function getFeedbackAdmin(db: Clients["db"], id: number): Promise<Response> {
  const item = await db.getFeedbackWithNotes(id);
  if (!item) throw err(404, "not_found", "Feedback not found.");
  return json(200, { feedback: item });
}

async function patchFeedbackAdmin(db: Clients["db"], actor: string, id: number, body: Row): Promise<Response> {
  const status = typeof body.status === "string" ? body.status.trim() : "";
  if (!(FEATURE_STATUSES as readonly string[]).includes(status)) {
    throw err(400, "validation_failed", `status must be one of: ${FEATURE_STATUSES.join(", ")}.`);
  }
  const item = await db.setFeedbackStatus(id, status as never, actor);
  if (!item) throw err(404, "not_found", "Feedback not found.");
  await audit(db, actor, "admin.feedback_status", `feedback:${id}`, { status });
  return json(200, { feedback: item });
}

async function addFeedbackNoteAdmin(cfg: Svc, db: Clients["db"], actor: string, id: number, body: Row): Promise<Response> {
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (!note) throw err(400, "validation_failed", "note is required.");
  if (note.length > 2000) throw err(400, "validation_failed", "note must be 2000 characters or fewer.");
  const existing = await db.getFeedbackWithNotes(id);
  if (!existing) throw err(404, "not_found", "Feedback not found.");
  const created = await db.addFeedbackNote(id, note, actor);
  if (!created) throw err(404, "not_found", "Feedback not found.");
  await audit(db, actor, "admin.feedback_note", `feedback:${id}`, { noteId: created.id });
  // feedback_notes has no visible_to_client column in the repo
  // schema: a note is internal-only here. The flag is accepted and
  // reported back as false, never silently stored as visible.
  return json(201, { note: { ...created, visibleToClient: false } });
}

async function getAuditLog(cfg: Svc, url: URL): Promise<Response> {
  const { limit, offset } = parseLimitOffset(url, 50);
  const { rows, total } = await pgGet(cfg, "admin_audit_log", `select=*&order=at.desc&limit=${limit}&offset=${offset}`);
  return json(200, {
    entries: rows.map((r) => ({
      id: r.id,
      at: r.at,
      actor: r.actor,
      action: r.action,
      target: r.target ?? null,
      before: r.before_json ?? null,
      after: r.after_json ?? null,
      result: r.result,
      detail: r.target ? `target: ${r.target}` : null,
    })),
    total,
    limit,
    offset,
  });
}

function pageRow(r: Row): Row {
  const vis = (r.visibility_json ?? {}) as Row;
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    navLabel: r.nav_label,
    category: r.category,
    sortOrder: r.sort_order,
    plans: Array.isArray(vis.plans) ? vis.plans : [],
    groups: Array.isArray(vis.groups) ? vis.groups : [],
    isSystem: r.is_system === true,
    status: r.status,
  };
}

async function listPagesAdmin(cfg: Svc, url: URL): Promise<Response> {
  const { limit, offset } = parseLimitOffset(url, 100);
  const { rows, total } = await pgGet(cfg, "pages", `select=*&order=category.asc,sort_order.asc&limit=${limit}&offset=${offset}`);
  if (rows.length === 0) return json(200, { pages: [], total: 0, seeded: false, limit, offset });
  return json(200, { pages: rows.map(pageRow), total, seeded: true, limit, offset });
}

async function updatePageAdmin(cfg: Svc, db: Clients["db"], actor: string, id: string, body: Row): Promise<Response> {
  const patch: Row = { updated_at: new Date().toISOString() };
  if (typeof body.title === "string" && body.title.trim()) patch.title = body.title.trim();
  if (typeof body.navLabel === "string" && body.navLabel.trim()) patch.nav_label = body.navLabel.trim();
  if (typeof body.category === "string" && body.category.trim()) patch.category = body.category.trim();
  if (body.sortOrder !== undefined) {
    const n = num(body.sortOrder);
    if (n === null) throw err(400, "validation_failed", "sortOrder must be a number.");
    patch.sort_order = n;
  }
  if (typeof body.status === "string") {
    if (!(PAGE_STATUSES as readonly string[]).includes(body.status)) {
      throw err(400, "validation_failed", `status must be one of: ${PAGE_STATUSES.join(", ")}.`);
    }
    patch.status = body.status;
  }
  if (body.plans !== undefined || body.groups !== undefined) {
    const cur = (await pgGet(cfg, "pages", `select=visibility_json&id=eq.${encodeURIComponent(id)}`)).rows[0];
    const vis = ((cur?.visibility_json ?? {}) as Row);
    patch.visibility_json = {
      plans: Array.isArray(body.plans) ? body.plans.map(String) : (vis.plans ?? []),
      groups: Array.isArray(body.groups) ? body.groups.map(String) : (vis.groups ?? []),
    };
  }
  const updated = await pgUpdate(cfg, "pages", `id=eq.${encodeURIComponent(id)}`, patch);
  if (updated.length === 0) throw err(404, "not_found", `Unknown page: ${id}.`);
  await audit(db, actor, "admin.acc.page_update", `page:${id}`, { pageId: id });
  return json(200, { page: pageRow(updated[0]) });
}

async function sendNotification(cfg: Svc, db: Clients["db"], actor: string, body: Row): Promise<Response> {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!title) throw err(400, "validation_failed", "title is required.");
  if (!text) throw err(400, "validation_failed", "body is required.");
  const audience = typeof body.audience === "string" && body.audience.trim() ? body.audience.trim() : "all";
  const plan = typeof body.plan === "string" && body.plan.trim() ? body.plan.trim() : null;
  const userEmail = typeof body.userEmail === "string" && body.userEmail.trim() ? body.userEmail.trim().toLowerCase() : null;
  let recipients: string[] = [];
  if (userEmail) {
    recipients = [userEmail];
  } else if (plan) {
    const subs = await pgGet(cfg, "user_subscriptions", `select=user_id&plan_id=eq.${encodeURIComponent(plan)}&limit=5000`);
    const ids = subs.rows.map((s) => String(s.user_id));
    if (ids.length > 0) {
      const profs = await pgGet(cfg, "profiles", `select=email&id=in.(${ids.map(encodeURIComponent).join(",")})&limit=5000`);
      recipients = profs.rows.map((p) => String(p.email).toLowerCase());
    }
  } else {
    const profs = await pgGet(cfg, "profiles", "select=email&limit=5000");
    recipients = profs.rows.map((p) => String(p.email).toLowerCase());
  }
  if (recipients.length === 0) {
    return json(200, { batchId: null, title, body: text, audience, recipients: 0, read: 0, unread: 0, byDeliveryStatus: {}, byChannel: {}, delivered: false, note: "No recipients matched this audience, so nothing was recorded." });
  }
  const batchId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `batch-${Date.now()}`;
  const rows = recipients.map((email) => ({
    user_email: email,
    title,
    body: text,
    audience,
    delivery_status: "queued",
    channel: "none",
    created_by: actor,
    payload_json: { batchId, kind: "announcement" },
  }));
  // Insert in chunks (PostgREST body-size safety).
  for (let i = 0; i < rows.length; i += 200) {
    await pgInsert(cfg, "client_notifications", rows.slice(i, i + 200));
  }
  await audit(db, actor, "admin.notification_send", `announcement:${batchId}`, { batchId, recipients: recipients.length, audience });
  return json(201, {
    batchId,
    title,
    body: text,
    audience,
    createdBy: actor,
    recipients: recipients.length,
    read: 0,
    unread: recipients.length,
    byDeliveryStatus: { queued: recipients.length },
    byChannel: { none: recipients.length },
    delivered: false,
    note: "Recorded in client inboxes (delivery_status 'queued', channel 'none'). There is no push channel on this path, so nothing is reported as sent.",
  });
}

async function listAnnouncementBatches(cfg: Svc, url: URL): Promise<Response> {
  const { limit, offset } = parseLimitOffset(url, 50);
  const { rows } = await pgGet(cfg, "client_notifications", "select=*&payload_json->>kind=eq.announcement&order=created_at.desc&limit=1000");
  const batches = new Map<string, { batch: Row; rows: Row[] }>();
  for (const r of rows) {
    const payload = (r.payload_json ?? {}) as Row;
    const batchId = String(payload.batchId ?? "");
    if (!batchId) continue;
    if (!batches.has(batchId)) {
      batches.set(batchId, { batch: { batchId, title: r.title, body: r.body, audience: r.audience, createdBy: r.created_by, createdAt: r.created_at ? Date.parse(String(r.created_at)) : null }, rows: [] });
    }
    batches.get(batchId)!.rows.push(r);
  }
  const list = [...batches.values()].map(({ batch, rows: rs }) => {
    const read = rs.filter((r) => r.read_at !== null && r.read_at !== undefined).length;
    const byDeliveryStatus: Record<string, number> = {};
    const byChannel: Record<string, number> = {};
    for (const r of rs) {
      const ds = String(r.delivery_status ?? "queued");
      byDeliveryStatus[ds] = (byDeliveryStatus[ds] ?? 0) + 1;
      const ch = String(r.channel ?? "none");
      byChannel[ch] = (byChannel[ch] ?? 0) + 1;
    }
    return { ...batch, recipients: rs.length, read, unread: rs.length - read, byDeliveryStatus, byChannel };
  }).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  const total = list.length;
  return json(200, { batches: list.slice(offset, offset + limit), total, limit, offset });
}

async function getAnnouncementBatch(cfg: Svc, batchId: string): Promise<Response> {
  const { rows } = await pgGet(cfg, "client_notifications", `select=*&payload_json->>batchId=eq.${encodeURIComponent(batchId)}&order=created_at.asc&limit=5000`);
  if (rows.length === 0) throw err(404, "not_found", `Unknown announcement batch: ${batchId}.`);
  const first = rows[0];
  const read = rows.filter((r) => r.read_at !== null && r.read_at !== undefined).length;
  const byDeliveryStatus: Record<string, number> = {};
  const byChannel: Record<string, number> = {};
  for (const r of rows) {
    const ds = String(r.delivery_status ?? "queued");
    byDeliveryStatus[ds] = (byDeliveryStatus[ds] ?? 0) + 1;
    const ch = String(r.channel ?? "none");
    byChannel[ch] = (byChannel[ch] ?? 0) + 1;
  }
  return json(200, {
    batch: {
      batchId,
      title: first.title,
      body: first.body,
      audience: first.audience,
      createdBy: first.created_by,
      createdAt: first.created_at ? Date.parse(String(first.created_at)) : null,
      recipients: rows.length,
      read,
      unread: rows.length - read,
      byDeliveryStatus,
      byChannel,
      recipientsList: rows.map((r) => ({
        id: r.id,
        userEmail: r.user_email,
        deliveryStatus: r.delivery_status,
        channel: r.channel,
        delivered: false,
        read: r.read_at !== null && r.read_at !== undefined,
        readAt: r.read_at ? Date.parse(String(r.read_at)) : null,
        createdAt: r.created_at ? Date.parse(String(r.created_at)) : null,
      })),
    },
  });
}

/* ------------------------------------------------------------------ */
/* Limits, plans, subscriptions, usage, referrals                     */
/* ------------------------------------------------------------------ */

async function getApiCallLimits(cfg: Svc): Promise<Response> {
  const global = (await pgGet(cfg, "api_call_global_limit", "select=*&id=eq.global")).rows[0] ?? null;
  const { rows } = await pgGet(cfg, "user_api_call_limits", "select=*&order=user_email.asc&limit=1000");
  return json(200, {
    globalLimit: global ? (global.daily_limit ?? null) : null,
    defaultLimit: DEFAULT_API_CALL_LIMIT,
    overrides: rows.map((r) => ({
      userEmail: r.user_email ?? null,
      userId: r.user_id,
      dailyLimit: r.daily_limit,
      updatedBy: r.updated_by ?? null,
      updatedAt: r.updated_at ? Date.parse(String(r.updated_at)) : null,
    })),
  });
}

async function putApiCallLimits(cfg: Svc, db: Clients["db"], actor: string, body: Row): Promise<Response> {
  const limit = validDailyLimit(body.dailyLimit ?? body.daily_limit);
  if (limit === undefined) throw err(400, "validation_failed", "dailyLimit must be a whole number 0-10000, or null to fall back to the default.");
  await pgUpsert(cfg, "api_call_global_limit", { id: "global", daily_limit: limit, updated_by: actor, updated_at: new Date().toISOString() }, "id");
  await audit(db, actor, "admin.api_call_global_limit", "global", { dailyLimit: limit });
  return json(200, { globalLimit: limit, defaultLimit: DEFAULT_API_CALL_LIMIT });
}

async function getApiCallLimitUser(cfg: Svc, db: Clients["db"], email: string): Promise<Response> {
  const userId = await resolveUserId(cfg, db, email);
  if (!userId) throw err(404, "not_found", `Unknown user: ${email}.`);
  const day = utcDay();
  const status = await db.getApiCallStatus(userId, day);
  return json(200, {
    userEmail: email.toLowerCase(),
    effectiveLimit: status.effectiveLimit,
    effectiveFrom: status.effectiveFrom,
    used: status.used,
    remaining: status.remaining,
    day: status.day,
    globalLimit: status.globalLimit,
    userOverride: status.userOverride,
    defaultLimit: status.defaultLimit,
  });
}

async function putApiCallLimitUser(cfg: Svc, db: Clients["db"], actor: string, email: string, body: Row): Promise<Response> {
  const limit = validDailyLimit(body.dailyLimit ?? body.daily_limit);
  if (limit === undefined) throw err(400, "validation_failed", "dailyLimit must be a whole number 0-10000, or null to clear the override.");
  const userId = await resolveUserId(cfg, db, email);
  if (!userId) throw err(404, "not_found", `Unknown user: ${email}.`);
  if (limit === null) {
    await pgDelete(cfg, "user_api_call_limits", `user_id=eq.${encodeURIComponent(userId)}`);
  } else {
    await pgUpsert(cfg, "user_api_call_limits", { user_id: userId, user_email: email.toLowerCase(), daily_limit: limit, updated_by: actor, updated_at: new Date().toISOString() }, "user_id");
  }
  await audit(db, actor, "admin.api_call_user_limit", userId, { userEmail: email.toLowerCase(), dailyLimit: limit });
  return json(200, { userEmail: email.toLowerCase(), dailyLimit: limit });
}

async function deleteApiCallLimitUser(cfg: Svc, db: Clients["db"], actor: string, email: string): Promise<Response> {
  const userId = await resolveUserId(cfg, db, email);
  if (!userId) throw err(404, "not_found", `Unknown user: ${email}.`);
  const removed = await pgDelete(cfg, "user_api_call_limits", `user_id=eq.${encodeURIComponent(userId)}`);
  await audit(db, actor, "admin.api_call_user_limit_clear", userId, { userEmail: email.toLowerCase() });
  return json(200, { userEmail: email.toLowerCase(), removed: removed > 0 });
}

async function getSubscriptionAdmin(cfg: Svc, db: Clients["db"]): Promise<Response> {
  // There is NO global/per-user chat-limit settings table in the
  // repo schema: the chat cap is the plan's daily_limit (or 50/day
  // with no plan). dailyLimit is therefore null = "no global
  // override configured; plan limits apply". PUT stays 501.
  const day = utcDay();
  const totalUsers = await pgCount(cfg, "profiles", "");
  const totalMessagesToday = await pgCount(cfg, "logical_requests", `created_at=gte.${encodeURIComponent(`${day}T00:00:00Z`)}&created_at=lte.${encodeURIComponent(`${day}T23:59:59.999Z`)}`);
  return json(200, {
    dailyLimit: null,
    day,
    totalUsers: totalUsers ?? 0,
    totalMessagesToday: totalMessagesToday ?? 0,
    note: "No global chat-limit override is configured in the repo schema; each user's cap is their plan's daily_limit (50/day with no plan).",
  });
}

async function getSubscriptionUser(cfg: Svc, db: Clients["db"], email: string): Promise<Response> {
  const userId = await resolveUserId(cfg, db, email);
  if (!userId) throw err(404, "not_found", `Unknown user: ${email}.`);
  const day = utcDay();
  const { planId, plan } = await db.getUserPlan(userId);
  const usedToday = await db.countLogicalToday(userId, day);
  const dailyLimit = plan?.dailyLimit ?? 50;
  return json(200, {
    userEmail: email.toLowerCase(),
    planId,
    dailyLimit,
    usedToday,
    remaining: Math.max(0, dailyLimit - usedToday),
    day,
  });
}

async function getFreePlanLimits(cfg: Svc): Promise<Response> {
  const { rows } = await pgGet(cfg, "free_plan_feature_limits", "select=*&order=feature.asc");
  const overrides = await pgGet(cfg, "user_free_plan_feature_limits", "select=*&limit=1000");
  const usage = await pgGet(cfg, "free_plan_feature_usage", `select=*&day=eq.${utcDay()}&limit=5000`);
  const usageMap = new Map(usage.rows.map((u) => [`${u.user_id}:${u.feature}`, Number(u.count ?? 0)]));
  const features = FREE_FEATURES.map((f) => {
    const row = rows.find((r) => String(r.feature) === f);
    return {
      id: f,
      feature: f,
      label: f,
      enforced: true,
      note: "",
      globalLimit: row ? (row.daily_limit ?? null) : null,
      effectiveDefault: row && row.daily_limit !== null && row.daily_limit !== undefined ? Number(row.daily_limit) : DEFAULT_FREE_FEATURE_LIMIT,
    };
  });
  return json(200, {
    features,
    overrides: overrides.rows.map((o) => ({
      userEmail: null,
      userId: o.user_id,
      feature: o.feature,
      dailyLimit: o.daily_limit,
      updatedBy: o.updated_by ?? null,
      updatedAt: o.updated_at ? Date.parse(String(o.updated_at)) : null,
      usedToday: usageMap.get(`${o.user_id}:${o.feature}`) ?? 0,
    })),
  });
}

async function putFreePlanLimit(cfg: Svc, db: Clients["db"], actor: string, body: Row): Promise<Response> {
  const feature = typeof body.feature === "string" ? body.feature.trim() : "";
  if (!(FREE_FEATURES as readonly string[]).includes(feature)) {
    throw err(400, "validation_failed", `feature must be one of: ${FREE_FEATURES.join(", ")}.`);
  }
  const limit = validDailyLimit(body.dailyLimit ?? body.daily_limit);
  if (limit === undefined) throw err(400, "validation_failed", "dailyLimit must be a whole number 0-10000, or null to fall back to the default (10).");
  await pgUpsert(cfg, "free_plan_feature_limits", { feature, daily_limit: limit, updated_by: actor, updated_at: new Date().toISOString() }, "feature");
  await audit(db, actor, "admin.free_plan_limit", `feature:${feature}`, { feature, dailyLimit: limit });
  return json(200, { feature, dailyLimit: limit });
}

async function getFreePlanLimitUser(cfg: Svc, db: Clients["db"], email: string): Promise<Response> {
  const userId = await resolveUserId(cfg, db, email);
  if (!userId) throw err(404, "not_found", `Unknown user: ${email}.`);
  const day = utcDay();
  const globals = await pgGet(cfg, "free_plan_feature_limits", "select=*");
  const globalMap = new Map(globals.rows.map((r) => [String(r.feature), r.daily_limit === null || r.daily_limit === undefined ? null : Number(r.daily_limit)]));
  const overrides = await pgGet(cfg, "user_free_plan_feature_limits", `select=*&user_id=eq.${encodeURIComponent(userId)}`);
  const overrideMap = new Map(overrides.rows.map((r) => [String(r.feature), Number(r.daily_limit)]));
  const usage = await pgGet(cfg, "free_plan_feature_usage", `select=*&user_id=eq.${encodeURIComponent(userId)}&day=eq.${day}`);
  const usageMap = new Map(usage.rows.map((u) => [String(u.feature), Number(u.count ?? 0)]));
  return json(200, {
    userEmail: email.toLowerCase(),
    day,
    features: FREE_FEATURES.map((f) => {
      const effective = overrideMap.get(f) ?? globalMap.get(f) ?? DEFAULT_FREE_FEATURE_LIMIT;
      const used = usageMap.get(f) ?? 0;
      return {
        feature: f,
        label: f,
        enforced: true,
        effectiveLimit: effective,
        effectiveFrom: overrideMap.has(f) ? "user-override" : globalMap.has(f) && globalMap.get(f) !== null ? "global" : "default",
        used,
        remaining: Math.max(0, (effective ?? 0) - used),
      };
    }),
  });
}

async function putFreePlanLimitUser(cfg: Svc, db: Clients["db"], actor: string, email: string, body: Row): Promise<Response> {
  const feature = typeof body.feature === "string" ? body.feature.trim() : "";
  if (!(FREE_FEATURES as readonly string[]).includes(feature)) {
    throw err(400, "validation_failed", `feature must be one of: ${FREE_FEATURES.join(", ")}.`);
  }
  const limit = validDailyLimit(body.dailyLimit ?? body.daily_limit);
  if (limit === undefined) throw err(400, "validation_failed", "dailyLimit must be a whole number 0-10000, or null to clear the override.");
  const userId = await resolveUserId(cfg, db, email);
  if (!userId) throw err(404, "not_found", `Unknown user: ${email}.`);
  if (limit === null) {
    await pgDelete(cfg, "user_free_plan_feature_limits", `user_id=eq.${encodeURIComponent(userId)}&feature=eq.${encodeURIComponent(feature)}`);
  } else {
    await pgUpsert(cfg, "user_free_plan_feature_limits", { user_id: userId, feature, daily_limit: limit, updated_by: actor, updated_at: new Date().toISOString() }, "user_id,feature");
  }
  await audit(db, actor, "admin.free_plan_user_limit", userId, { userEmail: email.toLowerCase(), feature, dailyLimit: limit });
  return json(200, { userEmail: email.toLowerCase(), feature, dailyLimit: limit });
}

async function listPlansAdmin(cfg: Svc): Promise<Response> {
  const plans = await pgGet(cfg, "plans", "select=*&order=price_usd.asc");
  const subs = await pgGet(cfg, "user_subscriptions", "select=plan_id&limit=10000");
  const counts = new Map<string, number>();
  for (const s of subs.rows) counts.set(String(s.plan_id), (counts.get(String(s.plan_id)) ?? 0) + 1);
  return json(200, {
    plans: plans.rows.map((p) => ({
      id: p.id,
      name: p.name,
      priceUsd: Number(p.price_usd),
      billingPeriod: p.billing_period ?? "monthly",
      dailyLimit: p.daily_limit ?? null,
      maxAutomations: p.max_automations,
      uploadsPerDay: p.uploads_per_day ?? null,
      features: Array.isArray(p.features) ? p.features : [],
      active: p.active !== false,
      subscribers: counts.get(String(p.id)) ?? 0,
    })),
  });
}

async function updatePlanAdmin(cfg: Svc, db: Clients["db"], actor: string, id: string, body: Row): Promise<Response> {
  if (!(PLAN_IDS as readonly string[]).includes(id)) throw err(400, "validation_failed", `Unknown plan: ${id}. Plans are free, basic, standard, premium.`);
  const patch: Row = { updated_at: new Date().toISOString() };
  if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim();
  if (body.priceUsd !== undefined) {
    const n = num(body.priceUsd);
    // plans.price_usd is CHECK-constrained to 0, 1, 10 or 100 in the schema.
    if (n === null || ![0, 1, 10, 100].includes(n)) throw err(400, "validation_failed", "priceUsd must be one of 0, 1, 10, 100 (schema check constraint).");
    patch.price_usd = n;
  }
  if (body.dailyLimit !== undefined) {
    const n = body.dailyLimit === null ? null : num(body.dailyLimit);
    if (n !== null && (n < 0 || n > 10000)) throw err(400, "validation_failed", "dailyLimit must be 0-10000 or null.");
    patch.daily_limit = n;
  }
  if (body.maxAutomations !== undefined) {
    const n = num(body.maxAutomations);
    if (n === null || n < 0 || n > 1000) throw err(400, "validation_failed", "maxAutomations must be 0-1000.");
    patch.max_automations = n;
  }
  if (body.uploadsPerDay !== undefined) {
    const n = body.uploadsPerDay === null ? null : num(body.uploadsPerDay);
    if (n !== null && (n < 0 || n > 10000)) throw err(400, "validation_failed", "uploadsPerDay must be 0-10000 or null.");
    patch.uploads_per_day = n;
  }
  if (Array.isArray(body.features)) patch.features = body.features.map(String);
  if (typeof body.active === "boolean") patch.active = body.active;
  const updated = await pgUpdate(cfg, "plans", `id=eq.${encodeURIComponent(id)}`, patch);
  if (updated.length === 0) throw err(404, "not_found", `Unknown plan: ${id}.`);
  await audit(db, actor, "admin.plan_update", `plan:${id}`, { planId: id });
  return json(200, { plan: updated[0] });
}

async function listSubscriptionsAdmin(cfg: Svc, url: URL): Promise<Response> {
  const { limit, offset } = parseLimitOffset(url, 50);
  const { rows, total } = await pgGet(cfg, "user_subscriptions", `select=*&order=updated_at.desc&limit=${limit}&offset=${offset}`);
  const ids = [...new Set(rows.map((r) => String(r.user_id)))];
  const profs = ids.length
    ? (await pgGet(cfg, "profiles", `select=id,email,name&id=in.(${ids.map(encodeURIComponent).join(",")})&limit=1000`)).rows
    : [];
  const profMap = new Map(profs.map((p) => [String(p.id), p]));
  return json(200, {
    subscriptions: rows.map((s) => {
      const p = profMap.get(String(s.user_id));
      return { userId: s.user_id, email: p?.email ?? null, name: p?.name ?? null, planId: s.plan_id, status: s.status, startedAt: s.started_at ?? null, updatedBy: s.updated_by ?? null, updatedAt: s.updated_at ?? null };
    }),
    total,
    limit,
    offset,
  });
}

async function getSubscriptionByUser(cfg: Svc, db: Clients["db"], userId: string): Promise<Response> {
  const p = await db.getProfile(userId);
  if (!p) throw err(404, "not_found", "User not found.");
  const { planId, plan } = await db.getUserPlan(userId);
  const row = (await pgGet(cfg, "user_subscriptions", `select=*&user_id=eq.${encodeURIComponent(userId)}`)).rows[0] ?? null;
  return json(200, {
    subscription: row ? { userId, email: p.email, planId: row.plan_id, status: row.status, startedAt: row.started_at ?? null, updatedBy: row.updated_by ?? null, updatedAt: row.updated_at ?? null } : null,
    planId,
    plan: plan ? { id: plan.id, name: plan.name, dailyLimit: plan.dailyLimit } : null,
  });
}

async function getUsageAdmin(cfg: Svc, url: URL): Promise<Response> {
  const day = url.searchParams.get("day") ?? utcDay();
  const { limit, offset } = parseLimitOffset(url, 50);
  const { rows, total } = await pgGet(cfg, "api_call_usage", `select=*&day=eq.${encodeURIComponent(day)}&order=count.desc&limit=${limit}&offset=${offset}`);
  const ids = [...new Set(rows.map((r) => String(r.user_id)))];
  const profs = ids.length
    ? (await pgGet(cfg, "profiles", `select=id,email&id=in.(${ids.map(encodeURIComponent).join(",")})&limit=1000`)).rows
    : [];
  const emailMap = new Map(profs.map((p) => [String(p.id), String(p.email)]));
  const logicalToday = await pgCount(cfg, "logical_requests", `created_at=gte.${encodeURIComponent(`${day}T00:00:00Z`)}&created_at=lte.${encodeURIComponent(`${day}T23:59:59.999Z`)}`);
  return json(200, {
    day,
    totalApiCalls: rows.reduce((n, r) => n + Number(r.count ?? 0), 0),
    totalLogicalRequests: logicalToday ?? 0,
    users: rows.map((r) => ({ userId: r.user_id, email: emailMap.get(String(r.user_id)) ?? null, day: r.day, count: r.count })),
    total,
    limit,
    offset,
  });
}

async function getUsageUser(cfg: Svc, db: Clients["db"], email: string): Promise<Response> {
  const userId = await resolveUserId(cfg, db, email);
  if (!userId) throw err(404, "not_found", `Unknown user: ${email}.`);
  const day = utcDay();
  const apiCall = await db.getApiCallStatus(userId, day);
  const usedToday = await db.countLogicalToday(userId, day);
  const { planId, plan } = await db.getUserPlan(userId);
  const usageRows = (await pgGet(cfg, "api_call_usage", `select=*&user_id=eq.${encodeURIComponent(userId)}&order=day.desc&limit=30`)).rows;
  return json(200, {
    userEmail: email.toLowerCase(),
    planId,
    plan: plan ? { id: plan.id, name: plan.name, dailyLimit: plan.dailyLimit } : null,
    chat: { dailyLimit: plan?.dailyLimit ?? 50, usedToday, remaining: Math.max(0, (plan?.dailyLimit ?? 50) - usedToday) },
    apiCall: { effectiveLimit: apiCall.effectiveLimit, effectiveFrom: apiCall.effectiveFrom, used: apiCall.used, remaining: apiCall.remaining, day: apiCall.day },
    history: usageRows.map((r) => ({ day: r.day, count: r.count })),
  });
}

async function listReferrals(cfg: Svc, url: URL): Promise<Response> {
  const { limit, offset } = parseLimitOffset(url, 50);
  const status = url.searchParams.get("status")?.trim() ?? "";
  const filters = status ? `status=eq.${encodeURIComponent(status)}` : "";
  const params = ["select=*", filters, "order=created_at.desc", `limit=${limit}`, `offset=${offset}`].filter(Boolean).join("&");
  const { rows, total } = await pgGet(cfg, "referrals", params);
  return json(200, { referrals: rows, total, limit, offset });
}

async function getReferralStats(cfg: Svc): Promise<Response> {
  const total = await pgCount(cfg, "referrals", "");
  const pending = await pgCount(cfg, "referrals", "status=eq.pending");
  const credited = await pgCount(cfg, "referrals", "status=eq.credited");
  const blocked = await pgCount(cfg, "referrals", "status=eq.blocked");
  const credits = await pgGet(cfg, "referral_credits", "select=amount,kind&limit=10000");
  let granted = 0;
  let spent = 0;
  for (const c of credits.rows) {
    if (c.kind === "grant") granted += Number(c.amount ?? 0);
    if (c.kind === "spend") spent += Math.abs(Number(c.amount ?? 0));
  }
  const settings = (await pgGet(cfg, "referral_settings", "select=*&id=eq.1")).rows[0] ?? null;
  return json(200, {
    total: total ?? 0,
    pending: pending ?? 0,
    credited: credited ?? 0,
    blocked: blocked ?? 0,
    creditsGranted: granted,
    creditsSpent: spent,
    bonusCredits: settings ? Number(settings.bonus_credits) : 5,
  });
}

async function getReferralSettings(cfg: Svc): Promise<Response> {
  const settings = (await pgGet(cfg, "referral_settings", "select=*&id=eq.1")).rows[0] ?? null;
  return json(200, { bonusCredits: settings ? Number(settings.bonus_credits) : 5, bonusMin: 1, bonusMax: 10000 });
}

async function putReferralSettings(cfg: Svc, db: Clients["db"], actor: string, body: Row): Promise<Response> {
  const bonus = num(body.bonusCredits ?? body.bonus_credits);
  if (bonus === null || !Number.isInteger(bonus) || bonus < 1 || bonus > 10000) {
    throw err(400, "validation_failed", "bonusCredits must be a whole number 1-10000.");
  }
  await pgUpsert(cfg, "referral_settings", { id: 1, bonus_credits: bonus, updated_by: actor, updated_at: new Date().toISOString() }, "id");
  await audit(db, actor, "admin.referral_settings", "referral_settings:1", { bonusCredits: bonus });
  return json(200, { bonusCredits: bonus });
}

async function getReferralClient(cfg: Svc, db: Clients["db"], uid: string): Promise<Response> {
  const cp = (await pgGet(cfg, "client_profiles", `select=*&client_uid=eq.${encodeURIComponent(uid)}`)).rows[0] ?? null;
  const profile = cp
    ? (await pgGet(cfg, "profiles", `select=*&id=eq.${encodeURIComponent(String(cp.user_id))}`)).rows[0] ?? null
    : (await pgGet(cfg, "profiles", `select=*&client_uid=eq.${encodeURIComponent(uid)}`)).rows[0] ?? null;
  if (!profile) throw err(404, "not_found", `Unknown client UID: ${uid}.`);
  const userId = String(profile.id);
  const email = String(profile.email).toLowerCase();
  const joins = (await pgGet(cfg, "referrals", `select=*&referrer_user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=200`)).rows;
  const referredBy = (await pgGet(cfg, "referrals", `select=*&referred_user_id=eq.${encodeURIComponent(userId)}&limit=1`)).rows[0] ?? null;
  const credits = (await pgGet(cfg, "referral_credits", `select=*&user_id=eq.${encodeURIComponent(userId)}&limit=5000`)).rows;
  let earned = 0;
  let spent = 0;
  for (const c of credits) {
    if (c.kind === "grant") earned += Number(c.amount ?? 0);
    if (c.kind === "spend") spent += Math.abs(Number(c.amount ?? 0));
  }
  const settings = (await pgGet(cfg, "referral_settings", "select=*&id=eq.1")).rows[0] ?? null;
  const bonus = settings ? Number(settings.bonus_credits) : 5;
  return json(200, {
    uid,
    email,
    referralLink: `/?ref=${uid}`,
    bonusCredits: bonus,
    joins: joins.length,
    creditedJoins: joins.filter((r) => r.status === "credited").length,
    pendingJoins: joins.filter((r) => r.status === "pending").length,
    blockedJoins: joins.filter((r) => r.status === "blocked").length,
    creditsEarned: earned,
    creditsSpent: spent,
    referralBalance: earned - spent,
    referrals: joins,
    referredBy: referredBy ? { referrerUid: referredBy.referrer_uid, status: referredBy.status, bonusCredits: referredBy.bonus_credits ?? null } : null,
  });
}

/* ------------------------------------------------------------------ */
/* Releases                                                            */
/* ------------------------------------------------------------------ */

async function listReleases(cfg: Svc, url: URL): Promise<Response> {
  const { limit, offset } = parseLimitOffset(url, 50);
  const { rows, total } = await pgGet(cfg, "releases", `select=*&order=created_at.desc&limit=${limit}&offset=${offset}`);
  return json(200, { releases: rows, total, limit, offset });
}

async function createRelease(cfg: Svc, db: Clients["db"], actor: string, body: Row): Promise<Response> {
  const kind = typeof body.kind === "string" ? body.kind.trim() : typeof body.target === "string" ? body.target.trim() : "";
  const version = typeof body.version === "string" ? body.version.trim() : "";
  if (kind !== "website" && kind !== "android") throw err(400, "validation_failed", "kind must be 'website' or 'android'.");
  if (!version) throw err(400, "validation_failed", "version is required.");
  const versionCode = body.versionCode === undefined || body.versionCode === null ? null : num(body.versionCode);
  if (body.versionCode !== undefined && body.versionCode !== null && versionCode === null) {
    throw err(400, "validation_failed", "versionCode must be a number.");
  }
  const created = await pgInsert(cfg, "releases", {
    kind,
    version,
    version_code: versionCode,
    change_summary: typeof body.changeSummary === "string" ? body.changeSummary : typeof body.releaseNotes === "string" ? body.releaseNotes : "",
    status: "draft",
    created_by: actor,
  });
  await audit(db, actor, "admin.release_create", `release:${created[0]?.id ?? ""}`, { kind, version });
  return json(201, { release: created[0] ?? null });
}

async function listReleaseArtifacts(cfg: Svc, id: string): Promise<Response> {
  const rel = (await pgGet(cfg, "releases", `select=id&id=eq.${encodeURIComponent(id)}`)).rows[0];
  if (!rel) throw err(404, "not_found", `Unknown release: ${id}.`);
  const { rows, total } = await pgGet(cfg, "release_artifacts", `select=*&release_id=eq.${encodeURIComponent(id)}&order=created_at.desc&limit=100`);
  return json(200, { artifacts: rows, total });
}

/* ------------------------------------------------------------------ */
/* Moderation                                                          */
/* ------------------------------------------------------------------ */

async function listReports(cfg: Svc, url: URL): Promise<Response> {
  const { limit } = parseLimitOffset(url, 100, 200);
  const { rows } = await pgGet(cfg, "post_reports", `select=*&status=eq.open&order=created_at.asc&limit=${limit}`);
  const postIds = [...new Set(rows.map((r) => String(r.post_id)).filter(Boolean))];
  const posts = postIds.length
    ? (await pgGet(cfg, "community_posts", `select=id,author_id,text,status&id=in.(${postIds.map(encodeURIComponent).join(",")})&limit=200`)).rows
    : [];
  const postMap = new Map(posts.map((p) => [String(p.id), p]));
  const authorIds = [...new Set(posts.map((p) => String(p.author_id)).filter(Boolean))];
  const authors = authorIds.length
    ? (await pgGet(cfg, "profiles", `select=id,email&id=in.(${authorIds.map(encodeURIComponent).join(",")})&limit=200`)).rows
    : [];
  const authorMap = new Map(authors.map((a) => [String(a.id), String(a.email)]));
  // Child-safety reports first, then oldest first (Main rule).
  const sorted = [...rows].sort((a, b) => {
    const ca = a.reason === "child_safety" ? 0 : 1;
    const cb = b.reason === "child_safety" ? 0 : 1;
    if (ca !== cb) return ca - cb;
    return String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""));
  });
  return json(200, {
    reports: sorted.map((r) => {
      const post = r.post_id ? postMap.get(String(r.post_id)) : undefined;
      return {
        id: r.id,
        postId: r.post_id,
        reporterId: r.reporter_id,
        reportedId: r.reported_id ?? null,
        reason: r.reason,
        details: r.details ?? null,
        status: r.status,
        createdAt: r.created_at,
        resolvedAt: r.resolved_at ?? null,
        resolvedBy: r.resolved_by ?? null,
        postAuthorEmail: post ? (authorMap.get(String(post.author_id)) ?? null) : null,
        postStatus: post ? String(post.status) : null,
        postExcerpt: post ? String(post.text ?? "").slice(0, 200) : null,
      };
    }),
  });
}

async function listDecisions(cfg: Svc, url: URL): Promise<Response> {
  const { limit } = parseLimitOffset(url, 100, 200);
  const { rows } = await pgGet(cfg, "moderation_decisions", `select=*&order=created_at.desc&limit=${limit}`);
  return json(200, { decisions: rows });
}

async function notifyUser(cfg: Svc, userId: string | null, title: string, body: string): Promise<void> {
  if (!userId) return;
  try {
    const profile = (await pgGet(cfg, "profiles", `select=email&id=eq.${encodeURIComponent(userId)}`)).rows[0];
    if (!profile) return;
    await pgInsert(cfg, "client_notifications", {
      user_email: String(profile.email),
      title,
      body,
      audience: "user",
      delivery_status: "queued",
      channel: "none",
      created_by: "moderation",
    });
  } catch { /* notification must never fail the moderation action */ }
}

async function decideReport(cfg: Svc, db: Clients["db"], actor: string, reportId: string, action: string, body: Row): Promise<Response> {
  if (!(MODERATION_ACTIONS as readonly string[]).includes(action)) {
    throw err(400, "validation_failed", `action must be one of: ${MODERATION_ACTIONS.join(", ")}.`);
  }
  const reason = typeof body.reason === "string" ? body.reason.slice(0, 1000) : null;
  const report = (await pgGet(cfg, "post_reports", `select=*&id=eq.${encodeURIComponent(reportId)}`)).rows[0];
  if (!report) throw err(404, "not_found", `Unknown report: ${reportId}.`);
  if (String(report.status) !== "open") throw err(409, "already_decided", "This report has already been decided.");
  const postId = report.post_id ? String(report.post_id) : null;
  let post: Row | null = null;
  if (postId) post = (await pgGet(cfg, "community_posts", `select=*&id=eq.${encodeURIComponent(postId)}`)).rows[0] ?? null;
  // A post with quarantined media can be removed but never approved
  // or restored through this route (Main overturn guard, same rule).
  if (postId && (action === "approve" || action === "restore")) {
    const quarantined = await pgCount(cfg, "community_media", `post_id=eq.${encodeURIComponent(postId)}&status=eq.quarantined`);
    if ((quarantined ?? 0) > 0) throw err(409, "media_quarantined", "This post has quarantined media and cannot be approved or restored. Quarantine review is a separate step.");
  }
  const postStatus = action === "approve" || action === "restore" ? "public" : action === "remove" ? "removed" : "pending";
  if (post) {
    await pgUpdate(cfg, "community_posts", `id=eq.${encodeURIComponent(postId!)}`, { status: postStatus, updated_at: new Date().toISOString() });
    if (action === "remove") {
      // Removed media files are KEPT for evidence (rows marked
      // 'removed', files not deleted) — Main rule.
      await pgUpdate(cfg, "community_media", `post_id=eq.${encodeURIComponent(postId!)}`, { status: "removed" });
    }
  }
  const decision = await pgInsert(cfg, "moderation_decisions", {
    report_id: reportId,
    post_id: postId,
    admin_id: actor,
    action,
    reason,
  });
  await pgUpdate(cfg, "post_reports", `id=eq.${encodeURIComponent(reportId)}`, { status: "actioned", resolved_at: new Date().toISOString(), resolved_by: actor });
  await audit(db, actor, `moderation.${action}`, `report:${reportId}`, { action, postId, reason });
  if (post) {
    const past = { approve: "approved", remove: "removed", restrict: "restricted", restore: "restored" }[action] ?? action;
    await notifyUser(cfg, String(post.author_id), "Moderation decision", `An admin ${past} your post.`);
  }
  return json(200, { decision: decision[0] ?? null, reportId, action });
}

async function listPendingMedia(cfg: Svc, url: URL): Promise<Response> {
  const { limit } = parseLimitOffset(url, 100, 200);
  const { rows } = await pgGet(cfg, "community_media", `select=*&status=eq.pending&order=created_at.asc&limit=${limit}`);
  const postIds = [...new Set(rows.map((r) => String(r.post_id)).filter(Boolean))];
  const posts = postIds.length
    ? (await pgGet(cfg, "community_posts", `select=id,author_id,text,status&id=in.(${postIds.map(encodeURIComponent).join(",")})&limit=200`)).rows
    : [];
  const postMap = new Map(posts.map((p) => [String(p.id), p]));
  // Metadata only — NEVER a file URL or bytes for suspected material.
  return json(200, {
    pendingMedia: rows.map((m) => ({
      id: m.id,
      postId: m.post_id,
      uploaderId: m.uploader_id,
      filename: m.filename,
      mime: m.mime,
      kind: m.kind,
      sizeBytes: m.size_bytes,
      width: m.width ?? null,
      height: m.height ?? null,
      durationS: m.duration_s ?? null,
      status: m.status,
      createdAt: m.created_at,
      postStatus: m.post_id ? (postMap.get(String(m.post_id))?.status ?? null) : null,
    })),
  });
}

async function approveMedia(cfg: Svc, db: Clients["db"], actor: string, mediaId: string): Promise<Response> {
  const media = (await pgGet(cfg, "community_media", `select=*&id=eq.${encodeURIComponent(mediaId)}`)).rows[0];
  if (!media) throw err(404, "not_found", `Unknown media: ${mediaId}.`);
  if (String(media.status) !== "pending") throw err(409, "not_pending", "Only pending media can be approved.");
  const updated = await pgUpdate(cfg, "community_media", `id=eq.${encodeURIComponent(mediaId)}`, { status: "ready" });
  await audit(db, actor, "moderation.media_approve", `media:${mediaId}`, { mediaId });
  // Approving the media does NOT publish its post: a pending post
  // becomes visible only through a moderation decision (approve /
  // restore). The response says so plainly.
  return json(200, { media: updated[0] ?? null, postStillPending: true, note: "Media is ready. Its post stays pending until an admin approves or restores it." });
}

async function quarantineMedia(cfg: Svc, db: Clients["db"], actor: string, mediaId: string): Promise<Response> {
  const media = (await pgGet(cfg, "community_media", `select=*&id=eq.${encodeURIComponent(mediaId)}`)).rows[0];
  if (!media) throw err(404, "not_found", `Unknown media: ${mediaId}.`);
  const updated = await pgUpdate(cfg, "community_media", `id=eq.${encodeURIComponent(mediaId)}`, { status: "quarantined" });
  await audit(db, actor, "moderation.media_quarantine", `media:${mediaId}`, { mediaId });
  return json(200, { media: updated[0] ?? null, note: "Quarantined. No file hash is computed here: hashing needs the bytes, and this function never downloads or views suspected material." });
}

async function listAppeals(cfg: Svc, url: URL): Promise<Response> {
  const { limit, offset } = parseLimitOffset(url, 50);
  const status = url.searchParams.get("status")?.trim() ?? "";
  const filters = status ? `status=eq.${encodeURIComponent(status)}` : "";
  const params = ["select=*", filters, "order=created_at.asc", `limit=${limit}`, `offset=${offset}`].filter(Boolean).join("&");
  const { rows, total } = await pgGet(cfg, "moderation_appeals", params);
  return json(200, { appeals: rows, total, limit, offset });
}

async function decideAppeal(cfg: Svc, db: Clients["db"], actor: string, appealId: string, body: Row, outcomeFromPath?: string): Promise<Response> {
  const outcome = outcomeFromPath ?? (typeof body.outcome === "string" ? body.outcome.trim() : "");
  if (outcome !== "uphold" && outcome !== "overturn") {
    throw err(400, "validation_failed", "outcome must be 'uphold' or 'overturn'.");
  }
  const resolutionReason = typeof body.reason === "string" ? body.reason.slice(0, 1000) : typeof body.resolutionReason === "string" ? body.resolutionReason.slice(0, 1000) : null;
  const appeal = (await pgGet(cfg, "moderation_appeals", `select=*&id=eq.${encodeURIComponent(appealId)}`)).rows[0];
  if (!appeal) throw err(404, "not_found", `Unknown appeal: ${appealId}.`);
  if (String(appeal.status) !== "pending") throw err(409, "already_decided", "This appeal has already been decided.");
  const postId = appeal.post_id ? String(appeal.post_id) : null;
  if (outcome === "overturn" && postId) {
    // Same guards as the decide_moderation_appeal RPC (0002):
    // quarantined media, or another open child-safety report on the
    // same post, blocks an overturn.
    const quarantined = await pgCount(cfg, "community_media", `post_id=eq.${encodeURIComponent(postId)}&status=eq.quarantined`);
    if ((quarantined ?? 0) > 0) throw err(409, "overturn_blocked", "Overturn is blocked: this post has quarantined media.");
    const otherChildSafety = (await pgGet(cfg, "post_reports", `select=id&post_id=eq.${encodeURIComponent(postId)}&reason=eq.child_safety&status=eq.open&limit=10`)).rows
      .filter((r) => String(r.id) !== String(appeal.report_id ?? ""));
    if (otherChildSafety.length > 0) throw err(409, "overturn_blocked", "Overturn is blocked: another open child-safety report exists for this post.");
    await pgUpdate(cfg, "community_posts", `id=eq.${encodeURIComponent(postId)}`, { status: "public", updated_at: new Date().toISOString() });
    await pgInsert(cfg, "moderation_decisions", { report_id: appeal.report_id ?? null, post_id: postId, admin_id: actor, action: "restore", reason: resolutionReason });
  }
  const updated = await pgUpdate(cfg, "moderation_appeals", `id=eq.${encodeURIComponent(appealId)}`, {
    status: outcome === "uphold" ? "upheld" : "overturned",
    resolved_at: new Date().toISOString(),
    resolved_by: actor,
    resolution_reason: resolutionReason,
  });
  await audit(db, actor, `moderation.appeal.${outcome}`, `appeal:${appealId}`, { appealId, outcome });
  await notifyUser(cfg, appeal.appellant_id ? String(appeal.appellant_id) : null, "Appeal decided",
    outcome === "uphold" ? "Your moderation appeal was reviewed and the original decision stands." : "Your moderation appeal was successful and your post was restored.");
  return json(200, { appeal: updated[0] ?? null });
}

/* ------------------------------------------------------------------ */
/* Verification                                                        */
/* ------------------------------------------------------------------ */

async function listVerification(cfg: Svc): Promise<Response> {
  const badges = (await pgGet(cfg, "verification_badges", "select=*&revoked_at=is.null&order=granted_at.desc&limit=500")).rows;
  const userIds = [...new Set(badges.map((b) => String(b.user_id)))];
  const profs = userIds.length
    ? (await pgGet(cfg, "profiles", `select=id,email,name&user_id=in.(${userIds.map(encodeURIComponent).join(",")})&limit=500`)).rows
    : [];
  const profMap = new Map(profs.map((p) => [String(p.id), p]));
  const history = (await pgGet(cfg, "verification_audit", "select=*&order=created_at.desc&limit=200")).rows;
  return json(200, {
    verified: badges.map((b) => ({
      userId: b.user_id,
      email: profMap.get(String(b.user_id))?.email ?? null,
      name: profMap.get(String(b.user_id))?.name ?? null,
      grantedAt: b.granted_at,
      grantedBy: b.granted_by,
      reason: b.reason ?? null,
      revokedAt: b.revoked_at ?? null,
    })),
    history: history.map((h) => ({
      id: h.id,
      userId: h.user_id,
      adminId: h.admin_id,
      action: h.action,
      reason: h.reason ?? null,
      createdAt: h.created_at,
    })),
  });
}

async function verificationAction(cfg: Svc, db: Clients["db"], actor: string, email: string, action: "grant" | "revoke", body: Row): Promise<Response> {
  const reason = typeof body.reason === "string" ? body.reason.slice(0, 500) : null;
  const userId = await resolveUserId(cfg, db, email);
  if (!userId) throw err(404, "not_found", `Unknown user: ${email}.`);
  const active = (await pgGet(cfg, "verification_badges", `select=*&user_id=eq.${encodeURIComponent(userId)}&revoked_at=is.null&limit=1`)).rows[0] ?? null;
  if (action === "grant") {
    if (active) return json(200, { email: email.toLowerCase(), granted: false, alreadyVerified: true });
    const created = await pgInsert(cfg, "verification_badges", { user_id: userId, granted_by: actor, reason });
    await pgInsert(cfg, "verification_audit", { user_id: userId, admin_id: actor, action: "grant", reason });
    await audit(db, actor, "community.verification.grant", `user:${email.toLowerCase()}`, { granted: true, reason });
    await notifyUser(cfg, userId, "Your account is now verified", "An admin granted your account the verified blue badge.");
    return json(200, { email: email.toLowerCase(), granted: true, badge: created[0] ?? null });
  }
  if (!active) return json(200, { email: email.toLowerCase(), revoked: false, notVerified: true });
  const updated = await pgUpdate(cfg, "verification_badges", `user_id=eq.${encodeURIComponent(userId)}&granted_at=eq.${encodeURIComponent(String(active.granted_at))}`, { revoked_at: new Date().toISOString() });
  await pgInsert(cfg, "verification_audit", { user_id: userId, admin_id: actor, action: "revoke", reason });
  await audit(db, actor, "community.verification.revoke", `user:${email.toLowerCase()}`, { revoked: true, reason });
  await notifyUser(cfg, userId, "Your verification badge was removed", "An admin removed the verified blue badge from your account.");
  return json(200, { email: email.toLowerCase(), revoked: true, badge: updated[0] ?? null });
}

/* ------------------------------------------------------------------ */
/* Sessions + setup                                                    */
/* ------------------------------------------------------------------ */

async function listSessions(cfg: Svc): Promise<Response> {
  // The GoTrue Admin API exposes no live session-token list, so this
  // reports per-user sign-in activity (last_sign_in_at) + ban state.
  // It is labelled exactly that — never "active sessions".
  const { status, data } = await authAdmin(cfg, "/users?page=1&per_page=100");
  if (status !== 200 || !data || typeof data !== "object") {
    throw err(502, "auth_admin_unavailable", "The Auth Admin API did not answer. Session activity is unavailable.");
  }
  const users = asArray((data as Row).users);
  return json(200, {
    sessions: users.map((u) => ({
      userId: u.id,
      email: u.email ?? null,
      lastSignInAt: u.last_sign_in_at ?? null,
      createdAt: u.created_at ?? null,
      bannedUntil: u.banned_until ?? null,
      isAdmin: false,
    })),
    total: users.length,
    note: "Sign-in activity per user (last_sign_in_at). Live session tokens are not exposed by the Auth Admin API, so this is not a live-session list and revoking here signs the user out of all sessions — it is not a lockout (R2, open decision).",
  });
}

async function revokeSession(cfg: Svc, db: Clients["db"], actor: string, userId: string): Promise<Response> {
  const p = await db.getProfile(userId);
  if (!p) throw err(404, "not_found", "User not found.");
  // GoTrue Admin "sign out user from all sessions". If this Auth
  // server does not expose the endpoint, answer an honest 501 —
  // never claim the sessions were revoked.
  const { status, data } = await authAdmin(cfg, `/users/${encodeURIComponent(userId)}/sign_out`, "POST", {});
  if (status === 404) {
    return notSupported("session_revocation_unavailable", "This Auth server does not expose the admin sign-out endpoint, so sessions could not be revoked. No sessions were changed.");
  }
  if (status < 200 || status >= 300) {
    const msg = (data as { msg?: string; message?: string } | null)?.msg ?? (data as { message?: string } | null)?.message ?? `Auth Admin answered ${status}.`;
    throw err(502, "auth_admin_error", msg);
  }
  await audit(db, actor, "admin.session_revoke", userId, { userId });
  return json(200, { userId, revoked: true, note: "Signed out of all sessions via the Auth Admin API. This is not a lockout: a fresh sign-in is still possible (R2, open decision)." });
}

async function getSetupStatus(db: Clients["db"]): Promise<Response> {
  const count = await db.countAdmins();
  return json(200, { setupNeeded: count === 0, setupRequired: count === 0, adminExists: count > 0 });
}

async function postSetup(req: Request, clients: Clients): Promise<Response> {
  const db = clients.db;
  const body = (await readJson(req)) as Row;
  const code = body.code ?? body.setupCode ?? body.setup_code;
  const tokenOk = await verifySetupToken(code, clients.env("ADMIN_BOOTSTRAP_TOKEN"));
  if (!tokenOk) {
    throw err(401, "unauthenticated", "A valid setup code is required. Set the ADMIN_BOOTSTRAP_TOKEN Edge Function secret and send it as code.");
  }
  // Minimal safe version (Main's design is file-based: the code is
  // generated server-side, shown once in the console, and only its
  // SHA-256 hash is kept in server/.secrets/admin-setup.sha256 — no
  // such filesystem exists on the Edge path, so the shared bootstrap
  // token stands in for the one-time code, with the same discipline:
  // never stored, never logged, never returned; accepted only while
  // NO admin exists).
  const existing = await db.countAdmins();
  if (existing > 0) throw err(403, "admin_already_setup", "An admin already exists — setup is closed. Use the unified sign-in instead.");
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = body.password;
  if (!email) throw err(400, "validation_failed", "An admin email is required.");
  if (email !== ADMIN_EMAIL) throw err(400, "validation_failed", "Only the admin email can be set up. No other admin email exists.");
  const pwError = validateAdminPassword(password);
  if (pwError) throw err(400, "validation_failed", pwError);
  // The password goes straight to Supabase Auth and nowhere else.
  const { userId } = await db.createAuthUser(email, password as string);
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : "Ali";
  await db.createProfile({ id: userId, email, name, role: "admin", clientUid: null });
  await db.createAdminRow(userId, email);
  return json(201, {
    ok: true,
    admin: { email, userId },
    note: "First admin created. Setup is now closed — any further call returns 403 admin_already_setup. Sign in with this email and the password you chose.",
  });
}

/* ------------------------------------------------------------------ */
/* Router                                                              */
/* ------------------------------------------------------------------ */

export async function handleAdmin(req: Request, clients: Clients): Promise<Response> {
  try {
    return await handleAdminInner(req, clients);
  } catch (e) {
    return errorResponse(e);
  }
}

async function handleAdminInner(req: Request, clients: Clients): Promise<Response> {
  const url = new URL(req.url);
  const suffix = url.pathname.replace(/^\/functions\/v1\/admin\/?/, "").replace(/^\//, "");
  const parts = suffix.split("/").filter(Boolean);
  const db = clients.db;
  const cfg = svc(clients.env);

  // Setup (public; no admin yet by definition) + session stub.
  if (req.method === "GET" && suffix === "setup") return getSetupStatus(db);
  if (req.method === "POST" && suffix === "setup") return postSetup(req, clients);
  if (suffix === "session") {
    return notSupported("session_not_supported", "There is no CSRF-cookie session on the Bearer-JWT Supabase path, so no session token is issued. Send the Supabase JWT as a Bearer token instead.");
  }

  const user = await requireAuth(req, clients.auth, db);
  requireAdminUser(user);
  const actor = user.userId;
  const method = req.method;

  // ---- Features ----
  if (suffix === "features" && method === "GET") return listFeatures(cfg);
  if (suffix === "features" && method === "PUT") return updateFeature(cfg, db, actor, (await readJson(req)) as Row);
  if (suffix === "features" && method === "POST") {
    return notSupported("custom_feature_not_supported", "Custom-feature creation needs a triggers + canned-reply store that does not exist in the repo schema. Features are managed from the seeded registry only.");
  }
  if (parts[0] === "features" && parts.length === 3 && parts[2] === "toggle" && method === "POST") {
    return toggleFeature(cfg, db, actor, decodeURIComponent(parts[1]), (await readJson(req)) as Row);
  }
  if (parts[0] === "features" && parts.length === 3 && parts[2] === "versions" && method === "GET") {
    return listFeatureVersions(cfg, decodeURIComponent(parts[1]));
  }
  if (parts[0] === "features" && parts.length === 3 && parts[2] === "rollback-config" && method === "POST") {
    return rollbackFeatureConfig(cfg, db, actor, decodeURIComponent(parts[1]), (await readJson(req)) as Row);
  }
  if (parts[0] === "features" && parts.length === 3 && parts[2] === "plans" && method === "GET") {
    return getFeaturePlans(cfg, decodeURIComponent(parts[1]));
  }
  if (parts[0] === "features" && parts.length === 3 && parts[2] === "plans" && method === "POST") {
    return setFeaturePlans(cfg, db, actor, decodeURIComponent(parts[1]), (await readJson(req)) as Row);
  }

  // ---- Overview / analytics ----
  if (suffix === "overview" && method === "GET") return getOverview(cfg);
  if ((suffix === "analytics" || suffix === "analytics/usage") && method === "GET") return getAnalytics(cfg, url);

  // ---- Releases ----
  if (suffix === "releases" && method === "GET") return listReleases(cfg, url);
  if (suffix === "releases" && method === "POST") return createRelease(cfg, db, actor, (await readJson(req)) as Row);
  if (parts[0] === "releases" && parts.length === 3 && parts[2] === "artifacts" && method === "GET") {
    return listReleaseArtifacts(cfg, decodeURIComponent(parts[1]));
  }
  if (parts[0] === "releases" && parts.length === 3 && parts[2] === "artifacts" && method === "POST") {
    return notSupported("artifact_storage_unavailable", "Release artifacts need a Storage bucket that does not exist on this path, so no file bytes can be stored. The release stays a draft.");
  }
  if (parts[0] === "releases" && parts.length === 3 && parts[2] === "publish" && method === "POST") {
    return notSupported("deployment_not_configured", "Publishing needs a deployment target, which is not configured on the Supabase path. The release stays a draft; nothing was deployed.");
  }
  if (parts[0] === "releases" && parts.length === 3 && parts[2] === "rollback" && method === "POST") {
    return notSupported("deployment_not_configured", "Rollback needs a deployed release, and nothing is deployed from this path. Nothing was rolled back.");
  }

  // ---- Clients ----
  if (suffix === "clients" && method === "GET") return listClients(cfg, url);
  if (suffix === "clients/export" && method === "GET") return exportClients(cfg);
  if (parts[0] === "clients" && parts.length === 2 && method === "GET") return getClient(cfg, db, decodeURIComponent(parts[1]));
  if (parts[0] === "clients" && parts.length === 3 && parts[2] === "suspend" && method === "POST") {
    return suspendClient(cfg, db, { userId: actor }, decodeURIComponent(parts[1]), true);
  }
  if (parts[0] === "clients" && parts.length === 3 && parts[2] === "reactivate" && method === "POST") {
    return suspendClient(cfg, db, { userId: actor }, decodeURIComponent(parts[1]), false);
  }
  if (parts[0] === "clients" && parts.length === 3 && parts[2] === "profile" && method === "GET") {
    return getClientProfile(cfg, decodeURIComponent(parts[1]));
  }
  if (parts[0] === "clients" && parts.length === 3 && parts[2] === "profile" && method === "PUT") {
    return updateClientProfile(cfg, db, actor, decodeURIComponent(parts[1]), (await readJson(req)) as Row);
  }

  // ---- Users (read-only here; suspend / assign-plan stay in admin-accounts) ----
  if (suffix === "users" && method === "GET") return listUsers(cfg, db, url);
  if (parts[0] === "users" && parts.length === 2 && method === "GET") return getUser(cfg, db, decodeURIComponent(parts[1]));

  // ---- Feedback admin ----
  if (suffix === "feedback" && method === "GET") return listFeedbackAdmin(db, url);
  if (parts[0] === "feedback" && parts.length === 2 && method === "GET") {
    const id = Number(parts[1]);
    if (!Number.isInteger(id) || id <= 0) throw err(400, "validation_failed", "A numeric feedback id is required.");
    return getFeedbackAdmin(db, id);
  }
  if (parts[0] === "feedback" && parts.length === 2 && method === "PATCH") {
    const id = Number(parts[1]);
    if (!Number.isInteger(id) || id <= 0) throw err(400, "validation_failed", "A numeric feedback id is required.");
    return patchFeedbackAdmin(db, user.email, id, (await readJson(req)) as Row);
  }
  if (parts[0] === "feedback" && parts.length === 3 && parts[2] === "notes" && method === "POST") {
    const id = Number(parts[1]);
    if (!Number.isInteger(id) || id <= 0) throw err(400, "validation_failed", "A numeric feedback id is required.");
    return addFeedbackNoteAdmin(cfg, db, user.email, id, (await readJson(req)) as Row);
  }
  if (parts[0] === "feedback" && parts.length === 3 && parts[2] === "resolve" && method === "POST") {
    const id = Number(parts[1]);
    if (!Number.isInteger(id) || id <= 0) throw err(400, "validation_failed", "A numeric feedback id is required.");
    return patchFeedbackAdmin(db, user.email, id, { status: "resolved" });
  }

  // ---- Audit log / notifications / pages ----
  if (suffix === "audit-log" && method === "GET") return getAuditLog(cfg, url);
  if (suffix === "notifications" && method === "GET") return listAnnouncementBatches(cfg, url);
  if (suffix === "notifications" && method === "POST") return sendNotification(cfg, db, user.email, (await readJson(req)) as Row);
  if (parts[0] === "notifications" && parts.length === 2 && method === "GET") {
    return getAnnouncementBatch(cfg, decodeURIComponent(parts[1]));
  }
  if (suffix === "pages" && method === "GET") return listPagesAdmin(cfg, url);
  if (suffix === "pages" && method === "POST") {
    return json(404, { error: { code: "not_found", message: "Pages cannot be created: a page row is metadata for a section that already exists as a hardcoded mount. Archive a page to hide it instead." } });
  }
  if (parts[0] === "pages" && parts.length === 2 && method === "PUT") {
    return updatePageAdmin(cfg, db, actor, decodeURIComponent(parts[1]), (await readJson(req)) as Row);
  }

  // ---- Limits ----
  if (suffix === "api-call-limits" && method === "GET") return getApiCallLimits(cfg);
  if (suffix === "api-call-limits" && method === "PUT") return putApiCallLimits(cfg, db, actor, (await readJson(req)) as Row);
  if (parts[0] === "api-call-limits" && parts[1] === "users" && parts.length === 3 && method === "GET") {
    return getApiCallLimitUser(cfg, db, decodeURIComponent(parts[2]));
  }
  if (parts[0] === "api-call-limits" && parts[1] === "users" && parts.length === 3 && method === "PUT") {
    return putApiCallLimitUser(cfg, db, actor, decodeURIComponent(parts[2]), (await readJson(req)) as Row);
  }
  if (parts[0] === "api-call-limits" && parts[1] === "users" && parts.length === 3 && method === "DELETE") {
    return deleteApiCallLimitUser(cfg, db, actor, decodeURIComponent(parts[2]));
  }
  if (suffix === "subscription" && method === "GET") return getSubscriptionAdmin(cfg, db);
  if (suffix === "subscription" && method === "PUT") {
    return notSupported("subscription_limit_not_supported", "No global/per-user chat-limit settings table exists in the repo schema, so the global chat limit cannot be changed here. Each user's cap is their plan's daily_limit (50/day with no plan).");
  }
  if (parts[0] === "subscription" && parts[1] === "users" && parts.length === 3 && method === "GET") {
    return getSubscriptionUser(cfg, db, decodeURIComponent(parts[2]));
  }
  if (parts[0] === "subscription" && parts[1] === "users" && parts.length === 3 && method === "PUT") {
    return notSupported("subscription_limit_not_supported", "No per-user chat-limit settings table exists in the repo schema, so a per-user chat limit cannot be set here. Use the API-call limits or the plan assignment instead.");
  }
  if (suffix === "free-plan/limits" && method === "GET") return getFreePlanLimits(cfg);
  if (suffix === "free-plan/limits" && method === "PUT") return putFreePlanLimit(cfg, db, actor, (await readJson(req)) as Row);
  if (parts[0] === "free-plan" && parts[1] === "limits" && parts[2] === "users" && parts.length === 4 && method === "GET") {
    return getFreePlanLimitUser(cfg, db, decodeURIComponent(parts[3]));
  }
  if (parts[0] === "free-plan" && parts[1] === "limits" && parts[2] === "users" && parts.length === 4 && method === "PUT") {
    return putFreePlanLimitUser(cfg, db, actor, decodeURIComponent(parts[3]), (await readJson(req)) as Row);
  }

  // ---- Plans / subscriptions / usage / referrals ----
  if (suffix === "plans" && method === "GET") return listPlansAdmin(cfg);
  if (parts[0] === "plans" && parts.length === 2 && method === "PUT") {
    return updatePlanAdmin(cfg, db, actor, decodeURIComponent(parts[1]), (await readJson(req)) as Row);
  }
  if (parts[0] === "plans" && parts.length >= 2 && method === "POST") {
    return notSupported("assignment_in_admin_accounts", "Plan assignment lives in the admin-accounts function, not here. Assign a plan there; this function only reads plans and subscriptions.");
  }
  if (suffix === "subscriptions" && method === "GET") return listSubscriptionsAdmin(cfg, url);
  if (parts[0] === "subscriptions" && parts.length === 2 && method === "GET") {
    return getSubscriptionByUser(cfg, db, decodeURIComponent(parts[1]));
  }
  if (suffix === "usage" && method === "GET") return getUsageAdmin(cfg, url);
  if (parts[0] === "usage" && parts[1] === "users" && parts.length === 3 && method === "GET") {
    return getUsageUser(cfg, db, decodeURIComponent(parts[2]));
  }
  if (suffix === "referrals" && method === "GET") return listReferrals(cfg, url);
  if (suffix === "referrals/stats" && method === "GET") return getReferralStats(cfg);
  if (suffix === "referrals/settings" && method === "GET") return getReferralSettings(cfg);
  if (suffix === "referrals/settings" && method === "PUT") return putReferralSettings(cfg, db, actor, (await readJson(req)) as Row);
  if (parts[0] === "referrals" && parts[1] === "clients" && parts.length === 3 && method === "GET") {
    return getReferralClient(cfg, db, decodeURIComponent(parts[2]));
  }

  // ---- Moderation ----
  if (suffix === "moderation/reports" && method === "GET") return listReports(cfg, url);
  if (suffix === "moderation/decisions" && method === "GET") return listDecisions(cfg, url);
  if (suffix === "moderation/pending-media" && method === "GET") return listPendingMedia(cfg, url);
  if (suffix === "moderation/appeals" && method === "GET") return listAppeals(cfg, url);
  if (parts[0] === "moderation" && parts[1] === "reports" && parts.length === 4 && method === "POST") {
    return decideReport(cfg, db, actor, decodeURIComponent(parts[2]), parts[3], (await readJson(req)) as Row);
  }
  if (parts[0] === "moderation" && parts[1] === "media" && parts.length === 4 && parts[3] === "approve" && method === "POST") {
    return approveMedia(cfg, db, actor, decodeURIComponent(parts[2]));
  }
  if (parts[0] === "moderation" && parts[1] === "media" && parts.length === 4 && parts[3] === "quarantine" && method === "POST") {
    return quarantineMedia(cfg, db, actor, decodeURIComponent(parts[2]));
  }
  if (parts[0] === "moderation" && parts[1] === "appeals" && parts.length === 4 && parts[3] === "decide" && method === "POST") {
    return decideAppeal(cfg, db, actor, decodeURIComponent(parts[2]), (await readJson(req)) as Row);
  }
  if (parts[0] === "moderation" && parts[1] === "appeals" && parts.length === 4 && (parts[3] === "uphold" || parts[3] === "overturn") && method === "POST") {
    return decideAppeal(cfg, db, actor, decodeURIComponent(parts[2]), (await readJson(req)) as Row, parts[3]);
  }

  // ---- Verification ----
  if (suffix === "verification" && method === "GET") return listVerification(cfg);
  if (parts[0] === "verification" && parts.length === 3 && (parts[2] === "grant" || parts[2] === "revoke") && method === "POST") {
    return verificationAction(cfg, db, actor, decodeURIComponent(parts[1]), parts[2] as "grant" | "revoke", (await readJson(req)) as Row);
  }

  // ---- Sessions ----
  if (suffix === "sessions" && method === "GET") return listSessions(cfg);
  if (parts[0] === "sessions" && parts.length === 3 && parts[2] === "revoke" && method === "POST") {
    return revokeSession(cfg, db, actor, decodeURIComponent(parts[1]));
  }

  return methodNotAllowed("GET, POST, PUT, PATCH, DELETE");
}

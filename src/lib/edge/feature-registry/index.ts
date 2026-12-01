// @ts-nocheck — Batch C (Lovable-repo completion round).
// Feature-registry Edge Function. SOURCE ONLY — NOT deployed, and it
// must NOT be deployed without Ali's explicit authorization (same hold
// as the other Edge Functions and migrations 0013-0022).
//
// Routes (path suffix after /functions/v1/feature-registry):
//   GET  /            — the registry from the features table
//                      (id, key, enabled, category, ...). When the
//                      table is empty: { features: [], seeded: false }
//                      — honest, never fake rows. (The 374-row seed
//                      lands separately.)
//   GET  /visible     — the features visible to the CALLER (any
//                      signed-in user): enabled_global only, filtered
//                      by the caller's plan (feature_visibility.plans
//                      AND feature_plans, empty = all plans) and by
//                      group membership (feature_group_members;
//                      empty groups = all groups). Served under the
//                      dispatcher's `features` case for the frontend's
//                      GET /features/visible call.
//   PUT  /:key        — admin-only enable/disable: flips
//                      enabled_global and writes an admin_audit_log
//                      row. No other write route exists.
//
// Data access: the shared Db interface has no features methods and
// _shared/* must not be modified, so reads/writes go through
// PostgREST with the service-role key (clients.env). The service key
// NEVER leaves the Edge Function runtime, is never logged and never
// appears in any response.
import { err, errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { requireAdminUser, requireAuth } from "../_shared/auth.ts";
import type { Clients } from "../_shared/entry.ts";

type Row = Record<string, unknown>;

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

async function pgGet(cfg: Svc, table: string, params = ""): Promise<Row[]> {
  const res = await fetch(`${cfg.url}/rest/v1/${table}${params ? `?${params}` : ""}`, { headers: svcHeaders(cfg) });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const msg = (data as { message?: string } | null)?.message ?? `PostgREST answered ${res.status}.`;
    throw err(502, "database_error", msg);
  }
  return Array.isArray(data) ? (data as Row[]) : [];
}

async function pgUpdate(cfg: Svc, table: string, params: string, patch: Row): Promise<Row[]> {
  const res = await fetch(`${cfg.url}/rest/v1/${table}?${params}`, {
    method: "PATCH",
    headers: { ...svcHeaders(cfg), Prefer: "return=representation" },
    body: JSON.stringify(patch),
  });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const msg = (data as { message?: string } | null)?.message ?? `PostgREST answered ${res.status}.`;
    throw err(502, "database_error", msg);
  }
  return Array.isArray(data) ? (data as Row[]) : [];
}

function registryRow(r: Row, cfgRow: Row | null, vis: Row | null, plans: string[]): Row {
  const config = (cfgRow?.config_json ?? {}) as Row;
  return {
    id: r.key,
    key: r.key,
    name: r.name,
    description: r.description ?? "",
    kind: r.kind,
    enabled: r.enabled_global === true,
    enabledGlobal: r.enabled_global === true,
    category: typeof config.category === "string" ? config.category : (typeof r.kind === "string" ? r.kind : null),
    configVersion: cfgRow?.version ?? 0,
    plans: Array.isArray(vis?.plans_json) ? vis.plans_json : [],
    groups: Array.isArray(vis?.groups_json) ? vis.groups_json : [],
    featurePlans: plans,
    availableFrom: vis?.available_from ?? null,
    availableUntil: vis?.available_until ?? null,
    updatedAt: r.updated_at ?? null,
  };
}

async function loadRegistry(cfg: Svc): Promise<{ features: Row[]; seeded: boolean }> {
  const rows = await pgGet(cfg, "features", "select=*&order=key.asc&limit=1000");
  if (rows.length === 0) return { features: [], seeded: false };
  const keys = rows.map((r) => String(r.key));
  const inList = keys.map(encodeURIComponent).join(",");
  const cfgs = await pgGet(cfg, "feature_config_versions", `select=*&feature_key=in.(${inList})&order=version.desc&limit=1000`);
  const latest = new Map<string, Row>();
  for (const c of cfgs) {
    const k = String(c.feature_key);
    if (!latest.has(k)) latest.set(k, c);
  }
  const vis = await pgGet(cfg, "feature_visibility", `select=*&feature_key=in.(${inList})&limit=1000`);
  const visMap = new Map(vis.map((v) => [String(v.feature_key), v]));
  const pls = await pgGet(cfg, "feature_plans", `select=*&feature_key=in.(${inList})&limit=5000`);
  const planMap = new Map<string, string[]>();
  for (const p of pls) {
    const k = String(p.feature_key);
    planMap.set(k, [...(planMap.get(k) ?? []), String(p.plan_id)]);
  }
  return {
    features: rows.map((r) => registryRow(r, latest.get(String(r.key)) ?? null, visMap.get(String(r.key)) ?? null, planMap.get(String(r.key)) ?? [])),
    seeded: true,
  };
}

export async function handleFeatureRegistry(req: Request, clients: Clients): Promise<Response> {
  try {
    return await handleFeatureRegistryInner(req, clients);
  } catch (e) {
    return errorResponse(e);
  }
}

async function handleFeatureRegistryInner(req: Request, clients: Clients): Promise<Response> {
  const url = new URL(req.url);
  const suffix = url.pathname.replace(/^\/functions\/v1\/(feature-registry|features)\/?/, "").replace(/^\//, "");
  const user = await requireAuth(req, clients.auth, clients.db);
  const cfg = svc(clients.env);
  const db = clients.db;

  if (req.method === "GET" && (suffix === "" || suffix === "visible")) {
    const { features, seeded } = await loadRegistry(cfg);
    if (suffix === "") return json(200, { features, seeded });
    // /visible: enabled only, filtered by the caller's plan + groups.
    // A caller with no plan is treated as 'free' (the no-plan
    // default); admins see every enabled feature.
    const { planId } = await db.getUserPlan(user.userId);
    const plan = planId ?? "free";
    const now = new Date();
    const memberGroups = new Set(
      (await pgGet(cfg, "feature_group_members", `select=feature_key,group_name&user_email=eq.${encodeURIComponent(user.email)}&limit=1000`))
        .map((m) => `${m.feature_key}:${m.group_name}`),
    );
    const visible = features.filter((f) => {
      if (f.enabled !== true) return false;
      const visPlans = (f.plans ?? []) as string[];
      const mapped = (f.featurePlans ?? []) as string[];
      // AND rule (Main D1): both sources must allow the plan when
      // either is non-empty; empty = all plans.
      if (visPlans.length > 0 && !visPlans.includes(plan)) return false;
      if (mapped.length > 0 && !mapped.includes(plan)) return false;
      const groups = (f.groups ?? []) as string[];
      if (groups.length > 0 && !groups.some((g) => memberGroups.has(`${f.key}:${g}`))) return false;
      if (f.availableFrom && new Date(String(f.availableFrom)) > now) return false;
      if (f.availableUntil && new Date(String(f.availableUntil)) < now) return false;
      return true;
    });
    return json(200, { features: visible, seeded });
  }

  if (req.method === "PUT" && suffix !== "" && suffix !== "visible") {
    requireAdminUser(user);
    const key = decodeURIComponent(suffix.split("/")[0]);
    const body = (await readJson(req)) as Row;
    const enabled = body.enabled ?? body.enabledGlobal;
    if (typeof enabled !== "boolean") throw err(400, "validation_failed", "enabled (boolean) is required.");
    const updated = await pgUpdate(cfg, "features", `key=eq.${encodeURIComponent(key)}`, {
      enabled_global: enabled,
      updated_by: user.email,
      updated_at: new Date().toISOString(),
    });
    if (updated.length === 0) throw err(404, "not_found", `Unknown feature: ${key}.`);
    try {
      await db.insertAdminAudit(user.userId, "admin.feature_toggle", `feature:${key}`, { key, enabled }, "ok");
    } catch { /* audit must never fail the toggle itself */ }
    return json(200, { feature: { key, enabled, enabledGlobal: enabled } });
  }

  return methodNotAllowed("GET, PUT");
}

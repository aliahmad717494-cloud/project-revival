// @ts-nocheck — Batch C (Lovable-repo completion round).
// Pages Edge Function. SOURCE ONLY — NOT deployed, and it must NOT
// be deployed without Ali's explicit authorization (same hold as the
// other Edge Functions and migrations 0013-0022).
//
// Routes (path suffix after /functions/v1/pages):
//   GET  /     — the pages list from the pages table, filtered to
//                what the CALLER may see: published pages whose
//                plans include the caller's plan (empty = all plans)
//                and whose groups include a group the caller belongs
//                to (empty = all groups); admins see every published
//                page. A caller with no plan is treated as 'free'.
//                When the table is empty: { pages: [], seeded: false }
//                — honest, never fake rows. (The 67-row v42 seed
//                lands separately.)
//   PUT  /:id  — admin-only update of one page row (title, nav
//                label, category, sort order, status, plans, groups).
//                No create and no delete: a page row is metadata for
//                a section that already exists as a hardcoded mount
//                — it can hide, show, rename in nav or reorder an
//                existing section, never create a new coded page.
//                Archiving is how a page is removed.
//
// Data access: the shared Db interface has no pages methods and
// _shared/* must not be modified, so reads/writes go through
// PostgREST with the service-role key (clients.env). The service key
// NEVER leaves the Edge Function runtime, is never logged and never
// appears in any response.
import { err, errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { requireAdminUser, requireAuth } from "../_shared/auth.ts";
import type { Clients } from "../_shared/entry.ts";

type Row = Record<string, unknown>;

const PAGE_STATUSES = ["draft", "published", "archived"] as const;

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

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

export async function handlePages(req: Request, clients: Clients): Promise<Response> {
  try {
    return await handlePagesInner(req, clients);
  } catch (e) {
    return errorResponse(e);
  }
}

async function handlePagesInner(req: Request, clients: Clients): Promise<Response> {
  const url = new URL(req.url);
  const suffix = url.pathname.replace(/^\/functions\/v1\/pages\/?/, "").replace(/^\//, "");
  const user = await requireAuth(req, clients.auth, clients.db);
  const cfg = svc(clients.env);
  const db = clients.db;

  if (req.method === "GET" && suffix === "") {
    const rows = await pgGet(cfg, "pages", "select=*&order=category.asc,sort_order.asc&limit=1000");
    if (rows.length === 0) return json(200, { pages: [], seeded: false });
    const { planId } = await db.getUserPlan(user.userId);
    const plan = planId ?? "free";
    const memberGroups = new Set(
      (await pgGet(cfg, "feature_group_members", `select=feature_key,group_name&user_email=eq.${encodeURIComponent(user.email)}&limit=1000`))
        .map((m) => String(m.group_name)),
    );
    const pages = rows.map(pageRow).filter((p) => {
      if (p.status !== "published") return false;
      if (user.isAdmin) return true;
      const plans = (p.plans ?? []) as string[];
      if (plans.length > 0 && !plans.includes(plan)) return false;
      const groups = (p.groups ?? []) as string[];
      if (groups.length > 0 && !groups.some((g) => memberGroups.has(g))) return false;
      return true;
    });
    return json(200, { pages, seeded: true });
  }

  if (req.method === "PUT" && suffix !== "") {
    requireAdminUser(user);
    const id = decodeURIComponent(suffix.split("/")[0]);
    const body = (await readJson(req)) as Row;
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
      const cur = (await pgGet(cfg, "pages", `select=visibility_json&id=eq.${encodeURIComponent(id)}`))[0];
      const vis = ((cur?.visibility_json ?? {}) as Row);
      patch.visibility_json = {
        plans: Array.isArray(body.plans) ? body.plans.map(String) : (vis.plans ?? []),
        groups: Array.isArray(body.groups) ? body.groups.map(String) : (vis.groups ?? []),
      };
    }
    const updated = await pgUpdate(cfg, "pages", `id=eq.${encodeURIComponent(id)}`, patch);
    if (updated.length === 0) throw err(404, "not_found", `Unknown page: ${id}.`);
    try {
      await db.insertAdminAudit(user.userId, "admin.acc.page_update", `page:${id}`, { pageId: id }, "ok");
    } catch { /* audit must never fail the update itself */ }
    return json(200, { page: pageRow(updated[0]) });
  }

  return methodNotAllowed("GET, PUT");
}

// @ts-nocheck — admin-only seed Edge Function (Batch D, data seeds).
// §AK Stage 2 follow-up — Lovable-repo completion round.
//
// WHY THIS EXISTS: the Lovable Cloud DB starts with 12 KB facts
// (target 912), 0/374 features, 0/67 pages, 0 feature-to-plan links,
// 0 briefing features. Those are DB ROWS, not code — and the repo's
// AGENTS.md forbids hand-editing drizzle/ — so the seed runs as CODE:
// this function inserts the rows with idempotent upserts, triggered
// once by an admin (see FIRST-ADMIN.md at the repo root).
//
// DATA (all ported verbatim from the Main tree — see each file's header):
//   * kb          — src/lib/edge/seed/kb-facts.ts (909 facts, Main 0023)
//   * features    — src/lib/edge/seed/features-data.ts (374, Main v26+v39+v44)
//   * pages       — src/lib/edge/seed/pages-data.ts (67, Main v42)
//   * links       — src/lib/edge/seed/links-data.ts (feature_plans: EMPTY
//                   by design in Main; briefing_admin_features: 5 built-ins)
//
// Routes (path suffix after /functions/v1/seed):
//   GET  /            — seed status: row counts vs targets, no inserts
//   POST /            { target, offset?, limit? }
//     target: "kb" | "features" | "pages" | "links" | "briefing" | "all"
//     offset: first seed-array index to insert (default 0)
//     limit:  rows per call, 1..200 (default 100)
//
// RULES:
// - Admin only: requireAuth + requireAdminUser (app_admins membership).
//   A suspended admin is refused by requireAuth (S-1), like every
//   other function.
// - Idempotent: every batch upserts with ON CONFLICT DO NOTHING
//   (ignoreDuplicates), so a re-run inserts 0 new rows and an admin's
//   later toggle is never overwritten. `inserted` / `skipped` are
//   computed honestly from a pre-check of which batch ids already
//   exist — never guessed from the upsert response.
// - Resumable: each call returns { inserted, skipped, total,
//   nextOffset, done } (plus `current` for target "all"). Edge
//   Functions have a ~2 s CPU limit, so NEVER insert all 909 facts
//   in one call — the caller loops until done (see FIRST-ADMIN.md).
// - Scope: this function touches ONLY knowledge_facts, features,
//   pages, feature_plans, briefing_admin_features (+ one
//   admin_audit_log row per call, best-effort). It NEVER touches
//   credential_slots, users/profiles passwords, sessions, or secrets.
// - Writes use a service-role client built here from env (the shared
//   Db interface has no generic seed upsert, and _shared/* must not
//   be modified for this round). The service key NEVER leaves the
//   Edge Function runtime — it is an Edge Function secret, never in
//   frontend code and never in this repo.
//
// DEPLOYMENT (do NOT run without Ali's approval):
//   1. `supabase functions deploy seed` (needs a project).
//   2. Set SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY
//      as Edge Function secrets (service key NEVER leaves the runtime).
//   3. `verify_jwt = true` in config.toml (same as the other functions).
//   4. First admin via admin-bootstrap (FIRST-ADMIN.md), then loop
//      POST /seed until every target reports done.
import { createClient } from "@supabase/supabase-js";
import { err, errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { requireAdminUser, requireAuth } from "../_shared/auth.ts";
import type { Clients } from "../_shared/entry.ts";
import { KB_FACTS, KB_FACT_COUNT, KB_TARGET_TOTAL } from "./kb-facts.ts";
import { FEATURES_DATA, FEATURES_COUNT, FEATURES_TARGET_TOTAL } from "./features-data.ts";
import { PAGES_DATA, PAGES_COUNT, PAGES_TARGET_TOTAL } from "./pages-data.ts";
import {
  BRIEFING_ADMIN_FEATURES,
  BRIEFING_ADMIN_FEATURES_COUNT,
  BRIEFING_ADMIN_FEATURES_TARGET_TOTAL,
  FEATURE_PLAN_LINKS,
  FEATURE_PLAN_LINKS_COUNT,
  FEATURE_PLAN_LINKS_TARGET_TOTAL,
} from "./links-data.ts";

const TARGETS = ["kb", "features", "pages", "links", "briefing", "all"] as const;
type Target = (typeof TARGETS)[number];
type SubTarget = Exclude<Target, "all">;
const SUB_ORDER: SubTarget[] = ["kb", "features", "pages", "links", "briefing"];
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 200;

interface SeedSet {
  table: string;
  keyColumn: string;
  total: number;
  targetTotal: number;
  rows: Array<Record<string, unknown>>;
}

function seedSetFor(target: SubTarget): SeedSet {
  switch (target) {
    case "kb":
      return {
        table: "knowledge_facts",
        keyColumn: "id",
        total: KB_FACT_COUNT,
        targetTotal: KB_TARGET_TOTAL,
        rows: KB_FACTS.map((f) => ({
          id: f.id,
          category: f.category,
          language: f.language,
          question: f.question,
          patterns: f.patterns,
          answer: f.answer,
          source_file: f.sourceFile,
          source_line: f.sourceLine,
          created_by: f.createdBy,
        })),
      };
    case "features":
      return {
        table: "features",
        keyColumn: "key",
        total: FEATURES_COUNT,
        targetTotal: FEATURES_TARGET_TOTAL,
        rows: FEATURES_DATA.map((f) => ({
          key: f.key,
          name: f.name,
          description: f.description,
          kind: f.kind,
          enabled_global: f.enabledGlobal,
          updated_by: null,
          updated_at: new Date().toISOString(),
        })),
      };
    case "pages":
      return {
        table: "pages",
        keyColumn: "id",
        total: PAGES_COUNT,
        targetTotal: PAGES_TARGET_TOTAL,
        rows: PAGES_DATA.map((p) => ({
          id: p.id,
          slug: p.slug,
          title: p.title,
          nav_label: p.navLabel,
          category: p.category,
          sort_order: p.sortOrder,
          visibility_json: p.visibilityJson,
          is_system: p.isSystem,
          status: p.status,
        })),
      };
    case "links":
      return {
        table: "feature_plans",
        keyColumn: "feature_key",
        total: FEATURE_PLAN_LINKS_COUNT,
        targetTotal: FEATURE_PLAN_LINKS_TARGET_TOTAL,
        rows: FEATURE_PLAN_LINKS.map((l) => ({
          feature_key: l.featureKey,
          plan_id: l.planId,
          added_by: "seed",
        })),
      };
    case "briefing":
      return {
        table: "briefing_admin_features",
        keyColumn: "feature",
        total: BRIEFING_ADMIN_FEATURES_COUNT,
        targetTotal: BRIEFING_ADMIN_FEATURES_TARGET_TOTAL,
        rows: BRIEFING_ADMIN_FEATURES.map((f) => ({
          feature: f.feature,
          enabled: f.enabled,
          locked: f.locked,
          added_by: f.addedBy,
        })),
      };
  }
}

function serviceClient(clients: Clients) {
  const url = clients.env("SUPABASE_URL");
  const serviceKey = clients.env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    throw err(500, "not_configured", "Supabase is not configured: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set as Edge Function secrets.");
  }
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function countRows(service: ReturnType<typeof createClient>, table: string): Promise<number> {
  const { count, error } = await service.from(table).select("*", { count: "exact", head: true });
  if (error) throw error;
  return count ?? 0;
}

async function existingKeys(
  service: ReturnType<typeof createClient>,
  table: string,
  keyColumn: string,
  keys: unknown[],
): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const { data, error } = await service.from(table).select(keyColumn).in(keyColumn, keys as string[]);
  if (error) throw error;
  return new Set(((data ?? []) as Array<Record<string, unknown>>).map((r) => String(r[keyColumn])));
}

/** First seed-array index not yet present (robust resume point). */
async function firstMissingIndex(
  service: ReturnType<typeof createClient>,
  set: SeedSet,
): Promise<number> {
  if (set.total === 0) return 0;
  const present = await existingKeys(
    service,
    set.table,
    set.keyColumn,
    set.rows.map((r) => r[set.keyColumn]),
  );
  for (let i = 0; i < set.rows.length; i++) {
    if (!present.has(String(set.rows[i][set.keyColumn]))) return i;
  }
  return set.rows.length;
}

async function seedBatch(
  service: ReturnType<typeof createClient>,
  set: SeedSet,
  offset: number,
  limit: number,
): Promise<{ inserted: number; skipped: number; total: number; nextOffset: number | null; done: boolean }> {
  const start = Math.min(Math.max(offset, 0), set.total);
  const batch = set.rows.slice(start, start + limit);
  if (batch.length === 0) {
    return { inserted: 0, skipped: 0, total: set.total, nextOffset: null, done: true };
  }
  const keys = batch.map((r) => r[set.keyColumn]);
  const already = await existingKeys(service, set.table, set.keyColumn, keys);
  const { error } = await service
    .from(set.table)
    .upsert(batch, { onConflict: set.keyColumn, ignoreDuplicates: true });
  if (error) throw error;
  const inserted = batch.length - already.size;
  const skipped = already.size;
  const next = start + batch.length;
  return {
    inserted,
    skipped,
    total: set.total,
    nextOffset: next < set.total ? next : null,
    done: next >= set.total,
  };
}

export async function handleSeed(req: Request, clients: Clients): Promise<Response> {
  try {
    const user = await requireAuth(req, clients.auth, clients.db);
    requireAdminUser(user);
    const service = serviceClient(clients);

    // GET — status only, never inserts.
    if (req.method === "GET") {
      const counts: Record<string, number> = {};
      for (const t of SUB_ORDER) {
        const set = seedSetFor(t);
        counts[set.table] = await countRows(service, set.table);
      }
      const targets: Record<string, number> = {};
      for (const t of SUB_ORDER) targets[t] = seedSetFor(t).targetTotal;
      const done: Record<string, boolean> = {};
      for (const t of SUB_ORDER) {
        const set = seedSetFor(t);
        done[t] = counts[set.table] >= set.targetTotal;
      }
      return json(200, {
        ok: true,
        counts,
        targets,
        done,
        allDone: SUB_ORDER.every((t) => done[t]),
      });
    }

    if (req.method !== "POST") return methodNotAllowed("GET, POST");

    const body = (await readJson(req)) as Record<string, unknown>;
    const targetRaw = typeof body.target === "string" ? body.target.trim() : "";
    if (!(TARGETS as readonly string[]).includes(targetRaw)) {
      throw err(400, "validation_failed", `target must be one of: ${TARGETS.join(", ")}.`);
    }
    const target = targetRaw as Target;
    const limitRaw = body.limit === undefined ? DEFAULT_LIMIT : Number(body.limit);
    if (!Number.isInteger(limitRaw) || limitRaw < 1 || limitRaw > MAX_LIMIT) {
      throw err(400, "validation_failed", `limit must be a whole number from 1 to ${MAX_LIMIT}.`);
    }
    const limit = limitRaw;
    const offsetRaw = body.offset === undefined ? undefined : Number(body.offset);
    if (offsetRaw !== undefined && (!Number.isInteger(offsetRaw) || offsetRaw < 0)) {
      throw err(400, "validation_failed", "offset must be a whole number >= 0.");
    }

    // "all": work on the first unfinished sub-target (in SUB_ORDER),
    // resuming at its first missing seed index. One batch per call.
    let current: SubTarget;
    let offset: number;
    if (target === "all") {
      current = SUB_ORDER[SUB_ORDER.length - 1];
      offset = 0;
      for (const t of SUB_ORDER) {
        const set = seedSetFor(t);
        const idx = await firstMissingIndex(service, set);
        if (idx < set.total) {
          current = t;
          offset = idx;
          break;
        }
        // All rows of this sub-target are present: move on. If this
        // is the last target, current stays "briefing" with offset =
        // total, which seedBatch reports as done with 0 inserted.
        current = t;
        offset = set.total;
      }
    } else {
      current = target;
      const set = seedSetFor(current);
      offset = offsetRaw === undefined ? 0 : Math.min(offsetRaw, set.total);
    }

    const set = seedSetFor(current);
    const result = await seedBatch(service, set, offset, limit);

    // Best-effort audit row: a failed audit write must never fail a
    // seed batch that already landed.
    try {
      await clients.db.insertAdminAudit(
        user.userId,
        "admin.seed",
        `seed:${current}`,
        { target: current, offset, limit, inserted: result.inserted, skipped: result.skipped },
        "ok",
      );
    } catch {
      // Audit is best-effort; the seed result above stands.
    }

    const allDone = target === "all"
      ? current === SUB_ORDER[SUB_ORDER.length - 1] && result.done
      : result.done;
    return json(200, {
      ok: true,
      target,
      current,
      inserted: result.inserted,
      skipped: result.skipped,
      total: result.total,
      nextOffset: result.nextOffset,
      done: target === "all" ? allDone : result.done,
    });
  } catch (e) {
    return errorResponse(e);
  }
}

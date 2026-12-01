// @ts-nocheck — Batch E (Lovable-repo completion round, 1 Dec 2026).
// knowledge-admin Edge Function — admin-only KB management over the
// existing knowledge_facts + knowledge_audit tables (migration 0000).
// SOURCE ONLY — NOT deployed, and it must NOT be deployed without
// Ali's explicit authorization (same hold as the other Edge Functions).
//
// Mirrors the Node admin (server/lib/knowledge-admin.js +
// server/lib/knowledge.js): list/search, get, add/update/delete with
// a knowledge_audit row each, reindex/test (read-only), import/export.
// Limits are the Node ones: question <= 500 chars, answer <= 4000,
// <= 20 patterns of <= 200 chars each, category from the fixed
// allowlist, source_file <= 128 chars, import max 1,000 facts,
// list limit max 200.
//
// Routes (path suffix after /functions/v1/knowledge-admin):
//   GET    /            list facts (category / language / q, paginated)
//   POST   /            add a fact { id?, category, language, question,
//                       patterns?, answer, source_file?, source_line? }
//   GET    /:id         get one fact
//   PUT    /:id         edit a fact (partial)
//   DELETE /:id         delete a fact (+ audit row)
//   POST   /reindex     validate the store; lexical retrieval is
//                       computed live (kb.ts), so there is no stored
//                       index to rebuild — this returns the fact count
//   POST   /test        { question, lang? } — preview what the KB
//                       would answer; read-only, never counts as chat
//   GET    /export      JSON download of the whole store
//   POST   /import      JSON array (or { facts: [...] }), upsert by id
//                       or question+language, in batches of 100
//   GET    /audit       knowledge_audit rows, newest first
//
// AUTH: every route requires a valid admin (requireAuth +
// requireAdminUser — app_admins membership). Identity comes ONLY
// from the validated JWT, never from the body.
//
// NOTE on data access: the shared Db interface (_shared/types.ts)
// has no knowledge_facts CRUD methods and _shared/* is frozen, so
// this handler builds its own service-role client from the handler
// context's env accessor (clients.env), the same precedent as
// username-claim/index.ts. The service key NEVER leaves the runtime.
import { createClient } from "@supabase/supabase-js";
import { err, errorResponse, json, methodNotAllowed, readJson, CORS_HEADERS } from "../_shared/http.ts";
import { requireAdminUser, requireAuth } from "../_shared/auth.ts";
import type { Clients } from "../_shared/entry.ts";
import { searchKnowledge } from "../_shared/kb.ts";
import type { KbFact } from "../_shared/types.ts";

const CATEGORIES = ["app-howto", "providers-limits", "setup-troubleshooting", "voice-wakeword", "admin", "faq", "islamic"];
const LANGUAGES = ["en", "ur", "pa", "hi", "ar", "it"];
const MAX_LIST_LIMIT = 200;
const MAX_IMPORT_FACTS = 1000;
const IMPORT_BATCH = 100;
const MAX_PATTERNS = 20;
const MAX_QUESTION_CHARS = 500;
const MAX_ANSWER_CHARS = 4000;
const MAX_SOURCE_CHARS = 128;
const MAX_PATTERN_CHARS = 200;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,127}$/;

function serviceClient(clients: Clients) {
  const url = clients.env("SUPABASE_URL");
  const key = clients.env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw err(503, "service_unavailable", "Supabase is not configured for this function.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function parseLimitOffset(url: URL): { limit: number; offset: number } {
  const limitRaw = Number(url.searchParams.get("limit") ?? "50");
  const offsetRaw = Number(url.searchParams.get("offset") ?? "0");
  return {
    limit: Number.isInteger(limitRaw) ? Math.min(Math.max(limitRaw, 1), MAX_LIST_LIMIT) : 50,
    offset: Number.isInteger(offsetRaw) ? Math.max(offsetRaw, 0) : 0,
  };
}

function toFact(row: Record<string, unknown>): KbFact & Record<string, unknown> {
  return {
    id: row.id as string,
    category: row.category as string,
    language: row.language as string,
    question: row.question as string,
    patterns: Array.isArray(row.patterns) ? (row.patterns as string[]) : [],
    answer: row.answer as string,
    source_file: (row.source_file as string | null) ?? null,
    source_line: (row.source_line as number | null) ?? null,
    created_by: (row.created_by as string | null) ?? null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
  };
}

function validatePatterns(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw err(400, "validation_failed", "patterns must be an array of strings.");
  if (raw.length > MAX_PATTERNS) throw err(400, "validation_failed", `At most ${MAX_PATTERNS} patterns per fact.`);
  return raw.map((p) => {
    if (typeof p !== "string") throw err(400, "validation_failed", "patterns must be strings.");
    const t = p.trim();
    if (t.length > MAX_PATTERN_CHARS) throw err(400, "validation_failed", `Each pattern must be ${MAX_PATTERN_CHARS} characters or fewer.`);
    return t;
  }).filter(Boolean);
}

interface FactPatch {
  id?: string;
  category?: string;
  language?: string;
  question?: string;
  patterns?: string[];
  answer?: string;
  source_file?: string;
  source_line?: number | null;
}

function validateFactBody(body: Record<string, unknown>, partial: boolean): FactPatch {
  const out: FactPatch = {};
  if (body.id !== undefined && body.id !== null && body.id !== "") {
    const id = String(body.id).trim();
    if (!ID_RE.test(id)) throw err(400, "validation_failed", "id must be lowercase letters, digits and hyphens, starting with a letter or digit.");
    out.id = id;
  }
  if (body.category !== undefined) {
    const c = typeof body.category === "string" ? body.category.trim() : "";
    if (!CATEGORIES.includes(c)) throw err(400, "validation_failed", `category must be one of: ${CATEGORIES.join(", ")}.`);
    out.category = c;
  } else if (!partial) {
    throw err(400, "validation_failed", "category is required.");
  }
  if (body.language !== undefined) {
    const l = typeof body.language === "string" ? body.language.trim() : "";
    if (!LANGUAGES.includes(l)) throw err(400, "validation_failed", `language must be one of: ${LANGUAGES.join(", ")}.`);
    out.language = l;
  } else if (!partial) {
    throw err(400, "validation_failed", "language is required.");
  }
  if (body.question !== undefined) {
    const q = typeof body.question === "string" ? body.question.trim() : "";
    if (!q) throw err(400, "validation_failed", "question is required.");
    if (q.length > MAX_QUESTION_CHARS) throw err(400, "validation_failed", `question must be ${MAX_QUESTION_CHARS} characters or fewer.`);
    out.question = q;
  } else if (!partial) {
    throw err(400, "validation_failed", "question is required.");
  }
  if (body.answer !== undefined) {
    const a = typeof body.answer === "string" ? body.answer.trim() : "";
    if (!a) throw err(400, "validation_failed", "answer is required.");
    if (a.length > MAX_ANSWER_CHARS) throw err(400, "validation_failed", `answer must be ${MAX_ANSWER_CHARS} characters or fewer.`);
    out.answer = a;
  } else if (!partial) {
    throw err(400, "validation_failed", "answer is required.");
  }
  if (body.patterns !== undefined) out.patterns = validatePatterns(body.patterns);
  const sourceRaw = body.source_file ?? body.source;
  if (sourceRaw !== undefined && sourceRaw !== null && sourceRaw !== "") {
    const s = String(sourceRaw).trim();
    if (s.length > MAX_SOURCE_CHARS) throw err(400, "validation_failed", `source_file must be ${MAX_SOURCE_CHARS} characters or fewer.`);
    out.source_file = s;
  }
  if (body.source_line !== undefined && body.source_line !== null) {
    const n = Number(body.source_line);
    if (!Number.isInteger(n)) throw err(400, "validation_failed", "source_line must be a whole number.");
    out.source_line = n;
  }
  return out;
}

async function writeAudit(service: ReturnType<typeof createClient>, action: string, factId: string | null, actor: string, detail: Record<string, unknown>): Promise<void> {
  const { error } = await service.from("knowledge_audit").insert({
    action, fact_id: factId, actor, detail,
  });
  if (error) throw error;
}

export async function handleKnowledgeAdmin(req: Request, clients: Clients): Promise<Response> {
  try {
    return await handleKnowledgeAdminInner(req, clients);
  } catch (e) {
    return errorResponse(e);
  }
}

async function handleKnowledgeAdminInner(req: Request, clients: Clients): Promise<Response> {
  const url = new URL(req.url);
  const suffix = url.pathname.replace(/^\/functions\/v1\/knowledge-admin\/?/, "").replace(/^\//, "");
  const user = await requireAuth(req, clients.auth, clients.db);
  requireAdminUser(user);
  const service = serviceClient(clients);

  // ---- GET /audit (must precede /:id) ----
  if (req.method === "GET" && suffix === "audit") {
    const { limit, offset } = parseLimitOffset(url);
    const factId = url.searchParams.get("factId") ?? url.searchParams.get("fact_id");
    let q = service.from("knowledge_audit").select("*", { count: "exact" });
    if (factId) q = q.eq("fact_id", factId);
    const { data, error, count } = await q.order("created_at", { ascending: false }).range(offset, offset + Math.max(1, limit) - 1);
    if (error) throw error;
    return json(200, { audit: (data as Record<string, unknown>[]) ?? [], total: count ?? 0, limit, offset });
  }

  // ---- GET /export ----
  if (req.method === "GET" && suffix === "export") {
    const { data, error } = await service.from("knowledge_facts").select("*").order("id");
    if (error) throw error;
    const facts = ((data as Record<string, unknown>[]) ?? []).map(toFact);
    return json(200, { version: 1, exportedAt: new Date().toISOString(), facts });
  }

  // ---- POST /reindex ----
  if (req.method === "POST" && suffix === "reindex") {
    // Lexical retrieval (kb.ts) is computed live over the table — there
    // is no stored index to rebuild. Reindex here is an honest
    // validation pass: every fact must parse and carry its fields.
    const { data, error } = await service.from("knowledge_facts").select("*");
    if (error) throw error;
    const rows = (data as Record<string, unknown>[]) ?? [];
    let invalid = 0;
    for (const r of rows) {
      if (!r.id || !r.category || !r.language || !r.question || !r.answer) invalid++;
    }
    return json(200, {
      ok: true,
      facts: rows.length,
      invalid,
      indexedAt: new Date().toISOString(),
      note: "Retrieval is lexical and computed live from knowledge_facts — no stored index exists, so reindex validates the store instead of rebuilding one.",
    });
  }

  // ---- POST /test (read-only preview) ----
  if (req.method === "POST" && suffix === "test") {
    const body = await readJson(req);
    const question = typeof body.question === "string" ? body.question.trim() : "";
    if (!question) throw err(400, "validation_failed", "question is required.");
    const lang = typeof body.lang === "string" ? body.lang : "en";
    const facts = await clients.db.listKnowledgeFacts();
    const hit = searchKnowledge(facts, { text: question, lang });
    if (!hit) return json(200, { matched: false, fact: null, score: null, matchedPattern: null });
    return json(200, { matched: true, fact: hit.fact, score: hit.score, matchedPattern: hit.matchedPattern });
  }

  // ---- POST /import ----
  if (req.method === "POST" && suffix === "import") {
    const body = await readJson(req);
    const rawFacts = Array.isArray(body) ? body : Array.isArray(body.facts) ? body.facts : null;
    if (!rawFacts) throw err(400, "validation_failed", "Send a JSON array of facts, or { facts: [...] }.");
    if (rawFacts.length === 0) throw err(400, "validation_failed", "No facts to import.");
    if (rawFacts.length > MAX_IMPORT_FACTS) throw err(400, "validation_failed", `At most ${MAX_IMPORT_FACTS} facts per import.`);
    let inserted = 0;
    let updated = 0;
    for (let start = 0; start < rawFacts.length; start += IMPORT_BATCH) {
      const batch = rawFacts.slice(start, start + IMPORT_BATCH);
      for (const raw of batch) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
          throw err(400, "validation_failed", "Each imported fact must be an object.");
        }
        const checked = validateFactBody(raw as Record<string, unknown>, false);
        const row: Record<string, unknown> = {
          category: checked.category,
          language: checked.language,
          question: checked.question,
          patterns: checked.patterns ?? [],
          answer: checked.answer,
          source_file: checked.source_file ?? "admin",
          source_line: checked.source_line ?? null,
          created_by: user.email,
          updated_at: new Date().toISOString(),
        };
        let targetId: string | null = checked.id ?? null;
        if (!targetId) {
          // Upsert by question+language when no id is given.
          const { data } = await service.from("knowledge_facts").select("id").eq("question", checked.question).eq("language", checked.language).maybeSingle();
          targetId = (data as Record<string, unknown> | null)?.id as string | null;
        }
        if (targetId) {
          const { count: exists } = await service.from("knowledge_facts").select("id", { count: "exact", head: true }).eq("id", targetId);
          const { error } = await service.from("knowledge_facts").upsert({ id: targetId, ...row }, { onConflict: "id" });
          if (error) throw error;
          if ((exists ?? 0) > 0) updated++;
          else inserted++;
        } else {
          const genId = `kb-admin-${Math.random().toString(16).slice(2, 10)}`;
          const { error } = await service.from("knowledge_facts").insert({ id: genId, ...row });
          if (error) throw error;
          inserted++;
        }
      }
    }
    // One 'import' audit row for the whole upsert loop (Node parity:
    // the v9 CHECK allows only create/update/delete/import, and the
    // import loop writes a single import row, not one per fact).
    await writeAudit(service, "import", null, user.email, { inserted, updated, total: inserted + updated });
    return json(200, { ok: true, inserted, updated, total: inserted + updated });
  }

  // ---- GET / (list / search) ----
  if (req.method === "GET" && suffix === "") {
    const { limit, offset } = parseLimitOffset(url);
    const category = url.searchParams.get("category");
    const language = url.searchParams.get("language");
    const q = url.searchParams.get("q");
    if (category !== null && !CATEGORIES.includes(category)) {
      throw err(400, "validation_failed", `category must be one of: ${CATEGORIES.join(", ")}.`);
    }
    if (language !== null && !LANGUAGES.includes(language)) {
      throw err(400, "validation_failed", `language must be one of: ${LANGUAGES.join(", ")}.`);
    }
    let query = service.from("knowledge_facts").select("*", { count: "exact" });
    if (category) query = query.eq("category", category);
    if (language) query = query.eq("language", language);
    if (q) {
      // Commas split PostgREST .or() filters, so strip them from the term.
      const term = q.replace(/,/g, " ").trim();
      if (term) query = query.or(`question.ilike.%${term}%,answer.ilike.%${term}%`);
    }
    const { data, error, count } = await query.order("id").range(offset, offset + Math.max(1, limit) - 1);
    if (error) throw error;
    return json(200, { facts: ((data as Record<string, unknown>[]) ?? []).map(toFact), total: count ?? 0, limit, offset });
  }

  // ---- POST / (add) ----
  if (req.method === "POST" && suffix === "") {
    const checked = validateFactBody(await readJson(req), false);
    const id = checked.id ?? `kb-admin-${Math.random().toString(16).slice(2, 10)}`;
    const { data, error } = await service.from("knowledge_facts").insert({
      id,
      category: checked.category,
      language: checked.language,
      question: checked.question,
      patterns: checked.patterns ?? [],
      answer: checked.answer,
      source_file: checked.source_file ?? "admin",
      source_line: checked.source_line ?? null,
      created_by: user.email,
    }).select("*").single();
    if (error) {
      if ((error as { code?: string }).code === "23505") throw err(409, "conflict", `A fact with id ${id} already exists.`);
      throw error;
    }
    await writeAudit(service, "create", id, user.email, { category: checked.category, language: checked.language });
    return json(201, { fact: toFact(data as Record<string, unknown>) });
  }

  // ---- /:id routes ----
  const id = suffix.split("/")[0];
  if (id && !suffix.includes("/")) {
    if (req.method === "GET") {
      const { data, error } = await service.from("knowledge_facts").select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      if (!data) throw err(404, "not_found", "Fact not found.");
      return json(200, { fact: toFact(data as Record<string, unknown>) });
    }
    if (req.method === "PUT") {
      const checked = validateFactBody(await readJson(req), true);
      if (Object.keys(checked).length === 0) throw err(400, "validation_failed", "Send at least one field to update.");
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (checked.category !== undefined) patch.category = checked.category;
      if (checked.language !== undefined) patch.language = checked.language;
      if (checked.question !== undefined) patch.question = checked.question;
      if (checked.patterns !== undefined) patch.patterns = checked.patterns;
      if (checked.answer !== undefined) patch.answer = checked.answer;
      if (checked.source_file !== undefined) patch.source_file = checked.source_file;
      if (checked.source_line !== undefined) patch.source_line = checked.source_line;
      const { data, error } = await service.from("knowledge_facts").update(patch).eq("id", id).select("*").maybeSingle();
      if (error) throw error;
      if (!data) throw err(404, "not_found", "Fact not found.");
      await writeAudit(service, "update", id, user.email, patch);
      return json(200, { fact: toFact(data as Record<string, unknown>) });
    }
    if (req.method === "DELETE") {
      const { data, error } = await service.from("knowledge_facts").delete().eq("id", id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw err(404, "not_found", "Fact not found.");
      await writeAudit(service, "delete", id, user.email, {});
      return json(200, { ok: true, deleted: id });
    }
  }

  return methodNotAllowed("GET, POST, PUT, DELETE");
}

// @ts-nocheck
/**
 * Knowledge Training section (Stream 5 — LOCAL-FIRST COMPLETE SYSTEM).
 *
 * Admin-gated training interface for the local knowledge base, wired to
 * the REAL backend (src/modules/ai/admin-api.ts over /api/v1/knowledge).
 * Ali adds / edits / deletes facts, re-indexes, previews what the KB
 * would answer, and imports / exports the whole store as JSON — no
 * rebuild, no provider call.
 *
 * Gating follows AdminProviderManager: the ONLY gate is the server admin
 * session (HttpOnly cookie + in-memory CSRF token). Locked = a short
 * message pointing at the unified sign-in page (24 Nov 2026 ~16:21 PKT
 * — no separate admin sign-in form exists any more) and no tables.
 *
 * Honesty rules (binding):
 * - Every count shown (total facts, reindex facts) is a server number —
 *   never counted client-side.
 * - The test-retrieval preview is read-only: it never counts as a chat
 *   send and never calls a provider. A "no match" result is shown as
 *   such — the assistant would fall through to the next layer (API chat).
 * - When the backend is not running, the section shows the honest "chat
 *   backend unavailable" state — never fake data.
 * - Import reports the server's added / updated / skipped counts, with
 *   per-fact errors when the server reports them.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChatAdminApi, ChatAdminError, KNOWLEDGE_CATEGORIES, KNOWLEDGE_LANGUAGES, isAuthError,
  type KnowledgeAuditEntry, type KnowledgeFact, type KnowledgeTestPreview,
} from '../modules/ai/admin-api';
import { getBackendUnavailableMessage } from '../modules/config';

const LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  ur: 'Urdu',
  pa: 'Punjabi',
  hi: 'Hindi',
  ar: 'Arabic',
  it: 'Italian',
};

const PAGE_SIZE = 50;

interface Props {
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

interface FactDraft {
  category: string;
  language: string;
  question: string;
  patterns: string;
  answer: string;
  source: string;
  sourceLine: string;
}

function emptyDraft(category: string): FactDraft {
  return { category, language: 'en', question: '', patterns: '', answer: '', source: 'admin', sourceLine: '' };
}

function draftFromFact(fact: KnowledgeFact): FactDraft {
  return {
    category: fact.category,
    language: fact.language,
    question: fact.question,
    patterns: (fact.patterns || []).join(', '),
    answer: fact.answer,
    source: fact.source_file || 'admin',
    sourceLine: fact.source_line === null || fact.source_line === undefined ? '' : String(fact.source_line),
  };
}

/** Draft -> API input. Patterns are comma-separated in the form. */
function draftToInput(draft: FactDraft) {
  const patterns = draft.patterns.split(',').map((p) => p.trim()).filter((p) => p.length > 0);
  const sourceLine = draft.sourceLine.trim() === '' ? null : Number(draft.sourceLine);
  return {
    category: draft.category,
    language: draft.language,
    question: draft.question.trim(),
    answer: draft.answer.trim(),
    patterns,
    source_file: draft.source.trim() || 'admin',
    source_line: sourceLine,
  };
}

function fmtDate(ms: number | null | undefined): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString();
}

export default function KnowledgeTrainingSection({ fetchFn, baseUrl }: Props) {
  const api = useMemo(() => new ChatAdminApi({ baseUrl, fetchFn }), [baseUrl, fetchFn]);
  const [status, setStatus] = useState<'loading' | 'down' | 'ready'>('loading');
  // Admin session: the ONLY gate here. 'checking' = session probe in
  // flight; 'locked' = no valid session (message only, no tables);
  // 'unlocked' = signed in.
  const [auth, setAuth] = useState<'checking' | 'locked' | 'unlocked'>('checking');
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [facts, setFacts] = useState<KnowledgeFact[]>([]);
  const [totalFacts, setTotalFacts] = useState<number>(0);
  const [categories, setCategories] = useState<string[]>([...KNOWLEDGE_CATEGORIES]);
  const [search, setSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterLanguage, setFilterLanguage] = useState('all');
  const [offset, setOffset] = useState(0);
  const [draft, setDraft] = useState<FactDraft>(() => emptyDraft('faq'));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reindexResult, setReindexResult] = useState<{ facts: number; durationMs: number } | null>(null);
  const [reindexBusy, setReindexBusy] = useState(false);
  const [testText, setTestText] = useState('');
  const [testLang, setTestLang] = useState('en');
  const [testResult, setTestResult] = useState<KnowledgeTestPreview | null>(null);
  const [testBusy, setTestBusy] = useState(false);
  const [audit, setAudit] = useState<KnowledgeAuditEntry[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [importBusy, setImportBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const lockOnAuthError = useCallback((e: unknown): boolean => {
    if (isAuthError(e)) {
      setAuth('locked');
      setAdminEmail(null);
      setNotice({ kind: 'error', text: 'Your session expired — sign in again on the sign-in page.' });
      return true;
    }
    return false;
  }, []);

  const loadFacts = useCallback(async (nextOffset = 0) => {
    try {
      const res = await api.listKnowledgeFacts({
        category: filterCategory === 'all' ? undefined : filterCategory,
        language: filterLanguage === 'all' ? undefined : filterLanguage,
        q: search.trim() || undefined,
        limit: PAGE_SIZE,
        offset: nextOffset,
      });
      setFacts(res.facts);
      setTotalFacts(res.total);
      setOffset(nextOffset);
      if (Array.isArray(res.categories) && res.categories.length > 0) setCategories(res.categories);
    } catch (e) {
      if (!lockOnAuthError(e)) setNotice({ kind: 'error', text: e instanceof ChatAdminError ? e.message : 'Could not load the knowledge base.' });
    }
  }, [api, filterCategory, filterLanguage, search, lockOnAuthError]);

  const loadAudit = useCallback(async () => {
    try {
      const res = await api.listKnowledgeAudit(PAGE_SIZE, 0);
      setAudit(res.entries);
      setAuditTotal(res.total);
    } catch (e) {
      if (!lockOnAuthError(e)) setNotice({ kind: 'error', text: e instanceof ChatAdminError ? e.message : 'Could not load the audit log.' });
    }
  }, [api, lockOnAuthError]);

  const refreshAll = useCallback(async () => {
    await loadFacts(0);
    await loadAudit();
  }, [loadFacts, loadAudit]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setStatus('loading');
      try {
        await api.getHealth();
      } catch {
        if (!cancelled) setStatus('down');
        return;
      }
      if (cancelled) return;
      setStatus('ready');
      try {
        const session = await api.getSession();
        if (cancelled) return;
        setAuth('unlocked');
        setAdminEmail(session.admin.email);
        await refreshAll();
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ChatAdminError && e.status === 401) {
          setAuth('locked');
          setAdminEmail(null);
        } else {
          setNotice({ kind: 'error', text: e instanceof ChatAdminError ? e.message : 'Could not check the admin session.' });
        }
      }
    })();
    return () => { cancelled = true; };
  }, [api, refreshAll]);

  // Refetch the table when a filter changes (from the top, page 1).
  useEffect(() => {
    if (auth !== 'unlocked') return;
    loadFacts(0);
  }, [filterCategory, filterLanguage, auth, loadFacts]);

  async function saveFact() {
    if (draft.question.trim() === '' || draft.answer.trim() === '') {
      setNotice({ kind: 'error', text: 'Question and answer are both required.' });
      return;
    }
    setSaving(true);
    try {
      const input = draftToInput(draft);
      if (editingId) {
        await api.updateKnowledgeFact(editingId, input);
        setNotice({ kind: 'ok', text: 'Fact updated.' });
      } else {
        await api.addKnowledgeFact(input);
        setNotice({ kind: 'ok', text: 'Fact added to the knowledge base.' });
      }
      setDraft(emptyDraft(draft.category));
      setEditingId(null);
      await refreshAll();
    } catch (e) {
      if (!lockOnAuthError(e)) setNotice({ kind: 'error', text: e instanceof ChatAdminError ? e.message : 'Could not save the fact.' });
    } finally {
      setSaving(false);
    }
  }

  function startEdit(fact: KnowledgeFact) {
    setDraft(draftFromFact(fact));
    setEditingId(fact.id);
    setConfirmDelete(null);
    setNotice({ kind: 'info', text: `Editing fact “${fact.question}”. Save to apply, or Cancel below.` });
  }

  function cancelEdit() {
    setDraft(emptyDraft(draft.category));
    setEditingId(null);
  }

  async function deleteFact(id: string) {
    try {
      await api.deleteKnowledgeFact(id);
      setNotice({ kind: 'ok', text: 'Fact deleted.' });
      setConfirmDelete(null);
      await refreshAll();
    } catch (e) {
      if (!lockOnAuthError(e)) setNotice({ kind: 'error', text: e instanceof ChatAdminError ? e.message : 'Could not delete the fact.' });
    }
  }

  async function reindex() {
    setReindexBusy(true);
    try {
      const res = await api.reindexKnowledge();
      setReindexResult({ facts: res.facts, durationMs: res.durationMs });
      setNotice({ kind: 'ok', text: `Knowledge base re-indexed: ${res.facts} facts.` });
      await loadFacts(0);
    } catch (e) {
      if (!lockOnAuthError(e)) setNotice({ kind: 'error', text: e instanceof ChatAdminError ? e.message : 'Could not re-index.' });
    } finally {
      setReindexBusy(false);
    }
  }

  async function runTest() {
    if (testText.trim() === '') {
      setNotice({ kind: 'error', text: 'Type a question to test first.' });
      return;
    }
    setTestBusy(true);
    try {
      const res = await api.testKnowledge(testText.trim(), testLang);
      setTestResult(res);
    } catch (e) {
      if (!lockOnAuthError(e)) setNotice({ kind: 'error', text: e instanceof ChatAdminError ? e.message : 'Could not run the test.' });
    } finally {
      setTestBusy(false);
    }
  }

  async function exportStore() {
    setExportBusy(true);
    try {
      const data = await api.exportKnowledge();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const a = document.createElement('a');
      a.href = url;
      a.download = `ali-knowledge-export-${stamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice({ kind: 'ok', text: `Exported ${data.count} facts as JSON.` });
    } catch (e) {
      if (!lockOnAuthError(e)) setNotice({ kind: 'error', text: e instanceof ChatAdminError ? e.message : 'Could not export.' });
    } finally {
      setExportBusy(false);
    }
  }

  async function importFile(file: File) {
    setImportBusy(true);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        setNotice({ kind: 'error', text: 'That file is not valid JSON — nothing was imported.' });
        return;
      }
      const rawFacts = Array.isArray(parsed) ? parsed : (parsed as { facts?: unknown })?.facts;
      if (!Array.isArray(rawFacts)) {
        setNotice({ kind: 'error', text: 'Import file must be { "facts": [...] } — nothing was imported.' });
        return;
      }
      const result = await api.importKnowledge(rawFacts as never);
      const detail = result.errors.length > 0
        ? ` First problem: ${result.errors[0].message}`
        : '';
      setNotice({
        kind: result.skipped > 0 ? 'info' : 'ok',
        text: `Import finished — added ${result.added}, updated ${result.updated}, skipped ${result.skipped}.${detail}`,
      });
      await refreshAll();
    } catch (e) {
      if (!lockOnAuthError(e)) setNotice({ kind: 'error', text: e instanceof ChatAdminError ? e.message : 'Could not import the file.' });
    } finally {
      setImportBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  return (
    <section className="admin-section">
      <h3>Training / Knowledge Base</h3>
      <p className="privacy-note">
        The local knowledge base is what the assistant answers from before any AI provider is called.
      </p>
      {notice && <p className={`notice notice-${notice.kind}`} role="status">{notice.text}</p>}
      {status === 'down' && (
        <p className="privacy-note">{getBackendUnavailableMessage()}</p>
      )}
      {status !== 'down' && auth === 'checking' && <p className="privacy-note">Checking admin session…</p>}
      {status !== 'down' && auth === 'locked' && (
        <div>
          <p className="privacy-note">
            Sign in with the admin account on the sign-in page to manage the knowledge base.
            Training is admin-only.
          </p>
          <div className="admin-actions">
            <button className="btn" onClick={() => refreshAll().then(() => api.getSession().then((s) => { setAuth('unlocked'); setAdminEmail(s.admin.email); }).catch(() => { setAuth('locked'); }))}>Check again</button>
          </div>
        </div>
      )}
      {status === 'ready' && auth === 'unlocked' && (
        <div>
          <p className="privacy-note">
            Signed in as <strong>{adminEmail ?? 'admin'}</strong>. {totalFacts.toLocaleString()} facts in the knowledge base (server count).
          </p>

          <h4>Facts</h4>
          <div className="admin-actions">
            <label className="field">
              <span>Search</span>
              <input
                type="search" value={search} placeholder="Search questions and answers…"
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') loadFacts(0); }}
                aria-label="Search facts"
              />
            </label>
            <button className="btn" onClick={() => loadFacts(0)}>Search</button>
            <label className="field">
              <span>Category</span>
              <select value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)} aria-label="Filter by category">
                <option value="all">All categories</option>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Language</span>
              <select value={filterLanguage} onChange={(e) => setFilterLanguage(e.target.value)} aria-label="Filter by language">
                <option value="all">All languages</option>
                {[...KNOWLEDGE_LANGUAGES].map((l) => <option key={l} value={l}>{LANGUAGE_LABELS[l] ?? l}</option>)}
              </select>
            </label>
          </div>
          {facts.length === 0 ? (
            <p className="privacy-note">No facts match these filters.</p>
          ) : (
            <table className="data-table">
              <thead>
                <tr><th>Category</th><th>Language</th><th>Question</th><th>Answer</th><th>Source</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {facts.map((fact) => (
                  <tr key={fact.id}>
                    <td>{fact.category}</td>
                    <td>{LANGUAGE_LABELS[fact.language] ?? fact.language}</td>
                    <td>{fact.question}</td>
                    <td>{fact.answer}</td>
                    <td>{fact.source_file}{fact.source_line ? `:${fact.source_line}` : ''}</td>
                    <td>
                      <button className="btn" onClick={() => startEdit(fact)}>Edit</button>{' '}
                      {confirmDelete === fact.id ? (
                        <span>
                          <button className="btn danger" onClick={() => deleteFact(fact.id)}>Confirm delete</button>{' '}
                          <button className="btn" onClick={() => setConfirmDelete(null)}>Cancel</button>
                        </span>
                      ) : (
                        <button className="btn danger" onClick={() => setConfirmDelete(fact.id)}>Delete</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="admin-actions">
            <button className="btn" disabled={offset === 0} onClick={() => loadFacts(Math.max(0, offset - PAGE_SIZE))}>Previous</button>
            <button className="btn" disabled={offset + facts.length >= totalFacts} onClick={() => loadFacts(offset + PAGE_SIZE)}>Next</button>
            <span className="privacy-note">Showing {facts.length} of {totalFacts.toLocaleString()} facts.</span>
          </div>

          <h4>{editingId ? 'Edit fact' : 'Add a fact'}</h4>
          <div>
            <label className="field">
              <span>Category</span>
              <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Language</span>
              <select value={draft.language} onChange={(e) => setDraft({ ...draft, language: e.target.value })}>
                {[...KNOWLEDGE_LANGUAGES].map((l) => <option key={l} value={l}>{LANGUAGE_LABELS[l] ?? l}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Question</span>
              <input type="text" value={draft.question} placeholder="What should the assistant be able to answer?" onChange={(e) => setDraft({ ...draft, question: e.target.value })} />
            </label>
            <label className="field">
              <span>Patterns (other ways of asking — comma-separated, optional)</span>
              <input type="text" value={draft.patterns} placeholder="wake word, how do I wake you up" onChange={(e) => setDraft({ ...draft, patterns: e.target.value })} />
            </label>
            <label className="field">
              <span>Answer</span>
              <textarea value={draft.answer} rows={3} placeholder="The exact answer the assistant should give." onChange={(e) => setDraft({ ...draft, answer: e.target.value })} />
            </label>
            <label className="field">
              <span>Source (where this fact comes from — a doc path, or “admin”)</span>
              <input type="text" value={draft.source} onChange={(e) => setDraft({ ...draft, source: e.target.value })} />
            </label>
            <label className="field">
              <span>Source line (optional)</span>
              <input type="number" min={1} value={draft.sourceLine} onChange={(e) => setDraft({ ...draft, sourceLine: e.target.value })} />
            </label>
            <div className="admin-actions">
              <button className="btn primary" disabled={saving} onClick={saveFact}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Add fact'}</button>
              {editingId && <button className="btn" onClick={cancelEdit}>Cancel edit</button>}
            </div>
          </div>

          <h4>Re-index</h4>
          <p className="privacy-note">
            Rebuilds the retrieval index from all facts.
          </p>
          <div className="admin-actions">
            <button className="btn" disabled={reindexBusy} onClick={reindex}>{reindexBusy ? 'Re-indexing…' : 'Re-index now'}</button>
            {reindexResult && <span className="privacy-note">Indexed {reindexResult.facts.toLocaleString()} facts in {reindexResult.durationMs} ms.</span>}
          </div>

          <h4>Test retrieval</h4>
          <p className="privacy-note">
            Type a question to see what the knowledge base would answer — a read-only preview.
          </p>
          <div className="admin-actions">
            <label className="field">
              <span>Question</span>
              <input type="text" value={testText} placeholder="What is the wake phrase?" onChange={(e) => setTestText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') runTest(); }} />
            </label>
            <label className="field">
              <span>Language</span>
              <select value={testLang} onChange={(e) => setTestLang(e.target.value)}>
                {[...KNOWLEDGE_LANGUAGES].map((l) => <option key={l} value={l}>{LANGUAGE_LABELS[l] ?? l}</option>)}
              </select>
            </label>
            <button className="btn" disabled={testBusy} onClick={runTest}>{testBusy ? 'Testing…' : 'Test'}</button>
          </div>
          {testResult && (
            <div className="privacy-note" role="status">
              {testResult.found ? (
                <span>
                  <strong>Would answer ({testResult.matchedLanguage ?? testLang}, score {testResult.score}):</strong>{' '}
                  {testResult.answer}
                  {testResult.matchedPattern && <span> Matched: “{testResult.matchedPattern}”.</span>}
                </span>
              ) : (
                <span>No match in the knowledge base — the assistant would fall through to the next layer (API chat).</span>
              )}
            </div>
          )}

          <h4>Import / Export</h4>
          <p className="privacy-note">
            Export downloads the whole store as one JSON file. Import reads a file in the same
            format and updates facts that already exist (same id, or same question +
            language); new facts are added. At most 1,000 facts per file.
          </p>
          <div className="admin-actions">
            <button className="btn" disabled={exportBusy} onClick={exportStore}>{exportBusy ? 'Exporting…' : 'Export JSON'}</button>
            <button className="btn" disabled={importBusy} onClick={() => fileInputRef.current?.click()}>{importBusy ? 'Importing…' : 'Import JSON…'}</button>
            <input
              ref={fileInputRef} type="file" accept=".json,application/json" hidden
              onChange={(e) => { const file = e.target.files?.[0]; if (file) importFile(file); }}
            />
          </div>

          <h4>Audit log</h4>
          <p className="privacy-note">
            Every knowledge-base change, newest first — {auditTotal.toLocaleString()} entries
            (server count). Re-indexing is not a fact change and is not logged here.
          </p>
          {audit.length === 0 ? (
            <p className="privacy-note">No audit entries yet.</p>
          ) : (
            <ul className="log-list">
              {audit.map((entry) => (
                <li key={entry.id}>
                  <time>{fmtDate(entry.at)}</time>{' '}
                  <strong>[{entry.action}]</strong> {entry.actor}
                  {entry.factId ? ` — ${entry.factId}` : ''}
                  {entry.after ? ` — ${typeof entry.after === 'string' ? entry.after : JSON.stringify(entry.after)}` : ''}
                </li>
              ))}
            </ul>
          )}
          <div className="admin-actions">
            <button className="btn" onClick={() => { loadFacts(0); loadAudit(); }}>Refresh</button>
          </div>
        </div>
      )}
    </section>
  );
}

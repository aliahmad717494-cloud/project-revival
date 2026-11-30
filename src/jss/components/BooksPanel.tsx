// @ts-nocheck
/**
 * Books panel — L2 Books (Big round, Worker A, 18 Nov 2026; backlog §L L2).
 *
 * Client: search a book → the agent shows that book. Only books the
 * ADMIN added are ever shown — no online search, no API. Books are
 * FREE for now; Ali will turn on the paid feature later.
 *
 * Admin (isAdmin): add / edit / delete books (title, author, cover,
 * file reference, description).
 *
 * The category starts EMPTY — the empty state says so honestly, never
 * invents books.
 *
 * Server contract (server/lib/store-books-routes.js):
 *   GET  /api/v1/books?q=…            client search / browse
 *   GET  /api/v1/books/:id            one book
 *   GET  /api/v1/admin/books          admin list
 *   POST /api/v1/admin/books          admin add
 *   PUT  /api/v1/admin/books/:id
 *   DELETE /api/v1/admin/books/:id
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface Book {
  id: string;
  title: string;
  author: string;
  cover: string | null;
  fileRef: string | null;
  description: string | null;
  free?: boolean;
}

export interface BooksPanelProps extends SectionProps {
  /** Admin mode: book add/edit forms. Client mode: search + browse. */
  isAdmin?: boolean;
}

const EMPTY_FORM = { title: '', author: '', cover: '', fileRef: '', description: '' };

export function BooksPanel({
  baseUrl = getApiBaseUrl(),
  csrfToken,
  fetchFn,
  skipInitialLoad = false,
  isAdmin = false,
}: BooksPanelProps) {
  const [books, setBooks] = useState<Book[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const listUrl = isAdmin ? `${baseUrl}/admin/books` : `${baseUrl}/books`;

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${listUrl}?q=${encodeURIComponent(query)}`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok) {
        setError(body?.error?.message ?? 'Books load nahi ho sakay.');
      } else {
        setBooks(Array.isArray(body?.books) ? body.books : []);
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [csrfToken, fetchFn, listUrl, query]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function saveBook() {
    if (!form.title.trim()) {
      setError('Book ka title likhain.');
      return;
    }
    if (!form.author.trim()) {
      setError('Author ka naam likhain.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const body = {
        title: form.title.trim(),
        author: form.author.trim(),
        cover: form.cover.trim() || null,
        file_ref: form.fileRef.trim() || null,
        description: form.description.trim() || null,
      };
      const url = editingId
        ? `${baseUrl}/admin/books/${encodeURIComponent(editingId)}`
        : `${baseUrl}/admin/books`;
      const res = await doFetch(url, {
        method: editingId ? 'PUT' : 'POST',
        headers: authHeaders(csrfToken, editingId ? 'PUT' : 'POST'),
        body: JSON.stringify(body),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Book save nahi ho saki.');
        return;
      }
      setForm(EMPTY_FORM);
      setEditingId(null);
      setNotice(editingId ? 'Book update ho gayi.' : 'Book add ho gayi.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(false);
    }
  }

  function startEdit(b: Book) {
    setEditingId(b.id);
    setForm({
      title: b.title,
      author: b.author,
      cover: b.cover ?? '',
      fileRef: b.fileRef ?? '',
      description: b.description ?? '',
    });
    setNotice(null);
    setError(null);
  }

  async function removeBook(id: string) {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/books/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      if (res.ok) await load();
      else setError((await readBody(res))?.error?.message ?? 'Book delete nahi ho saki.');
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  return (
    <section aria-label="Books" data-testid="books-panel">
      <h2>Books</h2>
      <p>
        Sirf admin ke add kiye gaye books dikhaye jate hain.
      </p>
      {loading ? <p>Loading books…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}

      <label>
        Search books
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Title ya author…" />
        <button type="button" onClick={() => void load()}>Search</button>
      </label>

      <h3>{isAdmin ? 'Books (admin)' : 'Books'}</h3>
      {books.length === 0 && !loading ? (
        <p>Books category abhi khali hai — admin ne abhi koi book add nahi ki.</p>
      ) : null}
      <ul>
        {books.map((b) => (
          <li key={b.id}>
            {b.cover ? <img src={b.cover} alt={b.title} width={64} /> : null}
            <strong>{b.title}</strong>
            {` — ${b.author}`}
            {b.description ? ` — ${b.description}` : ''}
            {b.fileRef ? ` — file: ${b.fileRef}` : ''}
            {' — Free'}
            {isAdmin ? (
              <>
                {' '}
                <button type="button" onClick={() => startEdit(b)}>Edit</button>
                {' '}
                <button type="button" onClick={() => void removeBook(b.id)}>Delete</button>
              </>
            ) : null}
          </li>
        ))}
      </ul>

      {isAdmin ? (
        <div>
          <h3>{editingId ? 'Edit book' : 'Add a book'}</h3>
          <label>
            Title
            <input type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Book ka title" />
          </label>
          <label>
            Author
            <input type="text" value={form.author} onChange={(e) => setForm({ ...form, author: e.target.value })} placeholder="Author ka naam" />
          </label>
          <label>
            Cover (URL)
            <input type="text" value={form.cover} onChange={(e) => setForm({ ...form, cover: e.target.value })} placeholder="https://… (optional)" />
          </label>
          <label>
            File reference
            <input type="text" value={form.fileRef} onChange={(e) => setForm({ ...form, fileRef: e.target.value })} placeholder="File path ya link (optional)" />
          </label>
          <label>
            Description
            <input type="text" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Description (optional)" />
          </label>
          <button type="button" onClick={() => void saveBook()} disabled={saving}>
            {saving ? 'Saving…' : editingId ? 'Update book' : 'Add book'}
          </button>
          {editingId ? (
            <button type="button" onClick={() => { setEditingId(null); setForm(EMPTY_FORM); }}>Cancel edit</button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export default BooksPanel;

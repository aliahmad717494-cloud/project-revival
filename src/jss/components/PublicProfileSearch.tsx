// @ts-nocheck
/**
 * Public profile search — client view (Stage C2, §5, 25 Nov 2026).
 *
 * A standalone search view (NOT bolted onto the dashboard home):
 * find public client profiles by exact username, partial name, or
 * A–Z browsing, with pagination and honest empty states.
 *
 * Privacy is enforced server-side (GET /api/v1/clients/search
 * returns ONLY username, display_name, photo_url, created_at and
 * status — never email, mobile or any account information), so this
 * view cannot leak private data even if it tried: it renders exactly
 * the fields the server returns, nothing else.
 */
import { useState } from 'react';
import { UserApi, UserApiError, type PublicProfile } from '../modules/ai/settings-api';
import { VerifiedBadge } from './VerifiedBadge';
import { FollowButton } from './FollowButton';
import { useOwnUsername } from '../modules/community/use-own-username';
import { getUserCsrfToken } from '../modules/ai/settings-api';

interface Props {
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

const PAGE_SIZE = 10;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export function PublicProfileSearch({ fetchFn, baseUrl }: Props) {
  const [q, setQ] = useState('');
  const [letter, setLetter] = useState('');
  const [results, setResults] = useState<PublicProfile[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [searched, setSearched] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'down'>('idle');
  const [error, setError] = useState<string | null>(null);
  const ownUsername = useOwnUsername({ fetchFn, baseUrl });

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  async function search(nextPage = 1, nextQ = q, nextLetter = letter) {
    setStatus('loading');
    setError(null);
    try {
      const api = new UserApi({ baseUrl, fetchFn });
      const result = await api.searchPublicProfiles({
        q: nextQ.trim() || undefined,
        letter: nextLetter || undefined,
        limit: PAGE_SIZE,
        offset: (nextPage - 1) * PAGE_SIZE,
      });
      setResults(result.profiles ?? []);
      setTotal(result.total ?? 0);
      setPage(nextPage);
      setSearched(true);
      setStatus('ready');
    } catch (err) {
      setStatus('down');
      setError(err instanceof UserApiError ? err.message : 'Search could not run — try again.');
    }
  }

  function searchByLetter(nextLetter: string) {
    setLetter(nextLetter);
    setQ('');
    void search(1, '', nextLetter);
  }

  return (
    <section aria-label="Find clients" data-testid="public-profile-search" className="panel">
      <h2>Find clients</h2>
      <p>Search public profiles by username or name. Only public profiles appear — email and mobile numbers are never shown.</p>
      <form
        onSubmit={(e) => { e.preventDefault(); setLetter(''); void search(1, q, ''); }}
      >
        <label>
          Search by username or name
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="e.g. alice.wonder or Alice"
            aria-label="Search by username or name"
          />
        </label>
        <button type="submit" className="btn small-btn" disabled={status === 'loading'}>
          {status === 'loading' ? 'Searching…' : 'Search'}
        </button>
      </form>
      <div aria-label="Browse by first letter">
        <p>Browse A–Z:</p>
        {LETTERS.map((l) => (
          <button
            key={l}
            type="button"
            className="btn small-btn"
            aria-pressed={letter.toLowerCase() === l.toLowerCase()}
            onClick={() => searchByLetter(letter.toLowerCase() === l.toLowerCase() ? '' : l)}
          >
            {l}
          </button>
        ))}
        {letter ? (
          <button type="button" className="btn small-btn" onClick={() => { setLetter(''); setSearched(false); setResults([]); setTotal(0); }}>
            Clear letter
          </button>
        ) : null}
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {status === 'loading' ? <p role="status">Searching…</p> : null}
      {status === 'ready' && searched && results.length === 0 ? (
        <p role="status">No public profiles match{q.trim() ? ` “${q.trim()}”` : letter ? ` the letter “${letter.toUpperCase()}”` : ''}. Try a different name or letter.</p>
      ) : null}
      {status === 'ready' && results.length > 0 ? (
        <>
          <p role="status">{total} public profile{total === 1 ? '' : 's'} · page {page} of {pages}</p>
          <ul>
            {results.map((p) => (
              <li key={p.username ?? p.display_name ?? Math.random().toString(36)}>
                <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  {p.photo_url ? (
                    <img src={p.photo_url} alt="" style={{ width: 48, height: 48, borderRadius: '50%', objectFit: 'cover' }} />
                  ) : (
                    <span aria-hidden="true" style={{ width: 48, height: 48, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, fontWeight: 700, background: '#e8e8e8' }}>
                      {(p.display_name || p.username || '?').trim().slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <div>
                    <strong>{p.display_name || p.username}</strong>
                    {p.verified ? <>{' '}<VerifiedBadge /></> : null}
                    {p.username ? ` · @${p.username}` : ''}
                    <p style={{ margin: 0 }}>
                      {p.created_at ? `Member since ${new Date(p.created_at).toLocaleDateString()}` : ''}
                      {p.status ? ` · ${p.status}` : ''}
                    </p>
                    {p.username ? (
                      <FollowButton username={p.username} fetchFn={fetchFn} baseUrl={baseUrl} csrfToken={getUserCsrfToken() ?? undefined} currentUsername={ownUsername} />
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div>
            <button type="button" className="btn small-btn" disabled={page <= 1} onClick={() => void search(page - 1)}>Previous page</button>
            <button type="button" className="btn small-btn" disabled={page >= pages} onClick={() => void search(page + 1)}>Next page</button>
          </div>
        </>
      ) : null}
    </section>
  );
}

export default PublicProfileSearch;

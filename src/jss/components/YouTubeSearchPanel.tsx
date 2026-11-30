// @ts-nocheck
/**
 * YouTubeSearchPanel — official YouTube Data API v3 search (§AC-A,
 * 19 Nov 2026; Ali approved).
 *
 * Search box + results (title / channel / thumbnail / open-on-
 * YouTube link) + quota display + semi-auto WhatsApp share. The
 * panel calls the local chat server only (`/api/v1/youtube/search`,
 * same origin); the server calls search.list with the
 * admin-configured key. No key exists anywhere in this component.
 *
 * HONESTY (binding): the agent NEVER sends a WhatsApp message and
 * NEVER downloads a video. The share button is a wa.me link with
 * the results text prefilled — the CLIENT picks a chat and sends
 * it in one tap. When search is not configured, or the daily
 * 100/day quota is out, the panel says so plainly — never fake
 * results. Repeat searches within 1 hour are served from the
 * server cache and do not consume quota (shown as "cached").
 *
 * Server contract (server/lib/youtube-search-routes.js — mounted
 * by the coordinator, see docs/ac-integration-a.md):
 *   POST /api/v1/youtube/search        { query, maxResults?, type? }
 *   GET  /api/v1/youtube/search/quota  { day, used, limit, remaining, resetsAt, configured, note }
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';
import { buildYouTubeShareText, type YouTubeSearchResult } from '../modules/actions/youtube-search';

export interface YouTubeSearchQuota {
  day: string;
  used: number;
  limit: number;
  remaining: number;
  resetsAt: string;
  configured: boolean;
  note?: string;
  counterNote?: string;
}

const SEARCH_PLACEHOLDER = 'YouTube par kya dikhaon? — misal: naat sharif, cricket highlights…';

export function YouTubeSearchPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: SectionProps) {
  const doFetch = fetchFn ?? globalThis.fetch;
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<YouTubeSearchResult[]>([]);
  const [totalResults, setTotalResults] = useState<number | null>(null);
  const [cached, setCached] = useState(false);
  const [searchedQuery, setSearchedQuery] = useState('');
  const [quota, setQuota] = useState<YouTubeSearchQuota | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadQuota = useCallback(async () => {
    try {
      const res = await doFetch(`${baseUrl}/youtube/search/quota`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (res.ok && body) setQuota(body as YouTubeSearchQuota);
    } catch {
      // Quota is informational — a failed load must not block search.
    }
  }, [baseUrl, csrfToken, doFetch]);

  useEffect(() => {
    if (!skipInitialLoad) void loadQuota();
  }, [loadQuota, skipInitialLoad]);

  async function onSearch() {
    const q = query.trim();
    if (!q) {
      setError('Search query likhain — YouTube par kya dikhaon?');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await doFetch(`${baseUrl}/youtube/search`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ query: q, maxResults: 10 }),
      });
      const body = await readBody(res);
      if (!res.ok || !body?.ok) {
        const message = typeof body?.error?.message === 'string' && body.error.message
          ? body.error.message
          : BACKEND_UNAVAILABLE;
        setError(message);
        setResults([]);
        setTotalResults(null);
        setCached(false);
        if (body?.quota) setQuota((prev) => ({ ...(prev ?? {} as YouTubeSearchQuota), ...body.quota, configured: prev?.configured ?? true }));
        return;
      }
      setResults(Array.isArray(body.results) ? body.results : []);
      setTotalResults(typeof body.totalResults === 'number' ? body.totalResults : null);
      setCached(body.cached === true);
      setSearchedQuery(q);
      if (body.quota) setQuota((prev) => ({ ...(prev ?? {} as YouTubeSearchQuota), ...body.quota, configured: prev?.configured ?? true }));
    } catch {
      setError(BACKEND_UNAVAILABLE);
      setResults([]);
      setTotalResults(null);
      setCached(false);
    } finally {
      setLoading(false);
    }
  }

  const shareText = searchedQuery && results.length > 0 ? buildYouTubeShareText(searchedQuery, results, 5) : '';
  const shareUrl = shareText ? `https://wa.me/?text=${encodeURIComponent(shareText)}` : '';

  return (
    <section aria-label="YouTube search">
      <h2>YouTube Search</h2>
      <p>
        YouTube par videos dhoondhain — official YouTube Data API se. Free: rozana 100 searches
        per Google Cloud project, midnight Pacific Time par reset.
      </p>

      {quota && (
        <p data-testid="youtube-quota">
          {quota.configured
            ? `Aaj ki searches: ${quota.used}/${quota.limit} (baqi ${quota.remaining}) — reset: ${quota.resetsAt}.`
            : 'YouTube search abhi connect nahi hai — admin se key ke liye kahein.'}
        </p>
      )}

      <div>
        <label htmlFor="youtube-search-query">Search</label>
        <input
          id="youtube-search-query"
          type="text"
          value={query}
          placeholder={SEARCH_PLACEHOLDER}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void onSearch(); }}
        />
        <button type="button" onClick={() => void onSearch()} disabled={loading}>
          {loading ? 'Dhoondh rahe hain…' : 'Search'}
        </button>
      </div>

      {error && <p role="alert">{error}</p>}

      {searchedQuery && !error && (
        <p>
          {results.length === 0
            ? `YouTube par "${searchedQuery}" ke liye koi video nahi mili.`
            : `"${searchedQuery}" — ${results.length} video${totalResults !== null ? ` (kul ${totalResults} mein se)` : ''}${cached ? ' (cached — quota use nahi hui)' : ''}.`}
        </p>
      )}

      {results.length > 0 && (
        <ul>
          {results.map((r) => (
            <li key={r.videoId}>
              {r.thumbnailUrl && (
                <img src={r.thumbnailUrl} alt="" width={120} height={90} loading="lazy" />
              )}
              <div>
                <a href={r.url} target="_blank" rel="noreferrer">{r.title || r.videoId}</a>
                {r.channelTitle && <span> — {r.channelTitle}</span>}
                {r.description && <p>{r.description}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}

      {shareUrl && (
        <p>
          <a href={shareUrl} target="_blank" rel="noreferrer">
            WhatsApp par share karain
          </a>
          {' — link khulay ga, aap khud chat select karke bhejain (agent kabhi message nahi bhejta).'}
        </p>
      )}

      {quota?.counterNote && <p><small>{quota.counterNote}</small></p>}
    </section>
  );
}

export default YouTubeSearchPanel;

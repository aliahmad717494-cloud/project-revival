// @ts-nocheck
/**
 * Encyclopedia section (Track S4, G89).
 *
 *   GET /api/v1/encyclopedia?q=   -> Wikipedia summary object
 *       { title, summary, pageUrl, source: 'wikipedia', fetchedDate }
 *
 * One summary per search (not a list). Every result shows its source
 * and date — nothing is presented without a source.
 */
import { useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface EncyclopediaSectionProps extends SectionProps {}

export function EncyclopediaSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: EncyclopediaSectionProps) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);

  async function search() {
    if (!query.trim()) {
      setError('Topic likhain.');
      return;
    }
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    setResult(null);
    setSearched(true);
    try {
      const res = await doFetch(`${baseUrl}/encyclopedia?q=${encodeURIComponent(query.trim())}`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.message ?? body?.error?.message ?? `Encyclopedia load nahi ho saka (server answered ${res.status}).`);
        return;
      }
      setResult(body);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-label="Encyclopedia" data-testid="encyclopedia-section">
      <h2>Encyclopedia</h2>
      <p>Every result shows its source and date.</p>
      <label>
        Topic
        <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Quaid-e-Azam, photosynthesis, …" />
      </label>
      <button type="button" onClick={() => void search()} disabled={loading}>
        {loading ? 'Searching…' : 'Search'}
      </button>
      {error ? <p role="alert">{error}</p> : null}
      {result ? (
        <div data-testid="encyclopedia-result">
          <h3>{String(result.title ?? query)}</h3>
          <p>{String(result.summary ?? 'No summary returned.')}</p>
          <p>Source: {String(result.sourceName ?? result.source ?? 'Wikipedia')}{result.fetchedDate ? ` — ${String(result.fetchedDate)}` : ''}</p>
          {result.pageUrl ? <p>{String(result.pageUrl)}</p> : null}
        </div>
      ) : (
        <p>{searched && !loading ? 'No encyclopedia entry found for that topic.' : 'No encyclopedia entry yet — search above.'}</p>
      )}
    </section>
  );
}

export default EncyclopediaSection;

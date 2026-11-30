// @ts-nocheck
/**
 * Train tracker panel — M2 (Big round, 18 Nov 2026; backlog §M M2).
 *
 *   POST /api/v1/trains/research { train: 'Tezgam' } -> Tavily web
 *        research summary + sources (worldwide).
 *
 * There is NO official public live-train API: the agent researches
 * the net and reports only what the sources say. Results are cached
 * per train for 30 minutes (credit-aware) — a cached answer is
 * labelled as such. A live position that no source gives is reported
 * as not found, never invented.
 */
import { useCallback, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface TrainTrackerPanelProps extends SectionProps {}

export function TrainTrackerPanel({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: TrainTrackerPanelProps) {
  void userEmail; // Identity comes from the signed-in session server-side.
  const [train, setTrain] = useState('');
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const research = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    const q = train.trim();
    if (!q) {
      setError('Train ka naam ya number likhain — jaisay Tezgam, Green Line Express.');
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await doFetch(`${baseUrl}/trains/research`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ train: q }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? body?.message ?? `Train research nahi ho saki (server answered ${res.status}).`);
      } else {
        setResult(body);
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn, train]);

  return (
    <section className="panel train-tracker-panel" aria-label="Train tracker">
      <h2>Train Tracker</h2>
      <p className="hint-text">Naam ya number se live status dhoondain.</p>
      <div className="row">
        <input
          type="text"
          value={train}
          onChange={(e) => setTrain(e.target.value)}
          placeholder="Train — Tezgam, Green Line Express"
          aria-label="Train name or number"
        />
        <button className="btn" onClick={() => void research()} disabled={loading}>
          {loading ? 'Researching…' : 'Dhoondain'}
        </button>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {result && (
        <div className="train-result">
          <p>{result.summary}</p>
          {result.fromCache && <p className="hint-text">Cached result (30 minute cache — dobara research par credit nahi laga).</p>}
          {Array.isArray(result.sources) && result.sources.length > 0 && (
            <p className="hint-text">
              Sources:{' '}
              {result.sources.map((s: any, i: number) => (
                <span key={s.url ?? i}>
                  <a href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a>
                  {i < result.sources.length - 1 ? ', ' : ''}
                </span>
              ))}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export default TrainTrackerPanel;

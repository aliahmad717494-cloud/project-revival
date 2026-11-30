// @ts-nocheck
/**
 * Research section (Track S4, H3-6; S2 contract).
 *
 *   POST /api/v1/research   { question }  -> { sections[], sources[], unverified[], note }
 *
 * Sections are displayed with their sources; anything under `unverified`
 * is labelled as NOT established — never presented as fact.
 */
import { useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, SourcesList, type SectionProps } from './_shared/SectionKit';

export interface ResearchSectionProps extends SectionProps {}

export function ResearchSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: ResearchSectionProps) {
  const email = userEmail ?? 'local@device.local';
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function research() {
    if (!question.trim()) {
      setError('Sawal likhain.');
      return;
    }
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await doFetch(`${baseUrl}/research`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ user_email: email, question: question.trim() }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? `Research nahi ho saka (server answered ${res.status}).`);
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
    <section aria-label="Research" data-testid="research-section">
      <h2>Research</h2>
      <p>The answer comes with its sources — items marked unverified are labelled as such.</p>
      <label>
        Research question
        <input type="text" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="What is the dollar rate today?" />
      </label>
      <button type="button" onClick={() => void research()} disabled={loading}>
        {loading ? 'Researching…' : 'Research'}
      </button>
      {error ? <p role="alert">{error}</p> : null}
      {result ? (
        <div>
          <h3>Answer</h3>
          {Array.isArray(result.sections) && result.sections.length > 0 ? (
            result.sections.map((s: any, i: number) => (
              <div key={i}>
                <h4>{String(s.title ?? s.source ?? 'Source')}</h4>
                <p>{String(s.text ?? '')}</p>
              </div>
            ))
          ) : (
            <p>{String(result.answer ?? 'No answer returned.')}</p>
          )}
          <h3>Sources</h3>
          <SourcesList sources={result.sources ?? []} />
          {Array.isArray(result.unverified) && result.unverified.length > 0 ? (
            <div>
              <h3>Unverified — NOT established, do not treat as fact</h3>
              <ul>
                {result.unverified.map((u: any, i: number) => (
                  <li key={i}>{String(u)}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {result.note ? <p>{String(result.note)}</p> : null}
        </div>
      ) : (
        <p>No research yet — ask a question above.</p>
      )}
    </section>
  );
}

export default ResearchSection;

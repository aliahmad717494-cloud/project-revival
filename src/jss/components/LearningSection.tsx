// @ts-nocheck
/**
 * Learning section (Track S4, G90; S2 contract).
 *
 *   POST /api/v1/learning/plans              { user_email, skill, level }
 *   GET  /api/v1/learning/plans?user_email=
 *   POST /api/v1/learning/plans/:id/progress     { user_email, step }
 *        (step = completed steps, 0..steps.length; progress is stored
 *        as the completed-step count, not a percentage).
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { CrudPanel, BACKEND_UNAVAILABLE, authHeaders, extractList, readBody, type SectionProps } from './_shared/SectionKit';

export interface LearningSectionProps extends SectionProps {}

export function LearningSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: LearningSectionProps) {
  const email = userEmail ?? 'local@device.local';
  const [plans, setPlans] = useState<any[]>([]);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/learning/plans?user_email=${encodeURIComponent(email)}`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) setError(body?.error?.message ?? `Learning plans load nahi ho sakay (server answered ${res.status}).`);
      else setPlans(extractList(body, 'plans'));
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, email, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function updateProgress(plan: any) {
    const value = Number(progress[String(plan.id)] ?? '');
    const max = Array.isArray(plan.steps) ? plan.steps.length : 0;
    if (!Number.isInteger(value) || value < 0 || value > max) {
      setError(`Completed steps 0–${max} ke darmiyan dain.`);
      return;
    }
    const doFetch = fetchFn ?? fetch;
    try {
      const res = await doFetch(`${baseUrl}/learning/plans/${encodeURIComponent(String(plan.id))}/progress`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ user_email: email, step: value }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) setError(body?.error?.message ?? 'Progress save nahi ho saka.');
      else await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  return (
    <section aria-label="Learning" data-testid="learning-section">
      <h2>Learning</h2>
      <p>Progress is recorded by you as completed steps.</p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {plans.length === 0 && !loading ? <p>No learning plans yet.</p> : null}
      <ul>
        {plans.map((p: any) => (
          <li key={String(p.id)}>
            {p.skill} — {p.level ?? ''} — {p.progress ?? 0} of {Array.isArray(p.steps) ? p.steps.length : '?'} steps complete
            <label>
              Completed steps
              <input
                type="number"
                value={progress[String(p.id)] ?? ''}
                onChange={(e) => setProgress((m) => ({ ...m, [String(p.id)]: e.target.value }))}
                placeholder="1"
              />
            </label>
            <button type="button" onClick={() => void updateProgress(p)}>Update progress</button>
          </li>
        ))}
      </ul>
      <CrudPanel
        userEmail={email} baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} skipInitialLoad={skipInitialLoad}
        title="Add a learning plan" testId="learning-add"
        listUrl={`/learning/plans?user_email=${encodeURIComponent(email)}`} createUrl="/learning/plans"
        listKey="plans" emptyText="No learning plans yet."
        fields={[
          { key: 'skill', label: 'What to learn', placeholder: 'English, coding, …' },
          { key: 'level', label: 'Level', placeholder: 'Beginner' },
        ]}
        submitLabel="Add learning plan"
        renderItem={() => ''}
      />
    </section>
  );
}

export default LearningSection;

// @ts-nocheck
/**
 * Routines section — smart routine builder (Stream 4, Master Final
 * Build, §F8 #10).
 *
 * A routine is a name + ordered steps. Each step is a spoken message
 * (`speak`) or a local live action (`action`: weather, prayer-times,
 * fuel-prices, dollar-rate). Running a routine executes the steps in
 * order server-side and the client speaks each step's text.
 *
 * Server routes:
 *   GET    /api/v1/routines?user_email=…
 *   POST   /api/v1/routines            { user_email, name, steps }
 *   DELETE /api/v1/routines/:id        { user_email }
 *   POST   /api/v1/routines/:id/run    { user_email }
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { LOCAL_DEVICE_EMAIL } from '../modules/ai/http-client';

export type RoutineActionKind = 'weather' | 'prayer-times' | 'fuel-prices' | 'dollar-rate';

export type RoutineStep =
  | { kind: 'speak'; text: string }
  | { kind: 'action'; action: RoutineActionKind; place?: string };

export interface Routine {
  id: string;
  userEmail: string;
  name: string;
  steps: RoutineStep[];
  createdAt: number;
}

export interface RoutineRunResult {
  step: RoutineStep;
  kind: string;
  status: 'done' | 'failed';
  text: string;
}

export interface RoutinesSectionProps {
  userEmail?: string | null;
  baseUrl?: string;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  skipInitialLoad?: boolean;
  /** Test seam / voice: speak one step's text aloud. Defaults to speechSynthesis. */
  speakStep?: (text: string) => void;
}

const ACTION_LABELS: Record<RoutineActionKind, string> = {
  weather: 'Weather',
  'prayer-times': 'Prayer times',
  'fuel-prices': 'Fuel prices',
  'dollar-rate': 'Dollar rate',
};

function defaultSpeak(text: string): void {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
    }
  } catch {
    /* speech unavailable — the text is still shown on screen */
  }
}

export default function RoutinesSection({
  userEmail = LOCAL_DEVICE_EMAIL,
  baseUrl = getApiBaseUrl(),
  fetchFn,
  skipInitialLoad = false,
  speakStep = defaultSpeak,
}: RoutinesSectionProps) {
  const email = userEmail ?? LOCAL_DEVICE_EMAIL;
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [steps, setSteps] = useState<RoutineStep[]>([{ kind: 'speak', text: '' }]);
  const [saving, setSaving] = useState(false);
  const [runResults, setRunResults] = useState<RoutineRunResult[] | null>(null);
  const [runningName, setRunningName] = useState<string | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/routines?user_email=${encodeURIComponent(email)}`);
      const body = (await res.json()) as { ok?: boolean; routines?: Routine[] };
      if (body.ok) setRoutines(Array.isArray(body.routines) ? body.routines : []);
      else setError('Routines load nahi ho sakay.');
    } catch {
      setError('Chat backend unavailable — kuch der baad dobara koshish karain.');
    } finally {
      setLoading(false);
    }
  }, [baseUrl, email, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  function updateStep(index: number, patch: Partial<RoutineStep>) {
    setSteps((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } as RoutineStep : s)));
  }

  async function addRoutine() {
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Routine ka naam likhain.');
      return;
    }
    const cleanSteps: RoutineStep[] = steps
      .map((s) => (s.kind === 'speak' ? { kind: 'speak' as const, text: s.text.trim() } : s))
      .filter((s) => s.kind !== 'speak' || s.text.length > 0);
    if (cleanSteps.length === 0) {
      setError('Routine mein kam se kam ek step likhain.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/routines`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_email: email, name: cleanName, steps: cleanSteps }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !body.ok) {
        setError(body?.error?.message ?? 'Routine save nahi ho saki.');
        return;
      }
      setName('');
      setSteps([{ kind: 'speak', text: '' }]);
      await load();
    } catch {
      setError('Chat backend unavailable — kuch der baad dobara koshish karain.');
    } finally {
      setSaving(false);
    }
  }

  async function runRoutine(id: string, routineName: string) {
    setRunningName(routineName);
    setRunResults(null);
    setError(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/routines/${encodeURIComponent(id)}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_email: email }),
      });
      const body = (await res.json()) as { ok?: boolean; results?: RoutineRunResult[]; error?: { message?: string } };
      if (!res.ok || !body.ok) {
        setError(body?.error?.message ?? 'Routine nahi chal saki.');
        return;
      }
      const results = Array.isArray(body.results) ? body.results : [];
      setRunResults(results);
      for (const r of results) speakStep(r.text);
    } catch {
      setError('Chat backend unavailable — kuch der baad dobara koshish karain.');
    } finally {
      setRunningName(null);
    }
  }

  async function removeRoutine(id: string) {
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/routines/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_email: email }),
      });
      if (res.ok) await load();
    } catch {
      setError('Chat backend unavailable — delete nahi ho saka.');
    }
  }

  return (
    <section aria-label="Routines" data-testid="routines-section">
      <h2>Routines</h2>
      <p>
        Apna din aik dafa batayain — routine banayain, phir “routine chalao” kahain ya yahan Run dabain.
      </p>
      {loading ? <p>Loading routines…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {routines.length === 0 && !loading ? <p>Koi routine nahi hai.</p> : null}
      <ul>
        {routines.map((r) => (
          <li key={r.id}>
            <strong>{r.name}</strong> — {r.steps.length} step{r.steps.length === 1 ? '' : 's'}
            <button type="button" onClick={() => void runRoutine(r.id, r.name)} disabled={runningName !== null}>
              {runningName === r.name ? 'Chal rahi hai…' : 'Run'}
            </button>
            <button type="button" onClick={() => void removeRoutine(r.id)} aria-label={`Delete ${r.name}`}>
              Delete
            </button>
          </li>
        ))}
      </ul>
      {runResults !== null ? (
        <div>
          <h3>Routine results</h3>
          <ol>
            {runResults.map((r, i) => (
              <li key={i}>
                {r.status === 'done' ? '✓' : '✗'} {r.text}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <h3>Create a routine</h3>
      <label>
        Routine name
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Good morning" />
      </label>
      {steps.map((s, i) => (
        <div key={i}>
          <label>
            Step {i + 1} type
            <select
              value={s.kind}
              onChange={(e) => {
                const kind = e.target.value as RoutineStep['kind'];
                updateStep(i, kind === 'speak' ? { kind: 'speak', text: '' } : { kind: 'action', action: 'weather' });
              }}
            >
              <option value="speak">Spoken message</option>
              <option value="action">Live action</option>
            </select>
          </label>
          {s.kind === 'speak' ? (
            <label>
              Message
              <input
                type="text"
                value={s.text}
                onChange={(e) => updateStep(i, { text: e.target.value })}
                placeholder="Good morning, Ali sahab"
              />
            </label>
          ) : (
            <label>
              Action
              <select
                value={s.kind === 'action' ? s.action : 'weather'}
                onChange={(e) => updateStep(i, { action: e.target.value as RoutineActionKind })}
              >
                {(Object.keys(ACTION_LABELS) as RoutineActionKind[]).map((a) => (
                  <option key={a} value={a}>{ACTION_LABELS[a]}</option>
                ))}
              </select>
            </label>
          )}
          <button type="button" onClick={() => setSteps((prev) => prev.filter((_, j) => j !== i))} disabled={steps.length <= 1}>
            Remove step
          </button>
        </div>
      ))}
      <button type="button" onClick={() => setSteps((prev) => [...prev, { kind: 'speak', text: '' }])}>
        Add step
      </button>
      <button type="button" onClick={() => void addRoutine()} disabled={saving}>
        {saving ? 'Saving…' : 'Save routine'}
      </button>
    </section>
  );
}

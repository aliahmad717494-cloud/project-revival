// @ts-nocheck
/**
 * My Agents panel — L8 multi-agents + small automations for clients
 * (big round, Worker C, 18 Nov 2026; backlog §L L8).
 *
 * Server routes (server/lib/multi-agents.js, registerMultiAgentsRoutes):
 *   POST   /api/v1/my-agents               { name, purpose?, trigger?, schedule?, steps: [{ action, params? }] }
 *   GET    /api/v1/my-agents               own agents + recent runs
 *   GET    /api/v1/my-agents/runs          own runs, newest first
 *   DELETE /api/v1/my-agents/:id
 *   POST   /api/v1/my-agents/:id/toggle    { enabled: boolean }
 *   POST   /api/v1/my-agents/:id/run       { confirm: true }
 *
 * Steps come ONLY from the existing action catalogue:
 * create_followup, create_bill, draft_message, briefing_compose,
 * info_lookup. Call/book/pay steps are never run automatically —
 * a run refuses them. Running needs your approval first: the Run
 * button asks once, then runs with { confirm: true }. A run never
 * claims a step that did not run — every run lists its real
 * per-step results below.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { LOCAL_DEVICE_EMAIL } from '../modules/ai/http-client';
import { authHeaders } from './_shared/SectionKit';

export interface MyAgentsPanelProps {
  userEmail?: string | null;
  baseUrl?: string;
  csrfToken?: string | null;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  /** Test seam: skip the initial load (render the shell only). */
  skipInitialLoad?: boolean;
}

export const USER_AGENT_ACTIONS = [
  'create_followup',
  'create_bill',
  'draft_message',
  'briefing_compose',
  'info_lookup',
] as const;

interface AgentStep {
  n: number;
  action: string;
  params: Record<string, unknown>;
}

interface Agent {
  id: string;
  name: string;
  purpose?: string | null;
  trigger: string;
  schedule?: string | null;
  steps: AgentStep[];
  enabled: boolean;
  createdAt: number;
  lastRunAt?: number | null;
}

interface AgentRun {
  id: string;
  agentId: string;
  status: string;
  results: Array<{ n: number; action: string; status: string; note?: string; draft?: string }>;
  createdAt: number;
}

export function MyAgentsPanel({
  userEmail = LOCAL_DEVICE_EMAIL,
  baseUrl = getApiBaseUrl(),
  csrfToken,
  fetchFn,
  skipInitialLoad = false,
}: MyAgentsPanelProps) {
  const email = userEmail ?? LOCAL_DEVICE_EMAIL;
  void email; // Identity comes from the signed-in session server-side; kept for the SectionProps shape.
  const [agents, setAgents] = useState<Agent[]>([]);
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [trigger, setTrigger] = useState('manual');
  const [schedule, setSchedule] = useState('09:00');
  const [stepAction, setStepAction] = useState<string>('create_followup');
  const [stepParams, setStepParams] = useState('{}');
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [saving, setSaving] = useState(false);

  const [runArmed, setRunArmed] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<{ agentId: string; status: string; results: AgentRun['results'] } | null>(null);

  const doFetch = fetchFn ?? fetch;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/my-agents`);
      const body = (await res.json()) as { ok?: boolean; agents?: Agent[]; runs?: AgentRun[]; error?: { message?: string } };
      if (!res.ok || !body.ok) {
        setError(body?.error?.message ?? 'Agents load nahi ho sakay.');
        return;
      }
      setAgents(Array.isArray(body.agents) ? body.agents : []);
      setRuns(Array.isArray(body.runs) ? body.runs : []);
    } catch {
      setError('Chat backend unavailable — kuch der baad dobara koshish karain.');
    } finally {
      setLoading(false);
    }
  }, [baseUrl, doFetch]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  function addStep() {
    let params: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(stepParams || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) params = parsed as Record<string, unknown>;
      else {
        setError('Step params must be a JSON object, e.g. {"text": "Call Ammi"}.');
        return;
      }
    } catch {
      setError('Step params must be valid JSON, e.g. {"text": "Call Ammi"}.');
      return;
    }
    setError(null);
    setSteps((prev) => [...prev, { n: prev.length + 1, action: stepAction, params }]);
    setStepParams('{}');
  }

  async function createAgent() {
    if (!name.trim()) {
      setError('Agent ka naam likhain.');
      return;
    }
    if (steps.length === 0) {
      setError('Kam se kam ek step add karein.');
      return;
    }
    if (trigger === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule)) {
      setError('Time trigger ke liye schedule HH:MM format mein dain (jaisay 09:00).');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/my-agents`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({
          name: name.trim(),
          purpose: purpose.trim() || null,
          trigger,
          schedule: trigger === 'time' ? schedule : null,
          steps: steps.map((s, i) => ({ n: i + 1, action: s.action, params: s.params })),
        }),
      });
      const body = (await res.json()) as { ok?: boolean; agent?: Agent; error?: { message?: string } };
      if (!res.ok || !body.ok) {
        setError(body?.error?.message ?? 'Agent save nahi ho saka.');
        return;
      }
      setName('');
      setPurpose('');
      setSteps([]);
      await load();
    } catch {
      setError('Chat backend unavailable — kuch der baad dobara koshish karain.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleAgent(agent: Agent) {
    try {
      const res = await doFetch(`${baseUrl}/my-agents/${encodeURIComponent(agent.id)}/toggle`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ enabled: !agent.enabled }),
      });
      if (res.ok) await load();
    } catch {
      setError('Toggle nahi ho saka.');
    }
  }

  async function deleteAgent(agent: Agent) {
    try {
      const res = await doFetch(`${baseUrl}/my-agents/${encodeURIComponent(agent.id)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      if (res.ok) await load();
    } catch {
      setError('Delete nahi ho saka.');
    }
  }

  async function runAgent(agent: Agent) {
    if (runArmed !== agent.id) {
      // Approval checkpoint: the first tap arms the run, the second
      // tap actually runs it with { confirm: true }.
      setRunArmed(agent.id);
      return;
    }
    setRunArmed(null);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/my-agents/${encodeURIComponent(agent.id)}/run`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ confirm: true }),
      });
      const body = (await res.json()) as {
        ok?: boolean; status?: string; results?: AgentRun['results']; error?: { message?: string };
      };
      if (!res.ok || !body.ok) {
        setError(body?.error?.message ?? 'Agent run nahi ho saka.');
        return;
      }
      setLastRun({ agentId: agent.id, status: body.status ?? 'done', results: Array.isArray(body.results) ? body.results : [] });
      await load();
    } catch {
      setError('Chat backend unavailable — kuch der baad dobara koshish karain.');
    }
  }

  return (
    <section aria-label="My agents" data-testid="my-agents-section">
      <h2>My Agents</h2>
      <p>
        Apne chhote agents khud banayein. Run se pehle approval zaroori hai.
      </p>
      {loading ? <p>Loading agents…</p> : null}
      {error ? <p role="alert">{error}</p> : null}

      <h3>Your agents</h3>
      {agents.length === 0 && !loading ? <p>No agents yet — create your first one below.</p> : null}
      <ul>
        {agents.map((a) => (
          <li key={a.id}>
            <strong>{a.name}</strong>
            {a.purpose ? ` — ${a.purpose}` : ''} — trigger: {a.trigger}
            {a.schedule ? ` at ${a.schedule}` : ''} — {a.enabled ? 'enabled' : 'disabled'}
            {a.lastRunAt ? ` — last run ${new Date(a.lastRunAt).toLocaleString()}` : ''}
            <ol>
              {a.steps.map((s) => (
                <li key={s.n}>
                  {s.action}
                  {s.params && Object.keys(s.params).length > 0 ? ` (${JSON.stringify(s.params)})` : ''}
                </li>
              ))}
            </ol>
            <button type="button" onClick={() => void runAgent(a)} disabled={!a.enabled}>
              {runArmed === a.id ? 'Confirm run?' : 'Run'}
            </button>
            <button type="button" onClick={() => void toggleAgent(a)}>
              {a.enabled ? 'Disable' : 'Enable'}
            </button>
            <button type="button" onClick={() => void deleteAgent(a)} aria-label={`Delete ${a.name}`}>
              Delete
            </button>
          </li>
        ))}
      </ul>

      {lastRun ? (
        <div>
          <h3>Last run — {lastRun.status}</h3>
          <ul>
            {lastRun.results.map((r) => (
              <li key={r.n}>
                Step {r.n} ({r.action}): {r.status}
                {r.note ? ` — ${r.note}` : ''}
                {r.draft ? ` — draft: “${r.draft}”` : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {runs.length > 0 ? (
        <div>
          <h3>Recent runs</h3>
          <ul>
            {runs.slice(0, 10).map((r) => (
              <li key={r.id}>
                {new Date(r.createdAt).toLocaleString()} — {r.status} —{' '}
                {r.results.map((s) => `${s.action}: ${s.status}`).join(', ')}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <h3>Create an agent</h3>
      <label>
        Agent name
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Morning helper" />
      </label>
      <label>
        Purpose (optional)
        <input type="text" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="What should this agent do?" />
      </label>
      <label>
        Trigger
        <select value={trigger} onChange={(e) => setTrigger(e.target.value)}>
          <option value="manual">Manual — run when I tap Run</option>
          <option value="time">Time — daily at a set time</option>
          <option value="bill_due">Bill due — when a bill is due</option>
        </select>
      </label>
      {trigger === 'time' ? (
        <label>
          Schedule (HH:MM)
          <input type="text" value={schedule} onChange={(e) => setSchedule(e.target.value)} placeholder="09:00" />
        </label>
      ) : null}
      <h4>Steps (existing actions only)</h4>
      <label>
        Action
        <select value={stepAction} onChange={(e) => setStepAction(e.target.value)}>
          {USER_AGENT_ACTIONS.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
      </label>
      <label>
        Step params (JSON)
        <input
          type="text"
          value={stepParams}
          onChange={(e) => setStepParams(e.target.value)}
          placeholder='{"text": "Call Ammi"}'
        />
      </label>
      <button type="button" onClick={addStep}>Add step</button>
      {steps.length > 0 ? (
        <ol>
          {steps.map((s, i) => (
            <li key={i}>
              {s.action} {Object.keys(s.params).length > 0 ? `(${JSON.stringify(s.params)})` : ''}
              <button type="button" onClick={() => setSteps((prev) => prev.filter((_, j) => j !== i))} aria-label={`Remove step ${i + 1}`}>
                Remove
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p>No steps yet.</p>
      )}
      <p>
        Examples: create_followup {'{"text": "Call Ammi", "dueDate": "2026-11-20"}'} · create_bill{' '}
        {'{"title": "WiFi bill", "amount": "5000", "dueDate": "2026-11-20"}'} · draft_message{' '}
        {'{"message": "Assalam-o-Alaikum, file bhej dein", "channel": "whatsapp"}'}.
      </p>
      <button type="button" onClick={() => void createAgent()} disabled={saving}>
        {saving ? 'Saving…' : 'Create agent'}
      </button>
    </section>
  );
}

export default MyAgentsPanel;

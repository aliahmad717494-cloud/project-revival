// @ts-nocheck
/**
 * Business Automation creator — Client Panel (FINALIZATION round,
 * Worker B, 18 Nov 2026).
 *
 * Lets the client create their own daily business automations:
 * at a set time, check a person's channel for an expected work
 * delivery; if it was sent, review it; if NOT sent, message them
 * to send it. (Example: daily at 5 PM check a person's WhatsApp.)
 *
 * HONESTY (shown in the UI, not hidden):
 * - WhatsApp delivery cannot be verified from the server — there is
 *   no third-party message-reading API. A run that cannot verify
 *   says "could not verify" and asks the client; it never claims
 *   it checked.
 * - A reminder is only queued by the server; the device app sends
 *   it (native SMS / WhatsApp handoff on the APK, handoff on web).
 * - The admin-set limit is shown; over-limit creation fails with
 *   the server's honest error.
 *
 * API (server/lib/business-automation.js):
 *   GET  /api/v1/automations        -> { automations, limit, ... }
 *   POST /api/v1/automations        { name, triggerTime, channel, personName, personPhone?, expectedDelivery, messageTemplate? }
 *   POST /api/v1/automations/:id/toggle  { enabled }
 *   DELETE /api/v1/automations/:id
 *   GET  /api/v1/automations/runs   -> { runs }
 */
import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import type { SectionProps } from './_shared/SectionKit';

export interface BusinessAutomationCreatorProps extends SectionProps {}

interface AutomationRow {
  id: number;
  name: string;
  triggerTime: string;
  channel: string;
  personName: string;
  personPhone: string | null;
  expectedDelivery: string;
  messageTemplate: string | null;
  enabled: boolean;
}

interface AutomationRunRow {
  id: number;
  automationId: number;
  runDay: string;
  status: string;
  detail: string | null;
}

const CHANNELS = ['whatsapp', 'sms', 'email'];

export function BusinessAutomationCreator({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: BusinessAutomationCreatorProps) {
  const doFetch = fetchFn ?? fetch;
  const [automations, setAutomations] = useState<AutomationRow[]>([]);
  const [runs, setRuns] = useState<AutomationRunRow[]>([]);
  const [limit, setLimit] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [triggerTime, setTriggerTime] = useState('17:00');
  const [channel, setChannel] = useState('whatsapp');
  const [personName, setPersonName] = useState('');
  const [personPhone, setPersonPhone] = useState('');
  const [expectedDelivery, setExpectedDelivery] = useState('');
  const [messageTemplate, setMessageTemplate] = useState('');

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/automations`);
      const data = await res.json() as { automations?: AutomationRow[]; limit?: number; error?: { message?: string } };
      if (!res.ok) throw new Error(data?.error?.message || 'Could not load automations.');
      setAutomations(Array.isArray(data.automations) ? data.automations : []);
      setLimit(typeof data.limit === 'number' ? data.limit : null);
      const runsRes = await doFetch(`${baseUrl}/automations/runs?limit=10`);
      const runsData = await runsRes.json() as { runs?: AutomationRunRow[] };
      if (runsRes.ok && Array.isArray(runsData.runs)) setRuns(runsData.runs);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load automations.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!skipInitialLoad) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function createAutomation(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await doFetch(`${baseUrl}/automations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}) },
        body: JSON.stringify({
          name, triggerTime, channel, personName,
          personPhone: personPhone.trim() || null,
          expectedDelivery, messageTemplate: messageTemplate.trim() || null,
        }),
      });
      const data = await res.json() as { automation?: AutomationRow; error?: { message?: string; code?: string } };
      if (!res.ok) throw new Error(data?.error?.message || 'Could not create the automation.');
      setNotice('Automation created.');
      setName('');
      setPersonName('');
      setPersonPhone('');
      setExpectedDelivery('');
      setMessageTemplate('');
      await load();
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : 'Could not create the automation.');
    }
  }

  async function toggleAutomation(id: number, enabled: boolean) {
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/automations/${id}/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}) },
        body: JSON.stringify({ enabled }),
      });
      const data = await res.json() as { error?: { message?: string } };
      if (!res.ok) throw new Error(data?.error?.message || 'Could not change the automation.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change the automation.');
    }
  }

  async function deleteAutomation(id: number) {
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/automations/${id}`, {
        method: 'DELETE',
        headers: { ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}) },
      });
      const data = await res.json() as { error?: { message?: string } };
      if (!res.ok) throw new Error(data?.error?.message || 'Could not delete the automation.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the automation.');
    }
  }

  return (
    <section aria-label="Business automations" data-testid="business-automation-creator">
      <h2>Business Automations</h2>
      <p>
        Daily checks for work deliveries: at a set time the agent checks a person&apos;s channel for the expected
        delivery — if it was sent, it is reviewed; if not, a reminder is queued for them.
      </p>
      <p>
        Honest limit: WhatsApp delivery cannot be verified from the server — there is no third-party
        message-reading API. A check that cannot be performed is reported as &ldquo;could not verify&rdquo;,
        never as checked. Reminders are sent by your device app (native SMS / WhatsApp handoff on the APK,
        handoff on the web).
      </p>
      {limit !== null ? (
        <p>{automations.length} of {limit} automations used (admin-set limit).</p>
      ) : null}
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p>{notice}</p> : null}

      <form onSubmit={createAutomation}>
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Daily 5 PM delivery check" required />
        </label>
        <label>
          Time (daily)
          <input type="time" value={triggerTime} onChange={(e) => setTriggerTime(e.target.value)} required />
        </label>
        <label>
          Channel
          <select value={channel} onChange={(e) => setChannel(e.target.value)}>
            {CHANNELS.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Person&apos;s name
          <input value={personName} onChange={(e) => setPersonName(e.target.value)} placeholder="Person to check" required />
        </label>
        <label>
          Person&apos;s phone (optional)
          <input value={personPhone} onChange={(e) => setPersonPhone(e.target.value)} placeholder="+92 …" />
        </label>
        <label>
          Expected delivery
          <input value={expectedDelivery} onChange={(e) => setExpectedDelivery(e.target.value)} placeholder="e.g. today's design files" required />
        </label>
        <label>
          Reminder message (optional)
          <textarea value={messageTemplate} onChange={(e) => setMessageTemplate(e.target.value)} placeholder="Message sent when the delivery is missing" />
        </label>
        <button type="submit">Create automation</button>
      </form>

      <h3>Your automations</h3>
      {automations.length === 0 ? (
        <p>No automations yet.</p>
      ) : (
        <ul>
          {automations.map((a) => (
            <li key={a.id}>
              {a.name} — daily at {a.triggerTime} — {a.channel} — {a.personName} — {a.expectedDelivery} — {a.enabled ? 'enabled' : 'disabled'}
              <button type="button" onClick={() => void toggleAutomation(a.id, !a.enabled)}>
                {a.enabled ? 'Disable' : 'Enable'}
              </button>
              <button type="button" onClick={() => void deleteAutomation(a.id)}>Delete</button>
            </li>
          ))}
        </ul>
      )}

      <h3>Recent runs</h3>
      {runs.length === 0 ? (
        <p>No runs yet.</p>
      ) : (
        <ul>
          {runs.map((r) => (
            <li key={r.id}>
              {r.runDay} — {r.status}{r.detail ? ` — ${r.detail}` : ''}
            </li>
          ))}
        </ul>
      )}
      <p>Signed in as {userEmail ?? 'local device user'}.</p>
    </section>
  );
}

export default BusinessAutomationCreator;

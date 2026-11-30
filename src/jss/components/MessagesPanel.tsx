// @ts-nocheck
/**
 * Messages panel — L5/L5b bill & message alerts + digest + WhatsApp/call
 * lookup (big round, Worker C, 18 Nov 2026; backlog §L L5 + L5b).
 *
 * Server routes (server/lib/messages.js, registerMessagesRoutes):
 *   GET /api/v1/messages/digest?date=YYYY-MM-DD — the day's digest, grouped by sender
 *   GET /api/v1/messages/lookup?name=…           — yes/no, times, call count, message text
 *   GET /api/v1/messages/bill-alerts?days=3      — bills due within N days
 *   GET /api/v1/messages/status                  — permissions + synced totals
 *
 * HONESTY: the web CANNOT read SMS, WhatsApp or calls. Everything
 * shown here is what the client's own APK synced with their
 * permission (SMS read, WhatsApp notification access — notifications
 * only, never full chat history — call-log access). Sync itself is
 * APK-only; this panel only reads what was synced. Without the
 * permission, or without synced data, the panel says so honestly
 * and never invents a message, a call, or a bill alert.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { LOCAL_DEVICE_EMAIL } from '../modules/ai/http-client';

export interface MessagesPanelProps {
  userEmail?: string | null;
  baseUrl?: string;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  /** Test seam: skip the initial load (render the shell only). */
  skipInitialLoad?: boolean;
}

interface DigestGroup {
  sender: string;
  senderPhone?: string | null;
  count: number;
  messages: Array<{ id: string; channel: string; text: string; receivedAt: number }>;
}

interface DigestBody {
  ok?: boolean;
  available?: boolean;
  reason?: string;
  date?: string;
  total?: number;
  callsToday?: number;
  groups?: DigestGroup[];
  message?: string;
}

interface LookupBody {
  ok?: boolean;
  available?: boolean;
  reason?: string;
  found?: boolean;
  ambiguous?: boolean;
  contact?: string;
  contactPhone?: string | null;
  messageCount?: number;
  callCount?: number;
  messages?: Array<{ id: string; channel: string; text: string; receivedAt: number }>;
  calls?: Array<{ id: string; direction: string; startedAt: number; durationSeconds?: number | null }>;
  matches?: string[];
  message?: string;
}

interface BillAlert {
  id: string;
  title: string;
  amount?: string | null;
  dueDate: string;
}

interface StatusBody {
  ok?: boolean;
  available?: boolean;
  permissions?: { messages: boolean; whatsapp: boolean; emails: boolean; calls: boolean };
  synced?: { messages: number; calls: number };
  note?: string;
  whatsappNote?: string;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatTime(ms: number): string {
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return String(ms);
  }
}

const TABS = ['Digest', 'Lookup', 'Bill alerts', 'Permissions'] as const;

export function MessagesPanel({
  userEmail = LOCAL_DEVICE_EMAIL,
  baseUrl = getApiBaseUrl(),
  fetchFn,
  skipInitialLoad = false,
}: MessagesPanelProps) {
  const email = userEmail ?? LOCAL_DEVICE_EMAIL;
  void email; // Identity comes from the signed-in session server-side; kept for the SectionProps shape.
  const [tab, setTab] = useState<(typeof TABS)[number]>('Digest');
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);

  const [digestDate, setDigestDate] = useState(todayIso());
  const [digest, setDigest] = useState<DigestBody | null>(null);

  const [lookupName, setLookupName] = useState('');
  const [lookup, setLookup] = useState<LookupBody | null>(null);
  const [lookupSearched, setLookupSearched] = useState(false);

  const [billDays, setBillDays] = useState(3);
  const [billAlerts, setBillAlerts] = useState<{ bills: BillAlert[]; days: number } | null>(null);

  const [status, setStatus] = useState<StatusBody | null>(null);

  const doFetch = fetchFn ?? fetch;

  const loadDigest = useCallback(async (date: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/messages/digest?date=${encodeURIComponent(date)}`);
      const body = (await res.json()) as DigestBody;
      if (!res.ok) {
        setError('Digest load nahi ho saka.');
        setDigest(null);
        return;
      }
      setDigest(body);
    } catch {
      setError('Chat backend unavailable — kuch der baad dobara koshish karain.');
    } finally {
      setLoading(false);
    }
  }, [baseUrl, doFetch]);

  const loadBillAlerts = useCallback(async (days: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/messages/bill-alerts?days=${encodeURIComponent(String(days))}`);
      const body = (await res.json()) as { ok?: boolean; bills?: BillAlert[]; days?: number };
      if (!res.ok) {
        setError('Bill alerts load nahi ho sakay.');
        setBillAlerts(null);
        return;
      }
      setBillAlerts({ bills: Array.isArray(body.bills) ? body.bills : [], days: body.days ?? days });
    } catch {
      setError('Chat backend unavailable — kuch der baad dobara koshish karain.');
    } finally {
      setLoading(false);
    }
  }, [baseUrl, doFetch]);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/messages/status`);
      const body = (await res.json()) as StatusBody;
      if (!res.ok) {
        setError('Status load nahi ho saka.');
        setStatus(null);
        return;
      }
      setStatus(body);
    } catch {
      setError('Chat backend unavailable — kuch der baad dobara koshish karain.');
    } finally {
      setLoading(false);
    }
  }, [baseUrl, doFetch]);

  useEffect(() => {
    if (skipInitialLoad) return;
    void loadDigest(digestDate);
    void loadStatus();
  }, [loadDigest, loadStatus, skipInitialLoad, digestDate]);

  async function runLookup() {
    if (!lookupName.trim()) {
      setError('Naam likhain — kis bande ke messages/calls check karne hain?');
      return;
    }
    setLoading(true);
    setError(null);
    setLookupSearched(true);
    try {
      const res = await doFetch(`${baseUrl}/messages/lookup?name=${encodeURIComponent(lookupName.trim())}`);
      const body = (await res.json()) as LookupBody;
      if (!res.ok) {
        setError('Lookup nahi ho saka.');
        setLookup(null);
        return;
      }
      setLookup(body);
    } catch {
      setError('Chat backend unavailable — kuch der baad dobara koshish karain.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-label="Messages" data-testid="messages-section">
      <h2>Messages</h2>
      <p>
        Aap ke messages ka digest, WhatsApp/call lookup aur bill alerts — sirf wohi
        jo aap ki APK ne aap ki permission se sync kiya hai. Web khud SMS, WhatsApp
        ya calls nahi parh sakta, aur WhatsApp ki poori chat history kabhi nahi
        milti — sirf notifications.
      </p>
      <div role="tablist" aria-label="Message sections">
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}

      {tab === 'Digest' ? (
        <div>
          <label>
            Date
            <input type="date" value={digestDate} onChange={(e) => setDigestDate(e.target.value || todayIso())} />
          </label>
          <button type="button" onClick={() => void loadDigest(digestDate)}>Show digest</button>
          {digest && !digest.available ? <p>{digest.message ?? 'No messages available.'}</p> : null}
          {digest && digest.available ? (
            <div>
              <p>
                {digest.date} — {digest.total ?? 0} message(s)
                {typeof digest.callsToday === 'number' ? `, ${digest.callsToday} call(s)` : ''}.
              </p>
              {(digest.groups ?? []).map((g) => (
                <div key={g.sender}>
                  <h3>
                    {g.sender}
                    {g.senderPhone ? ` (${g.senderPhone})` : ''} — {g.count} message(s)
                  </h3>
                  <ul>
                    {g.messages.map((m) => (
                      <li key={m.id}>
                        [{m.channel}] {m.text} — {formatTime(m.receivedAt)}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === 'Lookup' ? (
        <div>
          <p>“Is bande ne WhatsApp par message/call ki?” — naam ya number likhain.</p>
          <label>
            Name or number
            <input type="text" value={lookupName} onChange={(e) => setLookupName(e.target.value)} placeholder="Ahmed" />
          </label>
          <button type="button" onClick={() => void runLookup()}>Check</button>
          {lookupSearched && lookup && !lookup.available ? <p>{lookup.message ?? 'Not available.'}</p> : null}
          {lookupSearched && lookup && lookup.available && lookup.ambiguous ? (
            <p>
              {lookup.message ?? 'Several contacts match.'} {Array.isArray(lookup.matches) ? lookup.matches.join(', ') : ''}
            </p>
          ) : null}
          {lookupSearched && lookup && lookup.available && !lookup.ambiguous && !lookup.found ? (
            <p>{lookup.message ?? `No message or call from "${lookupName}" was found.`}</p>
          ) : null}
          {lookupSearched && lookup && lookup.available && lookup.found ? (
            <div>
              <p>
                {lookup.contact}
                {lookup.contactPhone ? ` (${lookup.contactPhone})` : ''} — {lookup.messageCount ?? 0} message(s),{' '}
                {lookup.callCount ?? 0} call(s).
              </p>
              {(lookup.messages ?? []).length > 0 ? (
                <div>
                  <h3>Messages</h3>
                  <ul>
                    {(lookup.messages ?? []).map((m) => (
                      <li key={m.id}>
                        [{m.channel}] {m.text} — {formatTime(m.receivedAt)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {(lookup.calls ?? []).length > 0 ? (
                <div>
                  <h3>Calls</h3>
                  <ul>
                    {(lookup.calls ?? []).map((c) => (
                      <li key={c.id}>
                        {c.direction} — {formatTime(c.startedAt)}
                        {typeof c.durationSeconds === 'number' ? ` (${c.durationSeconds}s)` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === 'Bill alerts' ? (
        <div>
          <label>
            Next
            <input
              type="number"
              min={1}
              max={30}
              value={billDays}
              onChange={(e) => setBillDays(Math.max(1, Math.min(30, Number(e.target.value) || 3)))}
            />
            day(s)
          </label>
          <button type="button" onClick={() => void loadBillAlerts(billDays)}>Show bill alerts</button>
          {billAlerts && billAlerts.bills.length === 0 ? <p>No bills due in the next {billAlerts.days} day(s).</p> : null}
          {billAlerts && billAlerts.bills.length > 0 ? (
            <ul>
              {billAlerts.bills.map((b) => (
                <li key={b.id}>
                  {b.title} — Rs {b.amount ?? '?'} — due {b.dueDate}
                </li>
              ))}
            </ul>
          ) : null}
          <p>Web par koi background push nahi.</p>
        </div>
      ) : null}

      {tab === 'Permissions' ? (
        <div>
          <button type="button" onClick={() => void loadStatus()}>Refresh status</button>
          {status ? (
            <div>
              <p>{status.note ?? ''}</p>
              <ul>
                <li>SMS / messages: {status.permissions?.messages ? 'granted' : 'not granted'}</li>
                <li>WhatsApp: {status.permissions?.whatsapp ? 'granted' : 'not granted'}</li>
                <li>Emails: {status.permissions?.emails ? 'granted' : 'not granted'}</li>
                <li>Calls: {status.permissions?.calls ? 'granted' : 'not granted'}</li>
              </ul>
              <p>
                Synced: {status.synced?.messages ?? 0} message(s), {status.synced?.calls ?? 0} call(s).
              </p>
              <p>{status.whatsappNote ?? ''}</p>
              <p>
                Sync APK se hota hai — permission APK mein grant karein. Yahan se
                permission grant nahi hoti, aur koi message yahan se sync nahi hota.
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export default MessagesPanel;

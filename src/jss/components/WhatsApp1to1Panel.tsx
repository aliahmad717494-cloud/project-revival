// @ts-nocheck
/**
 * WhatsApp1to1Panel — semi-auto 1:1 WhatsApp handoffs (migration v25,
 * 19 Nov 2026; backlog §W — Ali approved: the agent opens the
 * WhatsApp chat / dialer in front of the user and the USER sends the
 * message or makes the call).
 *
 * HONESTY (binding): the agent NEVER sends a message and NEVER makes
 * a call. The panel asks the server for a handoff (wa.me chat link
 * or tel: dialer link) and shows it as a tap-to-open action with the
 * instruction ("aap message kar lein" / mic button / call yourself).
 * The voice note is recorded by the user in WhatsApp — no server-side
 * TTS audio generation in this round. There is NO 24h window here:
 * wa.me opens the existing thread no matter how old the last chat
 * is, because the USER sends it from their own WhatsApp, not an API.
 * Daily counters (default 10/day per kind) are the admin-set control
 * — the panel shows the remaining quota per kind.
 *
 * Server contract (server/lib/social-routes.js):
 *   POST /api/v1/social/whatsapp-1to1/handoff  { kind, phone?, contactName?, text?, channel? }
 *   GET  /api/v1/social/whatsapp-1to1/quotas
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface WhatsApp1to1Quota {
  kind: string;
  label: string;
  defaultLimit: number;
  globalLimit: number | null;
  userOverride: number | null;
  effectiveLimit: number;
  effectiveFrom: string;
  used: number;
  remaining: number;
  day: string;
}

export interface WhatsApp1to1Handoff {
  id: string;
  kind: string;
  phone: string;
  contactName: string | null;
  chatUrl?: string;
  telUrl?: string;
  text?: string;
  channel: string;
  instruction: string;
  remaining: number;
  limit: number;
  day: string;
  honestNote: string;
}

const KIND_LABELS: Record<string, string> = {
  text: 'Text message',
  voice: 'Voice message',
  call: 'Call',
};

export function WhatsApp1to1Panel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: SectionProps) {
  const [quotas, setQuotas] = useState<WhatsApp1to1Quota[]>([]);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [kind, setKind] = useState('voice');
  const [target, setTarget] = useState('');
  const [messageText, setMessageText] = useState('');
  const [callChannel, setCallChannel] = useState('sim');
  const [handoff, setHandoff] = useState<WhatsApp1to1Handoff | null>(null);
  // §AB number-on-ask (19 Nov 2026): an ambiguous name shows NAMES
  // ONLY; the numbers appear only when the user taps "Number
  // dikhayen". The matches still carry each phone, so the user can
  // type the number to pick that contact.
  const [ambiguousMatches, setAmbiguousMatches] = useState<Array<{ name: string; phone: string }>>([]);
  const [showAmbiguousNumbers, setShowAmbiguousNumbers] = useState(false);

  const loadQuotas = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/social/whatsapp-1to1/quotas`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? `WhatsApp quotas load nahi ho sake (server answered ${res.status}).`);
      } else {
        setQuotas(Array.isArray(body?.quotas) ? body.quotas : []);
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void loadQuotas();
  }, [loadQuotas, skipInitialLoad]);

  async function requestHandoff() {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    setNotice(null);
    setHandoff(null);
    setAmbiguousMatches([]);
    setShowAmbiguousNumbers(false);
    const targetTrim = target.trim();
    if (!targetTrim) {
      setError('Number ya contact ka naam likhain — kis ko message/call karni hai?');
      return;
    }
    if (kind === 'text' && !messageText.trim()) {
      setError('Text message ke liye message likhain.');
      return;
    }
    // A target with 7+ digits is a number; anything else is a contact name.
    const digits = targetTrim.replace(/\D/g, '');
    const isNumber = digits.length >= 7 && digits.length === targetTrim.replace(/[\s()+.-]/g, '').length;
    const body: Record<string, unknown> = { kind };
    if (isNumber) body.phone = targetTrim;
    else body.contactName = targetTrim;
    if (kind === 'text') body.text = messageText.trim();
    if (kind === 'call') body.channel = callChannel;
    setSaving(true);
    try {
      const res = await doFetch(`${baseUrl}/social/whatsapp-1to1/handoff`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify(body),
      });
      const resBody = await readBody(res);
      if (!res.ok || !resBody?.handoff) {
        const matches = Array.isArray(resBody?.error?.matches)
          ? resBody.error.matches.filter((m: any) => m && typeof m.name === 'string' && typeof m.phone === 'string')
          : [];
        if (resBody?.error?.code === 'ambiguous_contact' && matches.length > 0) {
          // §AB number-on-ask: names only here — the numbers are
          // revealed only by the toggle below, never volunteered.
          // (The server message is names-only too; the list is built
          // from `matches` so the panel never depends on its text.)
          setAmbiguousMatches(matches);
          setShowAmbiguousNumbers(false);
          setError(`Is naam ke ${matches.length} contacts hain: ${matches.map((m: { name: string; phone: string }) => m.name).join(', ')} — kis ko? Number dekhne ke liye "Number dikhayen" dabayen.`);
        } else {
          setError(resBody?.error?.message ?? 'WhatsApp chat nahi khol saka.');
        }
        return;
      }
      setHandoff(resBody.handoff as WhatsApp1to1Handoff);
      setNotice(resBody?.message ?? 'Chat khul gayi — aap khud bhej dein.');
      await loadQuotas();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(false);
    }
  }

  const openUrl = handoff?.chatUrl ?? handoff?.telUrl ?? null;
  const openLabel = handoff?.kind === 'call' && handoff?.channel === 'sim'
    ? 'Dialer kholain'
    : 'WhatsApp kholain';

  return (
    <section aria-label="WhatsApp 1:1">
      <h2>WhatsApp 1:1 — Message / Voice / Call</h2>
      <p>
        Agent WhatsApp chat ya dialer aap ke samne khol deta hai — message ya call <strong>aap khud</strong> karte hain. Agent kabhi message nahi bhejta aur kabhi call nahi karta.
      </p>
      {loading && <p>Loading…</p>}
      {error && <p role="alert">{error}</p>}
      {ambiguousMatches.length > 0 && (
        <div>
          <p>Kaun sa contact?</p>
          <ul>
            {ambiguousMatches.map((m) => (
              <li key={`${m.name}-${m.phone}`}>{m.name}{showAmbiguousNumbers ? ` — ${m.phone}` : ''}</li>
            ))}
          </ul>
          <button type="button" onClick={() => setShowAmbiguousNumbers((v) => !v)}>
            {showAmbiguousNumbers ? 'Number chhupayen' : 'Number dikhayen'}
          </button>
        </div>
      )}
      {notice && <p>{notice}</p>}

      <div>
        <label>
          Kis cheez ke liye?
          <select value={kind} onChange={(e) => { setKind(e.target.value); setHandoff(null); }}>
            <option value="voice">Voice message</option>
            <option value="text">Text message</option>
            <option value="call">Call</option>
          </select>
        </label>
        <label>
          Number ya contact ka naam
          <input
            type="text"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="03001234567 ya Ammi"
          />
        </label>
        {kind === 'text' && (
          <label>
            Message
            <textarea
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              placeholder="Assalam-o-Alaikum, aaj Zain busy hai!"
            />
          </label>
        )}
        {kind === 'call' && (
          <label>
            Call kis se?
            <select value={callChannel} onChange={(e) => setCallChannel(e.target.value)}>
              <option value="sim">SIM call (dialer)</option>
              <option value="whatsapp">WhatsApp call (chat mein call ka button)</option>
            </select>
          </label>
        )}
        <button type="button" onClick={() => void requestHandoff()} disabled={saving}>
          {saving ? 'Khol raha hai…' : kind === 'call' && callChannel === 'sim' ? 'Dialer kholain' : 'WhatsApp kholain'}
        </button>
      </div>

      {handoff && openUrl && (
        <div>
          <p>{handoff.instruction}</p>
          <p>
            <a href={openUrl} target="_blank" rel="noreferrer">{openLabel}</a>
            {' — '}
            {handoff.contactName ? `${handoff.contactName} (${handoff.phone})` : handoff.phone}
          </p>
          <p>{handoff.honestNote}</p>
          <p>Aaj is kind ki {handoff.remaining} handoffs baqi hain (limit {handoff.limit}/day).</p>
        </div>
      )}

      {quotas.length > 0 && (
        <div>
          <h3>Aaj ki limits (agent handoffs — default 10/day per kind)</h3>
          <ul>
            {quotas.map((q) => (
              <li key={q.kind}>
                {KIND_LABELS[q.kind] ?? q.kind}: {q.used}/{q.effectiveLimit} used — {q.remaining} baqi
                {q.effectiveFrom !== 'default' ? ` (${q.effectiveFrom})` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export default WhatsApp1to1Panel;

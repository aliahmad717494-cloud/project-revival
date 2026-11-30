// @ts-nocheck
/**
 * Calling section — client panel (MASTER FINAL BUILD, Stream 3).
 *
 * Spec: docs/NEXT-LEVEL-FEATURES-BACKLOG.md §F6 / §E5.
 *
 * Search a contact (from the local contact store — user-entered only),
 * pick a channel (WhatsApp / Facebook / dial pad), and call. The
 * dial pad accepts a dictated number too (prefilled from the voice
 * flow or typed here). Tapping Call builds the handoff URL and hands
 * it to `onHandoff` (App navigates: tel: opens the dialer, wa.me
 * opens WhatsApp, m.me opens Messenger) — this component NEVER
 * navigates itself and NEVER claims the call connected: the call is
 * handled by the phone. Every attempt is also POSTed to
 * /api/v1/calls/log (best-effort; a failed log never blocks the
 * handoff). Facebook without a stored handle shows the honest reason
 * instead of an invented link. Recent attempts are listed from the
 * same log endpoint when it answers.
 *
 * Presentation (UI/UX transformation, 23 Nov 2026, Agent B): premium
 * glass card, segmented channel cards, grid dial pad with a large
 * number display, contact cards and clean recent-call rows. Channel
 * values, handlers and the handoff behaviour are unchanged.
 *
 * Agent D (23 Nov 2026): search / number fields and the Call / Clear
 * / backspace buttons now use the shared premium-ui primitives
 * (TextField, PrimaryButton, SecondaryButton, IconButton). The channel
 * segmented control, dial pad and contact rows stay on premium-forms:
 * SegmentedControl carries no per-option testid and the dial keys
 * have no primitive equivalent.
 */

import { useEffect, useMemo, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import {
  buildCallHandoff,
  buildNumberHandoff,
  listContacts,
  type CallChannel,
  type Contact,
} from '../modules/contacts/contacts';
import { IconButton, PrimaryButton, SecondaryButton, TextField } from './_shared/premium-ui';
import './_shared/premium-forms.css';

interface Props {
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  baseUrl?: string;
  /** User-session CSRF token for the call-log POST (App supplies it). */
  csrfToken?: string;
  /** App performs the handoff navigation (window.location.href = url). */
  onHandoff?: (url: string, channel: CallChannel) => void;
  /** A number dictated by voice ("mobile number note karo ..."). */
  initialNumber?: string;
}

interface CallLogEntry {
  id: number;
  contactName: string | null;
  number: string;
  channel: string;
  outcome: string;
  createdAt: number;
}

const DIAL_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '+', '0', '⌫'];

const CHANNEL_LABELS: Record<CallChannel, string> = {
  whatsapp: 'WhatsApp',
  facebook: 'Facebook',
  dialpad: 'Dial pad',
  tel: 'Phone',
};

function channelLabel(channel: string): string {
  if (channel === 'whatsapp') return 'WhatsApp';
  if (channel === 'facebook') return 'Facebook';
  if (channel === 'dialpad') return 'Dial pad';
  return channel;
}

export default function CallingSection({ fetchFn, baseUrl = getApiBaseUrl(), csrfToken, onHandoff, initialNumber }: Props) {
  const fetchImpl = fetchFn ?? fetch;
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Contact | null>(null);
  const [channel, setChannel] = useState<CallChannel>('dialpad');
  const [number, setNumber] = useState(initialNumber ?? '');
  const [message, setMessage] = useState<string | null>(null);
  const [messageKind, setMessageKind] = useState<'status' | 'alert'>('status');
  const [recent, setRecent] = useState<CallLogEntry[]>([]);

  const contacts = useMemo(() => listContacts(), []);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) => c.name.toLowerCase().includes(q));
  }, [contacts, query]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchImpl(`${baseUrl}/calls/log?limit=5`, { credentials: 'same-origin' });
        if (res.ok && !cancelled) {
          const data = (await res.json()) as { calls?: CallLogEntry[] };
          setRecent(Array.isArray(data.calls) ? data.calls : []);
        }
      } catch {
        /* recent calls are a nicety — a failed load hides the list */
      }
    })();
    return () => { cancelled = true; };
  }, [fetchImpl, baseUrl]);

  function pickContact(contact: Contact): void {
    setSelected(contact);
    setNumber(contact.phone);
    setMessage(null);
  }

  function pressKey(key: string): void {
    if (key === '⌫') {
      setNumber((prev) => prev.slice(0, -1));
      return;
    }
    setNumber((prev) => (prev.length >= 20 ? prev : `${prev}${key}`));
  }

  async function logAttempt(entry: { contactName: string | null; number: string; channel: CallChannel; outcome: string }): Promise<void> {
    try {
      await fetchImpl(`${baseUrl}/calls/log`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
        },
        body: JSON.stringify(entry),
      });
    } catch {
      /* logging never blocks the handoff */
    }
  }

  async function call(): Promise<void> {
    const handoff = selected
      ? buildCallHandoff(selected, channel)
      : buildNumberHandoff(number, channel);
    if (!handoff.ok) {
      setMessageKind('alert');
      setMessage(handoff.reason);
      return;
    }
    setMessageKind('status');
    setMessage(`Opening ${handoff.label} — the call itself is handled by your phone, and I can't hear whether it connected.`);
    await logAttempt({
      contactName: selected ? selected.name : null,
      number: selected ? selected.phone : number,
      channel,
      outcome: 'handoff',
    });
    onHandoff?.(handoff.url, channel);
  }

  return (
    <section aria-label="Calling" className="panel pf-card">
      <h2>Calling</h2>
      <p className="pf-lede">Calls open in your phone app.</p>
      <TextField
        label="Search contacts"
        id="calling-search"
        data-testid="calling-search"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Type a name…"
      />
      <ul className="pf-list">
        {matches.map((c) => (
          <li key={c.id} className="pf-row">
            <button
              type="button"
              data-testid={`calling-contact-${c.id}`}
              onClick={() => pickContact(c)}
              className="pf-row-main"
              style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', font: 'inherit', cursor: 'pointer', color: 'inherit' }}
              aria-pressed={selected?.id === c.id}
            >
              <strong>{c.name}</strong>
              <span className="pf-row-sub">{c.phone}</span>
            </button>
            {selected?.id === c.id ? <span className="pf-pill pf-pill-ok">Selected</span> : null}
          </li>
        ))}
        {matches.length === 0 ? <li className="pf-row">No contacts match that name.</li> : null}
      </ul>
      <div className="pf-segmented" role="group" aria-label="Channel">
        {(['whatsapp', 'facebook', 'dialpad'] as CallChannel[]).map((c) => (
          <button
            key={c}
            type="button"
            className="pf-segment"
            data-testid={`calling-channel-${c}`}
            aria-pressed={channel === c}
            onClick={() => setChannel(c)}
          >
            {CHANNEL_LABELS[c]}
          </button>
        ))}
      </div>
      {/* The native radio group is kept for assistive technology and
          for any test/consumer that selects the channel by input; the
          segmented cards above drive the same state. */}
      <fieldset style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0, padding: 0, margin: -1 }}>
        <legend>Channel</legend>
        {(['whatsapp', 'facebook', 'dialpad'] as CallChannel[]).map((c) => (
          <label key={c}>
            <input
              type="radio"
              name="calling-channel"
              checked={channel === c}
              onChange={() => setChannel(c)}
            />
            {CHANNEL_LABELS[c]}
          </label>
        ))}
      </fieldset>
      <div className="pf-form">
        <div className="pf-dial-display" data-testid="calling-display" aria-live="polite">
          {number ? (
            <span>{number}</span>
          ) : (
            <span className="pf-dial-display-empty">Enter a number</span>
          )}
          {number ? (
            <IconButton label="Backspace" onClick={() => setNumber((prev) => prev.slice(0, -1))}>
              ⌫
            </IconButton>
          ) : null}
        </div>
        <TextField
          label="Number on the dial pad"
          id="calling-number"
          data-testid="calling-number"
          type="tel"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          placeholder="0300 1234567"
        />
        <div className="pf-dialpad" role="group" aria-label="Dial pad">
          {DIAL_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              className="pf-dial-key"
              data-testid={`calling-key-${key === '⌫' ? 'backspace' : key}`}
              onClick={() => pressKey(key)}
            >
              {key}
            </button>
          ))}
        </div>
        <div className="pf-actions">
          <PrimaryButton data-testid="calling-call" onClick={() => void call()}>
            Call
          </PrimaryButton>
          <SecondaryButton onClick={() => { setNumber(''); setSelected(null); }}>
            Clear
          </SecondaryButton>
        </div>
      </div>
      {message ? <p role={messageKind} className={messageKind === 'alert' ? 'pf-error' : 'pf-notice'}>{message}</p> : null}
      {selected ? <p className="pf-notice">Calling {selected.name} — confirm on your phone when the dialer opens.</p> : null}
      {recent.length > 0 ? (
        <>
          <h3>Recent calls</h3>
          <ul className="pf-list">
            {recent.map((entry) => (
              <li key={entry.id} className="pf-row">
                <span className="pf-row-main">
                  <strong>{entry.contactName ?? entry.number}</strong>
                  <span className="pf-row-sub">{channelLabel(entry.channel)} · {new Date(entry.createdAt).toLocaleString()}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

// @ts-nocheck
/**
 * Dialer section — Client Panel (backlog §AA, 19 Nov 2026).
 *
 * The JSS default dialer inside the app: dial pad, call log, missed
 * calls, contacts, incoming-call screen (answer / reject) and in-call
 * controls (end / hold / mute / speaker / keypad). Theme-aware through
 * the app's existing theme system (data-theme on <html> + the shared
 * `btn` classes — no hard-coded colours) and multi-language through
 * the dialer string tables (src/dialer/dialer-strings.ts, all 7
 * variants); the panel takes a `lang` prop (default 'ur-roman', the
 * tone the existing panels use) and the integration patch wires the
 * stored language through from App.tsx.
 *
 * ANDROID-ONLY: the dialer works in the sideloaded APK (the
 * JssDialer plugin + JssInCallService). On the web build the panel
 * says so honestly instead of showing a fake status — the dial pad
 * still opens the system dialer with the number (tel:), which is the
 * honest web behaviour.
 *
 * HONEST LIMITS (shown in the panel, not hidden): the agent cannot
 * speak or hear in a SIM call, even as the default dialer — pickup
 * means the agent answers and the USER talks. Emergency numbers are
 * never blocked or delayed. No call audio is recorded or stored.
 *
 * NOT wired into App.tsx by this worker — the coordinator mounts it
 * (exact snippet in docs/DIALER-INTEGRATION-PATCH.md §4).
 *
 * Agent D (23 Nov 2026): the standalone action buttons now use the
 * shared premium-ui primitives (PrimaryButton, SecondaryButton,
 * DestructiveButton). The dial keys and the contact-row pick buttons
 * stay on premium-forms — no clean primitive mapping.
 */
import { useCallback, useEffect, useState } from 'react';
import type { SectionProps } from './_shared/SectionKit';
import {
  answerIncomingCall,
  defaultDialerNativePort,
  dialNumberWithFallback,
  endLiveCall,
  getDialerCallLog,
  getDialerContacts,
  getDialerMissedCalls,
  getDialerState,
  holdLiveCall,
  rejectIncomingCall,
  resumeLiveCall,
  sendDtmf,
  setCallMuted,
  setCallSpeakerphone,
  subscribeDialerCallState,
  subscribeDialerMissedCall,
  type DialerContact,
  type DialerState,
} from '../dialer/dialer';
import {
  displayNameForCall,
  groupCallLogByDay,
  missedCallsSummary,
  type CallLogEntry,
  type MissedCallNote,
} from '../dialer/call-log';
import { getDialerString, type DialerLangVariant } from '../dialer/dialer-strings';
import { DestructiveButton, PrimaryButton, SecondaryButton } from './_shared/premium-ui';
import './_shared/premium-forms.css';

export interface DialerPanelProps extends SectionProps {
  /** Language variant for all dialer text. Default 'ur-roman'. */
  lang?: DialerLangVariant;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatTime(dateMs: number): string {
  try {
    return new Date(dateMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

const PAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

export function DialerPanel({ lang = 'ur-roman', skipInitialLoad = false }: DialerPanelProps) {
  const t = (key: Parameters<typeof getDialerString>[1], slots: Parameters<typeof getDialerString>[2] = {}) =>
    getDialerString(lang, key, slots);
  const [state, setState] = useState<DialerState | null>(null);
  const [log, setLog] = useState<CallLogEntry[]>([]);
  const [logAvailable, setLogAvailable] = useState(true);
  const [missed, setMissed] = useState<MissedCallNote[]>([]);
  const [contacts, setContacts] = useState<DialerContact[]>([]);
  const [contactsAvailable, setContactsAvailable] = useState(true);
  const [digits, setDigits] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setState(await getDialerState());
    } catch {
      setState(null);
    }
    try {
      const res = await getDialerCallLog(50);
      setLog(res.entries);
      setLogAvailable(res.available);
    } catch {
      setLogAvailable(false);
    }
    try {
      const res = await getDialerMissedCalls();
      setMissed(res.entries);
    } catch {
      setMissed([]);
    }
    try {
      const res = await getDialerContacts(500);
      setContacts(res.entries);
      setContactsAvailable(res.available);
    } catch {
      setContactsAvailable(false);
    }
  }, []);

  useEffect(() => {
    if (skipInitialLoad) return;
    void refresh();
    const unsubState = subscribeDialerCallState(() => {
      void refresh();
    });
    const unsubMissed = subscribeDialerMissedCall(() => {
      void refresh();
    });
    return () => {
      unsubState();
      unsubMissed();
    };
  }, [refresh, skipInitialLoad]);

  async function requestDefault() {
    setNotice(null);
    const port = defaultDialerNativePort();
    if (!port) {
      setNotice(t('webOnlyNote'));
      return;
    }
    try {
      await port.requestDefaultDialer();
      setNotice(t('requestDefaultNote'));
      await refresh();
    } catch {
      setNotice(t('unavailable'));
    }
  }

  async function openDefaultApps() {
    const port = defaultDialerNativePort();
    if (!port) {
      setNotice(t('webOnlyNote'));
      return;
    }
    try {
      await port.openDefaultAppsSettings();
    } catch {
      setNotice(t('unavailable'));
    }
  }

  async function doAction(
    label: Parameters<typeof getDialerString>[1],
    fn: () => Promise<{ ok: boolean; code?: string }>,
    slots: Parameters<typeof getDialerString>[2] = {},
  ) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fn();
      setNotice(res.ok ? t(label, slots) : t('unavailable'));
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function dial() {
    const number = digits.trim();
    if (!number) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await dialNumberWithFallback(number, {}, lang);
      setNotice(
        res.dialled
          ? (res.method === 'tel-fallback' ? t('dialledFallback', { number }) : t('dialledNative'))
          : t('unavailable'),
      );
      if (res.dialled) setDigits('');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function requestCallLogPermission() {
    const port = defaultDialerNativePort();
    if (!port) return;
    try {
      await port.requestReadCallLogPermission();
      await refresh();
    } catch {
      setNotice(t('permissionNeeded'));
    }
  }

  async function requestContactsPermission() {
    const port = defaultDialerNativePort();
    if (!port) return;
    try {
      await port.requestReadContactsPermission();
      await refresh();
    } catch {
      setNotice(t('permissionNeeded'));
    }
  }

  async function clearMissed() {
    const port = defaultDialerNativePort();
    if (!port) return;
    try {
      await port.clearMissedCalls();
      setMissed([]);
      setNotice(t('missedSummaryNone'));
    } catch {
      setNotice(t('unavailable'));
    }
  }

  const live = state?.currentCall ?? null;
  const nativeAvailable = state?.nativeAvailable === true;

  async function copyNumber() {
    const number = digits.trim();
    if (!number) return;
    try {
      await navigator.clipboard.writeText(number);
      setNotice(t('copiedNote'));
    } catch {
      // Clipboard blocked (e.g. non-secure context): select the
      // number in the field so the user can copy it by hand.
      const input = document.querySelector('.pf-dial-display input[type="tel"]') as HTMLInputElement | null;
      input?.focus();
      input?.select();
    }
  }
  const isRinging = live?.state === 'ringing';
  const isLive = live?.state === 'active' || live?.state === 'holding';
  const groupedLog = groupCallLogByDay(log);

  return (
    <section aria-label="Phone dialer" data-testid="dialer-panel" className="panel pf-card">
      <h2>{t('dialerTitle')}</h2>
      <p>{t('dialerIntro')}</p>
      <p>{t('audioLimitNote')}</p>
      <p>{t('emergencyNote')}</p>

      <h3>{t('setAsDefault')}</h3>
      <p>
        {state === null
          ? t('webOnlyNote')
          : !state.nativeAvailable
            ? t('webOnlyNote')
            : state.isDefaultDialer
              ? t('isDefault')
              : t('notDefault')}
      </p>
      <p>{t('requestDefaultNote')}</p>
      <div className="pf-actions">
        {/* Honesty sweep (25 Nov 2026): on the web build there is no
            native dialer, so these buttons can do nothing — they stay
            visible but disabled instead of pretending to work. */}
        <SecondaryButton onClick={requestDefault} disabled={busy || state?.isDefaultDialer === true || !nativeAvailable}>
          {t('setAsDefault')}
        </SecondaryButton>{' '}
        <SecondaryButton onClick={openDefaultApps} disabled={!nativeAvailable}>
          {t('openDefaultApps')}
        </SecondaryButton>
      </div>
      <p>{t('switchBackNote')}</p>

      {isRinging && live ? (
        <div>
          <h3>{t('incomingCall')}</h3>
          <p>
            {displayNameForCall(live, lang)}
            {live.number ? ` — ${live.number}` : ''}
          </p>
          <div className="pf-actions">
            <PrimaryButton
              disabled={busy}
              onClick={() => void doAction('answeredNote', answerIncomingCall)}
            >
              {t('answer')}
            </PrimaryButton>{' '}
            <DestructiveButton
              className="pf-btn-danger"
              disabled={busy}
              onClick={() => void doAction('rejectedNote', rejectIncomingCall)}
            >
              {t('reject')}
            </DestructiveButton>
          </div>
        </div>
      ) : null}

      {isLive && live ? (
        <div>
          <h3>{t('incomingCall')}</h3>
          <p>
            {displayNameForCall(live, lang)}
            {live.number ? ` — ${live.number}` : ''} —{' '}
            {live.state === 'holding' ? t('callStateHolding') : t('callStateActive')}
          </p>
          <div className="pf-actions">
            <DestructiveButton
              className="pf-btn-danger"
              disabled={busy}
              onClick={() => void doAction('endedNote', endLiveCall)}
            >
              {t('endCall')}
            </DestructiveButton>{' '}
            {live.state === 'holding' ? (
              <SecondaryButton
                disabled={busy}
                onClick={() => void doAction('resumedNote', resumeLiveCall)}
              >
                {t('resume')}
              </SecondaryButton>
            ) : (
              <SecondaryButton
                disabled={busy}
                onClick={() => void doAction('heldNote', holdLiveCall)}
              >
                {t('hold')}
              </SecondaryButton>
            )}{' '}
            <SecondaryButton
              disabled={busy}
              onClick={() => void doAction(state?.muted ? 'unmutedNote' : 'mutedNote', () =>
                setCallMuted(!(state?.muted ?? false)))}
            >
              {state?.muted ? t('unmute') : t('mute')}
            </SecondaryButton>{' '}
            <SecondaryButton
              disabled={busy}
              onClick={() => void doAction(state?.speakerOn ? 'speakerOffNote' : 'speakerOnNote', () =>
                setCallSpeakerphone(!(state?.speakerOn ?? false)))}
            >
              {state?.speakerOn ? t('speakerOff') : t('speakerOn')}
            </SecondaryButton>
          </div>
          <p>{t('keypad')}</p>
          <div className="pf-dialpad">
            {PAD_KEYS.map((k) => (
              <button
                key={k}
                type="button"
                className="pf-dial-key"
                disabled={busy}
                onClick={() => void doAction('dtmfNote', () => sendDtmf(k), { digit: k })}
                aria-label={`Keypad ${k}`}
              >
                {k}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <h3>{t('dial')}</h3>
      <p>{t('dialPadHint')}</p>
      <div className="pf-dial-display">
        <input
          type="tel"
          value={digits}
          onChange={(e) => setDigits(e.target.value)}
          placeholder="0300…"
          aria-label="Phone number to dial"
          style={{ border: 'none', background: 'transparent', font: 'inherit', textAlign: 'center', width: '100%', outline: 'none' }}
        />
      </div>
      <div className="pf-dialpad">
        {PAD_KEYS.map((k) => (
          <button key={k} type="button" className="pf-dial-key" onClick={() => setDigits((d) => d + k)} aria-label={`Dial ${k}`}>
            {k}
          </button>
        ))}
        <button type="button" className="pf-dial-key" onClick={() => setDigits((d) => d + '+')} aria-label="Dial plus">
          +
        </button>
        <button type="button" className="pf-dial-key" onClick={() => setDigits((d) => d.slice(0, -1))} aria-label="Backspace">
          ⌫
        </button>
      </div>
      <div className="pf-actions">
        <PrimaryButton onClick={dial} disabled={busy || digits.trim() === ''}>
          {t('dial')}
        </PrimaryButton>{' '}
        <SecondaryButton onClick={() => void copyNumber()} disabled={busy || digits.trim() === ''}>
          {t('copyNumber')}
        </SecondaryButton>{' '}
        <SecondaryButton onClick={() => setDigits('')}>
          {t('clear')}
        </SecondaryButton>
      </div>

      <h3>
        {t('missedCalls')} ({missed.length})
      </h3>
      <p>{missed.length === 0 ? t('noMissedCalls') : missedCallsSummary(missed, lang)}</p>
      {missed.length > 0 ? (
        <ul className="pf-list">
          {missed.map((m, i) => (
            <li key={`${m.number ?? 'unknown'}-${m.at}-${i}`} className="pf-row">
              {displayNameForCall(m, lang)}
              {m.number ? ` — ${m.number}` : ''} — {formatTime(m.at)}
            </li>
          ))}
        </ul>
      ) : null}
      {missed.length > 0 ? (
        <SecondaryButton onClick={clearMissed}>
          {t('clearMissed')}
        </SecondaryButton>
      ) : null}

      <h3>{t('callLog')}</h3>
      {!logAvailable ? (
        <div>
          <p>{t('noCallLog')}</p>
          {/* Honesty sweep (25 Nov 2026): on the web build this button
              did nothing on click (its handler early-returns without
              a native port) — only show it where it can work. */}
          {nativeAvailable ? (
            <SecondaryButton onClick={requestCallLogPermission}>
              {t('permissionCallLog')}
            </SecondaryButton>
          ) : null}
        </div>
      ) : groupedLog.length === 0 ? (
        <p>{t('noCallLog')}</p>
      ) : (
        groupedLog.map((g) => (
          <div key={g.day}>
            <h4>{g.day}</h4>
            <ul className="pf-list">
              {g.entries.map((e, i) => (
                <li key={`${e.number ?? 'unknown'}-${e.date}-${i}`} className="pf-row">
                  {displayNameForCall(e, lang)}
                  {e.number ? ` — ${e.number}` : ''} —{' '}
                  {e.type === 'missed'
                    ? t('typeMissed')
                    : e.type === 'outgoing'
                      ? t('typeOutgoing')
                      : t('typeIncoming')}{' '}
                  — {formatTime(e.date)}
                  {e.durationSec > 0 ? ` — ${formatDuration(e.durationSec)}` : ''}
                </li>
              ))}
            </ul>
          </div>
        ))
      )}

      <h3>{t('contacts')}</h3>
      {!contactsAvailable ? (
        <div>
          <p>{t('noContacts')}</p>
          {/* Honesty sweep (25 Nov 2026): see the call-log note above —
              a permission button that cannot do anything on the web
              build must not be shown as if it worked. */}
          {nativeAvailable ? (
            <SecondaryButton onClick={requestContactsPermission}>
              {t('permissionContacts')}
            </SecondaryButton>
          ) : null}
        </div>
      ) : contacts.length === 0 ? (
        <p>{t('noContacts')}</p>
      ) : (
        <ul className="pf-list">
          {contacts.slice(0, 100).map((c, i) => (
            <li key={`${c.name ?? 'unknown'}-${c.number ?? ''}-${i}`} className="pf-row">
              <button
                type="button"
                onClick={() => {
                  if (c.number) setDigits(c.number);
                }}
              >
                {c.name ?? c.number ?? t('unknownCaller')}
                {c.number && c.name ? ` — ${c.number}` : ''}
              </button>
            </li>
          ))}
        </ul>
      )}

      {notice ? <p>{notice}</p> : null}
    </section>
  );
}

export default DialerPanel;

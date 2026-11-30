// @ts-nocheck
/**
 * TXS / Tempo connection section (Stream 8 — TXS/TEMPO CONNECTION).
 *
 * Self-contained: reads the transport + auth modules directly, so no
 * prop plumbing through App/SettingsPanel. Shows, per contract, the
 * honest availability state (available / needs_sign_in / not_available
 * / not_connected) — never a fake success.
 *
 * - "Refresh status" probes GET /api/v1/txs/status (Admin-gated; a 401
 *   means no Admin session, shown as "unknown", not as configured).
 * - The access-token field is a password input. Saving validates the
 *   JWT shape only; the token is stored in memory + sessionStorage
 *   (this tab only — never localStorage, never displayed back, never
 *   logged). "Forget token" clears it everywhere.
 * - How to get a token is written on the panel: sign in to TXS / Tempo
 *   with your own account and copy the access token from your TXS
 *   session. This app never signs in to TXS itself and never asks for
 *   a TXS password.
 */
import { useEffect, useState } from 'react';
import {
  clearTxsAccessToken,
  hasTxsAccessToken,
  setTxsAccessToken,
} from '../modules/integration/auth';
import { listContractAvailability, type ContractAvailability } from '../modules/integration/mapping';
import { getTxsServerConfigured, probeTxsServerStatus } from '../modules/integration/transport';

const STATE_LABEL: Record<ContractAvailability['state'], string> = {
  available: 'Available',
  needs_sign_in: 'Needs TXS sign-in',
  not_available: 'Not available',
  not_connected: 'Not connected',
};

export default function TxsConnectionSection() {
  const [serverConfigured, setServerConfigured] = useState<boolean | null>(() => getTxsServerConfigured());
  const [probing, setProbing] = useState(false);
  const [probeNote, setProbeNote] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState<boolean>(() => hasTxsAccessToken());
  const [tokenText, setTokenText] = useState('');
  const [tokenMsg, setTokenMsg] = useState<string | null>(null);

  const refresh = async () => {
    setProbing(true);
    try {
      const result = await probeTxsServerStatus();
      setServerConfigured(result);
      setProbeNote(
        result === true
          ? 'Server reports a TXS endpoint is configured.'
          : result === false
            ? 'Server reports NO TXS endpoint is configured (TXS_ACTIONS_URL is unset).'
            : 'Could not confirm the server status — the chat server may be down, or no Admin session is signed in (status needs an Admin session).',
      );
    } finally {
      setProbing(false);
    }
  };

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const contracts = listContractAvailability({ serverConfigured, signedIn });

  const saveToken = () => {
    const ok = setTxsAccessToken(tokenText.trim());
    if (!ok) {
      setTokenMsg('That does not look like a TXS access token (expected a JWT: three dot-separated parts). Nothing was saved.');
      return;
    }
    setTokenText('');
    setSignedIn(true);
    setTokenMsg('TXS access token saved for this tab only. It is never shown back and never leaves this device except to TXS, through the local server proxy.');
  };

  const forgetToken = () => {
    clearTxsAccessToken();
    setSignedIn(false);
    setTokenText('');
    setTokenMsg('TXS access token forgotten. TXS actions will answer “sign-in needed” until a new token is pasted.');
  };

  return (
    <div className="txs-connection">
      <p>
        <small>
          TXS / Tempo actions run through the voice-agent server proxy to your TXS space.
        </small>
      </p>
      <p className="live-row">
        <span>Server endpoint:</span>{' '}
        <strong>
          {serverConfigured === true
            ? 'Configured'
            : serverConfigured === false
              ? 'Not configured'
              : 'Unknown — refresh to check'}
        </strong>
      </p>
      <p className="live-row">
        <span>TXS sign-in:</span>{' '}
        <strong>{signedIn ? 'Token present (this tab only)' : 'No token — TXS actions need sign-in'}</strong>
      </p>
      <div className="field">
        <span>TXS access token</span>
        <div className="add-phrase-row">
          <input
            type="password"
            value={tokenText}
            onChange={(e) => setTokenText(e.target.value)}
            placeholder="Paste your TXS access token (JWT)"
            aria-label="TXS access token"
            autoComplete="off"
          />
          <button className="btn" onClick={saveToken} disabled={tokenText.trim().length === 0}>
            Save token
          </button>
          <button className="btn" onClick={forgetToken} disabled={!signedIn && tokenText.length === 0}>
            Forget token
          </button>
        </div>
        <small>
          Get it from your own TXS / Tempo sign-in (your TXS session&apos;s access token). This app never
          asks for your TXS password and never stores the token past this tab. The token is verified
          by TXS itself on every call — an expired token is reported as “sign-in rejected”, never retried.
        </small>
        {tokenMsg && <p className="registry-msg" role="status">{tokenMsg}</p>}
      </div>
      <div className="phrase-actions">
        <button className="btn small-btn" onClick={() => void refresh()} disabled={probing}>
          {probing ? 'Checking…' : 'Refresh status'}
        </button>
      </div>
      {probeNote && <p className="registry-msg" role="status">{probeNote}</p>}
      <ul className="privacy-list">
        {contracts.map((c) => (
          <li key={c.contract}>
            <strong>{c.contract}</strong> — {STATE_LABEL[c.state]}
            {c.txsAction ? <> (TXS <code>{c.txsAction}</code>)</> : null}
            <br />
            <small>{c.detail}</small>
          </li>
        ))}
      </ul>
      <small>
        Calendar events are mapped but blocked live: TXS needs migration 0011 (the calendar_events table),
        which is reviewed but NOT applied. Nothing here applies it — that needs Ali&apos;s confirmation.
        The server endpoint itself is configured with the TXS_ACTIONS_URL environment variable on the
        voice-agent server, never from this panel.
      </small>
    </div>
  );
}

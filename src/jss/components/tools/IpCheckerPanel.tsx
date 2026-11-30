// @ts-nocheck
/**
 * IP Address Checker (#81) — server-side: returns the IP the local
 * server sees for the client, with classification. No geolocation is
 * invented. One button, no input — the check is about your connection.
 */
import { useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { GateNotice, LimitNote, authHeaders, readBody, useToolGate, type SectionProps } from './ToolsKit';

export function IpCheckerPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: SectionProps) {
  const doFetch = fetchFn ?? globalThis.fetch;
  const gate = useToolGate('tool_ip_checker', baseUrl, csrfToken, fetchFn);
  const [result, setResult] = useState<{ ip: string; kind: string; scope: string; note: string } | null>(null);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);

  async function onCheck() {
    setError(''); setResult(null); setWorking(true);
    try {
      const res = await doFetch(`${baseUrl}/tools-s5/ip`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({}),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(typeof data?.error?.message === 'string' ? data.error.message : `Check failed (HTTP ${res.status}).`);
        return;
      }
      setResult({ ip: String(data.ip), kind: String(data.kind), scope: String(data.scope), note: String(data.note ?? '') });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the tools server.');
    } finally {
      setWorking(false);
    }
  }

  return (
    <section aria-label="IP Address Checker">
      <h3>IP Address Checker</h3>
      <LimitNote text="Shows the IP address the local server sees for your connection, and whether it is public, private, or loopback. No location is shown — none is looked up." />
      <GateNotice gate={gate} />
      <button type="button" onClick={() => void onCheck()} disabled={working}>{working ? 'Checking…' : 'Check my IP'}</button>
      {error && <p role="alert">{error}</p>}
      {result && (
        <div>
          <p>Your IP: {result.ip}</p>
          <p>Type: {result.kind} — {result.scope}</p>
          <p>{result.note}</p>
        </div>
      )}
    </section>
  );
}

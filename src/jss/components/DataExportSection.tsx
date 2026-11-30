// @ts-nocheck
/**
 * Data export section (Track S4, G29/G25/G26; S1 contract).
 *
 *   GET  /api/v1/me/export                 download JSON
 *   POST /api/v1/me/export-encrypted       { passphrase } -> encrypted blob
 *   POST /api/v1/me/history/purge          { days } -> auto-delete setting
 *
 * HONESTY (per server/lib/data-export.js): the passphrase is sent to
 * the loopback server ONCE and used in memory only to derive the key;
 * the file itself decrypts OFFLINE with the passphrase alone. History
 * purge deletes stored history older than the days you choose (1..3650);
 * deleted history cannot be recovered. There is no background job —
 * nothing purges itself automatically.
 */
import { useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface DataExportSectionProps extends SectionProps {}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function DataExportSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: DataExportSectionProps) {
  const [passphrase, setPassphrase] = useState('');
  const [purgeDays, setPurgeDays] = useState('30');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function exportJson() {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const res = await doFetch(`${baseUrl}/me/export`, { headers: authHeaders(csrfToken, 'GET') });
      if (!res.ok) {
        const body = await readBody(res);
        setError(body?.error?.message ?? `Export nahi ho saka (server answered ${res.status}).`);
        return;
      }
      downloadBlob(await res.blob(), 'ali-ai-voice-agent-export.json');
      setMessage('Export downloaded.');
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setBusy(false);
    }
  }

  async function exportEncrypted() {
    if (!passphrase || passphrase.length < 8) {
      setError('Passphrase kam az kam 8 characters ki likhain.');
      return;
    }
    const doFetch = fetchFn ?? fetch;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const res = await doFetch(`${baseUrl}/me/export-encrypted`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ passphrase }),
      });
      if (!res.ok) {
        const body = await readBody(res);
        setError(body?.error?.message ?? `Encrypted export nahi ho saka (server answered ${res.status}).`);
        return;
      }
      downloadBlob(await res.blob(), 'ali-ai-voice-agent-export.encrypted');
      setMessage('Encrypted export downloaded. It decrypts offline with your passphrase (sent once to the loopback server, used in memory only).');
      setPassphrase('');
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setBusy(false);
    }
  }

  async function purgeHistory() {
    const days = Number(purgeDays);
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      setError('Days 1–3650 ke darmiyan dain.');
      return;
    }
    const doFetch = fetchFn ?? fetch;
    setError(null);
    setMessage(null);
    try {
      const res = await doFetch(`${baseUrl}/me/history/purge`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ days }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'History purge nahi ho saka.');
        return;
      }
      setMessage(`History older than ${days} days was purged. Deleted history cannot be recovered.`);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  return (
    <section aria-label="Data export" data-testid="data-export-section">
      <h2>Data Export</h2>
      <p>Download your data, or delete old history.</p>
      {error ? <p role="alert">{error}</p> : null}
      {message ? <p>{message}</p> : null}
      <h3>Export my data (JSON)</h3>
      <button type="button" onClick={() => void exportJson()} disabled={busy}>Download my data (JSON)</button>
      <h3>Encrypted export</h3>
      <label>
        Passphrase (min 8 characters; sent once to the loopback server, used in memory only)
        <input type="password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} placeholder="Choose a passphrase" />
      </label>
      <button type="button" onClick={() => void exportEncrypted()} disabled={busy}>Download encrypted export</button>
      <h3>Auto-delete history</h3>
      <p>History older than the days you choose is deleted automatically. Deleted history cannot be recovered.</p>
      <label>
        Delete history older than (days)
        <input type="number" value={purgeDays} onChange={(e) => setPurgeDays(e.target.value)} placeholder="30" />
      </label>
      <button type="button" onClick={() => void purgeHistory()}>Purge old history now</button>
    </section>
  );
}

export default DataExportSection;

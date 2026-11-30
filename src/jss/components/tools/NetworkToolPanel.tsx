// @ts-nocheck
/**
 * Tools §AG Stream 5 — generic panel for the server-side network tools.
 * One input + one button + a real result from POST /api/v1/tools-s5/*.
 * The panel reserves the Free-plan use by calling the route (the
 * server gates inside the route); a 429 shows the server's message.
 * Nothing is invented: errors show the real status / DNS code.
 */
import { useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { GateNotice, LimitNote, authHeaders, readBody, useToolGate, type SectionProps } from './ToolsKit';

export type { SectionProps };

export interface NetworkField {
  key: string;
  label: string;
  placeholder: string;
  defaultValue?: string;
}

export interface NetworkToolPanelProps extends SectionProps {
  title: string;
  gateKey: string;
  endpoint: string;
  honestLimit: string;
  fields: NetworkField[];
  buttonLabel: string;
  renderResult: (body: Record<string, unknown>) => React.ReactNode;
}

export function NetworkToolPanel(props: NetworkToolPanelProps) {
  const { baseUrl = getApiBaseUrl(), csrfToken, fetchFn } = props;
  const doFetch = fetchFn ?? globalThis.fetch;
  const gate = useToolGate(props.gateKey, baseUrl, csrfToken, fetchFn);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(props.fields.map((f) => [f.key, f.defaultValue ?? ''])),
  );
  const [result, setResult] = useState<React.ReactNode>(null);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);

  async function onRun() {
    setError(''); setResult(null);
    const body: Record<string, unknown> = {};
    for (const f of props.fields) {
      const v = (values[f.key] ?? '').trim();
      if (!v) { setError(`${f.label} is required.`); return; }
      body[f.key] = v;
    }
    setWorking(true);
    try {
      const res = await doFetch(`${baseUrl}/tools-s5/${props.endpoint}`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify(body),
      });
      const data = await readBody(res);
      if (!res.ok) {
        const msg = typeof data?.error?.message === 'string' ? data.error.message : `Check failed (HTTP ${res.status}).`;
        setError(msg);
        return;
      }
      if (data?.gatePending === true) setResult(<><p>Note: the Free-plan limit for this tool is not enforced yet.</p>{props.renderResult(data)}</>);
      else setResult(props.renderResult(data ?? {}));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the tools server.');
    } finally {
      setWorking(false);
    }
  }

  return (
    <section aria-label={props.title}>
      <h3>{props.title}</h3>
      <LimitNote text={props.honestLimit} />
      <GateNotice gate={gate} />
      {props.fields.map((f) => (
        <label key={f.key}>{f.label} <input
          type="text"
          value={values[f.key] ?? ''}
          placeholder={f.placeholder}
          onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
        /></label>
      ))}
      <button type="button" onClick={() => void onRun()} disabled={working}>{working ? 'Checking…' : props.buttonLabel}</button>
      {error && <p role="alert">{error}</p>}
      {result}
    </section>
  );
}

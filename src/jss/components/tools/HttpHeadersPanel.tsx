// @ts-nocheck
/**
 * HTTP Header Checker (Stream 5) - server-side network tool. Thin wrapper over
 * NetworkToolPanel; the real work is POST /api/v1/tools-s5/headers.
 */
import { NetworkToolPanel, type SectionProps } from './NetworkToolPanel';
import { getApiBaseUrl } from '../../modules/config';

export function HttpHeadersPanel(props: SectionProps) {
  const { baseUrl = getApiBaseUrl(), csrfToken, fetchFn } = props;
  return (
    <NetworkToolPanel
      baseUrl={baseUrl}
      csrfToken={csrfToken}
      fetchFn={fetchFn}
      title="HTTP Header Checker"
      gateKey="tool_http_headers"
      endpoint="headers"
      honestLimit="Server-side fetch. Returns the real response headers. Redirects are followed and the final URL is shown."
      fields={[
        { key: "url", label: "URL", placeholder: "https://example.com", defaultValue: "" },
      ]}
      buttonLabel="Fetch headers"
      renderResult={(b: Record<string, unknown>) => (
        <div><p>{String(b.url ?? '')} returned HTTP {String(b.status ?? '?')}{b.finalUrl && b.finalUrl !== b.url ? ' (final: ' + String(b.finalUrl) + ')' : ''}</p><ul>{(Array.isArray(b.headers) ? b.headers : []).map((h, i) => <li key={i}><strong>{String((h as {name:string}).name)}:</strong> {String((h as {value:string}).value)}</li>)}</ul></div>
      )}
    />
  );
}

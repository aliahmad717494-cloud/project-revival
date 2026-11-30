// @ts-nocheck
/**
 * DNS Lookup (Stream 5) - server-side network tool. Thin wrapper over
 * NetworkToolPanel; the real work is POST /api/v1/tools-s5/dns.
 */
import { NetworkToolPanel, type SectionProps } from './NetworkToolPanel';
import { getApiBaseUrl } from '../../modules/config';

export function DnsLookupPanel(props: SectionProps) {
  const { baseUrl = getApiBaseUrl(), csrfToken, fetchFn } = props;
  return (
    <NetworkToolPanel
      baseUrl={baseUrl}
      csrfToken={csrfToken}
      fetchFn={fetchFn}
      title="DNS Lookup"
      gateKey="tool_dns_lookup"
      endpoint="dns"
      honestLimit="Server-side Node DNS. A/AAAA via lookup, MX/TXT/NS/CNAME via resolve. Failures report the real DNS error, never an invented record."
      fields={[
        { key: "host", label: "Hostname", placeholder: "example.com", defaultValue: "" },
        { key: "type", label: "Record type (A, AAAA, MX, TXT, NS, CNAME)", placeholder: "A", defaultValue: "A" },
      ]}
      buttonLabel="Look up DNS"
      renderResult={(b: Record<string, unknown>) => (
        <div><p>{String(b.host ?? '')} ({String(b.type ?? '')}):</p><ul>{(Array.isArray(b.records) ? b.records : []).map((r, i) => <li key={i}>{String(r)}</li>)}</ul>{(!Array.isArray(b.records) || b.records.length === 0) && <p>No records found.</p>}</div>
      )}
    />
  );
}

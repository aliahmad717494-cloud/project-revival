// @ts-nocheck
/**
 * Port Checker (Stream 5) - server-side network tool. Thin wrapper over
 * NetworkToolPanel; the real work is POST /api/v1/tools-s5/port.
 */
import { NetworkToolPanel, type SectionProps } from './NetworkToolPanel';
import { getApiBaseUrl } from '../../modules/config';

export function PortCheckerPanel(props: SectionProps) {
  const { baseUrl = getApiBaseUrl(), csrfToken, fetchFn } = props;
  return (
    <NetworkToolPanel
      baseUrl={baseUrl}
      csrfToken={csrfToken}
      fetchFn={fetchFn}
      title="Port Checker"
      gateKey="tool_port_checker"
      endpoint="port"
      honestLimit="Server-side TCP connect with a 3 s timeout. Open / closed / timeout (filtered or host down - the panel does not guess which)."
      fields={[
        { key: "host", label: "Hostname or IP (host or host:port)", placeholder: "example.com", defaultValue: "" },
        { key: "port", label: "Port", placeholder: "443", defaultValue: "443" },
      ]}
      buttonLabel="Check port"
      renderResult={(b: Record<string, unknown>) => (
        <p>Port {String(b.port ?? '')} on {String(b.host ?? '')} is {String(b.state ?? 'unknown')}{b.ms != null ? ' (' + String(b.ms) + ' ms)' : ''}. {typeof b.note === 'string' ? b.note : ''}</p>
      )}
    />
  );
}

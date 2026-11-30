// @ts-nocheck
/**
 * Ping Test (Stream 5) - server-side network tool. Thin wrapper over
 * NetworkToolPanel; the real work is POST /api/v1/tools-s5/ping.
 */
import { NetworkToolPanel, type SectionProps } from './NetworkToolPanel';
import { getApiBaseUrl } from '../../modules/config';

export function PingTestPanel(props: SectionProps) {
  const { baseUrl = getApiBaseUrl(), csrfToken, fetchFn } = props;
  return (
    <NetworkToolPanel
      baseUrl={baseUrl}
      csrfToken={csrfToken}
      fetchFn={fetchFn}
      title="Ping Test"
      gateKey="tool_ping_test"
      endpoint="ping"
      honestLimit="TCP-connect timing, LABELLED as such - ICMP needs raw sockets the server does not have, so this is NOT an ICMP ping. Three attempts, median reported."
      fields={[
        { key: "host", label: "Hostname or IP", placeholder: "example.com", defaultValue: "" },
        { key: "port", label: "Port (default 80)", placeholder: "80", defaultValue: "80" },
      ]}
      buttonLabel="Run ping test"
      renderResult={(b: Record<string, unknown>) => (
        <p>TCP connect to {String(b.host ?? '')}:{String(b.port ?? '')} - median {String(b.medianMs ?? '?')} ms (min {String(b.minMs ?? '?')}, max {String(b.maxMs ?? '?')}). This is TCP timing, not an ICMP ping.</p>
      )}
    />
  );
}

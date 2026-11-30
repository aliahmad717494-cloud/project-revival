// @ts-nocheck
/**
 * Domain Checker (Stream 5) - server-side network tool. Thin wrapper over
 * NetworkToolPanel; the real work is POST /api/v1/tools-s5/domain.
 */
import { NetworkToolPanel, type SectionProps } from './NetworkToolPanel';
import { getApiBaseUrl } from '../../modules/config';

export function DomainCheckerPanel(props: SectionProps) {
  const { baseUrl = getApiBaseUrl(), csrfToken, fetchFn } = props;
  return (
    <NetworkToolPanel
      baseUrl={baseUrl}
      csrfToken={csrfToken}
      fetchFn={fetchFn}
      title="Domain Checker"
      gateKey="tool_domain_checker"
      endpoint="domain"
      honestLimit="DNS-based only: resolves = almost certainly registered; NXDOMAIN = possibly available, NOT a guarantee - registry/WHOIS status is not checked."
      fields={[
        { key: "domain", label: "Domain", placeholder: "example.com", defaultValue: "" },
      ]}
      buttonLabel="Check domain"
      renderResult={(b: Record<string, unknown>) => (
        <p>{String(b.domain ?? '')}: {b.resolves === true ? 'resolves - almost certainly registered.' : 'does not resolve - it MAY be available (not a guarantee).'}</p>
      )}
    />
  );
}

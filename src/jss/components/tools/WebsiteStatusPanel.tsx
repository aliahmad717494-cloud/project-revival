// @ts-nocheck
/**
 * Website Status Checker (Stream 5) - server-side network tool. Thin wrapper over
 * NetworkToolPanel; the real work is POST /api/v1/tools-s5/website-status.
 */
import { NetworkToolPanel, type SectionProps } from './NetworkToolPanel';
import { getApiBaseUrl } from '../../modules/config';

export function WebsiteStatusPanel(props: SectionProps) {
  const { baseUrl = getApiBaseUrl(), csrfToken, fetchFn } = props;
  return (
    <NetworkToolPanel
      baseUrl={baseUrl}
      csrfToken={csrfToken}
      fetchFn={fetchFn}
      title="Website Status Checker"
      gateKey="tool_website_status"
      endpoint="website-status"
      honestLimit="Server-side fetch with a 10 s timeout. Reports the real HTTP status + time. A site that blocks bots may report an error even though it loads in a browser."
      fields={[
        { key: "url", label: "Website URL", placeholder: "https://example.com", defaultValue: "" },
      ]}
      buttonLabel="Check website"
      renderResult={(b: Record<string, unknown>) => (
        <p>{String(b.url ?? '')} returned HTTP {String(b.status ?? '?')} in {String(b.ms ?? '?')} ms - {b.ok === true ? 'the site is up.' : 'it is not responding normally.'}{b.finalUrl && b.finalUrl !== b.url ? ' Final URL: ' + String(b.finalUrl) + '.' : ''}</p>
      )}
    />
  );
}

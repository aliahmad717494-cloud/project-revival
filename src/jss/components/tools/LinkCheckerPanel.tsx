// @ts-nocheck
/**
 * Link Checker (Stream 5) - server-side network tool. Thin wrapper over
 * NetworkToolPanel; the real work is POST /api/v1/tools-s5/link.
 */
import { NetworkToolPanel, type SectionProps } from './NetworkToolPanel';
import { getApiBaseUrl } from '../../modules/config';

export function LinkCheckerPanel(props: SectionProps) {
  const { baseUrl = getApiBaseUrl(), csrfToken, fetchFn } = props;
  return (
    <NetworkToolPanel
      baseUrl={baseUrl}
      csrfToken={csrfToken}
      fetchFn={fetchFn}
      title="Link Checker"
      gateKey="tool_link_checker"
      endpoint="link"
      honestLimit="Server-side HEAD (GET fallback). Reports the real status. A 403 from a bot-blocking site is reported as-is, not as broken."
      fields={[
        { key: "url", label: "Link URL", placeholder: "https://example.com/page", defaultValue: "" },
      ]}
      buttonLabel="Check link"
      renderResult={(b: Record<string, unknown>) => (
        <p>{String(b.url ?? '')} returned HTTP {String(b.status ?? '?')} in {String(b.ms ?? '?')} ms - {b.ok === true ? 'the link works.' : 'it does not respond normally.'}{b.finalUrl && b.finalUrl !== b.url ? ' Final URL: ' + String(b.finalUrl) + '.' : ''}</p>
      )}
    />
  );
}

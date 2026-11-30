// @ts-nocheck
/**
 * Feature flags admin section (Track S4, N1 Admin OTA updates; S1 contract).
 *
 *   GET /api/v1/admin/feature-flags
 *   PUT /api/v1/admin/feature-flags/:key   { enabled }
 *
 * HONESTY: flags enable/disable a feature across the app. This does NOT
 * deploy new code — an OTA update that ships new code is a separate step
 * and is not available from this panel.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, extractList, readBody, type SectionProps } from './_shared/SectionKit';

export interface FeatureFlagsAdminSectionProps extends SectionProps {}

export function FeatureFlagsAdminSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: FeatureFlagsAdminSectionProps) {
  const [flags, setFlags] = useState<any[]>([]);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/feature-flags`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) setError(body?.error?.message ?? `Feature flags load nahi ho sakay (server answered ${res.status}).`);
      else setFlags(extractList(body, 'flags'));
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function toggle(flag: any) {
    const doFetch = fetchFn ?? fetch;
    try {
      const res = await doFetch(`${baseUrl}/admin/feature-flags/${encodeURIComponent(flag.key)}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ enabled: !flag.enabled }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) setError(body?.error?.message ?? 'Flag update nahi ho saka.');
      else await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  return (
    <section className="admin-section" aria-label="Feature flags" data-testid="feature-flags-admin-section">
      <h2>Feature Flags</h2>
      <p>Feature flags — enabling/disabling a feature across the app. This does not deploy new code.</p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {flags.length === 0 && !loading ? <p>No feature flags configured yet.</p> : null}
      <ul>
        {flags.map((f: any) => (
          <li key={f.key}>
            {f.key} — {f.enabled ? 'enabled' : 'disabled'}
            {f.description ? ` — ${f.description}` : ''}
            <button type="button" onClick={() => void toggle(f)}>{f.enabled ? 'Disable' : 'Enable'}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default FeatureFlagsAdminSection;

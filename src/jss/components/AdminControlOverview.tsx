// @ts-nocheck
/**
 * Admin Dashboard Overview — Control Center (Stream B, UI, 24 Nov 2026).
 *
 * Every figure comes from GET /api/v1/admin/overview via the single
 * adapter (src/modules/admin/control-center-api.ts). No number is
 * invented: with 1 user in the live DB the cards honestly show small
 * numbers, and where the server reports nothing the section shows an
 * honest empty state. A visible timestamp shows when the figures
 * were fetched. Never display passwords, tokens or secrets here.
 */
import { useCallback, useEffect, useState } from 'react';
import { createControlCenterApi, type OverviewData } from '../modules/admin/control-center-api';
import { EmptyState, PremiumCard, SectionHeader, Skeleton, StatCard, StatusPill } from './_shared/premium-ui';
import type { SectionProps } from './_shared/SectionKit';

export function AdminControlOverview({ csrfToken, fetchFn, baseUrl, skipInitialLoad = false }: SectionProps) {
  const [data, setData] = useState<OverviewData | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'down' | 'unavailable'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    setStatus('loading');
    setError(null);
    const api = createControlCenterApi({ baseUrl, csrfToken, fetchFn });
    const r = await api.getOverview();
    setFetchedAt(new Date().toLocaleString());
    if (!r.ok) {
      setStatus(r.unavailable ? 'unavailable' : 'down');
      setError(r.error ?? 'Overview could not be loaded.');
      return;
    }
    setData(r.data ?? {});
    setStatus('ready');
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => { if (!skipInitialLoad) void load(); }, [load, skipInitialLoad]);
  if (skipInitialLoad) return null;

  const dist = data?.subscriptionDistribution ?? [];
  const ranking = data?.featureUsageRanking ?? [];
  const requested = data?.mostRequestedFeatures ?? [];
  const fb = data?.feedbackOverview;

  return (
    <section className="admin-section" id="admin-control-overview" aria-label="Admin dashboard overview" data-testid="admin-control-overview">
      <SectionHeader title="Control Center — Overview" subtitle="Real totals from the database and system records." />
      {status === 'loading' ? (
        <div role="status" aria-label="Loading overview"><Skeleton height={20} /><Skeleton height={20} /><Skeleton height={20} /></div>
      ) : status !== 'ready' ? (
        <EmptyState
          title={status === 'unavailable' ? 'Overview not available yet' : 'Overview could not be loaded'}
          body={status === 'unavailable'
            ? 'The overview endpoint (GET /api/v1/admin/overview) is not built on the server yet. No figures are shown rather than invented ones.'
            : (error ?? 'The chat backend did not answer.')}
          action={<button type="button" className="premium-btn premium-btn-secondary" onClick={() => void load()}>Retry</button>}
        />
      ) : (
        <>
          <p className="privacy-note" role="status">Figures as of {fetchedAt}{data?.timestamp ? ` · server timestamp: ${typeof data.timestamp === 'number' ? new Date(data.timestamp).toLocaleString() : data.timestamp}` : ''}</p>
          <div className="premium-stat-grid" role="list">
            <StatCard label="Registered clients" value={String(data?.registeredClients ?? 0)} />
            <StatCard label="Active clients" value={String(data?.activeClients ?? 0)} />
            <StatCard label="New registrations" value={String(data?.newRegistrations ?? 0)} />
            <StatCard label="Pending releases" value={String(data?.pendingReleases ?? 0)} />
            <StatCard label="Failed builds" value={data?.failedBuilds == null ? '—' : String(data.failedBuilds)} hint={data?.failedBuilds == null ? 'Not reported by the server' : undefined} />
            <StatCard label="Failed deployments" value={String(data?.failedDeployments ?? 0)} />
            <StatCard label="Security alerts" value={String(data?.securityAlerts ?? 0)} />
            <StatCard label="Website version" value={data?.websiteVersion ?? 'Not reported'} />
            <StatCard label="Android version" value={data?.androidVersion ?? 'Not reported'} />
          </div>
          <p>
            <span className="premium-field-label">System health: </span>
            <StatusPill tone={data?.systemHealth === 'ok' || data?.systemHealth === 'healthy' ? 'success' : data?.systemHealth ? 'warning' : 'idle'}>
              {data?.systemHealth ?? 'Not reported'}
            </StatusPill>{' '}
            {data?.deploymentTargetConfigured === false ? (
              <StatusPill tone="warning">Deployment target not configured — publish blocked</StatusPill>
            ) : null}
          </p>
          <p className="privacy-note">
            Android: {data?.androidVersion ?? 'Not reported'}{data?.androidVersionCode != null ? ` (versionCode ${data.androidVersionCode})` : ''} ·{' '}
            Signing certificate: {data?.androidSigningCertMatches == null ? 'not reported' : data.androidSigningCertMatches ? 'matches the expected signing identity' : 'DOES NOT match the expected signing identity'}
            {data?.adminCount != null ? ` · Admin accounts: ${data.adminCount}` : ''}
          </p>
          <div className="premium-card-row">
            <PremiumCard>
              <h3>Subscription distribution</h3>
              {dist.length === 0 ? <p className="privacy-note">No subscription data yet.</p> : (
                <ul>{dist.map((d) => <li key={d.plan}>{d.plan}: <strong>{d.count}</strong></li>)}</ul>
              )}
            </PremiumCard>
            <PremiumCard>
              <h3>Feature usage ranking</h3>
              {ranking.length === 0 ? <p className="privacy-note">No usage events recorded yet.</p> : (
                <ol>{ranking.map((f) => <li key={f.feature}>{f.feature} — <strong>{f.count}</strong></li>)}</ol>
              )}
            </PremiumCard>
            <PremiumCard>
              <h3>Most requested features</h3>
              {requested.length === 0 ? <p className="privacy-note">No feature requests yet.</p> : (
                <ol>{requested.map((f) => <li key={f.feature}>{f.feature} — <strong>{f.count}</strong></li>)}</ol>
              )}
            </PremiumCard>
            <PremiumCard>
              <h3>Feedback overview</h3>
              {!fb ? <p className="privacy-note">No feedback data yet.</p> : (
                <ul>
                  <li>Total: <strong>{fb.total ?? 0}</strong></li>
                  <li>Open: <strong>{fb.open ?? 0}</strong></li>
                  <li>Resolved: <strong>{fb.resolved ?? 0}</strong></li>
                  <li>Average rating: <strong>{fb.averageRating == null ? 'No ratings yet' : String(fb.averageRating)}</strong></li>
                </ul>
              )}
            </PremiumCard>
          </div>
          <button type="button" className="premium-btn premium-btn-secondary" onClick={() => void load()}>Refresh overview</button>
        </>
      )}
    </section>
  );
}

export default AdminControlOverview;

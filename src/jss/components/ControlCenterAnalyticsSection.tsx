// @ts-nocheck
/**
 * Usage Analytics — Control Center (Stream B, UI, 24 Nov 2026).
 *
 * Most/least-used features, DAU/WAU/MAU, usage trends, adoption after
 * releases, average sessions + meaningful interactions, abandonment +
 * error rates, usage by plan / app version, returning vs new users —
 * all from GET /api/v1/admin/analytics/usage via the single adapter,
 * with date filters. When the contract endpoint is not built yet the
 * adapter falls back to the existing GET /admin/analytics (user count,
 * top questions/searches, most active users, service usage) and this
 * section says so; every other figure then shows "not reported yet"
 * instead of a sample number that looks live.
 */
import { useCallback, useEffect, useState } from 'react';
import { createControlCenterApi, type UsageAnalytics } from '../modules/admin/control-center-api';
import { EmptyState, PremiumCard, PrimaryButton, SectionHeader, Skeleton, TextField } from './_shared/premium-ui';
import type { SectionProps } from './_shared/SectionKit';

function Bar({ label, count, max }: { label: string; count: number; max: number }) {
  return (
    <li>
      {label}: <strong>{count}</strong>
      <span className="cc-bar" aria-hidden="true"><span style={{ width: `${max > 0 ? Math.round((count / max) * 100) : 0}%` }} /></span>
    </li>
  );
}

export function ControlCenterAnalyticsSection({ csrfToken, fetchFn, baseUrl, skipInitialLoad = false }: SectionProps) {
  const [data, setData] = useState<UsageAnalytics | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'down' | 'unavailable'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [usedFallback, setUsedFallback] = useState(false);

  const api = () => createControlCenterApi({ baseUrl, csrfToken, fetchFn });

  const load = useCallback(async () => {
    setStatus('loading'); setError(null); setUsedFallback(false);
    const r = await api().getUsageAnalytics({ from: from || undefined, to: to || undefined });
    if (!r.ok) { setStatus(r.unavailable ? 'unavailable' : 'down'); setError(r.error ?? 'Analytics could not be loaded.'); return; }
    // The fallback payload has userCount/totalEvents and no DAU — detect it so the UI can say so.
    setUsedFallback(r.data?.dau == null && r.data?.userCount != null);
    setData(r.data ?? {}); setStatus('ready');
  }, [baseUrl, csrfToken, fetchFn, from, to]);

  useEffect(() => { if (!skipInitialLoad) void load(); }, [load, skipInitialLoad]);
  if (skipInitialLoad) return null;

  const trends = data?.trends ?? [];
  const trendMax = trends.reduce((m, t) => Math.max(m, t.count), 0);
  const most = data?.mostUsed ?? [];
  const least = data?.leastUsed ?? [];

  return (
    <section className="admin-section" id="admin-control-analytics" aria-label="Usage analytics" data-testid="admin-control-analytics">
      <SectionHeader title="Usage Analytics" subtitle="Real event data only — no sample numbers." />
      <div className="premium-form-row">
        <TextField label="From (date)" id="cc-analytics-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <TextField label="To (date)" id="cc-analytics-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <PrimaryButton onClick={() => void load()}>Apply date filter</PrimaryButton>
      </div>
      {usedFallback ? (
        <p className="privacy-note" role="note">Usage endpoint not built yet — showing the existing analytics summary instead. DAU/WAU/MAU and trend figures are not reported yet.</p>
      ) : null}
      {status === 'loading' ? (
        <div role="status" aria-label="Loading analytics"><Skeleton height={20} /><Skeleton height={20} /></div>
      ) : status !== 'ready' ? (
        <EmptyState
          title={status === 'unavailable' ? 'Usage analytics not available yet' : 'Analytics could not be loaded'}
          body={status === 'unavailable' ? 'Neither the usage endpoint nor the existing analytics endpoint answered. No figures are shown rather than invented ones.' : (error ?? 'The chat backend did not answer.')}
          action={<button type="button" className="premium-btn premium-btn-secondary" onClick={() => void load()}>Retry</button>}
        />
      ) : (
        <>
          <div className="premium-stat-grid" role="list">
            <div className="premium-card premium-stat-card"><span className="premium-stat-label">DAU</span><strong className="premium-stat-value">{data?.dau ?? 'Not reported'}</strong></div>
            <div className="premium-card premium-stat-card"><span className="premium-stat-label">WAU</span><strong className="premium-stat-value">{data?.wau ?? 'Not reported'}</strong></div>
            <div className="premium-card premium-stat-card"><span className="premium-stat-label">MAU</span><strong className="premium-stat-value">{data?.mau ?? 'Not reported'}</strong></div>
            <div className="premium-card premium-stat-card"><span className="premium-stat-label">Average sessions</span><strong className="premium-stat-value">{data?.averageSessions ?? 'Not reported'}</strong></div>
            <div className="premium-card premium-stat-card"><span className="premium-stat-label">Meaningful interactions</span><strong className="premium-stat-value">{data?.meaningfulInteractions ?? 'Not reported'}</strong></div>
            <div className="premium-card premium-stat-card"><span className="premium-stat-label">Abandonment rate</span><strong className="premium-stat-value">{data?.abandonmentRate ?? 'Not reported'}</strong></div>
            <div className="premium-card premium-stat-card"><span className="premium-stat-label">Error rate</span><strong className="premium-stat-value">{data?.errorRate ?? 'Not reported'}</strong></div>
            <div className="premium-card premium-stat-card"><span className="premium-stat-label">Returning users</span><strong className="premium-stat-value">{data?.returningUsers ?? 'Not reported'}</strong></div>
            <div className="premium-card premium-stat-card"><span className="premium-stat-label">New users</span><strong className="premium-stat-value">{data?.newUsers ?? 'Not reported'}</strong></div>
          </div>
          <div className="premium-card-row">
            <PremiumCard>
              <h3>Most-used features</h3>
              {most.length === 0 ? <p className="privacy-note">No feature usage recorded in this range.</p> : (
                <ul>{most.map((f) => <Bar key={f.feature} label={f.feature} count={f.count} max={most[0]?.count ?? 1} />)}</ul>
              )}
            </PremiumCard>
            <PremiumCard>
              <h3>Least-used features</h3>
              {least.length === 0 ? <p className="privacy-note">No feature usage recorded in this range.</p> : (
                <ul>{least.map((f) => <li key={f.feature}>{f.feature}: <strong>{f.count}</strong></li>)}</ul>
              )}
            </PremiumCard>
            <PremiumCard>
              <h3>Usage trends</h3>
              {trends.length === 0 ? <p className="privacy-note">No trend data in this range.</p> : (
                <ul>{trends.map((t) => <Bar key={t.date} label={t.date} count={t.count} max={trendMax} />)}</ul>
              )}
            </PremiumCard>
            <PremiumCard>
              <h3>Usage by plan</h3>
              {!data?.byPlan?.length ? <p className="privacy-note">Not reported yet.</p> : (
                <ul>{data.byPlan.map((p) => <li key={p.plan}>{p.plan}: <strong>{p.count}</strong></li>)}</ul>
              )}
              <h3>Usage by app version</h3>
              {!data?.byAppVersion?.length ? <p className="privacy-note">Not reported yet.</p> : (
                <ul>{data.byAppVersion.map((v) => <li key={v.version}>{v.version}: <strong>{v.count}</strong></li>)}</ul>
              )}
            </PremiumCard>
            <PremiumCard>
              <h3>Adoption after releases</h3>
              {!data?.adoptionAfterReleases?.length ? <p className="privacy-note">Not reported yet.</p> : (
                <ul>{data.adoptionAfterReleases.map((a) => <li key={a.release}>{a.release}: <strong>{a.users}</strong> events in the 7 days after release{a.before != null ? ` (vs ${a.before} in the 7 days before)` : ''}</li>)}</ul>
              )}
              {data?.userCount != null ? <p className="privacy-note">Registered users (existing analytics): <strong>{data.userCount}</strong> · Total events: <strong>{data.totalEvents ?? 0}</strong></p> : null}
              {data?.topQuestions?.length ? (<><h3>Top questions</h3><ul>{data.topQuestions.map((t) => <li key={t.text}>{t.text}: <strong>{t.count}</strong></li>)}</ul></>) : null}
              {data?.mostActiveUsers?.length ? (<><h3>Most active users</h3><ul>{data.mostActiveUsers.map((u) => <li key={u.userEmail ?? 'unknown'}>{u.userEmail ?? 'Unknown'}: <strong>{u.count}</strong></li>)}</ul></>) : null}
            </PremiumCard>
          </div>
        </>
      )}
    </section>
  );
}

export default ControlCenterAnalyticsSection;

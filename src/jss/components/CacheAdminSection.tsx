// @ts-nocheck
/**
 * Central-cache admin section (Phase 8, 22 Nov 2026).
 *
 *   GET  /api/v1/admin/cache/status   — per-source status
 *   POST /api/v1/admin/cache/refresh — { source } | { source: 'all' }
 *
 * Shows every cached live-data source (petrol, diesel, dollar, gold,
 * weather, prayer times, news, crypto) with its status (Fresh / Stale /
 * Unavailable), last refresh, TTL, today's cache hits + refreshes +
 * provider calls, and a manual refresh button per source (plus
 * Refresh all). A failed refresh never deletes the last cached value —
 * the row stays and is shown stale with its last-verified date.
 *
 * Admin-only; the server enforces the role check (and CSRF on POST).
 * Only masked provider labels are ever shown — the crypto budget
 * carries masked CoinMarketCap key labels, never key values.
 *
 * MOUNTING NOTE (Phase 8): this component is NOT mounted in
 * AdminPanel.tsx by this phase — another agent owns AdminPanel.tsx
 * in parallel. The coordinator mounts it with one line:
 *   import CacheAdminSection from './CacheAdminSection';
 *   <CacheAdminSection csrfToken={adminCsrfToken} />
 * placed with the other admin sections in AdminPanel.tsx.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface CacheAdminSectionProps extends SectionProps {}

interface CacheSourceUsage {
  hits: number;
  refreshAttempts: number;
  refreshSuccess: number;
  refreshFailures: number;
  providerCalls: number;
  fallbackCalls: number;
  lastRefreshAt: number | null;
  lastError: string | null;
}

interface CmcSlotBudget {
  slotId: string;
  label: string | null;
  masked: string | null;
  enabled: boolean;
  status: string;
  usage: number | null;
  limit: number | null;
  period: string | null;
  nearExhausted: boolean;
}

interface CacheSourceStatus {
  id: string;
  label: string;
  cacheKey: string;
  ttlMs: number;
  refreshIntervalMs: number;
  primaryProvider: string;
  fallbackProvider: string | null;
  sharesRefreshWith: string | null;
  available: boolean;
  stale: boolean;
  provider: string | null;
  effectiveDate: string | null;
  fetchedAt: number | null;
  lastRefreshAt: number | null;
  nextRefreshAt: number | null;
  lastError: string | null;
  usageToday: CacheSourceUsage;
  cmcBudget?: {
    provider: string;
    monthlyLimit: number;
    refreshIntervalMs: number;
    slots: CmcSlotBudget[];
    dailySlotsUsed: { date: string; slots: string[]; emergency: boolean };
    emergencyActivatedToday: boolean;
    tertiaryKeepAliveLastDate: string | null;
  } | null;
}

function formatTtl(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const hours = ms / 3600000;
  if (hours < 1) return `${Math.round(ms / 60000)} min`;
  if (hours < 24) return `${hours} h`;
  return `${hours / 24} d`;
}

function formatTime(ms: number | null): string {
  if (!ms) return 'never';
  try {
    return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  } catch {
    return 'never';
  }
}

export function CacheAdminSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: CacheAdminSectionProps) {
  const [sources, setSources] = useState<CacheSourceStatus[]>([]);
  const [schedulerRunning, setSchedulerRunning] = useState<boolean | null>(null);
  const [schedulerNote, setSchedulerNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState<string | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/cache/status`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? `Cache status load nahi ho saka (server answered ${res.status}).`);
      } else {
        setSources(Array.isArray(body?.sources) ? body.sources : []);
        setSchedulerRunning(typeof body?.schedulerRunning === 'boolean' ? body.schedulerRunning : null);
        setSchedulerNote(typeof body?.schedulerNote === 'string' ? body.schedulerNote : null);
      }
    } catch {
      setError('Cache status load nahi ho saka — backend unavailable lagta hai.');
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  const refresh = useCallback(async (source: string) => {
    const doFetch = fetchFn ?? fetch;
    setRefreshing(source);
    setError(null);
    setNotice(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/cache/refresh`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ source }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? `Refresh nahi ho saka (server answered ${res.status}).`);
      } else {
        const results = Array.isArray(body?.results) ? body.results : [body?.result].filter(Boolean);
        const failed = results.filter((r: any) => r && r.ok !== true);
        if (failed.length > 0) {
          setNotice(`${source === 'all' ? 'Sab sources' : source} refresh hua — ${failed.length} source(s) fail huay, purani values stale ke saath dikh rahi hain.`);
        } else {
          setNotice(source === 'all' ? 'Sab sources refresh ho gaye.' : `${source} refresh ho gaya.`);
        }
        await load();
      }
    } catch {
      setError('Refresh nahi ho saka — backend unavailable lagta hai.');
    } finally {
      setRefreshing(null);
    }
  }, [baseUrl, csrfToken, fetchFn, load]);

  return (
    <section className="admin-section">
      <h3>Central cache — live-data sources (Admin)</h3>
      <p className="privacy-note">
        Server-side cache: petrol, diesel, dollar, gold, weather, prayer times, news aur crypto — clients cache
        se parhte hain, providers se directly nahi. Scheduler host par chalta hai; host down ho to values stale
        dikhti hain, kabhi fake fresh nahi. 24/7 claim nahi — freshness yahan dikh rahi hai.
      </p>
      {schedulerNote ? <p className="privacy-note">{schedulerNote}</p> : null}
      <p className="privacy-note">
        Scheduler: {schedulerRunning === null ? 'unknown' : schedulerRunning ? 'running' : 'NOT running (host par scheduler off hai — refresh sirf manual ya pehli read par hoga)'}.
      </p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p>{notice}</p> : null}
      <button type="button" onClick={() => void load()} disabled={loading}>
        Refresh status
      </button>{' '}
      <button type="button" onClick={() => void refresh('all')} disabled={refreshing !== null}>
        {refreshing === 'all' ? 'Refreshing…' : 'Refresh all'}
      </button>
      <table>
        <thead>
          <tr>
            <th>Source</th>
            <th>Status</th>
            <th>Last refresh (UTC)</th>
            <th>TTL</th>
            <th>Hits today</th>
            <th>Refreshes today</th>
            <th>Provider calls today</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {sources.map((s) => {
            const status = !s.available ? 'Unavailable' : s.stale ? 'Stale' : 'Fresh';
            const usage = s.usageToday ?? { hits: 0, refreshAttempts: 0, refreshSuccess: 0, refreshFailures: 0, providerCalls: 0, fallbackCalls: 0, lastRefreshAt: null, lastError: null };
            return (
              <tr key={s.id}>
                <td>
                  {s.label}
                  <br />
                  <small>
                    {s.primaryProvider}
                    {s.fallbackProvider ? ` → fallback: ${s.fallbackProvider}` : ''}
                    {s.sharesRefreshWith ? ` (shares refresh with ${s.sharesRefreshWith})` : ''}
                    {s.provider && s.provider !== s.primaryProvider ? ` — serving from: ${s.provider}` : ''}
                  </small>
                  {s.lastError ? <><br /><small>Last error: {s.lastError}</small></> : null}
                  {s.id === 'crypto' && s.cmcBudget ? (
                    <>
                      <br />
                      <small>
                        CoinMarketCap budget: {s.cmcBudget.monthlyLimit.toLocaleString()}/month per key; slots:{' '}
                        {s.cmcBudget.slots.map((slot) => `${slot.masked ?? slot.slotId} (${slot.usage ?? '?'}/${slot.limit ?? '?'})`).join(', ') || 'none'}
                        {s.cmcBudget.emergencyActivatedToday ? ' — emergency key active today' : ''}
                      </small>
                    </>
                  ) : null}
                </td>
                <td>{status}</td>
                <td>{formatTime(s.lastRefreshAt ?? s.fetchedAt)}</td>
                <td>{formatTtl(s.ttlMs)}</td>
                <td>{usage.hits}</td>
                <td>{usage.refreshSuccess}/{usage.refreshAttempts} ok{usage.refreshFailures ? ` (${usage.refreshFailures} failed)` : ''}</td>
                <td>{usage.providerCalls}{usage.fallbackCalls ? ` (${usage.fallbackCalls} fallback)` : ''}</td>
                <td>
                  <button type="button" onClick={() => void refresh(s.id)} disabled={refreshing !== null}>
                    {refreshing === s.id ? 'Refreshing…' : 'Refresh'}
                  </button>
                </td>
              </tr>
            );
          })}
          {sources.length === 0 && !loading ? (
            <tr><td colSpan={8}>No cache sources reported.</td></tr>
          ) : null}
        </tbody>
      </table>
    </section>
  );
}

export default CacheAdminSection;

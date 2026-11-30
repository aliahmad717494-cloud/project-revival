// @ts-nocheck
/**
 * Admin Analytics section (MASTER FINAL BUILD, Stream 2, 17 Nov 2026;
 * backlog §F3, §E8).
 *
 * Shows what the admin needs to know about usage — user count, top
 * questions/searches, most active users, most commands, service usage
 * (answers by layer + events by kind) — from
 * GET /api/v1/admin/analytics (Admin-gated + CSRF).
 *
 * Components only: AdminPanel.tsx mounts this section. It fetches its
 * own admin session (GET /api/v1/admin/session) for the CSRF token,
 * like the other admin sections. Locked (no session) shows the
 * sign-in pointer and no numbers; backend down shows the honest
 * unavailable state. No number is ever invented — an empty store
 * honestly shows zeros and empty lists.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';

interface Props {
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

interface TopTextItem {
  text: string;
  count: number;
}

interface TopUserItem {
  userEmail: string | null;
  count: number;
}

interface AnalyticsSummary {
  userCount: number;
  totalEvents: number;
  topQuestions: TopTextItem[];
  topSearches: TopTextItem[];
  mostActiveUsers: TopUserItem[];
  mostCommands: TopUserItem[];
  serviceUsage: {
    byLayer: { layer: string; count: number }[];
    byKind: { kind: string; count: number }[];
  };
}

export default function AdminAnalyticsSection({ fetchFn, baseUrl }: Props) {
  const fetchImpl: typeof fetch = fetchFn ?? fetch;
  const base = (baseUrl ?? getApiBaseUrl()).replace(/\/$/, '');
  const [status, setStatus] = useState<'loading' | 'down' | 'ready'>('loading');
  const [auth, setAuth] = useState<'checking' | 'locked' | 'unlocked'>('checking');
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    setNotice(null);
    try {
      // D4 (26 Nov 2026, 1C F1 client side): GET /admin/analytics
      // demands a CSRF token AND every session read rotates the token,
      // so the token fetched above can already be stale when the
      // analytics call runs. On a 403 `csrf_failed`, fetch a fresh
      // session token once and retry the analytics call once — the
      // same refresh+retry the Control Center adapter already does
      // for mutations. Any other 401/403 still means locked.
      const fetchAnalytics = async (token: string): Promise<Response> =>
        fetchImpl(`${base}/admin/analytics`, {
          credentials: 'include',
          headers: { 'X-CSRF-Token': token },
        });
      const fetchSessionToken = async (): Promise<string | null> => {
        const sessionRes = await fetchImpl(`${base}/admin/session`, { credentials: 'include' });
        if (!sessionRes.ok) return null;
        const session = (await sessionRes.json()) as { csrfToken?: string };
        return session.csrfToken ?? null;
      };
      const csrfToken = await fetchSessionToken();
      if (csrfToken === null) {
        setAuth('locked');
        setStatus('ready');
        setSummary(null);
        return;
      }
      let res = await fetchAnalytics(csrfToken);
      if (res.status === 403) {
        let code: string | undefined;
        try {
          const body = (await res.clone().json()) as { error?: { code?: string } };
          code = body?.error?.code;
        } catch {
          code = undefined;
        }
        if (code === 'csrf_failed') {
          const fresh = await fetchSessionToken();
          if (fresh && fresh !== csrfToken) res = await fetchAnalytics(fresh);
        }
      }
      if (res.status === 401 || res.status === 403) {
        setAuth('locked');
        setSummary(null);
        setStatus('ready');
        return;
      }
      if (!res.ok) throw new Error(`Analytics answered ${res.status}`);
      const data = (await res.json()) as AnalyticsSummary;
      setAuth('unlocked');
      setSummary(data);
      setStatus('ready');
    } catch {
      setStatus('down');
      setNotice('Chat backend unavailable — the backend could not be reached. Please try again later.');
    } finally {
      setRefreshing(false);
    }
  }, [base, fetchImpl]);

  useEffect(() => {
    void load();
  }, [load]);

  if (status === 'down') {
    return (
      <section className="admin-section" aria-label="Admin analytics">
        <h2>Usage Analytics</h2>
        <p role="alert">{notice}</p>
        <button type="button" onClick={() => void load()}>Retry</button>
      </section>
    );
  }

  if (status === 'loading' || auth === 'checking') {
    return (
      <section className="admin-section" aria-label="Admin analytics">
        <h2>Usage Analytics</h2>
        <p>Loading analytics…</p>
      </section>
    );
  }

  if (auth === 'locked') {
    return (
      <section className="admin-section" aria-label="Admin analytics">
        <h2>Usage Analytics</h2>
        <p>Sign in with the admin account on the sign-in page to see usage analytics.</p>
      </section>
    );
  }

  return (
    <section className="admin-section" aria-label="Admin analytics">
      <h2>Usage Analytics</h2>
      <button type="button" onClick={() => void load()} disabled={refreshing}>
        {refreshing ? 'Refreshing…' : 'Refresh'}
      </button>
      {summary && (
        <>
          <p>Total users: {summary.userCount}</p>
          <p>Total recorded events: {summary.totalEvents}</p>

          <h3>Top questions (asked by voice)</h3>
          {summary.topQuestions.length === 0 ? (
            <p>No questions recorded yet.</p>
          ) : (
            <ol>
              {summary.topQuestions.map((q) => (
                <li key={q.text}>{q.text} — {q.count}</li>
              ))}
            </ol>
          )}

          <h3>Top searches</h3>
          {summary.topSearches.length === 0 ? (
            <p>No searches recorded yet.</p>
          ) : (
            <ol>
              {summary.topSearches.map((s) => (
                <li key={s.text}>{s.text} — {s.count}</li>
              ))}
            </ol>
          )}

          <h3>Most active users (use the panel most)</h3>
          {summary.mostActiveUsers.length === 0 ? (
            <p>No user activity recorded yet.</p>
          ) : (
            <ol>
              {summary.mostActiveUsers.map((u) => (
                <li key={u.userEmail ?? 'anonymous'}>{u.userEmail ?? 'anonymous'} — {u.count} events</li>
              ))}
            </ol>
          )}

          <h3>Most commands (give the most commands)</h3>
          {summary.mostCommands.length === 0 ? (
            <p>No commands recorded yet.</p>
          ) : (
            <ol>
              {summary.mostCommands.map((u) => (
                <li key={u.userEmail ?? 'anonymous'}>{u.userEmail ?? 'anonymous'} — {u.count} commands</li>
              ))}
            </ol>
          )}

          <h3>Service usage</h3>
          <h4>Answers by layer</h4>
          {summary.serviceUsage.byLayer.length === 0 ? (
            <p>No answers recorded yet.</p>
          ) : (
            <ul>
              {summary.serviceUsage.byLayer.map((l) => (
                <li key={l.layer}>{l.layer} — {l.count}</li>
              ))}
            </ul>
          )}
          <h4>Events by kind</h4>
          {summary.serviceUsage.byKind.length === 0 ? (
            <p>No events recorded yet.</p>
          ) : (
            <ul>
              {summary.serviceUsage.byKind.map((k) => (
                <li key={k.kind}>{k.kind} — {k.count}</li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

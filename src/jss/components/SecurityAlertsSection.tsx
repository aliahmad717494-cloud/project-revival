// @ts-nocheck
/**
 * Security alerts + live sessions admin section (Phase 4, 22 Nov 2026).
 *
 *   GET    /api/v1/admin/security-alerts   intrusion audit events +
 *          tamper events + currently-locked accounts (admin only)
 *   GET    /api/v1/admin/sessions         live sessions, both kinds
 *   DELETE /api/v1/admin/sessions/:id     revoke one session (audited
 *          server-side as admin.session_revoke)
 *
 * Read-only except revoke. No token material is ever shown — sessions
 * carry only ids, emails and timestamps. A revoke is two-step (click
 * Revoke, then Confirm) so a stray click cannot sign someone out.
 * The section never shows a fake "all clear": with no events it says
 * plainly that nothing has been recorded yet.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';
import type { ActiveSession, LockedAccount, SecurityAlert } from '../modules/ai/admin-api';

export interface SecurityAlertsSectionProps extends SectionProps {}

function formatTime(ms: number): string {
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return String(ms);
  }
}

function formatMinutes(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function SecurityAlertsSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: SecurityAlertsSectionProps) {
  const [alerts, setAlerts] = useState<SecurityAlert[]>([]);
  const [locked, setLocked] = useState<LockedAccount[]>([]);
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const [alertsRes, sessionsRes] = await Promise.all([
        doFetch(`${baseUrl}/admin/security-alerts?limit=100`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/admin/sessions`, { headers: authHeaders(csrfToken, 'GET') }),
      ]);
      const alertsBody = await readBody(alertsRes);
      const sessionsBody = await readBody(sessionsRes);
      if (!alertsRes.ok) {
        setError(alertsBody?.error?.message ?? `Security alerts load nahi ho sakay (server answered ${alertsRes.status}).`);
      } else if (!sessionsRes.ok) {
        setError(sessionsBody?.error?.message ?? `Sessions load nahi ho sakay (server answered ${sessionsRes.status}).`);
      } else {
        setAlerts(Array.isArray(alertsBody?.alerts) ? alertsBody.alerts : []);
        setLocked(Array.isArray(alertsBody?.lockedAccounts) ? alertsBody.lockedAccounts : []);
        setSessions(Array.isArray(sessionsBody?.sessions) ? sessionsBody.sessions : []);
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  const revoke = async (session: ActiveSession) => {
    if (confirmRevokeId !== session.id) {
      setConfirmRevokeId(session.id);
      return;
    }
    setConfirmRevokeId(null);
    setRevoking(true);
    setNotice(null);
    setError(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/admin/sessions/${encodeURIComponent(session.id)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? `Session revoke nahi ho saka (server answered ${res.status}).`);
      } else {
        setNotice(`Session revoked: ${session.email} (${session.kind}).`);
        await load();
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setRevoking(false);
    }
  };

  return (
    <section className="admin-section" aria-label="Security alerts and sessions" data-testid="security-alerts-admin-section">
      <h3>Security alerts &amp; live sessions</h3>
      <p className="privacy-note">
        Failed logins, lockouts and tamper events from the audit log — plus every live session.
        Revoking a session signs that device out immediately.
      </p>
      {loading && <p className="privacy-note">Loading…</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
      {notice && <p className="privacy-note" role="status">{notice}</p>}
      {!loading && !error && (
        <>
          {locked.length > 0 && (
            <div className="privacy-note" role="alert">
              <strong>Locked out right now:</strong>
              <ul>
                {locked.map((row) => (
                  <li key={row.email}>
                    {row.email} — {row.failures} failed attempts, unlocked in {formatMinutes(row.retryAfterMs)}.
                  </li>
                ))}
              </ul>
            </div>
          )}
          <h4>Recent intrusion events ({alerts.length})</h4>
          {alerts.length === 0 ? (
            <p className="privacy-note">Nothing recorded yet — no failed-login, lockout or tamper event in the audit log.</p>
          ) : (
            <ul>
              {alerts.map((alert) => (
                <li key={alert.id}>
                  <strong>{alert.action}</strong> — {formatTime(alert.at)}
                  {alert.actor ? ` — ${alert.actor}` : ''}
                  {alert.target ? ` (${alert.target})` : ''} — {alert.result}
                </li>
              ))}
            </ul>
          )}
          <h4>Live sessions ({sessions.length})</h4>
          {sessions.length === 0 ? (
            <p className="privacy-note">No live sessions.</p>
          ) : (
            <ul>
              {sessions.map((session) => (
                <li key={session.id}>
                  <strong>{session.email}</strong> ({session.kind}, {session.role}) — last seen {formatTime(session.lastSeenAt)}, expires {formatTime(session.expiresAt)}{' '}
                  <button type="button" disabled={revoking} onClick={() => void revoke(session)}>
                    {confirmRevokeId === session.id ? 'Confirm revoke' : 'Revoke'}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" disabled={loading} onClick={() => void load()}>Refresh</button>
        </>
      )}
    </section>
  );
}

export default SecurityAlertsSection;

// @ts-nocheck
/**
 * Audit Log — Control Center (Stream B, UI, 24 Nov 2026; Stage C1:
 * before/after JSON per entry, 25 Nov 2026).
 *
 * Read-only view of GET /api/v1/admin/audit-log via the single
 * adapter. Shows who did what and when, with the before → after
 * state for each change (Stage C1 writes both sides for every
 * feature/config/visibility change); never shows passwords,
 * tokens or secrets (the server never returns them).
 */
import { useCallback, useEffect, useState } from 'react';
import { createControlCenterApi, type AuditLogEntry } from '../modules/admin/control-center-api';
import { EmptyState, SectionHeader, Skeleton } from './_shared/premium-ui';
import type { SectionProps } from './_shared/SectionKit';

export function AdminAuditLogSection({ csrfToken, fetchFn, baseUrl, skipInitialLoad = false }: SectionProps) {
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'down' | 'unavailable'>('loading');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setStatus('loading'); setError(null);
    const r = await createControlCenterApi({ baseUrl, csrfToken, fetchFn }).getAuditLog();
    if (!r.ok) { setStatus(r.unavailable ? 'unavailable' : 'down'); setError(r.error ?? 'Audit log could not be loaded.'); return; }
    setEntries(r.data ?? []); setStatus('ready');
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => { if (!skipInitialLoad) void load(); }, [load, skipInitialLoad]);
  if (skipInitialLoad) return null;

  return (
    <section className="admin-section" id="admin-control-audit" aria-label="Audit log" data-testid="admin-control-audit">
      <SectionHeader title="Audit Log" subtitle="Admin actions, newest first — read-only." />
      {/* Stage C4 (§6): entries written after this panel opened did
          not appear until the panel was revisited. Refresh reloads
          the log on demand. */}
      <div className="cc-actions">
        <button type="button" className="premium-btn premium-btn-secondary" onClick={() => void load()}>Refresh</button>
        <span className="privacy-note">Entries written after this panel opened appear after Refresh.</span>
      </div>
      {status === 'loading' ? (
        <div role="status" aria-label="Loading audit log"><Skeleton height={20} /><Skeleton height={20} /></div>
      ) : status !== 'ready' ? (
        <EmptyState
          title={status === 'unavailable' ? 'Audit log not available yet' : 'Audit log could not be loaded'}
          body={status === 'unavailable' ? 'The audit-log endpoint (GET /api/v1/admin/audit-log) is not built on the server yet.' : (error ?? 'The chat backend did not answer.')}
          action={<button type="button" className="premium-btn premium-btn-secondary" onClick={() => void load()}>Retry</button>}
        />
      ) : entries.length === 0 ? (
        <EmptyState title="No audit entries yet" body="Admin actions will appear here once they are recorded." />
      ) : (
        <ul className="log-list">
          {entries.map((e, i) => (
            <li key={String(e.id ?? i)}>
              <time>{e.at ? (typeof e.at === 'number' ? new Date(e.at).toLocaleString() : e.at) : '—'}</time>{' '}
              <strong>{e.actor ?? 'admin'}</strong> {e.action}{e.detail ? ` — ${e.detail}` : ''}
              {e.target ? ` (${e.target})` : ''}
              {(e.before ?? null) !== null || (e.after ?? null) !== null ? (
                <details>
                  <summary>before → after</summary>
                  <pre>{JSON.stringify({ before: e.before ?? null, after: e.after ?? null }, null, 2)}</pre>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default AdminAuditLogSection;

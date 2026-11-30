// @ts-nocheck
/**
 * Admin Off-Screen Wake Allowlist section (§AH Stream 9, 20 Nov 2026;
 * Ali's binding rule, ~16:35 PKT).
 *
 *   GET /api/v1/admin/offscreen-allowlist
 *   PUT /api/v1/admin/offscreen-allowlist { allowlist: [...] }
 *
 * A turn that originates from a background / lock-screen wake may
 * execute ONLY the commands ticked here. Default (exactly what Ali
 * named): answer a call, dial a dictated number (read-back + yes
 * first), flashlight on/off. Everything else is refused politely with
 * no side effect until the admin adds it here.
 *
 * The list is NEVER silently expanded: a change only happens through
 * this PUT, and the server records every change in audit_log
 * (before/after). An unknown command is rejected by the server with
 * 400 — this section shows the server message as-is and never
 * clamps. Saving an empty list is a valid explicit choice ("nothing
 * works off-screen") and is labelled as such.
 *
 * Storage: the existing `app_settings` table (key
 * `offscreen_allowlist`). No new migration.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface OffscreenAllowlistAdminSectionProps extends SectionProps {}

interface AllowableCommand {
  kind: string;
  label: string;
  dials: boolean;
}

interface AllowlistBody {
  allowlist?: string[];
  defaultAllowlist?: string[];
  availableCommands?: AllowableCommand[];
  stored?: boolean;
  updatedBy?: string | null;
  updatedAt?: number | null;
}

export function OffscreenAllowlistAdminSection({
  baseUrl = getApiBaseUrl(),
  csrfToken,
  fetchFn,
  skipInitialLoad = false,
}: OffscreenAllowlistAdminSectionProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [defaultList, setDefaultList] = useState<string[]>(['answer_call', 'dial_number', 'tool_flashlight']);
  const [commands, setCommands] = useState<AllowableCommand[]>([]);
  const [stored, setStored] = useState(false);
  const [updatedBy, setUpdatedBy] = useState<string | null>(null);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/offscreen-allowlist`, { headers: authHeaders(csrfToken, 'GET') });
      const body = (await readBody(res)) as AllowlistBody | null;
      if (!res.ok) {
        setError(body && typeof body === 'object' && (body as { error?: { message?: string } }).error?.message
          ? (body as { error: { message: string } }).error.message
          : `Off-screen allowlist load nahi ho saki (server answered ${res.status}).`);
      } else if (body) {
        if (Array.isArray(body.allowlist)) setSelected(body.allowlist);
        if (Array.isArray(body.defaultAllowlist)) setDefaultList(body.defaultAllowlist);
        if (Array.isArray(body.availableCommands)) setCommands(body.availableCommands);
        setStored(body.stored === true);
        setUpdatedBy(body.updatedBy ?? null);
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

  function toggle(kind: string) {
    setSelected((prev) => (prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind]));
  }

  async function save(next: string[]) {
    const doFetch = fetchFn ?? fetch;
    setNotice(null);
    setError(null);
    setSaving(true);
    try {
      const res = await doFetch(`${baseUrl}/admin/offscreen-allowlist`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ allowlist: next }),
      });
      const body = (await readBody(res)) as AllowlistBody | { error?: { message?: string } } | null;
      if (!res.ok) {
        setError(body && typeof body === 'object' && (body as { error?: { message?: string } }).error?.message
          ? (body as { error: { message: string } }).error.message
          : `Save nahi ho saka (server answered ${res.status}).`);
      } else {
        const saved = body as AllowlistBody;
        if (Array.isArray(saved.allowlist)) setSelected(saved.allowlist);
        if (Array.isArray(saved.defaultAllowlist)) setDefaultList(saved.defaultAllowlist);
        if (Array.isArray(saved.availableCommands)) setCommands(saved.availableCommands);
        setStored(saved.stored === true);
        setUpdatedBy(saved.updatedBy ?? null);
        setNotice(
          saved.allowlist && saved.allowlist.length === 0
            ? 'Saved — the allowlist is now empty, so nothing works off-screen until you tick a command.'
            : 'Saved — off-screen wake now allows only the ticked commands. The change is recorded in the audit log.',
        );
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="admin-section" aria-label="Off-screen wake allowlist" data-testid="offscreen-allowlist-admin">
      <h2>Off-Screen Wake — Allowed Commands</h2>
      <p>
        When the agent wakes with the screen off, it may run ONLY the ticked commands.
      </p>
      <p>
        Default: answer a call, dial a dictated number (read-back + yes first), flashlight on/off.
      </p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {!loading && !error ? (
        <>
          <p>
            {stored
              ? 'Saved list (set by an admin).'
              : 'No saved list yet — showing the default.'}
            {updatedBy ? ` Last changed by ${updatedBy}.` : ''}
          </p>
          {selected.length === 0 ? (
            <p role="status">Nothing is allowed off-screen right now — every off-screen command is refused.</p>
          ) : null}
          <ul>
            {commands.map((cmd) => {
              const isDefault = defaultList.includes(cmd.kind);
              return (
                <li key={cmd.kind}>
                  <label>
                    <input
                      type="checkbox"
                      checked={selected.includes(cmd.kind)}
                      onChange={() => toggle(cmd.kind)}
                      disabled={saving}
                    />
                    {' '}{cmd.label}
                    {cmd.dials ? ' (can place / answer a call — only after confirmation)' : ''}
                    {isDefault ? ' — default' : ''}
                  </label>
                </li>
              );
            })}
          </ul>
          <button type="button" onClick={() => void save(selected)} disabled={saving}>
            {saving ? 'Saving…' : 'Save allowlist'}
          </button>{' '}
          <button type="button" onClick={() => void save(defaultList)} disabled={saving}>
            Reset to default
          </button>
        </>
      ) : null}
    </section>
  );
}

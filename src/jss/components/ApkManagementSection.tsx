// @ts-nocheck
/**
 * APK management — Admin Panel section (21 Nov 2026).
 *
 * Ali manages the Android APK himself from here: upload a new version,
 * delete the old one — no new ZIP per APK change. The website serves
 * the new APK immediately after publishing.
 *
 * Security: this section is visible/usable ONLY when the signed-in
 * Supabase user is the admin (494motors@gmail.com). That email check
 * gates ONLY the UI — the real enforcement is RLS in Postgres/Storage
 * (migration 0008: public read, admin-only writes via is_admin()), so
 * a non-admin who reached this UI still gets a 403 from the server.
 * No service-role key (or any credential) is used here: the upload
 * goes directly from the browser to Supabase Storage with the
 * admin's own Supabase Auth session.
 *
 * States (all honest, never fake):
 *   - Supabase not connected → "connect Supabase in Lovable first".
 *   - Not signed in as the admin → locked, with the signed-in email
 *     shown when there is one.
 *   - Admin → current APK (version, size, SHA-256, publish date,
 *     download URL, source) + publish + delete controls.
 *   - No APK published → the download section shows "coming soon".
 */

import { useEffect, useRef, useState } from 'react';
import { getSupabaseClient, getSupabaseSessionUser } from '../modules/auth/supabase-auth';
import {
  ADMIN_EMAIL,
  MAX_APK_SIZE_BYTES,
  apkUrlSource,
  deleteApk,
  fetchApkSettings,
  formatApkSize,
  isAdminEmail,
  publishApk,
  validateApkFile,
  type ApkSettings,
  type ApkSupabaseClient,
} from '../modules/apk';

export type ApkManagementSectionProps = {
  /** Test seam: signed-in Supabase user email. Undefined = load it from the session. */
  sessionUserEmail?: string | null;
  /** Test seam: Supabase client. Undefined = the real client (null when Supabase is not configured). */
  client?: ApkSupabaseClient | null;
};

type Phase = 'loading' | 'not-configured' | 'locked' | 'ready';

function sourceLabel(url: string | null): string {
  const source = apkUrlSource(url);
  if (source === 'drive') return 'Google Drive';
  if (source === 'supabase-storage') return 'Supabase Storage';
  if (source === 'other') return 'Other URL';
  return '—';
}

export default function ApkManagementSection({ sessionUserEmail, client }: ApkManagementSectionProps) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [email, setEmail] = useState<string | null>(null);
  const [settings, setSettings] = useState<ApkSettings | null>(null);
  const [activeClient, setActiveClient] = useState<ApkSupabaseClient | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [versionDraft, setVersionDraft] = useState('1.0');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const realClient: ApkSupabaseClient | null =
        client === undefined ? (getSupabaseClient() as ApkSupabaseClient | null) : client;
      if (realClient === null) {
        if (!cancelled) setPhase('not-configured');
        return;
      }
      const signedInEmail =
        sessionUserEmail === undefined
          ? (await getSupabaseSessionUser())?.email ?? null
          : sessionUserEmail;
      if (cancelled) return;
      setEmail(signedInEmail);
      setActiveClient(realClient);
      if (!isAdminEmail(signedInEmail)) {
        setPhase('locked');
        return;
      }
      const loaded = await fetchApkSettings(realClient);
      if (cancelled) return;
      setSettings(loaded);
      setVersionDraft(loaded.version ?? '1.0');
      setPhase('ready');
    })();
    return () => {
      cancelled = true;
    };
  }, [client, sessionUserEmail]);

  const handlePublish = async () => {
    if (!activeClient || !file) return;
    const check = validateApkFile(file);
    if (!check.ok) {
      setNotice({ kind: 'error', text: check.error });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const result = await publishApk(activeClient, file, versionDraft);
      const refreshed = await fetchApkSettings(activeClient);
      setSettings(refreshed);
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setNotice({
        kind: 'ok',
        text: `APK published — version ${result.version}, ${formatApkSize(result.sizeBytes)}, SHA-256 ${result.sha256.slice(0, 16)}…. The website now serves this APK.`,
      });
    } catch {
      setNotice({ kind: 'error', text: 'APK publish failed. Check the server log for details.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!activeClient) return;
    setBusy(true);
    setNotice(null);
    try {
      await deleteApk(activeClient);
      const refreshed = await fetchApkSettings(activeClient);
      setSettings(refreshed);
      setConfirmDelete(false);
      setNotice({
        kind: 'ok',
        text: 'APK deleted. The website download section now shows “coming soon” until you publish a new APK. The Drive fallback is not used any more.',
      });
    } catch {
      setNotice({ kind: 'error', text: 'APK delete failed. Check the server log for details.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="admin-section" aria-label="APK management">
      <h3>Android app (APK) — manage the download</h3>
      <p className="privacy-note">
        The APK the website offers for download. Publish a new build here and the website serves it
        immediately — no new ZIP, no rebuild. Only the admin ({ADMIN_EMAIL}) can use this section;
        the server enforces it too (a non-admin upload is refused even if this UI were reached).
      </p>

      {phase === 'loading' && <p className="privacy-note">Loading APK details…</p>}

      {phase === 'not-configured' && (
        <p className="privacy-note">
          APK management needs you to connect Supabase in Lovable (Integrations → Supabase) — the APK is
          stored in Supabase Storage and its details in the Supabase database. Until then the website
          keeps serving the Drive link.
        </p>
      )}

      {phase === 'locked' && (
        <p className="privacy-note">
          APK management is available only to the admin ({ADMIN_EMAIL}).{' '}
          {email
            ? `You are signed in as ${email} — that account cannot manage the APK. Sign in with the admin account to use this section.`
            : 'Nobody is signed in via Supabase. Sign in with the admin account to use this section.'}
        </p>
      )}

      {phase === 'ready' && settings && (
        <>
          {settings.url ? (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Current APK</th>
                  <th>Value</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <strong>Download URL</strong>
                  </td>
                  <td>
                    <a href={settings.url}>Download the current APK</a>
                    <br />
                    <small>Source: {sourceLabel(settings.url)}</small>
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>Version</strong>
                  </td>
                  <td>{settings.version ?? '—'}</td>
                </tr>
                <tr>
                  <td>
                    <strong>Size</strong>
                  </td>
                  <td>
                    {formatApkSize(settings.sizeBytes)}
                    {settings.sizeBytes !== null ? ` (${settings.sizeBytes.toLocaleString()} bytes)` : ''}
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>SHA-256</strong>
                  </td>
                  <td>
                    <code style={{ wordBreak: 'break-all' }}>{settings.sha256 ?? '—'}</code>
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>Published</strong>
                  </td>
                  <td>{settings.uploadedAt ? new Date(settings.uploadedAt).toLocaleString() : '—'}</td>
                </tr>
              </tbody>
            </table>
          ) : (
            <p className="privacy-note">
              <strong>No APK is published right now.</strong> The website&apos;s download section shows
              “coming soon” until you publish one below.
            </p>
          )}

          {!settings.managed && settings.url && (
            <p className="privacy-note">
              Currently serving the Drive-hosted APK (uploaded outside this panel). Publish here once
              to take over — after that, this panel is the only source and the Drive link is no longer used.
            </p>
          )}

          <label className="field">
            <span>New APK file</span>
            <input
              type="file"
              accept=".apk,application/vnd.android.package-archive"
              ref={fileInputRef}
              disabled={busy}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              aria-label="New APK file"
            />
            <small>
              Max {formatApkSize(MAX_APK_SIZE_BYTES)}. The file uploads directly to Supabase Storage —
              it never passes through the website server. The old APK is replaced, so only the new
              version is served.
            </small>
          </label>

          <label className="field">
            <span>Version label</span>
            <input
              type="text"
              value={versionDraft}
              disabled={busy}
              onChange={(e) => setVersionDraft(e.target.value)}
              placeholder="1.0"
              aria-label="APK version label"
            />
            <small>
              Shown next to the download. The APK&apos;s own version number cannot be read in the
              browser — enter the label yourself.
            </small>
          </label>

          <div className="admin-actions">
            <button className="btn primary" onClick={() => void handlePublish()} disabled={busy || !file}>
              {busy ? 'Publishing…' : 'Publish this APK'}
            </button>
            {file && <small>Selected: {file.name} ({formatApkSize(file.size)})</small>}
          </div>

          {settings.url && (
            <div className="admin-actions">
              {confirmDelete ? (
                <>
                  <span>
                    Delete the current APK? The download section will show “coming soon” until you
                    publish a new one.
                  </span>
                  <button className="btn danger" onClick={() => void handleDelete()} disabled={busy}>
                    Yes, delete the APK
                  </button>
                  <button className="btn" onClick={() => setConfirmDelete(false)} disabled={busy}>
                    Cancel
                  </button>
                </>
              ) : (
                <button className="btn danger" onClick={() => setConfirmDelete(true)} disabled={busy}>
                  Delete current APK
                </button>
              )}
            </div>
          )}

          {notice && (
            <p className={`notice notice-${notice.kind}`} role="status">
              {notice.text}
            </p>
          )}
        </>
      )}
    </section>
  );
}

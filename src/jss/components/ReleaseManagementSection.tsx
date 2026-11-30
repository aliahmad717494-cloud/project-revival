// @ts-nocheck
/**
 * Release Management — Control Center (Stream B, UI, 24 Nov 2026).
 *
 * One Publish Update workflow for website releases and Android APK
 * releases, each with its own process. Before a website publish the
 * UI shows the release version + change summary, the server gate
 * checks (build, deployment target, tests — from the release's
 * stored gate, recorded on the last publish attempt), and REQUIRES
 * admin confirmation plus a test-run attestation.
 *
 * HONESTY: no live deployment target is configured yet (the server
 * gate checks ALI_DEPLOY_TARGET + credentials; today it fails).
 * When the stored gate reports the deployment target as not
 * configured, publish stays disabled with
 * "Deployment target not configured — publish blocked". A failed or
 * blocked deployment is never shown as published — the publish call
 * returns the gate result and the UI shows it. Android publish is
 * refused by the server without a stored signed artifact, and no
 * final APK is built in this phase. Installed Android version +
 * signing-certificate match come from GET /admin/overview.
 * Client updates are user-confirmed only.
 */
import { useCallback, useEffect, useState } from 'react';
import { createControlCenterApi, FEATURE_CHANGE_CLASSES, type OverviewData, type ReleaseGateCheck, type ReleaseItem } from '../modules/admin/control-center-api';
import { EmptyState, Modal, PrimaryButton, SecondaryButton, SectionHeader, Skeleton, StatusPill } from './_shared/premium-ui';
import type { SectionProps } from './_shared/SectionKit';

function releaseTone(status: string): 'success' | 'warning' | 'error' | 'idle' {
  const s = status.toLowerCase();
  if (s === 'published' || s.includes('available')) return 'success';
  if (s.includes('fail') || s === 'blocked') return 'error';
  if (s === 'draft' || s.includes('building') || s.includes('testing')) return 'warning';
  return 'idle';
}

function gateCheck(r: ReleaseItem, name: string): ReleaseGateCheck | undefined {
  return r.gate?.checks?.find((c) => c.name === name);
}

export function ReleaseManagementSection({ csrfToken, fetchFn, baseUrl, skipInitialLoad = false }: SectionProps) {
  const [releases, setReleases] = useState<ReleaseItem[]>([]);
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'down' | 'unavailable'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<ReleaseItem | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [attested, setAttested] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [version, setVersion] = useState('');
  const [versionCode, setVersionCode] = useState('');
  const [notes, setNotes] = useState('');
  const [target, setTarget] = useState<'website' | 'android'>('website');
  const [artifactsFor, setArtifactsFor] = useState<string | null>(null);
  const [artifacts, setArtifacts] = useState<ReleaseItem[]>([]);
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  const api = () => createControlCenterApi({ baseUrl, csrfToken, fetchFn });

  const load = useCallback(async () => {
    setStatus('loading'); setError(null);
    const r = await api().listReleases();
    if (!r.ok) { setStatus(r.unavailable ? 'unavailable' : 'down'); setError(r.error ?? 'Releases could not be loaded.'); return; }
    setReleases(r.data ?? []); setStatus('ready');
    const ov = await api().getOverview();
    if (ov.ok) setOverview(ov.data ?? null);
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => { if (!skipInitialLoad) void load(); }, [load, skipInitialLoad]);
  if (skipInitialLoad) return null;

  const website = releases.filter((r) => r.target === 'website');
  const android = releases.filter((r) => r.target === 'android');

  /**
   * Pre-publish block, from the release's stored server gate (when
   * one exists) or the flat fields (test shape). When nothing is
   * reported yet the button stays enabled — the server gate is the
   * authority at publish time and refuses honestly if a check fails.
   */
  function publishBlocked(r: ReleaseItem): string | null {
    if (r.target === 'android') {
      const signed = gateCheck(r, 'signedArtifact');
      if (signed && !signed.ok) return `No signed Android artifact is stored for this release — publish blocked. ${signed.detail ?? ''}`.trim();
      if (r.signingStatus && !/signed/i.test(r.signingStatus)) return `Signing status is “${r.signingStatus}” — publish blocked until the APK is signed.`;
      return null;
    }
    const deployTarget = gateCheck(r, 'deploymentTarget');
    if (deployTarget && !deployTarget.ok) return `Deployment target not configured — publish blocked. ${deployTarget.detail ?? ''}`.trim();
    if (r.deploymentTargetConfigured === false) return 'Deployment target not configured — publish blocked';
    const tests = gateCheck(r, 'tests');
    if (tests && !tests.ok) return 'Tests have not been attested as passed — publish blocked until the full test suite is run and attested.';
    if (r.testsPassed === false) return 'Tests have not been reported as passed — publish blocked';
    const build = gateCheck(r, 'build');
    if (build && !build.ok) return `Build check failed — publish blocked. ${build.detail ?? ''}`.trim();
    if (r.buildVerified === false) return 'Build has not been reported as verified — publish blocked';
    return null;
  }

  async function publish(r: ReleaseItem) {
    setBusyId(r.id); setNotice(null);
    const res = await api().publishRelease(r.id, {
      confirm: true,
      testsAttestation: r.target === 'website' && attested ? { passed: true, runAt: Date.now() } : null,
    });
    setBusyId(null); setConfirming(null); setConfirmed(false); setAttested(false);
    if (!res.ok) {
      setNotice(res.unavailable ? 'Publish is not available yet on the server.' : `Publish failed: ${res.error ?? 'server error'}. Nothing was marked as published.`);
      return;
    }
    const gate = (res.data as { gate?: { passed?: boolean } } | null)?.gate;
    if (gate && gate.passed === false) {
      setNotice(`Publish refused by the server gate for ${r.version} — the release is marked blocked, not published. Check the gate details below.`);
    } else {
      setNotice(`Release ${r.version} publish requested — check the release status; a failed deployment is never shown as published.`);
    }
    void load();
  }

  async function rollback(r: ReleaseItem) {
    setBusyId(r.id);
    const res = await api().rollbackRelease(r.id);
    setBusyId(null);
    if (!res.ok) { setNotice(res.unavailable ? 'Rollback is not available yet on the server.' : `Rollback failed: ${res.error ?? 'server error'}.`); return; }
    setNotice(`Rolled back to the previous stable release (from ${r.version}).`); void load();
  }

  async function create() {
    if (!version.trim()) { setNotice('A version number is required.'); return; }
    const code = versionCode.trim() ? Number(versionCode.trim()) : null;
    if (versionCode.trim() && (!Number.isInteger(code) || (code as number) < 1)) { setNotice('versionCode must be a positive integer.'); return; }
    const r = await api().createRelease({ target, version: version.trim(), versionCode: code, releaseNotes: notes.trim() || undefined, changeSummary: notes.trim() || undefined });
    if (!r.ok) { setNotice(r.unavailable ? 'Creating releases is not available yet on the server.' : (r.error ?? 'Create failed.')); return; }
    setVersion(''); setVersionCode(''); setNotes(''); setNotice(`Release ${version.trim()} created as a draft — publish it from the list below after the checks pass.`);
    void load();
  }

  async function loadArtifacts(r: ReleaseItem) {
    setArtifactsFor(r.id);
    const res = await api().getReleaseArtifacts(r.id);
    setArtifacts(res.ok ? (res.data ?? []) : []);
    if (!res.ok) setNotice(res.unavailable ? 'Artifacts are not available yet on the server.' : (res.error ?? 'Artifacts failed.'));
  }

  async function uploadArtifact(r: ReleaseItem, file: File) {
    setUploadingId(r.id); setNotice(null);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const hash = await crypto.subtle.digest('SHA-256', buf as BufferSource);
      const sha256 = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
      let binary = '';
      buf.forEach((b) => { binary += String.fromCharCode(b); });
      const contentBase64 = btoa(binary);
      const res = await api().uploadArtifact(r.id, { filename: file.name, contentBase64, sha256 });
      if (!res.ok) { setNotice(res.unavailable ? 'Artifact upload is not available yet on the server.' : `Artifact upload failed: ${res.error ?? 'server error'}.`); return; }
      setNotice(`Artifact ${file.name} uploaded for release ${r.version} (SHA-256 verified by the server).`);
      void loadArtifacts(r);
    } catch {
      setNotice('Artifact upload failed — the file could not be read.');
    } finally {
      setUploadingId(null);
    }
  }

  function renderGateChecks(r: ReleaseItem) {
    const checks = r.gate?.checks ?? [];
    if (checks.length === 0) {
      return (
        <ul>
          <li>Build: checked by the server gate at publish time (dist/index.html must exist).</li>
          <li>Deployment target: checked by the server gate at publish time — today no target is configured, so the gate refuses.</li>
          <li>Tests: attested by the admin below — the gate never assumes the suite is green.</li>
          <li>Env config: not part of the server gate — no env validation is claimed.</li>
        </ul>
      );
    }
    return (
      <ul>
        {checks.map((c) => <li key={c.name}>{c.name}: {c.ok ? 'passed' : 'FAILED'}{c.detail ? ` — ${c.detail}` : ''}</li>)}
        <li>Env config: not part of the server gate — no env validation is claimed.</li>
      </ul>
    );
  }

  function renderList(list: ReleaseItem[], label: string) {
    if (list.length === 0) return <p className="privacy-note">No {label} releases yet.</p>;
    return (
      <ul className="cc-list">
        {list.map((r) => {
          const blocked = publishBlocked(r);
          return (
            <li key={r.id}>
              <div className="cc-row">
                <div>
                  <strong>{r.version}</strong>{' '}
                  <StatusPill tone={releaseTone(r.status)}>{r.status}</StatusPill>{' '}
                  <StatusPill tone={r.target === 'website' ? releaseTone(r.deploymentStatus ?? r.status) : 'idle'}>
                    {r.target === 'website' ? `Website: ${r.deploymentStatus ?? r.status}` : `Android: ${r.status}`}
                  </StatusPill>
                  <p className="privacy-note">
                    {r.changeSummary ?? r.releaseNotes ?? 'No change summary.'}
                    {r.createdAt ? ` · ${typeof r.createdAt === 'number' ? new Date(r.createdAt).toLocaleString() : r.createdAt}` : ''}
                    {r.versionCode != null ? ` · versionCode: ${r.versionCode}` : ''}
                    {r.failureReason ? ` · Failure: ${r.failureReason}` : ''}
                  </p>
                  {r.target === 'website' ? (
                    <div className="privacy-note">{renderGateChecks(r)}</div>
                  ) : (
                    <p className="privacy-note">
                      Installed Android: {overview?.androidVersion ?? 'not reported'}{overview?.androidVersionCode != null ? ` (versionCode ${overview.androidVersionCode})` : ''} ·{' '}
                      Signing certificate: {overview?.androidSigningCertMatches == null ? 'not reported' : overview.androidSigningCertMatches ? 'matches the expected signing identity' : 'DOES NOT match the expected signing identity'} ·{' '}
                      Artifact: {r.artifactName ?? 'none reported on this release'}{r.artifactSize != null ? ` (${r.artifactSize} bytes)` : ''}
                    </p>
                  )}
                  {blocked ? <p role="alert" className="privacy-note">{blocked}</p> : null}
                  {artifactsFor === r.id ? (
                    <div>
                      <h4>Artifacts</h4>
                      {artifacts.length === 0 ? <p className="privacy-note">No artifacts stored for this release.</p> : (
                        <ul>{artifacts.map((a) => <li key={a.id}>{a.artifactName} — {a.artifactSize ?? '?'} bytes{a.sha256 ? ` · SHA-256 ${a.sha256.slice(0, 16)}…` : ''}</li>)}</ul>
                      )}
                    </div>
                  ) : null}
                </div>
                <div className="cc-actions">
                  <PrimaryButton disabled={busyId === r.id || blocked !== null} onClick={() => { setConfirming(r); setConfirmed(false); setAttested(false); }}>
                    {r.target === 'website' ? 'Publish website update' : 'Publish Android update'}
                  </PrimaryButton>
                  {r.target === 'website' ? (
                    <SecondaryButton disabled={busyId === r.id} onClick={() => void rollback(r)}>Roll back to previous stable</SecondaryButton>
                  ) : null}
                  <SecondaryButton onClick={() => void loadArtifacts(r)}>Artifacts</SecondaryButton>
                  <label className="premium-btn premium-btn-secondary" htmlFor={`cc-artifact-${r.id}`}>
                    {uploadingId === r.id ? 'Uploading…' : 'Upload artifact'}
                  </label>
                  <input
                    id={`cc-artifact-${r.id}`}
                    type="file"
                    accept=".zip,.apk,.aab,.tar.gz"
                    aria-label={`Upload artifact for release ${r.version}`}
                    style={{ display: 'none' }}
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void uploadArtifact(r, f); }}
                  />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section className="admin-section" id="admin-control-releases" aria-label="Release Management" data-testid="admin-control-releases">
      <SectionHeader title="Release Management" subtitle="Website and Android releases through one workflow, each with its own process." />
      {notice ? <p role="status">{notice}</p> : null}
      <p className="privacy-note" role="note">
        Deployment target not configured — website publish is blocked by the server gate until a real deployment target is configured.
        Client updates are user-confirmed only: an update is never installed silently.
      </p>
      <div className="privacy-note" role="note" aria-label="Change classes for releases">
        <strong>Change classes:</strong>
        <ul>
          <li><strong>{FEATURE_CHANGE_CLASSES.deploy.label}:</strong> {FEATURE_CHANGE_CLASSES.deploy.detail}</li>
          <li><strong>{FEATURE_CHANGE_CLASSES.apk.label}:</strong> {FEATURE_CHANGE_CLASSES.apk.detail}</li>
        </ul>
        <p>Publishing a stored signed Android artifact only marks it available — it cannot change native
        code on devices that already installed an older APK; those users must install the new APK.</p>
      </div>
      <div className="premium-form-row">
        <label className="premium-field"><span className="premium-field-label">Target</span>
          <select className="premium-input premium-select" value={target} onChange={(e) => setTarget(e.target.value as 'website' | 'android')} aria-label="Release target">
            <option value="website">Website</option>
            <option value="android">Android APK</option>
          </select>
        </label>
        <label className="premium-field"><span className="premium-field-label">Version</span>
          <input className="premium-input" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="e.g. 1.6.0" aria-label="Release version" />
        </label>
        {target === 'android' ? (
          <label className="premium-field"><span className="premium-field-label">versionCode (Android)</span>
            <input className="premium-input" value={versionCode} onChange={(e) => setVersionCode(e.target.value)} placeholder="e.g. 7" aria-label="Release versionCode" inputMode="numeric" />
          </label>
        ) : null}
        <label className="premium-field"><span className="premium-field-label">Release notes / change summary</span>
          <input className="premium-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What changed" aria-label="Release notes" />
        </label>
        <PrimaryButton onClick={() => void create()}>Create release draft</PrimaryButton>
      </div>
      {status === 'loading' ? (
        <div role="status" aria-label="Loading releases"><Skeleton height={20} /><Skeleton height={20} /></div>
      ) : status !== 'ready' ? (
        <EmptyState
          title={status === 'unavailable' ? 'Release management not available yet' : 'Releases could not be loaded'}
          body={status === 'unavailable' ? 'The releases endpoint (GET /api/v1/admin/releases) is not built on the server yet. No release is shown as published.' : (error ?? 'The chat backend did not answer.')}
          action={<button type="button" className="premium-btn premium-btn-secondary" onClick={() => void load()}>Retry</button>}
        />
      ) : (
        <>
          <h3>Website releases</h3>
          <p className="privacy-note">{FEATURE_CHANGE_CLASSES.deploy.label} — a code change, drafted here and published only when the server gate passes.</p>
          {renderList(website, 'website')}
          <h3>Android releases</h3>
          <p className="privacy-note">{FEATURE_CHANGE_CLASSES.apk.label} — publishing only marks a stored signed artifact available; installed users must install the new APK. Native code is never changed remotely.</p>
          {renderList(android, 'Android')}
          <p className="privacy-note">Unified status — Website: Built / Tested / Published / Failed · Android: Built / Signed / Available / Failed · Client updates: Available / Notified / Installed (installed only where the client reports it).</p>
        </>
      )}
      <Modal
        open={confirming !== null}
        onClose={() => { setConfirming(null); setConfirmed(false); setAttested(false); }}
        title={confirming ? `Confirm publish — ${confirming.target} ${confirming.version}` : 'Confirm publish'}
        footer={(
          <>
            <SecondaryButton onClick={() => { setConfirming(null); setConfirmed(false); setAttested(false); }}>Cancel</SecondaryButton>
            <PrimaryButton
              disabled={!confirmed || (confirming?.target === 'website' && !attested) || !confirming || publishBlocked(confirming) !== null || busyId === confirming?.id}
              onClick={() => { if (confirming) void publish(confirming); }}
            >{busyId ? 'Publishing…' : 'Confirm publish'}</PrimaryButton>
          </>
        )}
      >
        {confirming ? (
          <>
            <p>Version: <strong>{confirming.version}</strong></p>
            <p>Change summary: {confirming.changeSummary ?? confirming.releaseNotes ?? 'No change summary.'}</p>
            {confirming.target === 'website' ? (
              <>
                <h4>Server gate checks</h4>
                {renderGateChecks(confirming)}
              </>
            ) : (
              <>
                <p className="privacy-note">{FEATURE_CHANGE_CLASSES.apk.label} — publishing marks the stored signed artifact available. It cannot change native code on devices that already installed an older APK — those users must install the new APK.</p>
                <ul>
                  <li>Signed artifact stored: {gateCheck(confirming, 'signedArtifact') ? (gateCheck(confirming, 'signedArtifact')!.ok ? 'Yes' : 'No — publish will be refused') : 'Checked by the server at publish time — without a stored signed artifact the publish is refused.'}</li>
                  <li>versionCode: {confirming.versionCode ?? 'Not reported'}</li>
                  <li>Artifact: {confirming.artifactName ?? 'None reported on this release'}</li>
                </ul>
              </>
            )}
            {publishBlocked(confirming) ? <p role="alert">{publishBlocked(confirming)}</p> : null}
            {confirming.target === 'website' ? (
              <label className="premium-field">
                <span className="premium-field-label">
                  <input type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} aria-label="I ran the full test suite and it passed" />{' '}
                  I ran the full test suite and it passed.
                </span>
              </label>
            ) : null}
            <label className="premium-field">
              <span className="premium-field-label">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} aria-label="I confirm this publish" />{' '}
                I confirm this publish — I understand a failed deployment will be shown as failed, never as published.
              </span>
            </label>
          </>
        ) : null}
      </Modal>
    </section>
  );
}

export default ReleaseManagementSection;

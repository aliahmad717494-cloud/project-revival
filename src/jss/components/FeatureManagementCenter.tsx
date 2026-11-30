// @ts-nocheck
/**
 * Feature Management Center — Control Center (Stream B, UI, 24 Nov 2026).
 *
 * Enable/disable features, edit name/description/icon/category, plan
 * visibility, user groups, options, announcements, scheduled
 * availability, usage, and config version history + rollback — all
 * through the single adapter (GET/PUT /admin/features, toggle, add,
 * versions, rollback-config).
 *
 * HONEST BOUNDARY, shown in the UI itself: adding a feature here
 * adds a CONFIGURATION-DRIVEN feature/tool only. Arbitrary new
 * source-code functionality cannot be created by adding a database
 * row — a new code feature needs development, testing and release.
 */
import { useCallback, useEffect, useState } from 'react';
import { createControlCenterApi, FEATURE_CHANGE_CLASSES, type FeatureVersion, type ManagedFeature, type PageItem } from '../modules/admin/control-center-api';
import { EmptyState, Modal, PremiumCard, PrimaryButton, SecondaryButton, SectionHeader, Select, Skeleton, StatusPill, TextArea, TextField, Toggle } from './_shared/premium-ui';
import type { SectionProps } from './_shared/SectionKit';

const PLANS = ['free', 'basic', 'standard', 'premium'];

export function FeatureManagementCenter({ csrfToken, fetchFn, baseUrl, skipInitialLoad = false }: SectionProps) {
  const [features, setFeatures] = useState<ManagedFeature[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'down' | 'unavailable'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState('all');
  const [editing, setEditing] = useState<ManagedFeature | null>(null);
  const [adding, setAdding] = useState(false);
  const [versions, setVersions] = useState<FeatureVersion[]>([]);
  const [versionsFor, setVersionsFor] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [pages, setPages] = useState<PageItem[]>([]);
  const [pagesStatus, setPagesStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');

  const api = () => createControlCenterApi({ baseUrl, csrfToken, fetchFn });

  const loadPages = useCallback(async () => {
    const r = await api().listPages();
    if (!r.ok) { setPagesStatus('unavailable'); return; }
    setPages(r.data ?? []); setPagesStatus('ready');
  }, [baseUrl, csrfToken, fetchFn]);

  const load = useCallback(async () => {
    setStatus('loading'); setError(null);
    const r = await api().listFeatures();
    if (!r.ok) { setStatus(r.unavailable ? 'unavailable' : 'down'); setError(r.error ?? 'Features could not be loaded.'); return; }
    setFeatures(r.data ?? []); setStatus('ready');
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => { if (!skipInitialLoad) void load(); }, [load, skipInitialLoad]);
  useEffect(() => { if (!skipInitialLoad) void loadPages(); }, [loadPages, skipInitialLoad]);
  if (skipInitialLoad) return null;

  const categories = ['all', ...Array.from(new Set(features.map((f) => f.category ?? 'Uncategorised')))];
  const shown = category === 'all' ? features : features.filter((f) => (f.category ?? 'Uncategorised') === category);

  async function toggle(f: ManagedFeature, enabled: boolean) {
    setBusyKey(f.key); setNotice(null);
    const r = await api().toggleFeature(f.key, enabled);
    setBusyKey(null);
    if (!r.ok) { setNotice(r.unavailable ? `Toggle is not available yet on the server (${r.error ?? 'endpoint not built'}).` : (r.error ?? 'Toggle failed.')); return; }
    setFeatures((prev) => prev.map((x) => (x.key === f.key ? { ...x, enabled, configVersion: r.data?.configVersion ?? x.configVersion } : x)));
    // Stage C1: the toggle is versioned — the new config version is
    // part of the confirmation, so rollback always has a target.
    setNotice(`“${f.name}” ${enabled ? 'enabled' : 'disabled'} — remote config, effective on the next client fetch.${r.data?.configVersion != null ? ` Config v${r.data.configVersion}.` : ''}`);
  }

  async function saveEdit(patch: Partial<ManagedFeature>) {
    if (!editing) return;
    setBusyKey(editing.key);
    const r = await api().updateFeature(editing.key, patch);
    if (!r.ok) {
      setBusyKey(null);
      setNotice(r.unavailable ? 'Saving is not available yet on the server.' : (r.error ?? 'Save failed.'));
      return;
    }
    // Explicit plan mapping (feature_plans) is a separate endpoint:
    // empty = all plans (D1 default). A failure here must not pretend
    // the mapping was saved.
    if (patch.featurePlans !== undefined) {
      const pr = await api().setFeaturePlans(editing.key, patch.featurePlans);
      if (!pr.ok) {
        setBusyKey(null); setEditing(null);
        setNotice(`Feature saved, but the explicit plan mapping could not be saved: ${pr.error ?? 'server error'}.`);
        return;
      }
    }
    setBusyKey(null);
    setFeatures((prev) => prev.map((x) => (x.key === editing.key ? { ...x, ...patch } : x)));
    setEditing(null); setNotice('Feature saved.');
  }

  async function loadVersions(key: string) {
    setVersionsFor(key);
    const r = await api().getFeatureVersions(key);
    setVersions(r.ok ? (r.data ?? []) : []);
    if (!r.ok) setNotice(r.unavailable ? 'Version history is not available yet on the server.' : (r.error ?? 'Version history failed.'));
  }

  async function rollback(key: string, version: number) {
    const r = await api().rollbackFeatureConfig(key, version);
    if (!r.ok) { setNotice(r.unavailable ? 'Rollback is not available yet on the server.' : (r.error ?? 'Rollback failed.')); return; }
    setNotice(`Configuration rolled back to version ${version}.`); void load();
  }

  return (
    <section className="admin-section" id="admin-control-features" aria-label="Feature Management Center" data-testid="admin-control-features">
      <SectionHeader title="Feature Management Center" subtitle="Configuration-driven features only — see the boundary note below." />
      <p className="privacy-note" role="note">
        Honest boundary: adding a feature here adds a configuration-driven feature or tool only.
        Arbitrary new source-code functionality cannot be created by adding a database row — a new
        code feature needs development, testing and release.
      </p>
      <div className="privacy-note" role="note" aria-label="Change classes">
        <strong>Change classes — what each change actually is:</strong>
        <ul>
          <li><strong>{FEATURE_CHANGE_CLASSES.remote.label}:</strong> {FEATURE_CHANGE_CLASSES.remote.detail}</li>
          <li><strong>{FEATURE_CHANGE_CLASSES.deploy.label}:</strong> {FEATURE_CHANGE_CLASSES.deploy.detail}</li>
          <li><strong>{FEATURE_CHANGE_CLASSES.apk.label}:</strong> {FEATURE_CHANGE_CLASSES.apk.detail}</li>
        </ul>
        <p>Per-client overrides, daily limits, custom commands, custom features, panel sections and
        packages live in the Feature Manager section below — this Center owns global toggles, config
        versions, plan/group visibility and releases.</p>
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      {status === 'loading' ? (
        <div role="status" aria-label="Loading features"><Skeleton height={20} /><Skeleton height={20} /></div>
      ) : status !== 'ready' ? (
        <EmptyState
          title={status === 'unavailable' ? 'Feature management not available yet' : 'Features could not be loaded'}
          body={status === 'unavailable' ? 'The features endpoint (GET /api/v1/admin/features) is not built on the server yet. Existing features are still managed in the Feature Manager section below.' : (error ?? 'The chat backend did not answer.')}
          action={<button type="button" className="premium-btn premium-btn-secondary" onClick={() => void load()}>Retry</button>}
        />
      ) : (
        <>
          <div className="premium-form-row">
            <Select label="Category" id="cc-feature-category" value={category} onChange={(e) => setCategory(e.target.value)} options={categories.map((c) => ({ value: c, label: c === 'all' ? 'All categories' : c }))} />
            <SecondaryButton onClick={() => setAdding(true)}>Add configuration-driven feature</SecondaryButton>
          </div>
          {shown.length === 0 ? (
            <EmptyState title="No features in this category" body="No configuration-driven features are registered yet." />
          ) : (
            <ul className="cc-list">
              {shown.map((f) => (
                <li key={f.key}>
                  <PremiumCard>
                    <div className="cc-row">
                      <div>
                        <strong>{f.icon ? `${f.icon} ` : ''}{f.name}</strong>{' '}
                        <StatusPill tone={f.enabled ? 'success' : 'idle'}>{f.enabled ? 'Enabled' : 'Disabled'}</StatusPill>
                        <p className="privacy-note">{f.description ?? 'No description.'}</p>
                        <p className="privacy-note">
                          Key: {f.key} · Kind: {f.kind ?? '—'}{f.configVersion != null ? ` · Config v${f.configVersion}` : ''} · Category: {f.category ?? '—'} · Plans: {f.plans?.length ? f.plans.join(', ') : 'all'} · Groups: {f.userGroups?.length ? f.userGroups.join(', ') : 'all'}
                          {f.featurePlans?.length ? ` · Explicit plan mapping: ${f.featurePlans.join(', ')}` : ''}
                          {f.usageCount != null ? ` · Usage: ${f.usageCount}` : ''}
                          {f.announcement ? ` · Announcement: ${f.announcement}` : ''}
                          {f.availableFrom || f.availableUntil ? ` · Available: ${f.availableFrom ?? '—'} → ${f.availableUntil ?? '—'}` : ''}
                        </p>
                        {f.planSources && f.planSources.agree === false ? (
                          <p className="warning-text" role="alert">
                            <strong>Plan mismatch:</strong>{' '}
                            {f.planWarning ?? 'The two plan lists disagree — visibility plans and the explicit plan mapping must allow the same plans, or the feature is silently blocked for some plans.'}
                            {' '}Fix: open Edit and set the same plans in “Visible plans” and “Explicit plan mapping”
                            (visibility: {f.planSources.visibilityPlans.length ? f.planSources.visibilityPlans.join(', ') : 'all'}; mapped: {f.planSources.mappedPlans.length ? f.planSources.mappedPlans.join(', ') : 'all'}).
                            {' '}<button type="button" className="premium-btn premium-btn-secondary" onClick={() => setEditing(f)}>Fix in Edit</button>
                          </p>
                        ) : null}
                        <p className="privacy-note">Change class: {FEATURE_CHANGE_CLASSES.remote.label} — toggling or editing here takes effect on the next client fetch.</p>
                      </div>
                      <div className="cc-actions">
                        <Toggle checked={f.enabled} label={`Enable ${f.name}`} disabled={busyKey === f.key} onChange={(next) => void toggle(f, next)} />
                        <SecondaryButton disabled={busyKey === f.key} onClick={() => setEditing(f)}>Edit</SecondaryButton>
                        <SecondaryButton onClick={() => void loadVersions(f.key)}>Versions</SecondaryButton>
                      </div>
                    </div>
                    {versionsFor === f.key ? (
                      <div>
                        <h4>Config version history</h4>
                        {versions.length === 0 ? <p className="privacy-note">No versions recorded.</p> : (
                          <ul>{versions.map((v) => (
                            <li key={v.version}>v{v.version} — {v.summary ?? '—'}{v.changedAt ? ` · ${typeof v.changedAt === 'number' ? new Date(v.changedAt).toLocaleString() : v.changedAt}` : ''}{' '}
                              <button type="button" className="premium-btn premium-btn-secondary" onClick={() => void rollback(f.key, v.version)}>Roll back to this version</button>
                            </li>
                          ))}</ul>
                        )}
                      </div>
                    ) : null}
                  </PremiumCard>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <section aria-label="Pages and navigation" data-testid="admin-control-pages">
        <SectionHeader title="Pages & navigation" subtitle="Ordering and visibility of existing sections only." />
        <p className="privacy-note" role="note">
          These rows are metadata for sections that already exist. Reordering, hiding or renaming one
          changes navigation only — a page row can never create a new coded page; that needs a code
          build and release (change class 2).
        </p>
        {pagesStatus === 'loading' ? (
          <div role="status" aria-label="Loading pages"><Skeleton height={20} /><Skeleton height={20} /></div>
        ) : pagesStatus !== 'ready' ? (
          <EmptyState title="Pages not available yet" body="The pages endpoint (GET /api/v1/admin/pages) is not built on the server yet." action={<button type="button" className="premium-btn premium-btn-secondary" onClick={() => void loadPages()}>Retry</button>} />
        ) : pages.length === 0 ? (
          <EmptyState title="No pages configured" body="No page rows are seeded yet." />
        ) : (
          <ul className="cc-list">
            {pages.map((p) => <PageRow key={p.id} page={p} onSaved={(next) => setPages((prev) => prev.map((x) => (x.id === next.id ? next : x)))} onNotice={setNotice} api={api} />)}
          </ul>
        )}
      </section>
      <FeatureFormModal
        title={adding ? 'Add configuration-driven feature' : editing ? `Edit — ${editing.name}` : ''}
        open={adding || editing !== null}
        initial={editing ?? undefined}
        onClose={() => { setAdding(false); setEditing(null); }}
        onSave={async (patch) => {
          if (editing) { await saveEdit(patch); return; }
          if (!patch.key || !patch.name) { setNotice('A key and a name are required.'); return; }
          if (!patch.triggers?.length || !patch.reply?.trim()) { setNotice('Voice triggers and a canned reply are required — a config-driven feature does something via its reply.'); return; }
          const r = await api().addFeature(patch);
          if (!r.ok) { setNotice(r.unavailable ? 'Adding features is not available yet on the server.' : (r.error ?? 'Add failed.')); return; }
          setAdding(false); setNotice('Configuration-driven feature added.'); void load();
        }}
      />
    </section>
  );
}

function PageRow({ page, onSaved, onNotice, api }: {
  page: PageItem;
  onSaved: (next: PageItem) => void;
  onNotice: (msg: string) => void;
  api: () => import('../modules/admin/control-center-api').ControlCenterApi;
}) {
  const [order, setOrder] = useState(String(page.sortOrder));
  const [plans, setPlans] = useState(page.plans.join(', '));
  const [status, setStatus] = useState(page.status);
  const [busy, setBusy] = useState(false);
  async function save() {
    const parsed = Number(order);
    if (!Number.isInteger(parsed) || parsed < 0) { onNotice('Order must be a whole number from 0.'); return; }
    setBusy(true);
    const r = await api().updatePage(page.id, {
      sortOrder: parsed,
      plans: plans.split(',').map((p) => p.trim().toLowerCase()).filter(Boolean),
      status,
    });
    setBusy(false);
    if (!r.ok) { onNotice(r.unavailable ? 'Saving the page is not available yet on the server.' : (r.error ?? 'Page save failed.')); return; }
    if (r.data?.page) onSaved(r.data.page);
    onNotice(`Page “${page.title}” saved — ordering/visibility of this existing section only.`);
  }
  return (
    <li>
      <PremiumCard>
        <div className="cc-row">
          <div>
            <strong>{page.navLabel}</strong>{' '}
            <StatusPill tone={page.status === 'published' ? 'success' : 'idle'}>{page.status}</StatusPill>
            <p className="privacy-note">{page.title} · {page.slug} · {page.category}{page.isSystem ? ' · system' : ''} · Plans: {page.plans.length ? page.plans.join(', ') : 'all'}</p>
          </div>
          <div className="cc-actions">
            <label className="premium-field"><span className="premium-field-label">Order</span>
              <input className="premium-input" value={order} onChange={(e) => setOrder(e.target.value)} aria-label={`Order for ${page.navLabel}`} inputMode="numeric" />
            </label>
            <label className="premium-field"><span className="premium-field-label">Visible plans (empty = all)</span>
              <input className="premium-input" value={plans} onChange={(e) => setPlans(e.target.value)} aria-label={`Visible plans for ${page.navLabel}`} placeholder="e.g. premium" />
            </label>
            <label className="premium-field"><span className="premium-field-label">Status</span>
              <select className="premium-input premium-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={`Status for ${page.navLabel}`}>
                <option value="draft">draft</option>
                <option value="published">published</option>
                <option value="archived">archived</option>
              </select>
            </label>
            <SecondaryButton disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save page'}</SecondaryButton>
          </div>
        </div>
      </PremiumCard>
    </li>
  );
}

function FeatureFormModal({ title, open, initial, onClose, onSave }: {
  title: string; open: boolean; initial?: ManagedFeature;
  onClose: () => void; onSave: (patch: Partial<ManagedFeature> & { triggers?: string[]; reply?: string }) => Promise<void>;
}) {
  const [key, setKey] = useState(initial?.key ?? '');
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [icon, setIcon] = useState(initial?.icon ?? '');
  const [cat, setCat] = useState(initial?.category ?? '');
  const [plans, setPlans] = useState((initial?.plans ?? []).join(', '));
  const [featurePlans, setFeaturePlans] = useState((initial?.featurePlans ?? []).join(', '));
  const [groups, setGroups] = useState((initial?.userGroups ?? []).join(', '));
  const [availableFrom, setAvailableFrom] = useState('');
  const [availableUntil, setAvailableUntil] = useState('');
  const [announcement, setAnnouncement] = useState(initial?.announcement ?? '');
  const [triggers, setTriggers] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setKey(initial?.key ?? ''); setName(initial?.name ?? ''); setDescription(initial?.description ?? '');
    setIcon(initial?.icon ?? ''); setCat(initial?.category ?? ''); setPlans((initial?.plans ?? []).join(', '));
    setFeaturePlans((initial?.featurePlans ?? []).join(', '));
    setGroups((initial?.userGroups ?? []).join(', '));
    setAvailableFrom(typeof initial?.availableFrom === 'number' ? new Date(initial.availableFrom).toISOString().slice(0, 10) : '');
    setAvailableUntil(typeof initial?.availableUntil === 'number' ? new Date(initial.availableUntil).toISOString().slice(0, 10) : '');
    setAnnouncement(initial?.announcement ?? '');
    setTriggers(''); setReply('');
  }, [initial, open]);
  if (!open) return null;
  const toMs = (d: string): number | null => (d ? Date.parse(`${d}T00:00:00`) : null);
  return (
    <Modal open={open} onClose={onClose} title={title} footer={(
      <>
        <SecondaryButton onClick={onClose}>Cancel</SecondaryButton>
        <PrimaryButton disabled={busy || !name.trim() || (!initial && !key.trim())} onClick={async () => {
          setBusy(true);
          await onSave({
            key: key.trim() || undefined, name: name.trim(), description: description.trim() || undefined,
            icon: icon.trim() || undefined, category: cat.trim() || undefined,
            plans: plans.split(',').map((p) => p.trim().toLowerCase()).filter(Boolean),
            featurePlans: initial ? featurePlans.split(',').map((p) => p.trim().toLowerCase()).filter(Boolean) : undefined,
            userGroups: groups.split(',').map((g) => g.trim().toLowerCase()).filter(Boolean),
            availableFrom: toMs(availableFrom), availableUntil: toMs(availableUntil),
            announcement: announcement.trim() || undefined,
            triggers: triggers.split(',').map((t) => t.trim()).filter(Boolean),
            reply: reply.trim() || undefined,
          });
          setBusy(false);
        }}>{busy ? 'Saving…' : 'Save feature'}</PrimaryButton>
      </>
    )}>
      {!initial ? <p className="privacy-note">This adds configuration only — it cannot create new source-code functionality. A new custom feature works through its voice triggers + canned reply.</p> : null}
      {initial ? <p className="privacy-note">Seeded features keep their audit names — only admin-defined (custom) features can be renamed.</p> : null}
      {!initial ? <TextField label="Key" id="cc-feature-key" value={key} onChange={(e) => setKey(e.target.value)} hint="Unique key, e.g. tools-currency" /> : null}
      <TextField label="Name" id="cc-feature-name" value={name} onChange={(e) => setName(e.target.value)} />
      <TextArea label="Description" id="cc-feature-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
      <TextField label="Icon" id="cc-feature-icon" value={icon} onChange={(e) => setIcon(e.target.value)} hint="Text glyph, e.g. ✦" />
      <TextField label="Category" id="cc-feature-category-field" value={cat} onChange={(e) => setCat(e.target.value)} />
      <TextField label="Visible plans (comma-separated)" id="cc-feature-plans" value={plans} onChange={(e) => setPlans(e.target.value)} hint={`Leave empty for all plans. Known plans: ${PLANS.join(', ')}.`} />
      {initial ? <TextField label="Explicit plan mapping — feature_plans (comma-separated)" id="cc-feature-plans-explicit" value={featurePlans} onChange={(e) => setFeaturePlans(e.target.value)} hint="Separate allow-list stored in feature_plans. Leave empty for all plans — an empty mapping never restricts. Both this list and “Visible plans” must allow a plan." /> : null}
      <TextField label="User groups (comma-separated, lowercase)" id="cc-feature-groups" value={groups} onChange={(e) => setGroups(e.target.value)} hint="Leave empty for all groups." />
      <TextField label="Available from (date, optional)" id="cc-feature-from" type="date" value={availableFrom} onChange={(e) => setAvailableFrom(e.target.value)} />
      <TextField label="Available until (date, optional)" id="cc-feature-until" type="date" value={availableUntil} onChange={(e) => setAvailableUntil(e.target.value)} />
      <TextField label="Announcement (optional)" id="cc-feature-announcement" value={announcement} onChange={(e) => setAnnouncement(e.target.value)} />
      {!initial ? (
        <>
          <TextField label="Voice triggers (comma-separated, required)" id="cc-feature-triggers" value={triggers} onChange={(e) => setTriggers(e.target.value)} hint="Phrases that invoke this feature." />
          <TextArea label="Canned reply (required)" id="cc-feature-reply" value={reply} onChange={(e) => setReply(e.target.value)} rows={3} hint="What the assistant says when this feature is triggered." />
        </>
      ) : null}
    </Modal>
  );
}

export default FeatureManagementCenter;

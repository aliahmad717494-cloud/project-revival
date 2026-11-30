// @ts-nocheck
/**
 * Page Management — Control Center, Stage C4 (§6, 25 Nov 2026).
 *
 * Admin UI for what IS possible with pages: edit the metadata of
 * the 67 EXISTING sections seeded in v42 (title, nav label, order,
 * visible plans/groups, status), publish / unpublish / archive
 * them, and manage navigation ordering. All through the single
 * adapter (GET /api/v1/admin/pages, PUT /api/v1/admin/pages/:id).
 *
 * HONEST BOUNDARY, shown in the UI itself: a page row is metadata
 * for a section that already exists as a hardcoded mount. It can
 * hide, show, rename in nav, or reorder an existing section — it
 * can NEVER create a new coded page (that needs a code build +
 * release, change class 2). There is deliberately NO create and NO
 * delete here: POST /api/v1/admin/pages returns 404, and there is
 * no DELETE route. Archiving IS how a page is removed — an archived
 * page is hidden from clients but recoverable by an admin (set it
 * back to published). A hard delete would not remove the hardcoded
 * section anyway, and the seeded row (INSERT OR IGNORE) could not
 * be restored by re-running the migration.
 *
 * Every save writes exactly one audit row
 * (`admin.acc.page_update`, before/after JSON) — see the Audit Log.
 * Visibility: plans empty = all plans (D1 default); groups empty =
 * all groups; a non-empty group list shows the page only to members
 * of at least one listed group (group names are global across
 * features, as for announcement audiences). Admins always see every
 * published page, so they can inspect and manage the rows.
 */
import { useCallback, useEffect, useState } from 'react';
import { createControlCenterApi, type PageItem } from '../modules/admin/control-center-api';
import { EmptyState, PrimaryButton, SecondaryButton, SectionHeader, Select, Skeleton, StatusPill, TextField } from './_shared/premium-ui';
import type { SectionProps } from './_shared/SectionKit';

const PLANS = ['free', 'basic', 'standard', 'premium'];

export function PageManagementSection({ csrfToken, fetchFn, baseUrl, skipInitialLoad = false }: SectionProps) {
  const [pages, setPages] = useState<PageItem[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'down' | 'unavailable'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [category, setCategory] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [editing, setEditing] = useState<PageItem | null>(null);
  const [form, setForm] = useState({ title: '', navLabel: '', sortOrder: '0', plans: '', groups: '', status: 'published' });
  const [busyId, setBusyId] = useState<string | null>(null);

  const api = () => createControlCenterApi({ baseUrl, csrfToken, fetchFn });

  const load = useCallback(async () => {
    setStatus('loading'); setError(null);
    const r = await api().listPages();
    if (!r.ok) { setStatus(r.unavailable ? 'unavailable' : 'down'); setError(r.error ?? 'Pages could not be loaded.'); return; }
    setPages(r.data ?? []); setStatus('ready');
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => { if (!skipInitialLoad) void load(); }, [load, skipInitialLoad]);
  if (skipInitialLoad) return null;

  const categories = ['all', ...Array.from(new Set(pages.map((p) => p.category)))];
  const shown = pages.filter(
    (p) => (category === 'all' || p.category === category) && (statusFilter === 'all' || p.status === statusFilter),
  );

  function startEdit(page: PageItem) {
    setEditing(page);
    setForm({
      title: page.title,
      navLabel: page.navLabel,
      sortOrder: String(page.sortOrder),
      plans: page.plans.join(', '),
      groups: page.groups.join(', '),
      status: page.status,
    });
    setNotice(null);
  }

  async function saveEdit() {
    if (!editing) return;
    const parsed = Number(form.sortOrder);
    if (!Number.isInteger(parsed) || parsed < 0) { setNotice('Order must be a whole number from 0.'); return; }
    setBusyId(editing.id);
    const r = await api().updatePage(editing.id, {
      title: form.title.trim(),
      navLabel: form.navLabel.trim(),
      sortOrder: parsed,
      plans: form.plans.split(',').map((p) => p.trim().toLowerCase()).filter(Boolean),
      groups: form.groups.split(',').map((g) => g.trim().toLowerCase()).filter(Boolean),
      status: form.status,
    });
    setBusyId(null);
    if (!r.ok) { setNotice(r.unavailable ? 'Saving the page is not available yet on the server.' : (r.error ?? 'Page save failed.')); return; }
    if (r.data?.page) setPages((prev) => prev.map((x) => (x.id === r.data!.page!.id ? r.data!.page! : x)));
    setNotice(`Page “${form.title.trim() || editing.title}” saved — ordering/visibility of this existing section only (audited).`);
    setEditing(null);
  }

  async function setPageStatus(page: PageItem, nextStatus: string) {
    setBusyId(page.id);
    const r = await api().updatePage(page.id, { status: nextStatus });
    setBusyId(null);
    if (!r.ok) { setNotice(r.unavailable ? 'Saving the page is not available yet on the server.' : (r.error ?? 'Page save failed.')); return; }
    if (r.data?.page) setPages((prev) => prev.map((x) => (x.id === r.data!.page!.id ? r.data!.page! : x)));
    setNotice(
      nextStatus === 'published'
        ? `Page “${page.title}” published — visible to clients on their next sign-in.`
        : nextStatus === 'archived'
          ? `Page “${page.title}” archived — hidden from clients, recoverable by publishing it again (audited).`
          : `Page “${page.title}” set to draft — hidden from clients until published (audited).`,
    );
  }

  return (
    <section className="admin-section" id="admin-control-pages" aria-label="Page Management" data-testid="admin-control-page-management">
      <SectionHeader title="Page Management" subtitle="Edit, publish, unpublish and archive the existing sections — metadata only, never a new coded page." />
      <p className="privacy-note" role="note">
        These 67 rows are metadata for sections that already exist. Reordering, hiding or renaming one
        changes navigation only. A new coded page cannot be created from this panel — that needs a code
        build and release (change class 2). There is no delete: archiving is how a page is removed, and
        an archived page can be published again at any time. Every change is written to the audit log.
      </p>
      {notice ? <p role="status">{notice}</p> : null}
      <div className="premium-form-row">
        <Select label="Category" id="c4-page-category" value={category} onChange={(e) => setCategory(e.target.value)} options={categories.map((c) => ({ value: c, label: c === 'all' ? 'All categories' : c }))} />
        <Select label="Status" id="c4-page-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} options={[{ value: 'all', label: 'All statuses' }, { value: 'published', label: 'Published' }, { value: 'draft', label: 'Draft' }, { value: 'archived', label: 'Archived' }]} />
        <SecondaryButton onClick={() => void load()}>Refresh</SecondaryButton>
      </div>
      {status === 'loading' ? (
        <div role="status" aria-label="Loading pages"><Skeleton height={20} /><Skeleton height={20} /></div>
      ) : status !== 'ready' ? (
        <EmptyState
          title={status === 'unavailable' ? 'Page management not available yet' : 'Pages could not be loaded'}
          body={status === 'unavailable' ? 'The pages endpoint (GET /api/v1/admin/pages) is not built on the server yet.' : (error ?? 'The chat backend did not answer.')}
          action={<button type="button" className="premium-btn premium-btn-secondary" onClick={() => void load()}>Retry</button>}
        />
      ) : pages.length === 0 ? (
        <EmptyState title="No pages configured" body="No page rows are seeded yet." />
      ) : shown.length === 0 ? (
        <EmptyState title="No pages match" body="Try a different category or status filter." />
      ) : (
        <>
          <p role="status">{shown.length} of {pages.length} pages</p>
          <ul className="cc-list">
            {shown.map((p) => (
              <li key={p.id}>
                <div className="cc-row">
                  <div>
                    <strong>{p.navLabel}</strong>{' '}
                    <StatusPill tone={p.status === 'published' ? 'success' : 'idle'}>{p.status}</StatusPill>
                    <p className="privacy-note">{p.title} · {p.slug} · {p.category}{p.isSystem ? ' · system' : ''} · Order: {p.sortOrder} · Plans: {p.plans.length ? p.plans.join(', ') : 'all'} · Groups: {p.groups.length ? p.groups.join(', ') : 'all'}</p>
                  </div>
                  <div className="cc-actions">
                    <SecondaryButton onClick={() => startEdit(p)}>Edit</SecondaryButton>
                    {p.status !== 'published' ? (
                      <PrimaryButton disabled={busyId === p.id} onClick={() => void setPageStatus(p, 'published')}>Publish</PrimaryButton>
                    ) : (
                      <SecondaryButton disabled={busyId === p.id} onClick={() => void setPageStatus(p, 'draft')}>Unpublish</SecondaryButton>
                    )}
                    {p.status !== 'archived' ? (
                      <SecondaryButton disabled={busyId === p.id} onClick={() => void setPageStatus(p, 'archived')}>Archive</SecondaryButton>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {editing ? (
        <div className="premium-card" role="dialog" aria-label={`Edit page — ${editing.title}`}>
          <h3>Edit page — {editing.title}</h3>
          <p className="privacy-note">Existing section “{editing.slug}” in category “{editing.category}”. Title and nav label are what clients see; order is the position inside its category.</p>
          <div className="premium-form-row">
            <TextField label="Title" id="c4-page-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Title" />
            <TextField label="Nav label" id="c4-page-nav-label" value={form.navLabel} onChange={(e) => setForm({ ...form, navLabel: e.target.value })} placeholder="Nav label" />
            <TextField label="Order" id="c4-page-order" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} placeholder="0" />
            <TextField label="Visible plans (empty = all)" id="c4-page-plans" value={form.plans} onChange={(e) => setForm({ ...form, plans: e.target.value })} placeholder="e.g. premium" />
            <TextField label="Visible groups (empty = all)" id="c4-page-groups" value={form.groups} onChange={(e) => setForm({ ...form, groups: e.target.value })} placeholder="e.g. beta-testers" />
            <Select label="Status" id="c4-page-status-edit" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} options={[{ value: 'published', label: 'Published' }, { value: 'draft', label: 'Draft' }, { value: 'archived', label: 'Archived' }]} />
            <PrimaryButton disabled={busyId === editing.id} onClick={() => void saveEdit()}>Save page</PrimaryButton>
            <SecondaryButton onClick={() => setEditing(null)}>Cancel</SecondaryButton>
          </div>
          <p className="privacy-note">Plans are {PLANS.join(', ')}. Group names must be lowercase (letters, digits, _ or -). Saving writes one audit row with the before → after state.</p>
        </div>
      ) : null}
    </section>
  );
}

export default PageManagementSection;

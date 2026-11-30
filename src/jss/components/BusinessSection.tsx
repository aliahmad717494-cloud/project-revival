// @ts-nocheck
/**
 * Business section (Track S4, H3-32..38,40; S2 contract — all under
 * /api/v1/business/*). Tabs: leads, suppliers, inventory (+check),
 * staff (+attendance), leave, invoices (+remind), competitors.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { CrudPanel, ReadPanel, TabBar, BACKEND_UNAVAILABLE, authHeaders, extractList, readBody, type SectionProps } from './_shared/SectionKit';

export interface BusinessSectionProps extends SectionProps {}

const TABS = ['Leads', 'Suppliers', 'Inventory', 'Staff', 'Attendance', 'Leave', 'Invoices', 'Competitors'];

export function BusinessSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: BusinessSectionProps) {
  const [tab, setTab] = useState('Leads');
  const email = userEmail ?? 'local@device.local';
  const q = `user_email=${encodeURIComponent(email)}`;
  const shared = { userEmail: email, baseUrl, csrfToken, fetchFn, skipInitialLoad };
  return (
    <section aria-label="Business" data-testid="business-section">
      <h2>Business</h2>
      <p>Leads, suppliers, inventory, staff, leave and invoices for your business.</p>
      <TabBar tabs={TABS} active={tab} onChange={setTab} />
      {tab === 'Leads' ? (
        <CrudPanel {...shared} title="Leads" testId="business-leads" listUrl={`/business/leads?${q}`} createUrl="/business/leads" listKey="leads" emptyText="No leads yet."
          fields={[{ key: 'name', label: 'Name' }, { key: 'contact', label: 'Contact' }, { key: 'status', label: 'Status', options: ['new', 'contacted', 'won', 'lost'] }]}
          submitLabel="Add lead" deleteUrlPrefix="/business/leads" renderItem={(l: any) => `${l.name} — ${l.contact ?? ''} — ${l.status ?? 'new'}`} />
      ) : null}
      {tab === 'Suppliers' ? (
        <CrudPanel {...shared} title="Suppliers" testId="business-suppliers" listUrl={`/business/suppliers?${q}`} createUrl="/business/suppliers" listKey="suppliers" emptyText="No suppliers yet."
          fields={[{ key: 'name', label: 'Supplier name' }, { key: 'contact', label: 'Contact' }, { key: 'item', label: 'Supplies' }]}
          submitLabel="Add supplier" deleteUrlPrefix="/business/suppliers" renderItem={(s: any) => `${s.name} — ${s.item ?? ''} — ${s.contact ?? ''}`} />
      ) : null}
      {tab === 'Inventory' ? (
        <div>
          <CrudPanel {...shared} title="Inventory" testId="business-inventory" listUrl={`/business/inventory?${q}`} createUrl="/business/inventory" listKey="inventory" emptyText="Inventory is empty."
            fields={[{ key: 'item', label: 'Item' }, { key: 'quantity', label: 'Quantity', type: 'number' }, { key: 'lowAt', label: 'Low-stock at', type: 'number' }]}
            submitLabel="Add inventory item" deleteUrlPrefix="/business/inventory" renderItem={(i: any) => `${i.item}: ${i.quantity}${i.lowAt !== undefined ? ` (low at ${i.lowAt})` : ''}`} />
          <ReadPanel {...shared} title="Low-stock check" description="Search an item to check its stock." testId="business-inventory-check" url="/business/inventory/check" listKey="lowStock"
            searchParam="q" searchLabel="Item" searchPlaceholder="Rice, flour, …" emptyText="No low-stock items."
            renderItem={(i: any) => `${i.item}: ${i.quantity} left`} />
        </div>
      ) : null}
      {tab === 'Staff' ? (
        <CrudPanel {...shared} title="Staff" testId="business-staff" listUrl={`/business/staff?${q}`} createUrl="/business/staff" listKey="staff" emptyText="No staff yet."
          fields={[{ key: 'name', label: 'Name' }, { key: 'role', label: 'Role' }, { key: 'phone', label: 'Phone' }]}
          submitLabel="Add staff member" deleteUrlPrefix="/business/staff" renderItem={(s: any) => `${s.name} — ${s.role ?? ''} — ${s.phone ?? ''}`} />
      ) : null}
      {tab === 'Attendance' ? (
        <AttendanceTab {...shared} />
      ) : null}
      {tab === 'Leave' ? (
        <CrudPanel {...shared} title="Leave requests" testId="business-leave" listUrl={`/business/leave?${q}`} createUrl="/business/leave" listKey="leave" emptyText="No leave requests yet."
          fields={[{ key: 'staffName', label: 'Staff name' }, { key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }, { key: 'reason', label: 'Reason' }]}
          submitLabel="Add leave request" renderItem={(l: any) => `${l.staffName} — ${l.from} to ${l.to} — ${l.reason ?? ''} — ${l.status ?? 'pending'}`} />
      ) : null}
      {tab === 'Invoices' ? (
        <CrudPanel {...shared} title="Invoices" testId="business-invoices" listUrl={`/business/invoices?${q}`} createUrl="/business/invoices" listKey="invoices" emptyText="No invoices yet."
          fields={[{ key: 'client', label: 'Client' }, { key: 'amount', label: 'Amount (Rs)', type: 'number' }, { key: 'dueDate', label: 'Due date', type: 'date' }]}
          submitLabel="Add invoice" deleteUrlPrefix="/business/invoices"
          actions={[{ label: 'Remind', urlFor: (i: any) => `/business/invoices/${encodeURIComponent(String(i.id))}/remind` }]}
          renderItem={(i: any) => `${i.client} — Rs ${i.amount} — due ${i.dueDate ?? ''} — ${i.status ?? 'unpaid'}`} />
      ) : null}
      {tab === 'Competitors' ? (
        <CrudPanel {...shared} title="Competitors" testId="business-competitors" listUrl={`/business/competitors?${q}`} createUrl="/business/competitors" listKey="competitors" emptyText="No competitors tracked yet."
          fields={[{ key: 'name', label: 'Competitor' }, { key: 'note', label: 'Note' }]}
          submitLabel="Add competitor" deleteUrlPrefix="/business/competitors" renderItem={(c: any) => `${c.name}${c.note ? ` — ${c.note}` : ''}`} />
      ) : null}
    </section>
  );
}

/** Attendance is marked per staff member: POST /business/staff/:id/attendance. */
function AttendanceTab({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: SectionProps) {
  const email = userEmail ?? 'local@device.local';
  const [staff, setStaff] = useState<any[]>([]);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [marked, setMarked] = useState<string | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/business/staff?user_email=${encodeURIComponent(email)}`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) setError(body?.error?.message ?? 'Staff load nahi ho saka.');
      else setStaff(extractList(body, 'staff'));
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, email, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function mark(id: string, status: string) {
    const doFetch = fetchFn ?? fetch;
    try {
      const res = await doFetch(`${baseUrl}/business/staff/${encodeURIComponent(id)}/attendance`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ user_email: email, date, status }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) setError(body?.error?.message ?? 'Attendance mark nahi ho saka.');
      else setMarked(`${status} marked for ${date}.`);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  return (
    <div data-testid="business-attendance">
      <h3>Attendance</h3>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {marked ? <p>{marked}</p> : null}
      <label>
        Date
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      {staff.length === 0 && !loading ? <p>No staff yet — add staff on the Staff tab first.</p> : null}
      <ul>
        {staff.map((s: any) => (
          <li key={String(s.id)}>
            {s.name} — {s.role ?? ''}
            <button type="button" onClick={() => void mark(String(s.id), 'present')}>Present</button>
            <button type="button" onClick={() => void mark(String(s.id), 'absent')}>Absent</button>
            <button type="button" onClick={() => void mark(String(s.id), 'leave')}>Leave</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default BusinessSection;

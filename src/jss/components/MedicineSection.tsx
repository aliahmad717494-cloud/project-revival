// @ts-nocheck
/**
 * Medicine section (Track S4, G62/G64; S2 contract).
 *
 *   POST /api/v1/medicine   { user_email, name, dose, times }
 *   GET  /api/v1/medicine/due   (due in the next 60 min or overdue today)
 *   POST /api/v1/medicine/:id/taken
 *
 * HONESTY: this is a reminder list, not medical advice. Doses are shown
 * only when the app is opened — there is no background push on the web.
 */
import { CrudPanel, ReadPanel, type SectionProps } from './_shared/SectionKit';
import { getApiBaseUrl } from '../modules/config';

export interface MedicineSectionProps extends SectionProps {}

export function MedicineSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: MedicineSectionProps) {
  const email = userEmail ?? 'local@device.local';
  return (
    <section aria-label="Medicine" data-testid="medicine-section">
      <h2>Medicine</h2>
      <p>Medicine reminders — a list only, not medical advice.</p>
      <ReadPanel
        userEmail={email} baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} skipInitialLoad={skipInitialLoad}
        title="Due now" testId="medicine-due"
        url={`/medicine/due?user_email=${encodeURIComponent(email)}`} listKey="medicine"
        emptyText="No medicine due right now."
        renderItem={(m: any) => `${m.name} — ${m.dose ?? ''}${m.times ? ` at ${m.times}` : ''}`}
      />
      <CrudPanel
        userEmail={email} baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} skipInitialLoad={skipInitialLoad}
        title="All medicines" testId="medicine-all"
        listUrl={`/medicine?user_email=${encodeURIComponent(email)}`} createUrl="/medicine"
        listKey="medicine" emptyText="Koi medicine nahi hai."
        fields={[
          { key: 'name', label: 'Medicine name', placeholder: 'Panadol' },
          { key: 'dose', label: 'Dose', placeholder: '1 tablet' },
          { key: 'times', label: 'Times', placeholder: '08:00, 20:00' },
        ]}
        submitLabel="Add medicine" deleteUrlPrefix="/medicine"
        actions={[{ label: 'Mark taken', urlFor: (m: any) => `/medicine/${encodeURIComponent(String(m.id))}/taken` }]}
        renderItem={(m: any) => `${m.name} — ${m.dose ?? ''}${m.times ? ` at ${m.times}` : ''}${m.taken ? ' — taken' : ''}`}
      />
    </section>
  );
}

export default MedicineSection;

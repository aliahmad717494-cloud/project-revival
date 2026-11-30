// @ts-nocheck
/**
 * Birthdays section — family birthdays (Track S4, N2).
 *
 *   POST/GET /api/v1/birthdays          { user_email, name, month_day (MM-DD), relation }
 *   (responses carry monthDay; upcoming returns { upcoming, note })
 *   GET    /api/v1/birthdays/upcoming?days=3
 *   DELETE /api/v1/birthdays/:id
 *
 * HONESTY: reminders surface only when the app is opened — there is no
 * background push on the web. Upcoming covers today and the next 3 days.
 */
import { CrudPanel, ReadPanel, type SectionProps } from './_shared/SectionKit';
import { getApiBaseUrl } from '../modules/config';
import { FeatureDisabledNotice, useFeatureVisibility } from './tools/s3-shared';


export interface BirthdaysSectionProps extends SectionProps {}

/**
 * Render one birthday without ever printing the literal string
 * "undefined": the server returns `monthDay` (never `date`) and
 * `relation` is null when none was entered, so both must be guarded.
 * No relation → just the name and its date, with no relation suffix.
 */
export function birthdayLabel(b: any) {
  const day = b?.monthDay ?? b?.month_day ?? b?.date ?? '';
  const relation = typeof b?.relation === 'string' && b.relation.trim() !== '' && b.relation !== 'undefined'
    ? ` (${b.relation})`
    : '';
  return `${b?.name ?? ''}${day ? ` — ${day}` : ''}${relation}`;
}

export function BirthdaysSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: BirthdaysSectionProps) {
  const email = userEmail ?? 'local@device.local';
  // Patch-applier (26 Nov 2026, D2 handoff): gate on the visible list (key seeded per (d)).
  const visibility = useFeatureVisibility('tool_birthday_reminder', 'Birthday Reminder', { fetchFn, baseUrl, userEmail, skipInitialLoad });
  return (
    <section aria-label="Birthdays" data-testid="birthdays-section">
      <h2>Birthdays</h2>
      <p>Family birthdays — upcoming birthdays show 2–3 days before and on the day.</p>
      {visibility.blocked && visibility.message ? (
        <FeatureDisabledNotice message={visibility.message} />
      ) : null}
      {visibility.blocked ? null : (
      <>
      <ReadPanel
        userEmail={email} baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} skipInitialLoad={skipInitialLoad}
        title="Upcoming birthdays" description="Today and the next 3 days."
        testId="birthdays-upcoming" url={`/birthdays/upcoming?days=3&user_email=${encodeURIComponent(email)}`}
        listKey="upcoming" emptyText="No birthdays in the next 3 days."
        renderItem={(b: any) => birthdayLabel(b)}
      />
      <CrudPanel
        userEmail={email} baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} skipInitialLoad={skipInitialLoad}
        title="All birthdays" testId="birthdays-all"
        listUrl={`/birthdays?user_email=${encodeURIComponent(email)}`} createUrl="/birthdays"
        listKey="birthdays" emptyText="Koi birthday nahi hai."
        fields={[
          { key: 'name', label: 'Name', placeholder: 'Ammi, Abu, …' },
          { key: 'month_day', label: 'Month & day (MM-DD)', placeholder: '03-14' },
          { key: 'relation', label: 'Relation', placeholder: 'Mother, brother, …' },
        ]}
        submitLabel="Add birthday"
        deleteUrlPrefix="/birthdays"
        renderItem={(b: any) => birthdayLabel(b)}
      />
      </>
      )}
    </section>
  );
}

export default BirthdaysSection;

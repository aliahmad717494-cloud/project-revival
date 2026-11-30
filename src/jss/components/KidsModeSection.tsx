// @ts-nocheck
/**
 * Kids mode settings (Track S4, G28; settings area).
 *
 *   PUT /api/v1/me/settings   { kids_mode, content_level }
 *
 * The settings endpoint exists (server/lib/users.js). The kids_mode /
 * content_level fields are new — if the server does not store them yet
 * the panel reports the save result honestly. Kids mode limits content
 * to the chosen level and hides adult/business panels; it is not a
 * parental-control lock — a child can turn it off from this same screen.
 */
import { SettingsFormPanel, type SectionProps } from './_shared/SectionKit';
import { getApiBaseUrl } from '../modules/config';


export interface KidsModeSectionProps extends SectionProps {}

export function KidsModeSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: KidsModeSectionProps) {
  return (
    <section aria-label="Kids mode" data-testid="kids-mode-section">
      <h2>Kids Mode</h2>
      <p>Simple, family-friendly answers. It is not a lock.</p>
      <SettingsFormPanel
        userEmail={userEmail} baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} skipInitialLoad={skipInitialLoad}
        title="Kids mode settings" testId="kids-mode-form"
        loadUrl="/me" saveUrl="/me/settings"
        fields={[
          { key: 'kids_mode', label: 'Kids mode on', type: 'checkbox' },
          { key: 'content_level', label: 'Content level', options: ['standard', 'strict'] },
        ]}
        submitLabel="Save kids mode settings"
        savedText="Saved. Kids mode applies from your next message."
      />
    </section>
  );
}

export default KidsModeSection;

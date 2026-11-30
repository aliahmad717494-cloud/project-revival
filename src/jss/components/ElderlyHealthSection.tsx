// @ts-nocheck
/**
 * Elderly health section (Track S4, G64 + H3-59; S2 contract).
 *
 *   POST /api/v1/health/logs    { user_email, kind, value, date?, source? }
 *   GET  /api/v1/health/summary?user_email=&range=7d|30d
 *
 * Health logs are user-entered readings (blood pressure, sugar, …).
 * Doctor visits are local entries on this device only — they are not
 * synced to the server. Nothing here is medical advice.
 */
import { useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { CrudPanel, ReadPanel, type SectionProps } from './_shared/SectionKit';

export interface ElderlyHealthSectionProps extends SectionProps {}

interface Visit { name: string; date: string; note: string; }

export function ElderlyHealthSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: ElderlyHealthSectionProps) {
  const email = userEmail ?? 'local@device.local';
  const [visits, setVisits] = useState<Visit[]>([]);
  const [vName, setVName] = useState('');
  const [vDate, setVDate] = useState('');
  const [vNote, setVNote] = useState('');

  return (
    <section aria-label="Elderly health" data-testid="elderly-health-section">
      <h2>Elderly Health</h2>
      <p>Health logs for elderly family members. This is not medical advice.</p>
      <ReadPanel
        userEmail={email} baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} skipInitialLoad={skipInitialLoad}
        title="Health summary" testId="health-summary"
        url={`/health/summary?user_email=${encodeURIComponent(email)}`} listKey="summary"
        emptyText="No health summary yet — add a log below."
        renderItem={(s: any) => `${s.metric ?? s.label}: ${s.value ?? s.latest ?? ''}${s.date ? ` — ${s.date}` : ''}`}
      />
      <CrudPanel
        userEmail={email} baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} skipInitialLoad={skipInitialLoad}
        title="Health logs" testId="health-logs"
        listUrl={`/health/logs?user_email=${encodeURIComponent(email)}`} createUrl="/health/logs"
        listKey="logs" emptyText="Koi health log nahi hai."
        fields={[
          { key: 'kind', label: 'Reading', placeholder: 'Blood pressure, sugar, …' },
          { key: 'value', label: 'Value', placeholder: '120/80' },
          { key: 'date', label: 'Date', type: 'date' },
        ]}
        submitLabel="Add health log"
        renderItem={(l: any) => `${l.kind}: ${l.value}${l.date ? ` — ${l.date}` : ''}`}
      />
      <div data-testid="doctor-visits">
        <h3>Doctor visits (this device only)</h3>
        <p>Doctor visits are stored locally on this device only — they are not synced to the server.</p>
        {visits.length === 0 ? <p>No doctor visits recorded.</p> : null}
        <ul>
          {visits.map((v, i) => (
            <li key={i}>{v.name} — {v.date}{v.note ? ` — ${v.note}` : ''}</li>
          ))}
        </ul>
        <label>
          Doctor / clinic
          <input type="text" value={vName} onChange={(e) => setVName(e.target.value)} placeholder="Dr. Ahmed" />
        </label>
        <label>
          Date
          <input type="date" value={vDate} onChange={(e) => setVDate(e.target.value)} />
        </label>
        <label>
          Note
          <input type="text" value={vNote} onChange={(e) => setVNote(e.target.value)} placeholder="Check-up" />
        </label>
        <button type="button" onClick={() => { if (vName.trim()) { setVisits((vs) => [...vs, { name: vName.trim(), date: vDate, note: vNote.trim() }]); setVName(''); setVDate(''); setVNote(''); } }}>
          Add doctor visit
        </button>
      </div>
    </section>
  );
}

export default ElderlyHealthSection;

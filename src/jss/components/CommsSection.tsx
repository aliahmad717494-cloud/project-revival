// @ts-nocheck
/**
 * Comms section (Track S4, H3-41..46,50; S2 contract, server/lib/comms.js).
 *
 *   POST/GET /api/v1/call-notes          { user_email, contact, note }
 *   POST    /api/v1/voicemail/draft      { transcript } -> draft reply text
 *   POST    /api/v1/messages/summarize   { text } -> extractive summary
 *   POST    /api/v1/messages/replies     { text } -> 3 suggestions (labelled)
 *   POST/GET /api/v1/call-transcripts    { user_email, contact, transcript, duration_seconds? }
 *   POST    /api/v1/translate/group      { text, from, to }
 *   POST/GET /api/v1/community-alerts    { user_email?, area, text }
 *
 * Call transcripts are storage only — recording a call is APK-only,
 * never from the web.
 */
import { useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { CalcPanel, CrudPanel, TabBar, type SectionProps } from './_shared/SectionKit';

export interface CommsSectionProps extends SectionProps {}

const TABS = ['Call notes', 'Voicemail', 'Summarizer', 'Smart replies', 'Transcripts', 'Group translate', 'Community alerts'];

export function CommsSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: CommsSectionProps) {
  const [tab, setTab] = useState('Call notes');
  const email = userEmail ?? 'local@device.local';
  const q = `user_email=${encodeURIComponent(email)}`;
  const shared = { userEmail: email, baseUrl, csrfToken, fetchFn, skipInitialLoad };
  return (
    <section aria-label="Communication" data-testid="comms-section">
      <h2>Communication</h2>
      <p>Call notes, voicemail drafts, summaries and translations. Recording a call is APK-only.</p>
      <TabBar tabs={TABS} active={tab} onChange={setTab} />
      {tab === 'Call notes' ? (
        <CrudPanel {...shared} title="Call notes" testId="comms-call-notes" listUrl={`/call-notes?${q}`} createUrl="/call-notes" listKey="notes" emptyText="No call notes yet."
          fields={[{ key: 'contact', label: 'Contact' }, { key: 'note', label: 'Note' }]}
          submitLabel="Add call note" deleteUrlPrefix="/call-notes" renderItem={(n: any) => `${n.contact}: ${n.note}${n.date ? ` — ${n.date}` : ''}`} />
      ) : null}
      {tab === 'Voicemail' ? (
        <CalcPanel {...shared} title="Voicemail draft" description="Paste a voicemail transcript; get a draft reply."
          testId="comms-voicemail" url="/voicemail/draft" submitLabel="Draft reply"
          fields={[{ key: 'transcript', label: 'Voicemail transcript', placeholder: 'Paste the transcript…' }]}
          renderResult={(r: any) => <p>{String(r.draft ?? r.text ?? 'No draft returned.')}</p>} />
      ) : null}
      {tab === 'Summarizer' ? (
        <CalcPanel {...shared} title="Message summarizer" description="Paste a long message; get a short summary." testId="comms-summarizer"
          url="/messages/summarize" submitLabel="Summarize"
          fields={[{ key: 'text', label: 'Message text', placeholder: 'Paste the message…' }]}
          renderResult={(r: any) => <p>{String(r.summary ?? 'No summary returned.')}</p>} />
      ) : null}
      {tab === 'Smart replies' ? (
        <CalcPanel {...shared} title="Smart replies" description="Paste a message; get 3 labelled reply suggestions." testId="comms-smart-replies"
          url="/messages/replies" submitLabel="Suggest replies"
          fields={[{ key: 'text', label: 'Message text', placeholder: 'Paste the message…' }]}
          renderResult={(r: any) => (
            <ul>
              {(Array.isArray(r.suggestions) ? r.suggestions : Array.isArray(r.replies) ? r.replies : []).map((s: any, i: number) => (
                <li key={i}>{typeof s === 'string' ? s : `${s.label ? `${s.label}: ` : ''}${s.text ?? ''}`}</li>
              ))}
            </ul>
          )} />
      ) : null}
      {tab === 'Transcripts' ? (
        <div>
          <p>Call transcripts are storage only — recording is APK-only.</p>
          <CrudPanel {...shared} title="Call transcripts" testId="comms-transcripts" listUrl={`/call-transcripts?${q}`} createUrl="/call-transcripts" listKey="transcripts" emptyText="No call transcripts stored."
            fields={[{ key: 'contact', label: 'Contact' }, { key: 'transcript', label: 'Transcript' }, { key: 'duration_seconds', label: 'Duration (seconds)', type: 'number' }]}
            submitLabel="Save transcript" deleteUrlPrefix="/call-transcripts"
            renderItem={(t: any) => `${t.contact ?? 'Unknown'} — ${t.date ?? ''}${t.summary ? `: ${t.summary}` : ''}`} />
        </div>
      ) : null}
      {tab === 'Group translate' ? (
        <CalcPanel {...shared} title="Group translate" description="Translate a group message." testId="comms-group-translate"
          url="/translate/group" submitLabel="Translate"
          fields={[
            { key: 'text', label: 'Message', placeholder: 'Assalam-o-Alaikum' },
            { key: 'from', label: 'From language', options: ['en', 'ur', 'pa', 'hi', 'ar', 'it'] },
            { key: 'to', label: 'To language', options: ['en', 'ur', 'pa', 'hi', 'ar', 'it'] },
          ]}
          renderResult={(r: any) => <p>{String(r.translation ?? r.translatedText ?? r.text ?? 'No translation returned.')}</p>} />
      ) : null}
      {tab === 'Community alerts' ? (
        <CrudPanel {...shared} title="Community alerts" testId="comms-community-alerts" listUrl={`/community-alerts?${q}`} createUrl="/community-alerts" listKey="alerts" emptyText="No community alerts yet."
          fields={[{ key: 'area', label: 'Area' }, { key: 'text', label: 'Alert' }]}
          submitLabel="Add community alert" deleteUrlPrefix="/community-alerts" renderItem={(a: any) => `${a.text}${a.area ? ` — ${a.area}` : ''}`} />
      ) : null}
    </section>
  );
}

export default CommsSection;

// @ts-nocheck
/**
 * S3 Voice Panel — client sections for the 138-feature round (Track S3).
 *
 * Mount point (see docs/_wiring/s3-manifest.md): App.tsx, main client
 * view, after TranslatorPanel, as <S3VoicePanel baseUrl={getApiBaseUrl()} />.
 * Every section below is honest about what it can and cannot do; the
 * labels are part of the feature, not decoration.
 *
 * Presentation (UI/UX transformation, 23 Nov 2026, Agent B): premium
 * mic interface with status pills and labelled glass cards; the
 * technical capability notes no longer render here — the full notes
 * live in the modules under src/modules/voice/* and their detail
 * belongs in the Admin diagnostics (Agent C). Only two short
 * plain-language lines remain in this panel. Every control, handler
 * and the wake-word engine / detector settings are unchanged.
 *
 * Agent D (23 Nov 2026): the mic status pill, passage select and the
 * sub-card action buttons now use the shared premium-ui primitives
 * (StatusPill, Select, PrimaryButton, SecondaryButton,
 * DestructiveButton). The two unlabeled inline inputs, the
 * accessibility checkboxes and the pf-* grid / list layout stay on
 * premium-forms — no clean primitive mapping.
 */
import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { getMicIndicatorState, subscribeMicIndicator, hardMuteOn, hardMuteOff, HARD_MUTE_LIMIT_NOTE, type MicIndicatorState } from '../modules/voice/mic-indicator';
import { OFFLINE_BANNER, handleConnectivityChange, isBrowserOnline, loadQueue } from '../modules/voice/offline-queue';
import { batteryRemindersDue, lowBatteryMode, readBattery, type BatteryLike } from '../modules/voice/battery';
import { startReelSession, activeReelSession, logReel, endReelSession, reelStats } from '../modules/voice/reel-counter';
import { addVoiceNote, listVoiceNotes, deleteVoiceNote, type VoiceNote } from '../modules/voice/voice-notes';
import { listMedicine, markMedicineTaken, listDoctorVisits, addDoctorVisit, type Medicine, type DoctorVisit } from '../modules/voice/server-clients';
import { pushClipboard, latestClipboard } from '../modules/voice/server-clients';
import { ACCESSIBILITY_MODES, loadAccessibilityModes, setAccessibilityMode, type AccessibilityModeId } from '../modules/accessibility/modes';
import { SPEED_READING_PASSAGES, measureWpm, countWords } from '../modules/voice/speed-reading-coverage';
import { describeScreen } from '../modules/voice/screen-photo-barcode';
import { DestructiveButton, PrimaryButton, SecondaryButton, Select, StatusPill } from './_shared/premium-ui';
import './_shared/premium-forms.css';

export interface S3VoicePanelProps {
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

export default function S3VoicePanel({ baseUrl = getApiBaseUrl(), fetchFn }: S3VoicePanelProps) {
  const doFetch = fetchFn ?? fetch;
  const [mic, setMic] = useState<MicIndicatorState>(() => getMicIndicatorState());
  const [online, setOnline] = useState<boolean>(() => isBrowserOnline());
  const [banner, setBanner] = useState<string | null>(() => (isBrowserOnline() ? null : OFFLINE_BANNER));
  const [battery, setBattery] = useState<BatteryLike | null>(null);
  const [batteryMsg, setBatteryMsg] = useState<string | null>(null);
  const [notes, setNotes] = useState<VoiceNote[]>(() => listVoiceNotes());
  const [noteText, setNoteText] = useState('');
  const [reel, setReel] = useState(() => activeReelSession());
  const [medicines, setMedicines] = useState<Medicine[] | null>(null);
  const [medicineError, setMedicineError] = useState<string | null>(null);
  const [visits, setVisits] = useState<DoctorVisit[]>(() => listDoctorVisits());
  const [modes, setModes] = useState(() => loadAccessibilityModes());
  const [clipboardText, setClipboardText] = useState('');
  const [clipboardMsg, setClipboardMsg] = useState<string | null>(null);
  const [screenDescription, setScreenDescription] = useState<string | null>(null);
  const [passageId, setPassageId] = useState(SPEED_READING_PASSAGES[0].id);
  const [readStartedAt, setReadStartedAt] = useState<number | null>(null);
  const [wpm, setWpm] = useState<number | null>(null);

  useEffect(() => subscribeMicIndicator(setMic), []);

  useEffect(() => {
    const onOnline = () => { const c = handleConnectivityChange(true); setOnline(true); setBanner(c.banner); };
    const onOffline = () => { const c = handleConnectivityChange(false); setOnline(false); setBanner(c.banner); };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => { window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    readBattery().then((b) => {
      if (cancelled || !b) return;
      setBattery(b);
      const due = batteryRemindersDue(b, []);
      if (due.length > 0) setBatteryMsg(due[0].message);
    });
    return () => { cancelled = true; };
  }, []);

  async function refreshMedicines() {
    const res = await listMedicine(doFetch, baseUrl);
    if (res.ok && res.data) { setMedicines(res.data); setMedicineError(null); }
    else if (res.error === 'server_route_missing') { setMedicines(null); setMedicineError('Medicine store is not on this server yet — the manager is wired and waiting for the server route.'); }
    else { setMedicines(null); setMedicineError('Could not reach the medicine store.'); }
  }

  const lowBattery = battery ? lowBatteryMode(battery) : null;
  const stats = reel ? reelStats(reel) : null;
  const micStatus = mic.hardMuted ? { label: 'Muted', tone: 'error' as const } : mic.capturing ? { label: 'Listening', tone: 'success' as const } : { label: 'Mic off', tone: 'idle' as const };

  return (
    <section aria-label="Voice features" className="panel pf-card">
      <h2>Voice features</h2>
      <p className="pf-lede">Some features work offline; live answers need internet.</p>
      <p className="pf-lede">Voice match is a convenience, not a security check.</p>

      <div role="status" aria-live="polite" className="pf-card pf-status-strip" style={{ marginTop: 14 }}>
        <StatusPill tone={micStatus.tone}>{micStatus.label}</StatusPill>
        <span>{mic.label}</span>
        {mic.hardMuted && <small className="pf-hint">{HARD_MUTE_LIMIT_NOTE}</small>}
        <SecondaryButton onClick={() => { if (mic.hardMuted) hardMuteOff(); else hardMuteOn(); }}>
          {mic.hardMuted ? 'Unmute mic (tap)' : 'Hard mute mic'}
        </SecondaryButton>
      </div>

      {!online && banner && <div role="alert" className="pf-error">{banner}</div>}
      {online && loadQueue().length > 0 && <div role="status" className="pf-notice">Back online — {loadQueue().length} queued action(s) waiting to sync.</div>}

      {lowBattery?.active && <div role="status" className="pf-notice">{lowBattery.label}</div>}
      {batteryMsg && <div role="status" className="pf-notice">{batteryMsg}</div>}

      <div className="pf-voice-grid">
        <div className="pf-card">
          <h3>Reel counter</h3>
          {!reel && <SecondaryButton onClick={() => setReel(startReelSession())}>Start reel session</SecondaryButton>}
          {reel && stats && (
            <>
              <p>Total reels: {stats.total} · Time: {Math.floor(stats.seconds / 60)}m {stats.seconds % 60}s</p>
              <ul className="pf-list">{stats.perTopic.map((t) => <li key={t.topic} className="pf-row"><span className="pf-row-main">{t.topic}: {t.count} ({t.percent}%)</span></li>)}</ul>
              <div className="pf-actions">
                <SecondaryButton onClick={() => setReel(logReel() ?? activeReelSession())}>+1 reel</SecondaryButton>
                <SecondaryButton onClick={() => { endReelSession(); setReel(null); }}>End session</SecondaryButton>
              </div>
            </>
          )}
        </div>

        <div className="pf-card">
          <h3>Voice notes</h3>
          <div className="pf-actions">
            <input className="pf-input" style={{ flex: 1, minWidth: 160 }} value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Speak or type a note…" aria-label="New note" />
            <PrimaryButton onClick={() => { const n = addVoiceNote(noteText); if (n) { setNotes(listVoiceNotes()); setNoteText(''); } }}>Save note</PrimaryButton>
          </div>
          <ul className="pf-list">{notes.map((n) => <li key={n.id} className="pf-row"><span className="pf-row-main">{n.text}</span><DestructiveButton className="small-btn pf-btn-danger" onClick={() => { deleteVoiceNote(n.id); setNotes(listVoiceNotes()); }}>Delete</DestructiveButton></li>)}</ul>
        </div>

        <div className="pf-card">
          <h3>Medicine + doctor visits</h3>
          <div className="pf-actions">
            <SecondaryButton onClick={refreshMedicines}>Load medicines</SecondaryButton>
          </div>
          {medicineError && <p className="pf-error">{medicineError}</p>}
          {medicines && <ul className="pf-list">{medicines.map((m) => <li key={m.id} className="pf-row"><span className="pf-row-main">{m.name} {m.dose}</span><SecondaryButton className="small-btn" onClick={async () => { await markMedicineTaken(doFetch, m.id, baseUrl); refreshMedicines(); }}>Taken</SecondaryButton></li>)}</ul>}
          <ul className="pf-list">{visits.map((v) => <li key={v.id} className="pf-row"><span className="pf-row-main">{v.doctor}<span className="pf-row-sub">{v.date} {v.notes}</span></span></li>)}</ul>
          <div className="pf-actions">
            <SecondaryButton onClick={() => { const v = addDoctorVisit({ doctor: 'Doctor', date: new Date().toISOString().slice(0, 10), notes: '' }); setVisits(listDoctorVisits()); void v; }}>Add today’s visit (edit details in the list)</SecondaryButton>
          </div>
        </div>

        <div className="pf-card">
          <h3>Accessibility modes</h3>
          {ACCESSIBILITY_MODES.map((m) => (
            <label key={m.id} className="pf-field" style={{ marginTop: 10 }}>
              <span>
                <input type="checkbox" checked={modes[m.id]} onChange={(e) => setModes(setAccessibilityMode(m.id as AccessibilityModeId, e.target.checked))} /> {m.label}
              </span>
              <small>{m.description} {m.scopeNote}</small>
            </label>
          ))}
        </div>

        <div className="pf-card">
          <h3>Universal clipboard</h3>
          <div className="pf-actions">
            <input className="pf-input" style={{ flex: 1, minWidth: 160 }} value={clipboardText} onChange={(e) => setClipboardText(e.target.value)} placeholder="Text to sync…" aria-label="Clipboard text" />
            <SecondaryButton onClick={async () => { const r = await pushClipboard(doFetch, clipboardText, baseUrl); setClipboardMsg(r.ok ? 'Synced to your server.' : r.error === 'server_route_missing' ? 'Clipboard route is not on this server yet.' : 'Could not sync.'); }}>Sync</SecondaryButton>
            <SecondaryButton onClick={async () => { const r = await latestClipboard(doFetch, baseUrl); if (r.ok && r.data) setClipboardText(r.data.text); else setClipboardMsg(r.error === 'server_route_missing' ? 'Clipboard route is not on this server yet.' : 'Nothing to fetch.'); }}>Fetch latest</SecondaryButton>
          </div>
          {clipboardMsg && <p className="pf-notice">{clipboardMsg}</p>}
        </div>

        <div className="pf-card">
          <h3>What is on my screen?</h3>
          <div className="pf-actions">
            <SecondaryButton onClick={() => {
              const els = [...document.querySelectorAll('h1,h2,h3,button,input,select,a')].map((el) => ({
                tag: el.tagName.toLowerCase(),
                text: (el as HTMLElement).innerText ?? el.textContent ?? '',
                visible: !!(el as HTMLElement).offsetParent || (el as HTMLElement).tagName === 'BODY',
              }));
              setScreenDescription(describeScreen(els));
            }}>Describe this screen</SecondaryButton>
          </div>
          {screenDescription && <p>{screenDescription}</p>}
        </div>

        <div className="pf-card">
          <h3>Speed-reading coach</h3>
          <Select
            label="Passage"
            id="s3-passage"
            value={passageId}
            onChange={(e) => { setPassageId(e.target.value); setWpm(null); setReadStartedAt(null); }}
            aria-label="Passage"
            options={SPEED_READING_PASSAGES.map((p) => ({ value: p.id, label: p.title }))}
          />
          <p>{SPEED_READING_PASSAGES.find((p) => p.id === passageId)?.text}</p>
          <div className="pf-actions">
            <SecondaryButton onClick={() => { setReadStartedAt(Date.now()); setWpm(null); }}>Start reading</SecondaryButton>
            <SecondaryButton onClick={() => {
              if (readStartedAt === null) return;
              const passage = SPEED_READING_PASSAGES.find((p) => p.id === passageId)!;
              setWpm(measureWpm(countWords(passage.text), Date.now() - readStartedAt));
            }}>Finished — show my speed</SecondaryButton>
          </div>
          {wpm !== null && <p>Your speed: {wpm} words per minute.</p>}
        </div>
      </div>
    </section>
  );
}

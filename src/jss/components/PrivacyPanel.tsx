// @ts-nocheck
import { useState } from 'react';
import type { AssistantState } from '../lib/types';
import type { LocalDataDeletion } from '../modules/privacy/local-data';

interface Props {
  /** Live assistant state — the listening indicator reads this, never a guess. */
  assistantState: AssistantState;
  micLive: boolean;
  micPermission: string;
  sttSupported: boolean;
  /** Transcripts + assistant replies currently shown on screen (in-memory only). */
  historyCount: number;
  reminderCount: number;
  voiceSampleCount: number;
  errorLogCount: number;
  /** Stops the current listening/speaking session AND the wake-word detector (wired to the app's full mic mute). */
  onStopListening: () => void;
  /** True while hands-free wake-word listening is actually running (detector active, mic open) — even when the assistant state is idle. */
  wakeWordListening: boolean;
  /** Clears on-screen conversation history. Returns how many entries were cleared. */
  onClearHistory: () => number;
  /** Deletes stored local voice data. Returns the real counts deleted. */
  onDeleteLocalData: () => LocalDataDeletion;
  onClose: () => void;
}

const LISTENING_LABEL: Record<AssistantState, string> = {
  idle: 'Not listening — microphone off',
  listening: 'Listening now — microphone live',
  processing: 'Processing what was heard — microphone off',
  speaking: 'Speaking a reply — microphone off',
};

export default function PrivacyPanel({
  assistantState, micLive, micPermission, sttSupported,
  historyCount, reminderCount, voiceSampleCount, errorLogCount,
  onStopListening, wakeWordListening, onClearHistory, onDeleteLocalData, onClose,
}: Props) {
  const [notice, setNotice] = useState<string | null>(null);

  const clearHistory = () => {
    const cleared = onClearHistory();
    setNotice(`Conversation history cleared — ${cleared} entr${cleared === 1 ? 'y' : 'ies'} removed from this screen. History is kept in memory only and was never uploaded.`);
  };

  const deleteData = () => {
    const result = onDeleteLocalData();
    const settingsDeleted = result.settingsV2Deleted + result.adminSettingsV2Deleted + result.clientWakeSettingsV2Deleted;
    setNotice(
      `Local data deleted: ${result.voiceSamplesDeleted} voice sample(s), `
      + `${result.remindersDeleted} local reminder(s), ${result.errorLogEntriesDeleted} error-log entr${result.errorLogEntriesDeleted === 1 ? 'y' : 'ies'}. `
      + (settingsDeleted > 0
        ? `Your saved settings were also deleted (${settingsDeleted} settings store(s)) and will reset to the recommended defaults on next load. `
        : 'No saved settings stores existed to delete. ')
      + (result.contactsDeleted > 0 ? `${result.contactsDeleted} contact(s) deleted. ` : '')
      + (result.profilesDeleted > 0 ? `${result.profilesDeleted} saved profile(s) deleted. ` : '')
      + (result.conversationTurnsDeleted > 0 ? `${result.conversationTurnsDeleted} stored conversation turn(s) deleted. ` : ''),
    );
  };

  return (
    <aside className="settings-panel privacy-panel" aria-label="Privacy panel">
      <div className="settings-head">
        <h2>Privacy</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close privacy panel">✕</button>
      </div>

      <section className="admin-section">
        <h3>Listening indicator</h3>
        <p className="engine-status" aria-live="polite">
          <span className={`dot ${micLive || assistantState === 'listening' ? 'live' : ''}`} aria-hidden />{' '}
          <strong>{LISTENING_LABEL[assistantState]}</strong>
        </p>
        <p className="privacy-note">
          The microphone is live only while the dot is green.
        </p>
        <div className="admin-actions">
          <button className="btn" onClick={onStopListening} disabled={assistantState === 'idle' && !wakeWordListening}>
            ■ Stop listening now
          </button>
        </div>
        <p className="privacy-note">
          Stop fully mutes the microphone for this session: it ends the current listening session and stops wake-word detection too.
        </p>
      </section>

      <section className="admin-section">
        <h3>Microphone permission</h3>
        <ul className="privacy-list">
          <li>Microphone permission: <strong>{micPermission}</strong></li>
          <li>Speech recognition: <strong>{sttSupported ? 'supported in this browser' : 'not supported in this browser'}</strong></li>
          <li>
            The microphone is requested only when you tap Start Listening, or when wake-word
            listening starts.
          </li>
        </ul>
      </section>

      <section className="admin-section">
        <h3>What leaves this device — and what does not</h3>
        <ul className="privacy-list">
          <li>
            <strong>Wake-word detection runs on this device only.</strong>
          </li>
          <li>
            <strong>Speech recognition and voice output use your browser&apos;s own speech services.</strong>
          </li>
          <li>
            <strong>This app itself uploads no audio anywhere.</strong>
          </li>
          <li>
            Settings, local reminders and the error log stay on this device only (localStorage).
          </li>
        </ul>
      </section>

      <section className="admin-section">
        <h3>Your data on this device</h3>
        <ul className="privacy-list">
          <li>Conversation history on screen: <strong>{historyCount} entr{historyCount === 1 ? 'y' : 'ies'}</strong> (memory only — never stored, never uploaded)</li>
          <li>Voice audio samples stored by this app: <strong>{voiceSampleCount}</strong> (optional first-run calibration recordings, on this device only — never training data, never uploaded)</li>
          <li>Local reminders stored: <strong>{reminderCount}</strong></li>
          <li>Error-log entries stored: <strong>{errorLogCount}</strong></li>
        </ul>
        <div className="admin-actions">
          <button className="btn" onClick={clearHistory} disabled={historyCount === 0}>
            Clear conversation history
          </button>
          <button className="btn" onClick={deleteData} disabled={voiceSampleCount + reminderCount + errorLogCount === 0}>
            Delete local voice samples &amp; stored data
          </button>
        </div>
        <p className="privacy-note">
          Delete really deletes the stored samples, reminders, error-log entries, settings, conversation, contacts and profiles — they reset to the recommended defaults on next load.
        </p>
        {notice && <p className="notice notice-ok" role="status">{notice}</p>}
      </section>
    </aside>
  );
}

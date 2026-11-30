// @ts-nocheck
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import ScrollReveal from './ScrollReveal';
import type { LanguageChoice, VoiceSettings } from '../lib/types';
import { LANGUAGE_LABELS, speechLocale } from '../lib/types';
import { describeVoiceChoice } from '../modules/text-to-speech/voices';
import { describeSttCapability } from '../modules/speech-to-text/locales';
import { describeTtsCapability } from '../modules/text-to-speech/locales';
import {
  applyClientWakePreset,
  loadClientWakeSettings,
  presetValues,
  relinkD2ToNoiseFilter,
  restoreRecommendedDefaults,
  updateClientD2Settings,
  updateClientWakeSettings,
  WAKE_PRESETS,
  type ClientWakeSettings,
} from '../modules/settings/client-wake-settings';
import {
  loadSettings, saveSettings, type VoiceSettingsV2,
} from '../modules/settings/settings';
import {
  DEFAULT_VAD_SETTINGS,
  outcomeValue,
  takeValidationNotices,
  validateContinuousTimeoutSec,
  validateLanguage,
  validateMicGain,
  validateSpeechRate,
  validateVolume,
  type ValidationNotice,
} from '../modules/settings/validation';
import {
  applyProfile, createProfile, deleteProfile, getActiveProfile, listProfiles,
  renameProfile, snapshotCurrentClientSettings,
} from '../modules/settings/profiles';
import type { AdminEnforced, AdminRecommended, WakeWordProviderId } from '../modules/settings/admin-settings';
import {
  addPhrase,
  disablePhrase,
  enablePhrase,
  loadPhraseRegistry,
  removePhrase,
  resolveRegistryStatus,
  setPrimaryPhrase,
  subscribePhraseRegistry,
  verifyPhraseModel,
  type PhraseRegistry,
} from '../modules/wake-word/phrase-registry';
import type { AppliedWakeConfig } from '../modules/wake-word/types';
import type { WakeWordRuntimeState } from '../modules/wake-word/engine-state';
import type { DetectorEvent } from '../modules/wake-word/detector-events';
import {
  agcCounteractsGainNote, micGainWarningText,
} from '../modules/audio/mic-chain';
import {
  analyserRmsDbfs, isEchoSuspect,
  type BargeInState,
} from '../modules/audio/vad';
import { EXTENDED_LANGUAGE_IDS, LANGUAGE_REGISTRY, isLanguageId, type ExtendedLanguageId } from '../modules/language/registry';
import { STOP_PHRASES } from '../modules/command-engine/language-patterns';
import { LOCAL_CAPABILITIES_EN } from '../modules/ai/provider';
import type { AiProviderConfig } from '../modules/settings/admin-settings';
import {
  addContact, DEFAULT_DIALLING_CODE, displayPhone, listContacts, removeContact,
} from '../modules/contacts/contacts';
import { listCalibrationSamples } from '../modules/setup/calibration-samples';
import type { PipelineStageSnapshot } from '../modules/diagnostics/stages';
import {
  deriveCalibrationGainSuggestion,
} from '../modules/setup/calibration-suggestion';
import { describeApiBase, getStoredBackendUrl, setStoredBackendUrl } from '../modules/config';
import './_shared/premium-forms.css';
import type { TtsStatus } from '../modules/text-to-speech/browser-provider';
import AiChatPanel from './AiChatPanel';
import PermissionsSection from './PermissionsSection';
import ClientFeedbackForm from './ClientFeedbackForm';
import ClientSubscriptionSection from './ClientSubscriptionSection';
import { ReferralSection } from './ReferralSection';
import BusinessAutomationCreator from './BusinessAutomationCreator';
import ThemePicker from './ThemePicker';
import VoicePicker from './VoicePicker';
import TxsConnectionSection from './TxsConnectionSection';

export type ClientPanelSettings = VoiceSettings & Partial<VoiceSettingsV2>;

interface Props {
  settings: ClientPanelSettings;
  onChange: (next: VoiceSettingsV2) => void;
  onClose: () => void;
  availableVoices: SpeechSynthesisVoice[];
  micPermission: string;
  sttSupported: boolean;
  activeWakePhrase: string;
  onOpenAdmin: () => void;
  /** Server-verified admin — the "Open Admin Panel" button renders only for admins (unified dashboard). */
  isAdmin?: boolean;
  onReplaySetup: () => void;
  clientWake?: ClientWakeSettings;
  wakeRuntime?: WakeWordRuntimeState;
  detectorEvents?: DetectorEvent[];
  micLive?: boolean;
  micMuted?: boolean;
  providerId?: WakeWordProviderId;
  liveApplied?: AppliedWakeConfig | null;
  handsFreeOn?: boolean;
  /** Waveform analyser (PRE-gain tap — shows what the mic hears). */
  analyser?: AnalyserNode | null;
  /** Per-field live-apply source labels (four-way precedence). */
  liveSources?: Record<string, string>;
  adminRecommended?: AdminRecommended | null;
  adminEnforced?: AdminEnforced | null;
  /** S9 pipeline stage snapshots (empty = no data, never success). */
  stages?: PipelineStageSnapshot[] | null;
  onExportDiagnostics?: (opts: { includeContacts: boolean; includeConversation: boolean }) => void;
  /** Conversation persistence (Q12: in-memory by default, opt-in). */
  conversationTurns?: number;
  conversationPersisted?: boolean;
  onConversationPersistChange?: (enabled: boolean) => void;
  onClearConversation?: () => void;
  aiProvider?: AiProviderConfig | null;
  /** Latest barge-in energy state (App feeds the analyser into BargeInDetector). */
  bargeInState?: BargeInState | null;
  ttsStatus?: TtsStatus | null;
  /** Last barge-in echo-suspect flag (diagnostics only — never blocks). */
  lastBargeInEchoSuspect?: boolean | null;
  /** Admin-assigned chat user email (Stream 6 — no accounts; the email is
   *  the identity the chat server counts per-user limits against). */
  chatUserEmail?: string | null;
  /** Stream 5: mockable fetch for the ThemePicker account save (defaults to global fetch). */
  fetchFn?: typeof fetch;
  /**
   * Phase 6 — Settings drawer deep-link: when set, the panel scrolls
   * to this section number on mount (14 = AI Chat, from the menu's
   * AI Chat item). Null = open at the top.
   */
  focusSection?: number | null;
}

const PREV_SETTINGS_KEY = 'ali-ai-voice-agent.previous-settings.v1';

/** Plain-language preset summaries for the client panel. The module's
 *  own preset descriptions carry detector numbers (thresholds, recorded-
 *  clip statistics) that are not shown to normal users — see Agent C's
 *  Admin Panel for the full detail. */
const PRESET_BLURBS: Record<string, string> = {
  strict: 'Fewer false triggers — needs a clearer, closer “Hey Ali”.',
  balanced: 'The tested defaults.',
  responsive: 'Easier to trigger — catches quieter or farther “Hey Ali”, with more false triggers.',
};

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  // Glass panels (23 Nov 2026): every client section enters via
  // <ScrollReveal> (0.5s easeOut = MOTION durationMs) inside the
  // glass root; the section itself is a glass card in styles.css.
  return (
    <ScrollReveal>
      <section id={`settings-section-${n}`} className="client-section" aria-label={`${n}. ${title}`}>
        <h3>{n}. {title}</h3>
        {children}
      </section>
    </ScrollReveal>
  );
}

function Live({ label, value, source }: { label: string; value: string; source?: string }) {
  return (
    <p className="live-row"><span>{label}:</span> <strong>{value}</strong>{source ? <small className="live-source"> · live: {source}</small> : null}</p>
  );
}

/** Client view: validation notices that name detector internals
 *  (flatness / modulation / dBFS / threshold numbers, recorded-clip
 *  statistics) are not shown to normal users — the notice history
 *  itself is untouched and the Admin Panel still shows the full text.
 *  Enforced / rejected notices always show: they are the admin-bound
 *  signal, and the panel also renders the plain lock note next to
 *  the affected control. */
const TECHNICAL_NOTICE = /flatness|modulation|dBFS|detection threshold|threshold 0\.|28\/28|11\/41|8\/41|10\/41|17\/41|27\/28|0\/21|0\.02793|0\.117|0\.00304|2\.153|tighter than recommended/i;

function Notices({ notices, field }: { notices: ValidationNotice[]; field?: string }) {
  const shown = (field ? notices.filter((n) => n.field === field || n.field.startsWith(`${field}.`) || n.field.startsWith(field)) : notices)
    .filter((n) => n.kind === 'enforced' || n.kind === 'rejected'
      || (!TECHNICAL_NOTICE.test(n.message)
        && !TECHNICAL_NOTICE.test(n.requested ?? '')
        && !TECHNICAL_NOTICE.test(n.applied ?? '')));
  if (shown.length === 0) return null;
  return (
    <ul className="notice-list" role="status">
      {shown.map((n, i) => (
        <li key={`${n.at}-${i}`} className={`notice-line notice-${n.kind}`}>
          <strong>{n.kind === 'warning' ? 'Warning' : n.kind === 'enforced' ? 'Enforced' : n.kind === 'rejected' ? 'Not applied' : n.kind}:</strong>{' '}
          {n.message}
          {n.requested ? <> (you asked {n.requested})</> : null}
          {n.applied ? <> — applied: {n.applied}</> : null}
        </li>
      ))}
    </ul>
  );
}

function Toggle({ on, onClick, label, disabled }: { on: boolean; onClick: () => void; label: string; disabled?: boolean }) {
  return (
    <button
      className={`switch ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label}
      onClick={onClick} disabled={disabled}
    >
      <span className="knob" />
    </button>
  );
}

/** A D2 number field that commits on blur/Enter (typing is never clamped mid-keystroke).
 *  C-44: min/max encode the §3 VALIDATION ranges (wider than the old clamp
 *  ranges) — an out-of-range value produces the validator's warning /
 *  enforcement notice, never a browser-refused keystroke. */
function D2NumberField({ label, value, step, min, max, onCommit, hint, disabled }: {
  label: string; value: number; step: number; min: number; max: number;
  onCommit: (next: number) => void; hint: string; disabled?: boolean;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  const commit = () => {
    const parsed = parseFloat(text);
    if (Number.isFinite(parsed)) onCommit(parsed);
    else setText(String(value));
  };
  return (
    <label className="field d2-field">
      <span>{label}</span>
      <input
        type="number" step={step} min={min} max={max} value={text} disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        aria-label={label}
      />
      <small>{hint}</small>
    </label>
  );
}

export default function SettingsPanel({
  settings, onChange, onClose, availableVoices, micPermission, sttSupported,
  activeWakePhrase, onOpenAdmin, isAdmin = false, onReplaySetup, clientWake, wakeRuntime,
  detectorEvents, micLive, micMuted, providerId, liveApplied, handsFreeOn,
  analyser, liveSources, adminRecommended, adminEnforced, stages,
  onExportDiagnostics, conversationTurns, conversationPersisted,
  onConversationPersistChange, onClearConversation, aiProvider, bargeInState,
  ttsStatus, lastBargeInEchoSuspect, chatUserEmail, fetchFn, focusSection,
}: Props) {
  const sttCapability = describeSttCapability(sttSupported, settings.language);
  const [registry, setRegistry] = useState<PhraseRegistry>(() => loadPhraseRegistry());
  const [newPhrase, setNewPhrase] = useState('');
  const [registryMsg, setRegistryMsg] = useState<string | null>(null);
  const [verifying, setVerifying] = useState<string | null>(null);
  // Validation notices (S1): drained into the panel + history — never silent.
  const [notices, setNotices] = useState<ValidationNotice[]>(() => takeValidationNotices());
  const [profileTick, setProfileTick] = useState(0);
  const [contactTick, setContactTick] = useState(0);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [newProfileName, setNewProfileName] = useState('');
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [prevSavedAt, setPrevSavedAt] = useState<number | null>(() => {
    try {
      const raw = localStorage.getItem(PREV_SETTINGS_KEY);
      return raw ? (JSON.parse(raw) as { at?: number }).at ?? null : null;
    } catch { return null; }
  });
  // Mic test + guided calibration (section 2).
  const [calStep, setCalStep] = useState(0);
  const [noiseRms, setNoiseRms] = useState<number | null>(null);
  const [voiceRms, setVoiceRms] = useState<number | null>(null);
  const [wakeSamples, setWakeSamples] = useState(0);
  const [calMsg, setCalMsg] = useState<string | null>(null);
  const [sampling, setSampling] = useState<'noise' | 'voice' | null>(null);
  const samplingRef = useRef(false);
  // Contacts (section 11).
  const [newContactName, setNewContactName] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [contactMsg, setContactMsg] = useState<string | null>(null);
  // Stop phrases (section 9) — editable text, comma-separated.
  const [stopText, setStopText] = useState((settings.stopPhrases ?? ['stop', 'bas', 'ruk jao']).join(', '));
  // Backend URL (section 10, §AK Stream 3) — the hosted backend this
  // app talks to. Stored on this device only, never in source.
  const [backendUrlText, setBackendUrlText] = useState(() => getStoredBackendUrl() ?? '');
  const [backendUrlMsg, setBackendUrlMsg] = useState<string | null>(null);
  const [backendEffective, setBackendEffective] = useState(() => describeApiBase());

  useEffect(() => subscribePhraseRegistry(() => setRegistry(loadPhraseRegistry())), []);

  // Phase 6 — deep-link: when the drawer opens with a focus section
  // (menu → AI Chat), scroll that section into view. Instant under
  // reduced motion, smooth otherwise; no-op when the element (or
  // scrollIntoView, e.g. jsdom) is unavailable.
  useEffect(() => {
    if (focusSection === null || focusSection === undefined) return;
    const el = document.getElementById(`settings-section-${focusSection}`);
    if (!el || typeof el.scrollIntoView !== 'function') return;
    const reduced = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }, [focusSection]);

  const refreshNotices = () => setNotices((prev) => [...prev, ...takeValidationNotices()]);
  const refreshStores = () => { refreshNotices(); setProfileTick((t) => t + 1); setContactTick((t) => t + 1); };

  const wake = clientWake ?? loadClientWakeSettings();
  const provider = providerId ?? 'heed';
  const isOww = provider === 'openwakeword';
  const displayRecords = registry.records.map((r) => ({ ...r, status: resolveRegistryStatus(r, provider) }));
  const profiles = listProfiles();
  const activeProfile = getActiveProfile();
  const contacts = listContacts();
  const micGain = settings.micGain ?? 1;
  const vad = wake.vad ?? DEFAULT_VAD_SETTINGS;
  const gainWarning = micGainWarningText(micGain, micGain);
  const agcNote = agcCounteractsGainNote(micGain, settings.autoGainControl ?? true);
  const enforced = adminEnforced ?? null;
  // Diagnostics props (detectorEvents, stages, wakeRuntime details,
  // onExportDiagnostics) still flow through to this component — the
  // client panel no longer renders them; Agent C surfaces them in the
  // Admin Panel. Kept referenced so the contract stays intact.
  void detectorEvents; void stages; void onExportDiagnostics; void liveApplied; void liveSources;
  void profileTick; void contactTick;

  const runRegistryOp = (result: { ok: true } | { ok: false; reason: string }) => {
    setRegistryMsg(result.ok ? 'Done.' : result.reason);
    if (result.ok) setRegistry(loadPhraseRegistry());
  };

  const updateSettings = (patch: Partial<VoiceSettingsV2>) => {
    onChange({ ...settings, ...patch } as VoiceSettingsV2);
    refreshNotices();
  };
  const updateGain = (v: number) => updateSettings({ micGain: outcomeValue('settings.micGain', validateMicGain(v, micGain)) });
  const updateRate = (v: number) => updateSettings({ speechRate: outcomeValue('settings.speechRate', validateSpeechRate(v, settings.speechRate)) });
  const updateVolume = (v: number) => {
    const capped = enforced?.maxVolume !== undefined ? Math.min(v, enforced.maxVolume) : v;
    updateSettings({ volume: outcomeValue('settings.volume', validateVolume(capped, settings.volume)) });
  };
  const updateTimeout = (v: number) => updateSettings({ continuousTimeoutSec: outcomeValue('settings.continuousTimeoutSec', validateContinuousTimeoutSec(v, settings.continuousTimeoutSec ?? 8)) });
  const updateLanguage = (v: string) => {
    const out = validateLanguage(v, settings.language ?? 'en');
    if (out.ok) updateSettings({ language: out.value as LanguageChoice });
    else refreshNotices();
  };

  /** Sample the live mic RMS for 2 s and keep the loudest reading. */
  const sampleRms = (kind: 'noise' | 'voice') => {
    if (!analyser || !micLive) { setCalMsg('Microphone is not live — tap Start Listening first, then test again.'); return; }
    if (samplingRef.current) return;
    samplingRef.current = true;
    setSampling(kind);
    setCalMsg(kind === 'noise' ? 'Stay silent for 2 seconds…' : 'Speak in your normal voice for 2 seconds…');
    const buf = new Float32Array(analyser.fftSize);
    let best = -Infinity;
    const started = Date.now();
    const iv = window.setInterval(() => {
      try {
        analyser.getFloatTimeDomainData(buf);
        const rms = analyserRmsDbfs(buf);
        if (rms > best) best = rms;
      } catch { /* ignore */ }
      if (Date.now() - started >= 2000) {
        window.clearInterval(iv);
        samplingRef.current = false;
        setSampling(null);
        const value = best === -Infinity ? null : best;
        if (kind === 'noise') setNoiseRms(value);
        else setVoiceRms(value);
        setCalMsg(value === null ? 'No audio was measured — check the microphone.' : `Measured ${kind === 'noise' ? 'background noise' : 'speaking voice'}.`);
        refreshNotices();
      }
    }, 100);
  };

  /** Guided-calibration suggestion — computed, shown, NEVER auto-applied. */
  const calibrationSuggestion = (): { micGain: number; noiseFilter: number; text: string } | null => {
    if (noiseRms === null || voiceRms === null) return null;
    const gain = voiceRms < -45 ? 2.0 : voiceRms < -35 ? 1.5 : 1.0;
    const noiseFilter = noiseRms > -50 ? 75 : 50;
    return {
      micGain: gain,
      noiseFilter,
      text: `Suggested: mic gain ${gain}×, noise filter ${noiseFilter}%. Nothing is applied until you press “Apply suggestion”.`,
    };
  };
  const suggestion = calibrationSuggestion();
  // Stored-sample calibration (Stream 2, 16 Nov 2026 — audit item 2):
  // the first-run setup samples finally feed a live setting. The
  // derivation is pure (calibration-suggestion.ts) and covers mic gain
  // ONLY — sensitivity, noise filter and VAD cannot be derived from
  // stored samples (see NOT_DERIVABLE_FROM_SAMPLES). Nothing here is
  // auto-applied: the only writer is the explicit button below, which
  // routes through the validated updateGain path.
  const storedSamples = useMemo(() => {
    try { return listCalibrationSamples(localStorage); } catch { return []; }
  }, [profileTick]);
  const storedSuggestion = deriveCalibrationGainSuggestion(storedSamples);

  const savePreviousSettings = () => {
    try {
      localStorage.setItem(PREV_SETTINGS_KEY, JSON.stringify({
        at: Date.now(),
        general: loadSettings(),
        wake: loadClientWakeSettings(),
      }));
      setPrevSavedAt(Date.now());
      setProfileMsg('Your current settings were saved as “My Previous Settings”.');
    } catch { setProfileMsg('Could not save previous settings (storage unavailable).'); }
  };
  const restorePreviousSettings = () => {
    try {
      const raw = localStorage.getItem(PREV_SETTINGS_KEY);
      if (!raw) { setProfileMsg('No previous settings saved yet — press “Save My Settings” first.'); return; }
      const prev = JSON.parse(raw) as { general: VoiceSettingsV2; wake: ClientWakeSettings };
      saveSettings(prev.general);
      onChange({ ...prev.general });
      import('../modules/settings/client-wake-settings').then((m) => { m.saveClientWakeSettings(prev.wake); refreshStores(); });
      setProfileMsg('Previous settings restored.');
    } catch { setProfileMsg('Previous settings could not be read.'); }
  };
  const resetMicCalibration = () => {
    updateSettings({ micGain: 1, noiseSuppression: true, echoCancellation: true, autoGainControl: true });
    updateClientWakeSettings({ vad: { ...DEFAULT_VAD_SETTINGS } });
    setNoiseRms(null); setVoiceRms(null); setWakeSamples(0); setCalStep(0);
    setProfileMsg('Microphone calibration reset: gain 1.0×, noise suppression / echo cancellation / AGC on, VAD thresholds back to defaults.');
    refreshStores();
  };

  return (
    <aside className="settings-panel glass-panel glass-client" aria-label="Voice assistant settings">
      <div className="settings-head">
        <h2>Settings</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close settings">✕</button>
      </div>

      <Notices notices={notices} />

      {/* 1 — Wake-word Settings */}
      <Section n={1} title="Wake-word Settings — Smart wake-word controls">
        <p><small>Three sliders: how easily “Hey Ali” wakes the assistant, and how much background noise is ignored.</small></p>
        <p><small>Wake phrase (set by Admin): “{activeWakePhrase}”.</small></p>
        {enforced && (enforced.minSensitivity !== undefined || enforced.maxSensitivity !== undefined) && (
          <p className="enforced-badge">Set by your admin — your sensitivity stays within the range they chose.</p>
        )}
        <div className="field preset-row" role="group" aria-label="Wake-word preset">
          <span>Preset</span>
          <div className="preset-buttons">
            {(Object.keys(WAKE_PRESETS) as Array<keyof typeof WAKE_PRESETS>).map((id) => (
              <button key={id} className={`btn preset-btn ${wake.preset === id ? 'active' : ''}`}
                onClick={() => { applyClientWakePreset(id); refreshStores(); }} aria-pressed={wake.preset === id}>
                {WAKE_PRESETS[id].label}
              </button>
            ))}
            {wake.preset === 'custom' && <span className="preset-custom">Custom</span>}
          </div>
          <small>
            {wake.preset === 'custom'
              ? `Custom — your current sliders (sensitivity ${presetValues('custom', { sensitivity: wake.sensitivity, noiseFilter: wake.noiseFilter, phraseTolerance: wake.phraseTolerance }).sensitivity}%, noise filter ${presetValues('custom', { sensitivity: wake.sensitivity, noiseFilter: wake.noiseFilter, phraseTolerance: wake.phraseTolerance }).noiseFilter}%, tolerance ${presetValues('custom', { sensitivity: wake.sensitivity, noiseFilter: wake.noiseFilter, phraseTolerance: wake.phraseTolerance }).phraseTolerance}%).`
              : PRESET_BLURBS[wake.preset as keyof typeof PRESET_BLURBS] ?? WAKE_PRESETS[wake.preset as keyof typeof WAKE_PRESETS]?.label}
          </small>
          <small>Active preset applies your current sliders.</small>
        </div>
        <label className="field pf-field">
          <span>Sensitivity: {wake.sensitivity}%</span>
          <input type="range" min={enforced?.minSensitivity ?? 0} max={enforced?.maxSensitivity ?? 100} step={1}
            value={wake.sensitivity}
            onChange={(e) => { updateClientWakeSettings({ sensitivity: parseInt(e.target.value, 10) }); refreshStores(); }}
            aria-label="Sensitivity" />
          <small>Higher values respond to more voices.</small>
          <Notices notices={notices} field="client.sensitivity" />
        </label>
        {/* Stream 5 (§A4): the Background Noise Filter slider lives here now,
            with the other two hearing filters at the TOP of the panel — it
            was section 3's only control. Section 3 below keeps the live
            status. Slider behaviour, warnings and the D2 mapping are
            unchanged (client-wake-settings.ts is untouched). */}
        <label className="field pf-field">
          <span>Background noise filter: {wake.noiseFilter}%{wake.noiseFilter === 0 ? ' — off' : ''}</span>
          <input type="range" min={0} max={100} step={1} value={wake.noiseFilter} disabled={isOww}
            onChange={(e) => { updateClientWakeSettings({ noiseFilter: parseInt(e.target.value, 10) }); refreshStores(); }}
            aria-label="Background noise filter" />
          <small>Filters out everyday background noise before listening.</small>
          {wake.noiseFilter === 0 && <small className="warning-text">Warning: the noise filter is OFF.</small>}
          {isOww && <small className="warning-text">No effect while openWakeWord is active.</small>}
          <Notices notices={notices} field="client.noiseFilter" />
        </label>
        <label className="field pf-field">
          <span>Confirmation strictness: {wake.phraseTolerance}%{wake.phraseTolerance === 100 ? ' — confirmation off' : ''}</span>
          <input type="range" min={0} max={100} step={1} value={wake.phraseTolerance} disabled={isOww}
            onChange={(e) => { updateClientWakeSettings({ phraseTolerance: parseInt(e.target.value, 10) }); refreshStores(); }}
            aria-label="Confirmation strictness" />
          <small>The assistant double-checks the end of the phrase before waking up.</small>
          {isOww && <small className="warning-text">No effect while openWakeWord is active.</small>}
        </label>
        <button className="btn" onClick={() => { restoreRecommendedDefaults(); refreshStores(); }}>Restore Recommended Defaults</button>
        <small>Restores Balanced: sensitivity 50%, noise filter 50%, confirmation 100% (off).{adminRecommended ? ` Admin recommends sensitivity ${adminRecommended.sensitivity ?? '—'}%, noise filter ${adminRecommended.noiseFilter ?? '—'}%, tolerance ${adminRecommended.phraseTolerance ?? '—'}%.` : ''}</small>
      </Section>

      {/* Look & text size — Stream 5: ThemePicker (7 themes + text size).
          Mounted right after the wake-word filters so the filters stay at
          the top of the panel. No panel was removed: which panels to
          remove is UNCONFIRMED by Ali (§A4) — noted, not guessed. */}
      <ThemePicker fetchFn={fetchFn} />

      {/* 2 — My Voice & Microphone */}
      <Section n={2} title="My Voice & Microphone">
        <Live label="Mic status" value={micMuted ? 'Muted' : micLive ? 'Live' : micPermission === 'denied' ? 'Blocked' : 'Off'} />
        <Live label="Voice activity" value={bargeInState ? (bargeInState.active ? 'Speaking now' : 'Quiet now') : '—'} />
        <Live label="Microphone processing" value={wakeRuntime?.mic ? `noise suppression ${wakeRuntime.mic.noiseSuppression === null ? 'unknown' : wakeRuntime.mic.noiseSuppression ? 'on' : 'off'}, echo cancellation ${wakeRuntime.mic.echoCancellation === null ? 'unknown' : wakeRuntime.mic.echoCancellation ? 'on' : 'off'}, automatic gain ${wakeRuntime.mic.autoGainControl === null ? 'unknown' : wakeRuntime.mic.autoGainControl ? 'on' : 'off'}` : '— (not checked yet)'} />
        {(wakeRuntime?.mic?.notApplied?.length ?? 0) > 0 && (
          <p className="warning-text">Not applied as requested: {(wakeRuntime?.mic?.notApplied ?? []).join(', ')} — the stored value is kept, never silently reverted.</p>
        )}
        <label className="field pf-field">
          <span>Mic gain: {micGain.toFixed(2)}×</span>
          <input type="range" min={0.5} max={4} step={0.1} value={micGain}
            onChange={(e) => updateGain(parseFloat(e.target.value))} aria-label="Mic gain" />
          <small>Gain helps the detector’s energy gate only.</small>
          {gainWarning && <small className="warning-text">{gainWarning}</small>}
          {micGain > 2 && <small className="warning-text">Gain above 2.0× may clip loud speech.</small>}
          <Notices notices={notices} field="settings.micGain" />
        </label>
        <label className="field switch-row"><span>Noise suppression</span><Toggle on={settings.noiseSuppression ?? true} label="Noise suppression" onClick={() => updateSettings({ noiseSuppression: !(settings.noiseSuppression ?? true) })} /></label>
        <label className="field switch-row"><span>Echo cancellation</span><Toggle on={settings.echoCancellation ?? true} label="Echo cancellation" onClick={() => updateSettings({ echoCancellation: !(settings.echoCancellation ?? true) })} /></label>
        <small>On by default — it suppresses speaker echo in the mic stream, which is what makes barge-in usable. The mic stays live during speech output.</small>
        <label className="field switch-row"><span>Automatic gain control (AGC)</span><Toggle on={settings.autoGainControl ?? true} label="Automatic gain control" onClick={() => updateSettings({ autoGainControl: !(settings.autoGainControl ?? true) })} /></label>
        {agcNote && <small className="warning-text">{agcNote}</small>}
        <small>When mic gain is not 1.0×, turn AGC off — the browser’s AGC undoes a manual gain over seconds.</small>

        <div className="field">
          <span>Mic test</span>
          <div className="admin-actions">
            <button className="btn" onClick={() => sampleRms('voice')} disabled={sampling !== null || !micLive}>Test My Voice</button>
            <button className="btn" onClick={() => sampleRms('noise')} disabled={sampling !== null || !micLive}>Test Background Noise</button>
          </div>
          {calMsg && <p className="registry-msg" role="status">{calMsg}</p>}
          <small>Background noise: {noiseRms === null ? 'not measured yet' : 'measured'}. Speaking voice: {voiceRms === null ? 'not measured yet' : 'measured'}.</small>
        </div>

        <div className="field">
          <span>Guided calibration</span>
          <ol className="calibration-steps">
            <li>Sample the background: stay silent. {noiseRms !== null ? 'Done.' : <button className="btn small-btn" onClick={() => { setCalStep(1); sampleRms('noise'); }}>1 · Sample silence</button>}</li>
            <li>Sample your normal speaking voice. {voiceRms !== null ? 'Done.' : <button className="btn small-btn" onClick={() => { setCalStep(2); sampleRms('voice'); }}>2 · Sample my voice</button>}</li>
            <li>Say the wake phrase several times. {wakeSamples > 0 ? `Heard ${wakeSamples} detection(s) this session.` : <button className="btn small-btn" onClick={() => { setCalStep(3); setWakeSamples((wakeRuntime?.lastDetectedAt ?? 0) > 0 ? 1 : 0); setCalMsg('Say “Hey Ali” a few times — detections are counted from the detector.'); }}>3 · Say “Hey Ali”</button>}</li>
            <li>Compare: {noiseRms !== null && voiceRms !== null ? (voiceRms - noiseRms >= 10 ? 'your voice is clearly above background noise.' : 'your voice is close to background noise.') : 'needs steps 1–2 first.'}</li>
            <li>Suggested configuration: {suggestion ? suggestion.text : 'needs steps 1–2 first.'}</li>
            <li>{suggestion ? <button className="btn primary" onClick={() => { updateGain(suggestion.micGain); updateClientWakeSettings({ noiseFilter: suggestion.noiseFilter }); refreshStores(); setCalMsg('Suggestion applied — you can still adjust any slider by hand.'); }}>Apply suggestion</button> : 'Nothing is auto-applied.'}</li>
          </ol>
          <small>Calibration step {calStep} of 6. A suggestion is only a suggestion: the app never applies it on its own.</small>
        </div>

        <div className="field">
          <span>Stored calibration samples</span>
          {storedSamples.length === 0 ? (
            <small>No stored calibration samples yet — they are recorded during first-run setup only. Use “Replay setup” below to record some, or use the guided calibration above (live noise + voice RMS), which is the authoritative check.</small>
          ) : storedSuggestion ? (
            <>
              <small>{storedSamples.length} stored “Hey Ali” sample{storedSamples.length === 1 ? '' : 's'}. {storedSuggestion.basis} Suggested mic gain: {storedSuggestion.micGain.toFixed(1)}× (current: {micGain.toFixed(2)}×).</small>
              {storedSuggestion.micGain !== micGain && (
                <button className="btn primary" onClick={() => { updateGain(storedSuggestion.micGain); refreshStores(); setCalMsg(`Stored-sample suggestion applied: mic gain ${storedSuggestion.micGain.toFixed(1)}×. You can still adjust any slider by hand.`); }}>Apply stored-sample suggestion ({storedSuggestion.micGain.toFixed(1)}× gain)</button>
              )}
              {storedSuggestion.micGain === micGain && (
                <small>Your mic gain already matches the stored-sample suggestion — nothing to apply.</small>
              )}
            </>
          ) : (
            <small>{storedSamples.length} stored sample{storedSamples.length === 1 ? '' : 's'}, but none carries a usable peak level — no suggestion can be derived. Use the guided calibration above instead.</small>
          )}
        </div>

        <div className="field">
          <span>Named profiles</span>
          {profiles.length === 0 && <small>No saved profiles yet. A profile snapshots all your personal settings — mic, voice, conversation and wake settings included.</small>}
          <ul className="profile-list">
            {profiles.map((p) => (
              <li key={p.id} className="profile-row">
                <strong>{p.name}</strong>{activeProfile?.id === p.id && <span className="primary-badge">Active</span>}
                <small>Saved {new Date(p.updatedAt).toLocaleString()}</small>
                <div className="phrase-actions">
                  <button className="btn small-btn" onClick={() => { if (applyProfile(p.id)) { onChange(loadSettings()); setProfileMsg(`Profile “${p.name}” applied.`); refreshStores(); } }}>Apply</button>
                  <button className="btn small-btn" onClick={() => { setRenameTarget(p.id); setRenameText(p.name); }}>Rename</button>
                  <button className="btn small-btn" onClick={() => { if (deleteProfile(p.id)) { setProfileMsg(`Profile “${p.name}” deleted.`); refreshStores(); } }}>Delete</button>
                </div>
                {renameTarget === p.id && (
                  <div className="add-phrase-row">
                    <input type="text" value={renameText} onChange={(e) => setRenameText(e.target.value)} aria-label="New profile name" />
                    <button className="btn small-btn" onClick={() => { if (renameProfile(p.id, renameText)) { setRenameTarget(null); setProfileMsg('Profile renamed.'); refreshStores(); } }}>Save</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="add-phrase-row">
            <input type="text" value={newProfileName} onChange={(e) => setNewProfileName(e.target.value)} placeholder="Profile name, e.g. Quiet room" aria-label="New profile name" />
            <button className="btn" onClick={() => {
              try {
                const created = createProfile(newProfileName.trim() || `Profile ${profiles.length + 1}`, snapshotCurrentClientSettings());
                setNewProfileName(''); setProfileMsg(`Profile “${created.name}” saved.`);
                refreshStores();
              } catch (e) { setProfileMsg(e instanceof Error ? e.message : 'Could not save the profile.'); }
            }}>Save profile</button>
          </div>
          <div className="admin-actions">
            <button className="btn" onClick={savePreviousSettings}>Save My Settings</button>
            <button className="btn" onClick={restorePreviousSettings}>Restore My Previous Settings</button>
            <button className="btn" onClick={() => { restoreRecommendedDefaults(); updateSettings({ micGain: 1, noiseSuppression: true, echoCancellation: true, autoGainControl: true }); refreshStores(); setProfileMsg('Recommended defaults restored.'); }}>Restore Recommended Defaults</button>
            <button className="btn" onClick={resetMicCalibration}>Reset Microphone Calibration</button>
          </div>
          <small>Last saved: {prevSavedAt ? new Date(prevSavedAt).toLocaleString() : 'never saved yet'}. “Save My Settings” keeps a copy of everything as it is now, so “Restore My Previous Settings” can bring it back after any change.</small>
          {profileMsg && <p className="registry-msg" role="status">{profileMsg}</p>}
        </div>
      </Section>

      {/* 3 — Background Noise Filter */}
      <Section n={3} title="Background Noise Filter">
        <p><small>Noise filter: {wake.noiseFilter}% — change it in section 1.</small></p>
        <p><small>Filters out everyday background noise before listening.</small></p>
        {isOww && <small className="warning-text">No effect while openWakeWord is active.</small>}
      </Section>

      {/* 4 — D2 Audio Filter */}
      <Section n={4} title="D2 Audio Filter">
        <p><small>The noise filter checks sound before the wake-word model runs — quiet background noise never reaches it.</small></p>
        {wake.d2Detached && (
          <p className="enforced-badge">Your noise-filter details were adjusted separately from the slider.
            <button className="btn small-btn" onClick={() => { relinkD2ToNoiseFilter(); refreshStores(); }}>Re-link to noise filter</button>
          </p>
        )}
        <label className="field switch-row">
          <span>Noise filter on</span>
          <Toggle on={wake.d2.enabled} label="Noise filter on" disabled={isOww} onClick={() => { updateClientD2Settings({ enabled: !wake.d2.enabled }); refreshStores(); }} />
        </label>
        <D2NumberField label="Flatness low edge" value={wake.d2.flatLo} step={0.00001} min={0.0001} max={0.01}
          disabled={isOww} onCommit={(v) => { updateClientD2Settings({ flatLo: v }); refreshStores(); }}
          hint="The lowest sound pattern the filter accepts." />
        <D2NumberField label="Flatness high edge" value={wake.d2.flatHi} step={0.001} min={0.01} max={0.3}
          disabled={isOww} onCommit={(v) => { updateClientD2Settings({ flatHi: v }); refreshStores(); }}
          hint="The highest sound pattern the filter accepts." />
        <D2NumberField label="Modulation threshold" value={wake.d2.modThreshold} step={0.001} min={1} max={3}
          disabled={isOww} onCommit={(v) => { updateClientD2Settings({ modThreshold: v }); refreshStores(); }}
          hint="How much a sound must change to count as speech." />
        <Notices notices={notices} field="client.d2" />
        <small>Your admin can see the full filter detail.</small>
      </Section>

      {/* 5 — Phrase Management */}
      <Section n={5} title="Phrase Management — Wake phrases">
        <p><small>Only phrases with a verified model wake hands-free.</small></p>
        <ul className="phrase-list">
          {displayRecords.map((record) => {
            const handsFreeBlocked = record.status !== 'Ready';
            const primaryBlockedReason = !record.enabled
              ? 'Enable it first.'
              : handsFreeOn && handsFreeBlocked
                ? 'Model Required — Hands-free activation unavailable.'
                : null;
            return (
              <li key={record.phrase} className={`phrase-row ${record.enabled ? '' : 'disabled'}`}>
                <div className="phrase-head">
                  <strong>“{record.displayName}”</strong>
                  <span className={`status-badge status-${record.status.toLowerCase()}`}>{record.status}</span>
                  {record.primary && <span className="primary-badge">Primary</span>}
                </div>
                <small>Model: {record.modelRef ?? 'no model'}{record.format ? ` (${record.format})` : ''}</small>
                {record.note && <small>{record.note}</small>}
                {handsFreeBlocked && <small className="warning-text">Model Required — Hands-free activation unavailable.</small>}
                <div className="phrase-actions">
                  <button className="btn small-btn" disabled={record.primary || primaryBlockedReason !== null}
                    title={primaryBlockedReason ?? (record.primary ? 'Already primary' : 'Set as primary')}
                    onClick={() => runRegistryOp(setPrimaryPhrase(record.phrase, { handsFreeOn: handsFreeOn ?? false }))}>
                    Set primary
                  </button>
                  <button className="btn small-btn"
                    onClick={() => runRegistryOp(record.enabled ? disablePhrase(record.phrase) : enablePhrase(record.phrase))}
                    disabled={record.enabled && record.primary}
                    title={record.enabled && record.primary ? 'Set another phrase as primary first' : ''}>
                    {record.enabled ? 'Disable' : 'Enable'}
                  </button>
                  <button className="btn small-btn" disabled={verifying !== null}
                    onClick={() => {
                      setVerifying(record.phrase); setRegistryMsg(null);
                      void verifyPhraseModel(record.phrase, provider).then((res) => {
                        setVerifying(null); setRegistry(loadPhraseRegistry());
                        setRegistryMsg(res.ok ? `Live probe: “${record.displayName}” is ${res.status}.` : res.reason);
                      });
                    }}>
                    {verifying === record.phrase ? 'Verifying…' : 'Verify model'}
                  </button>
                  <button className="btn small-btn" onClick={() => runRegistryOp(removePhrase(record.phrase))}>Remove</button>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="field">
          <span>Add a wake phrase</span>
          <div className="add-phrase-row">
            <input type="text" value={newPhrase} onChange={(e) => setNewPhrase(e.target.value)} placeholder="e.g. Hey Ali" aria-label="New wake phrase" />
            <button className="btn" onClick={() => { const res = addPhrase(newPhrase, provider); if (res.ok) setNewPhrase(''); runRegistryOp(res); }}>Add</button>
          </div>
          <small>A new phrase becomes Ready only after its model passes the live probe.</small>
        </div>
        {registryMsg && <p className="registry-msg" role="status">{registryMsg}</p>}
      </Section>

      {/* 6 — Language Settings */}
      <Section n={6} title="Language Settings">
        <label className="field">
          <span>Language</span>
          <select value={settings.language} onChange={(e) => updateLanguage(e.target.value)}>
            {(Object.keys(LANGUAGE_LABELS) as LanguageChoice[]).map((k) => (
              <option key={k} value={k}>{LANGUAGE_LABELS[k]}</option>
            ))}
          </select>
          <small>{sttCapability.note}</small>
          <Notices notices={notices} field="settings.language" />
        </label>
        <label className="field">
          <span>Reply language</span>
          <select value={settings.responseLanguage ?? 'same-as-input'}
            onChange={(e) => updateSettings({ responseLanguage: e.target.value as VoiceSettingsV2['responseLanguage'] })}>
            <option value="same-as-input">Same as what I said</option>
            {(Object.keys(LANGUAGE_LABELS) as LanguageChoice[]).map((k) => (
              <option key={k} value={k}>{LANGUAGE_LABELS[k]}</option>
            ))}
          </select>
          <small>Default: reply in the language you spoke.</small>
        </label>
        <table className="data-table">
          <thead><tr><th>Language</th><th>Script</th><th>Command coverage</th><th>Speech</th></tr></thead>
          <tbody>
            {EXTENDED_LANGUAGE_IDS.map((id: ExtendedLanguageId) => {
              const entry = LANGUAGE_REGISTRY[id];
              return (
                <tr key={id}>
                  <td><strong>{entry.displayName}</strong> ({entry.nativeName}){entry.rtl ? ' · RTL' : ''}</td>
                  <td>{entry.scripts.join(', ')}</td>
                  <td>{entry.parserCoverage}{entry.coverageNotes ? <><br /><small>{entry.coverageNotes}</small></> : null}</td>
                  <td><small>{describeTtsCapability(id).note}</small></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>

      {/* 7 — Voice & Speech Settings */}
      <Section n={7} title="Voice & Speech Settings">
        <label className="field switch-row">
          <span>Voice response</span>
          <Toggle on={settings.voiceResponseEnabled} label="Voice response" onClick={() => updateSettings({ voiceResponseEnabled: !settings.voiceResponseEnabled })} />
        </label>
        <label className="field pf-field">
          <span>Speech speed: {settings.speechRate.toFixed(2)}×</span>
          <input type="range" min={0.5} max={2} step={0.05} value={settings.speechRate}
            onChange={(e) => updateRate(parseFloat(e.target.value))} aria-label="Speech speed" />
          <small>Outside 0.5–2.0× the value is applied as chosen with a warning — the browser may clamp or ignore it. Live: {settings.speechRate.toFixed(2)}×.</small>
          <Notices notices={notices} field="settings.speechRate" />
        </label>
        <label className="field pf-field">
          <span>Volume: {Math.round(settings.volume * 100)}%{enforced?.maxVolume !== undefined ? ' — set by your admin' : ''}</span>
          <input type="range" min={0} max={enforced?.maxVolume ?? 1} step={0.05} value={settings.volume}
            onChange={(e) => updateVolume(parseFloat(e.target.value))} aria-label="Speech volume" />
          <small>Above 100% the browser caps volume at 100% — the cap is the browser’s, and the UI says so. Live: {Math.round(settings.volume * 100)}%.</small>
          <Notices notices={notices} field="settings.volume" />
        </label>
        <div className="field">
          <span>Voice</span>
          <VoicePicker
            availableVoices={availableVoices}
            selectedVoiceName={settings.voiceName}
            onSelect={(name) => updateSettings({ voiceName: name })}
          />
          <small>Voices come from your device. Urdu voices appear only if installed.</small>
          <small>{describeVoiceChoice(availableVoices, speechLocale(settings.language), settings.voiceName)}</small>
          {settings.voiceName !== null && (
            <div className="admin-actions">
              <button className="btn small-btn" onClick={() => updateSettings({ voiceName: null })}>Use browser default</button>
            </div>
          )}
        </div>
        <Live label="Reply chunks" value={ttsStatus ? `${ttsStatus.totalChunks} chunk(s), currently on chunk ${ttsStatus.currentChunkIndex + 1}` : 'no reply spoken yet'} />
        {ttsStatus?.lastInterruption && <small>Last interruption: {ttsStatus.lastInterruption.reason} at chunk {ttsStatus.lastInterruption.chunkIndex + 1} of {ttsStatus.lastInterruption.totalChunks}.</small>}
      </Section>

      {/* 8 — Conversation Settings */}
      <Section n={8} title="Conversation Settings">
        <label className="field switch-row">
          <span>Continuous conversation</span>
          <Toggle on={settings.continuousConversation ?? false} label="Continuous conversation" onClick={() => updateSettings({ continuousConversation: !(settings.continuousConversation ?? false) })} />
        </label>
        <small>Default OFF (opt-in): the microphone must not stay continuously active without an explicit choice. When on, after a reply the assistant keeps listening for your next turn instead of returning to wake-word standby. The Continuous state has its own unmistakable listening indicator in the main card.</small>
        <label className="field">
          <span>Silence timeout: {settings.continuousTimeoutSec ?? 8} s</span>
          <input type="range" min={3} max={30} step={1} value={settings.continuousTimeoutSec ?? 8}
            onChange={(e) => updateTimeout(parseInt(e.target.value, 10))} aria-label="Silence timeout" />
          <small>Seconds of silence before the conversation returns to standby — silently, with no spoken “anything else?” (a spoken prompt on every timeout would itself be a false-trigger source). Live: {settings.continuousTimeoutSec ?? 8} s.</small>
          <Notices notices={notices} field="settings.continuousTimeoutSec" />
        </label>
        <label className="field switch-row">
          <span>Listen again after speaking (tap-to-talk)</span>
          <Toggle on={settings.returnToListening} label="Listen again after speaking" onClick={() => updateSettings({ returnToListening: !settings.returnToListening })} />
        </label>
        <small>When on, the microphone re-opens after each reply so you can keep talking without tapping. Turn it off to stay in control of when the mic is live.</small>
        <label className="field switch-row">
          <span>Remember this conversation (opt-in persistence)</span>
          <Toggle on={conversationPersisted ?? false} label="Remember conversation" onClick={() => onConversationPersistChange?.(!(conversationPersisted ?? false))} />
        </label>
        <small>Default: in-memory only, up to 20 turns, never stored. Turn this on to persist turns on this device. Turns stored: {conversationTurns ?? 0}.</small>
        <div className="admin-actions">
          <button className="btn" onClick={() => onClearConversation?.()} disabled={(conversationTurns ?? 0) === 0}>Clear conversation</button>
          <button className="btn" onClick={onReplaySetup}>Replay setup</button>
        </div>
        <small>Follow-ups use the last place / intent only when the new utterance has no explicit slot (“and in Karachi?”). An unresolved follow-up gets a clarifying question — never a guess.</small>
      </Section>

      {/* 9 — Interruption / Barge-in */}
      <Section n={9} title="Interruption / Barge-in">
        <p><small>Say “Hey Ali” while it speaks to interrupt.</small></p>
        <label className="field switch-row">
          <span>Barge-in (interrupt while speaking)</span>
          <Toggle on={settings.bargeIn ?? true} label="Barge-in" disabled={enforced?.requireBargeInOff === true}
            onClick={() => updateSettings({ bargeIn: !(settings.bargeIn ?? true) })} />
        </label>
        {enforced?.requireBargeInOff === true && <p className="enforced-badge">Set by your admin — barge-in stays off on this device.</p>}
        <label className="field pf-field">
          <span>Interruption sensitivity: {Math.round(((vad.bargeInRmsDbfs + 60) / 30) * 100)}%</span>
          <input type="range" min={-60} max={-30} step={1} value={vad.bargeInRmsDbfs}
            onChange={(e) => { updateClientWakeSettings({ vad: { ...vad, bargeInRmsDbfs: parseInt(e.target.value, 10) } }); refreshStores(); }}
            aria-label="Interruption sensitivity" />
          <small>Higher values respond to more voices. Energy must persist ≥ 300 ms before it counts.</small>
          <Notices notices={notices} field="client.vad" />
        </label>
        <label className="field">
          <span>Stop phrases (comma-separated, per language)</span>
          <input type="text" value={stopText} onChange={(e) => setStopText(e.target.value)}
            onBlur={() => {
              const list = stopText.split(',').map((s) => s.trim()).filter(Boolean);
              if (list.length > 0) updateSettings({ stopPhrases: list });
              else setStopText((settings.stopPhrases ?? []).join(', '));
            }} aria-label="Stop phrases" />
          <small>Defaults by language — English: {STOP_PHRASES.en.join(', ')} · Urdu: {STOP_PHRASES.ur.join(', ')} · Punjabi: {STOP_PHRASES.pa.join(', ')} · Hindi: {STOP_PHRASES.hi.join(', ')} · Arabic: {STOP_PHRASES.ar.join(', ')} · Italian: {STOP_PHRASES.it.join(', ')}. Saying one stops the reply; “stop” as a command is parsed normally.</small>
        </label>
        <Live label="Barge-in energy now" value={bargeInState ? (bargeInState.active ? 'Speaking now' : 'Quiet now') : '—'} />
        {lastBargeInEchoSuspect !== null && lastBargeInEchoSuspect !== undefined && (
          <small>{isEchoSuspect(ttsStatus?.ttsStartedAt ?? null, ttsStatus?.ttsEndedAt ?? null, Date.now()) ? 'The last interruption overlapped the assistant’s reply.' : 'The last interruption did not overlap the assistant’s reply.'}</small>
        )}
      </Section>

      {/* 10 — Commands & Integrations */}
      <Section n={10} title="Commands & Integrations">
        <ul className="privacy-list">
          {LOCAL_CAPABILITIES_EN.map((c) => (<li key={c}>{c}</li>))}
        </ul>
        <Live label="AI service" value={aiProvider && aiProvider.provider !== 'unconfigured' && aiProvider.configured ? 'Connected' : 'Not connected'} />
        {/* §AK Stream 3 — Backend URL: where this app's /api/v1 calls go.
            Saved on this device only. Empty = this app's own server. */}
        <div className="field pf-field">
          <span>Backend URL</span>
          <input type="url" className="pf-input" value={backendUrlText} onChange={(e) => setBackendUrlText(e.target.value)}
            placeholder="https://my-backend.example.com/api/v1" aria-label="Backend URL" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          <small>Leave empty to use this app&apos;s own server.</small>
          <div className="phrase-actions">
            <button className="btn small-btn" onClick={() => {
              const res = setStoredBackendUrl(backendUrlText);
              if (!res.ok) { setBackendUrlMsg(res.reason); return; }
              setBackendUrlText(res.value);
              setBackendEffective(describeApiBase());
              setBackendUrlMsg(res.cleared ? 'Cleared — the app is back on its own server.' : 'Saved — new calls will use the saved backend.');
            }}>Save backend URL</button>
            <button className="btn small-btn" onClick={() => {
              setStoredBackendUrl('');
              setBackendUrlText('');
              setBackendEffective(describeApiBase());
              setBackendUrlMsg('Cleared — the app is back on its own server.');
            }}>Clear</button>
          </div>
          {backendUrlMsg && <p className="registry-msg" role="status">{backendUrlMsg}</p>}
        </div>
        <Live label="Effective backend" value={backendEffective.source === 'saved' ? 'Saved on this device' : 'Default'} />
        <TxsConnectionSection />
      </Section>

      {/* 11 — Contacts & Calling */}
      <Section n={11} title="Contacts & Calling">
        <p><small>Contacts stay on this device. A call is never placed without confirmation.</small></p>
        <Live label="Dialling default" value={`${DEFAULT_DIALLING_CODE} (prepended only to numbers starting with 0)`} />
        {contacts.length === 0 && <small>No contacts yet.</small>}
        <ul className="profile-list">
          {contacts.map((c) => (
            <li key={c.id} className="profile-row">
              <strong>{c.name}</strong> <span>{displayPhone(c.phone)}</span>
              <div className="phrase-actions">
                <button className="btn small-btn" onClick={() => { if (removeContact(c.id)) { setContactMsg(`Contact “${c.name}” removed.`); refreshStores(); } }}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
        <div className="field">
          <span>Add a contact</span>
          <div className="add-phrase-row">
            <input type="text" value={newContactName} onChange={(e) => setNewContactName(e.target.value)} placeholder="Name, e.g. Ammi" aria-label="Contact name" />
            <input type="text" value={newContactPhone} onChange={(e) => setNewContactPhone(e.target.value)} placeholder="Phone, e.g. 03001234567" aria-label="Contact phone" />
            <button className="btn" onClick={() => {
              const res = addContact(newContactName, newContactPhone);
              if (res.ok) { setNewContactName(''); setNewContactPhone(''); setContactMsg(`Contact “${res.contact.name}” added — say “call ${res.contact.name}” and confirm the number before dialling.`); }
              else setContactMsg(res.reason);
              refreshStores();
            }}>Add contact</button>
          </div>
          {contactMsg && <p className="registry-msg" role="status">{contactMsg}</p>}
        </div>
      </Section>

      {/* 12 — Diagnostics (UI/UX transformation, 23 Nov 2026, Agent B):
          the full diagnostics UI (engine/model/score/last error/gate
          decision/stage table/detector events/export toggles) is no
          longer shown to normal users. The data still flows through
          this component's props (detectorEvents, stages, wakeRuntime,
          onExportDiagnostics) and Agent C surfaces it in the Admin
          Panel; the export function itself is untouched. */}
      <Section n={12} title="Diagnostics">
        <p><small>Diagnostics are available to your administrator.</small></p>
      </Section>

      {/* 13 — Privacy & Permissions */}
      <Section n={13} title="Privacy & Permissions">
        <ul className="privacy-list">
          <li>Microphone permission: <strong>{micPermission}</strong></li>
          <li>Speech recognition: <strong>{sttSupported ? 'supported in this browser' : 'not supported in this browser'}</strong></li>
          <li>Audio is processed by your browser&apos;s speech service. Nothing is recorded or uploaded by this app itself.</li>
          <li>No account, no key, no server. Settings and local reminders stay on this device.</li>
          <li>Use your browser&apos;s site settings to revoke microphone access at any time.</li>
          <li><strong>Deleting local data really deletes it all:</strong> settings, conversation, contacts, profiles, reminders, voice samples and the error log.</li>
        </ul>
        {/* §AM S6 (22 Nov 2026, Ali's permission model): the Permissions
            section — basic set + every optional permission, one line
            each (name + live state, tap to allow). Section-scoped
            addition; no renumbering of the sections below. */}
        <PermissionsSection />
        <div className="field">
          <span>First-run setup</span>
          <button className="btn" onClick={onReplaySetup}>Replay setup</button>
        </div>
        {isAdmin && <button className="btn" onClick={onOpenAdmin}>Open Admin Panel</button>}
      </Section>

      {/* 14 — AI Chat (Stream 6: text chat over the local chat server) */}
      <Section n={14} title="AI Chat">
        <AiChatPanel
          userEmail={chatUserEmail ?? null}
          // §AH: AiChatPanel's `lang` is typed to the six full-coverage
          // languages (AiRequest.lang); a core-only selection falls back
          // to English for the text chat, honestly. 'ur-en' still maps
          // to 'ur', as before.
          language={settings.language === 'ur-en' ? 'ur' : isLanguageId(settings.language) ? settings.language : 'en'}
        />
      </Section>

      {/* 15 — Subscription (Finalization round, Worker C): the three
          monthly plans + the client's own plan and limits. */}
      <Section n={15} title="Subscription">
        <ClientSubscriptionSection userEmail={chatUserEmail ?? null} />
        {/* [Round §AF, Stream 2 — Referral system, 20 Nov 2026]
            The client's own referral link + earned credits (GET
            /api/v1/me/referrals). 1 credit = 1 extra chat message
            beyond the daily allowance; credited only after a referred
            client sends their first counted chat message. */}
        <h3>Referrals — invite friends, earn chat credits</h3>
        <ReferralSection userEmail={chatUserEmail ?? null} />
      </Section>

      {/* 16 — Feedback (Finalization round, Worker C): message + optional
          email straight to the Admin inbox. */}
      <Section n={16} title="Feedback to Admin">
        <ClientFeedbackForm userEmail={chatUserEmail ?? null} />
      </Section>

      {/* 17 — Business automation (Finalization round, Worker B): daily
          checks + follow-ups the client schedules; admin limits apply. */}
      <Section n={17} title="Business Automation">
        <BusinessAutomationCreator userEmail={chatUserEmail ?? null} />
      </Section>
    </aside>
  );
}

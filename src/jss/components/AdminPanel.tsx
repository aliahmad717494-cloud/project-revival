// @ts-nocheck
import { useEffect, useRef, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { takeRememberedAdminCsrfToken } from '../modules/admin/admin-csrf';
import { setAdminSectionCount } from '../modules/admin/admin-section-count';
import ScrollReveal from './ScrollReveal';
import './_shared/premium-admin.css';
import { stageDisplayStatus, stageDisplayValue, stageFailureLabelText, type PipelineStageSnapshot } from '../modules/diagnostics/stages';
import type { WakeWordRuntimeState } from '../modules/wake-word/engine-state';
import {
  DEFAULT_WAKE_PHRASE, saveAdminSettings, validateWakePhrase, adminDefaultTheme,
  type AdminVoiceSettings, type WakeWordProviderId,
} from '../modules/settings/admin-settings';
import {
  loadClientWakeSettings, sensitivityToThreshold, type ClientWakeSettings,
} from '../modules/settings/client-wake-settings';
import { compareSelectedVsApplied, PRECEDENCE_RULE } from '../modules/settings/wake-precedence';
import {
  CONFIG_CHANGE_SOURCE_LABELS, clearConfigChangeHistory, listConfigChanges, logConfigChange,
} from '../modules/settings/config-change-history';
import { getFourModelStates } from '../modules/wake-word/model-states';
import {
  getPhraseRecords, reresolveRegistry,
  subscribePhraseRegistry, verifyPhraseModel,
} from '../modules/wake-word/phrase-registry';
import { subscribeConfigChangeHistory } from '../modules/settings/config-change-history';
import { validateModelFiles, type ModelValidationResult } from '../modules/wake-word/model-validation';
import type { AppliedWakeConfig, WakeWordAudioContextState } from '../modules/wake-word/types';
import type { DetectorEvent, DetectorEventType } from '../modules/wake-word/detector-events';
import { canChangeWakePhrase, requireAdmin, type Role } from '../modules/settings/roles';
import { PROVIDERS, phraseSupport, type EngineStatus } from '../modules/wake-word/providers';
import { D2_FLAT_FFT_HI, D2_FLAT_FFT_LO, D2_MOD_THRESHOLD_DB } from '../modules/wake-word/d2-pregate';
import { resolveModel, resolveModelLive } from '../modules/wake-word/model-registry';
import {
  MODEL_FILES, MODEL_LAST_UPDATE, MODEL_VERSION, shortHash,
} from '../modules/wake-word/model-checksums';
import {
  PHRASE_STATUS_LABELS, resolvePhraseStatus,
} from '../modules/wake-word/phrase-status';
import { clearErrorLog, listErrorLog, type ErrorLogEntry } from '../modules/privacy/error-log';
import { LANGUAGE_LABELS, type LanguageChoice, type VoiceSettings } from '../lib/types';
import type { VoiceSettingsV2 } from '../modules/settings/settings';
import { EXTENDED_LANGUAGE_IDS, LANGUAGE_REGISTRY, type ExtendedLanguageId } from '../modules/language/registry';
import { WAKE_PRESETS, presetToAppliedConfig, restoreRecommendedDefaults } from '../modules/settings/client-wake-settings';
import { AI_ADMIN_COPY, AI_PROVIDER_DESCRIPTIONS } from '../modules/ai/provider';
import AdminProviderManager from './AdminProviderManager';
import KnowledgeTrainingSection from './KnowledgeTrainingSection';
import AdminAnalyticsSection from './AdminAnalyticsSection';
import AgencyInfoSection from './AgencyInfoSection';
/* [JSS FINAL ADMIN CONTROL CENTER, Stream B (UI), 24 Nov 2026]
   Control Center sections — overview, feature management, releases,
   clients, usage analytics, feedback management, audit log. All calls
   go through the single adapter in src/modules/admin/control-center-api.ts. */
import AdminControlOverview from './AdminControlOverview';
import FeatureManagementCenter from './FeatureManagementCenter';
import ReleaseManagementSection from './ReleaseManagementSection';
import ClientManagementSection from './ClientManagementSection';
import ControlCenterAnalyticsSection from './ControlCenterAnalyticsSection';
import AdminFeedbackSection from './AdminFeedbackSection';
import AdminAuditLogSection from './AdminAuditLogSection';
import AdminAnnouncementsSection from './AdminAnnouncementsSection';
import PageManagementSection from './PageManagementSection';

/* [Phase 6 Shared Consistency, 22 Nov 2026] APK management — ported
   from the Lovable package, where it was built 21 Nov 2026 (migration
   0008, already identical in both trees). Ali uploads a new APK /
   deletes the old one from the Admin Panel; no new ZIP per APK change.
   The section itself checks the signed-in admin email; enforcement is
   RLS in Postgres/Storage. */
import ApkManagementSection from './ApkManagementSection';
/* [138-feature round, Track S4] admin sections — subscriptions (N12) and
   feature flags (N1 OTA updates). Both take the admin CSRF token, fetched
   once from /api/v1/admin/session below. */
import SubscriptionAdminSection from './SubscriptionAdminSection';
import { FreePlanLimitsAdminSection } from './FreePlanLimitsAdminSection';
import { ApiCallLimitsAdminSection } from './ApiCallLimitsAdminSection';
import FeatureFlagsAdminSection from './FeatureFlagsAdminSection';
/* [Platform-limits round, 18 Nov 2026] Admin per-platform daily limits (v23, backlog §T). */
import SocialLimitsAdminSection from './SocialLimitsAdminSection';
/* [Admin Feature Manager, 19 Nov 2026] Per-feature on/off (global +
   per-client), per-client limits, custom voice commands (migration
   v26; backlog §AC-B). */
import { FeatureManagerAdminSection } from './FeatureManagerAdminSection';
/* [Client delivery model v2, 19 Nov 2026] License issue/verify,
   device binding, pause/block, deactivation approvals (backlog §AC-E). */
import { LicenseAdminSection } from './LicenseAdminSection';
/* [Round §AE, Stream 3 — Admin Panel NEXT LEVEL, 20 Nov 2026]
   Client Profiles: client list (email / name / UID search) +
   detail (profile, rating, statement card, per-feature usage,
   searches, feedback, licences, audit) + admin actions (plan,
   per-feature limits, rating, pause/block, JSON export). */
import ClientProfilesAdminSection from './ClientProfilesAdminSection';
/* [MASTER UPGRADE, 26 Nov 2026] Community moderation queue + verified-
   user (blue badge) management. Admin-only sections; the whole panel
   sits behind <AdminGate> in App.tsx. */
import ModerationAdminSection from './ModerationAdminSection';
import VerifiedUsersAdminSection from './VerifiedUsersAdminSection';
import { ReferralAdminSection } from './ReferralAdminSection';
import { OffscreenAllowlistAdminSection } from './OffscreenAllowlistAdminSection';
import { WhatsApp1to1AdminSection } from './WhatsApp1to1AdminSection';
import WhatsAppPostsAdminSection from './WhatsAppPostsAdminSection';
/* [Round §AD, Stream 7 — payment methods, 20 Nov 2026] Bank card /
   JazzCash / Easypaisa / Binance config (all empty by default; no
   provider integrated, checkout always 501). */
import PaymentMethodsAdminSection from './PaymentMethodsAdminSection';
/* [Phase 4 — security alerts + live sessions, 22 Nov 2026] Intrusion
   events from the audit log and the live sessions of both kinds, with
   two-step revoke. Mounted after the payment-methods section. */
import SecurityAlertsSection from './SecurityAlertsSection';
/* [Phase 8 — central cache, 22 Nov 2026] Live-data cache status + manual refresh per source. */
import CacheAdminSection from './CacheAdminSection';
/* [Big round, 18 Nov 2026] Store + Books admin management. */
import StorePanel from './StorePanel';
import BooksPanel from './BooksPanel';
/* [Finalization round, Worker C] Admin extras: analytics charts,
   branding/logos, naat curation, key management (add/delete/move),
   plan management, automation limits + list, feedback inbox. */
import AdminFinalSections from './AdminFinalSections';
import { THEMES, isThemeId } from '../modules/settings/themes';
import { getConfigChangeHistoryDroppedCount } from '../modules/settings/config-change-history';
import { getDetectorEventsDroppedCount } from '../modules/wake-word/detector-events';
import { getErrorLogDroppedCount } from '../modules/privacy/error-log';

interface Props {
  admin: AdminVoiceSettings;
  onChange: (next: AdminVoiceSettings) => void;
  role: Role;
  onRoleChange: (role: Role) => void;
  onClose: () => void;
  /** Live engine status, computed by App from the real detector state. */
  engine: EngineStatus;
  /** Shared user voice settings — Admin edits the SAME store, not a second one. */
  settings: VoiceSettingsV2;
  onSettingsChange: (next: VoiceSettings) => void;
  availableVoices: SpeechSynthesisVoice[];
  /** Session-only mic mute state, owned by App. Mute stops the wake-word
   *  detector, speech recognition and the mic tracks immediately. */
  micMuted: boolean;
  onMuteNow: () => void;
  onUnmute: () => void;
  /** Client smart wake controls (Stream A store) — the source of truth
   *  for the live detector under the precedence rule (Stream F). */
  clientWake: ClientWakeSettings;
  /** What the active adapter is ACTUALLY applying right now
   *  (getAppliedConfig() — the truth, not a setting). Null when the
   *  detector never started. */
  appliedConfig: AppliedWakeConfig | null;
  /** Full detector event log for this session (App mirrors it). */
  detectorEvents: DetectorEvent[];
  /** The active adapter's own AudioContext state (null = no context). */
  audioContextState: WakeWordAudioContextState | null;
  /** Phrase the running detector is listening for, or null. */
  runningPhrase: string | null;
  /** Whether the selected adapter has a model session in memory. */
  adapterModelLoaded: boolean;
  /** Which model file the selected adapter loaded, or null. */
  adapterLoadedFile: string | null;
  /** Explicit Admin apply (precedence rule): writes the Admin
   *  threshold into the client store so it becomes live. */
  onApplyAdminToDetector: () => void;
  /** Admin-assigned chat user email (Stream 6, no accounts — the email is
   *  the identity the chat server counts per-user limits against). */
  chatUserEmail?: string | null;
  onChatUserEmailChange?: (email: string | null) => void;
  /**
   * Agent C (23 Nov 2026) — Diagnostics console props. OPTIONAL until
   * App passes them (sync step): the console renders the engine-derived
   * values and says plainly which live items are not connected yet.
   * `wakeRuntime` carries the last wake score / last detection /
   * last engine error; `stages` the 17 S9 pipeline snapshots;
   * `onExportDiagnostics` the S9 JSON export (same function the Client
   * diagnostics section already calls).
   */
  wakeRuntime?: WakeWordRuntimeState | null;
  stages?: PipelineStageSnapshot[];
  onExportDiagnostics?: (opts: { includeContacts: boolean; includeConversation: boolean }) => void;
  /**
   * §AL (Stream 4, 21 Nov 2026): the SERVER-verified admin session
   * (App: canAccessAdmin(user), passed through <AdminGate>).
   * When defined it OVERRIDES the local test-role switch for every
   * admin control in this panel: a non-admin session can no longer
   * reach admin edits by flipping the local switch, and an admin
   * session is never locked out by it. When omitted the panel keeps
   * its previous local-role behaviour (existing tests + the
   * un-mounted fallback). AdminGate already hides the whole panel
   * for non-admins; this is defence-in-depth inside the panel.
   */
  isAdminSession?: boolean;
}

export default function AdminPanel({ admin, onChange, role, onRoleChange, onClose, engine, settings, onSettingsChange, availableVoices, micMuted, onMuteNow, onUnmute, clientWake, appliedConfig, detectorEvents, audioContextState, runningPhrase, adapterModelLoaded, adapterLoadedFile, onApplyAdminToDetector, chatUserEmail, onChatUserEmailChange, isAdminSession, wakeRuntime, stages, onExportDiagnostics }: Props) {
  const [draft, setDraft] = useState(admin.wakePhrase);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [errorLog, setErrorLog] = useState<ErrorLogEntry[]>(() => listErrorLog());
  const [probe, setProbe] = useState<{ at: number; text: string } | null>(null);
  // Registry + config-change history are stores with subscriptions;
  // a tick forces a re-render when either changes (records/history
  // themselves are read fresh on every render).
  const [, setRegistryTick] = useState(0);
  useEffect(() => subscribePhraseRegistry(() => setRegistryTick((t) => t + 1)), []);
  const [, setHistoryTick] = useState(0);
  useEffect(() => subscribeConfigChangeHistory(() => setHistoryTick((t) => t + 1)), []);
  const [eventFilter, setEventFilter] = useState<'all' | DetectorEventType>('all');
  // Agent C — Diagnostics console export toggles (same pair the Client
  // §12 diagnostics section had; defaults off, exactly as there).
  const [exportContacts, setExportContacts] = useState(false);
  const [exportConversation, setExportConversation] = useState(false);
  const [validation, setValidation] = useState<ModelValidationResult[] | null>(null);
  const [probing, setProbing] = useState(false);
  // [138-feature round, Track S1/S4] admin CSRF token for the
  // subscription + feature-flag sections (N12/N1) — fetched once from
  // the admin session. Empty until the session answers; the sections show
  // their own locked state until then.
  const [adminCsrfToken, setAdminCsrfToken] = useState('');
  // D4 (26 Nov 2026): the panel's own root, so the live rendered
  // section count can be measured from the actual DOM (see the
  // publish effect below) instead of the hard-coded anchor inventory.
  const panelRef = useRef<HTMLElement | null>(null);
  // Stage C4 (§6) — the client UID opened from the canonical
  // Client Management search into the deep Client Profiles view.
  const [deepProfileUid, setDeepProfileUid] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const fetchToken = async () => {
      // D4 (1C F2): prefer the ADMIN token from the POST /auth/login
      // response when the login path remembered one (D1 adds
      // `adminCsrfToken` to that response) — the login-returned USER
      // token 403s on admin mutations, the admin token does not.
      // Single-use: a later session change re-fetches below.
      const remembered = takeRememberedAdminCsrfToken();
      if (remembered) {
        if (!cancelled) setAdminCsrfToken(remembered);
        return;
      }
      try {
        const res = await fetch(`${getApiBaseUrl()}/admin/session`, { credentials: 'include' });
        if (!res.ok || cancelled) return;
        const session = (await res.json()) as { csrfToken?: string };
        if (!cancelled) setAdminCsrfToken(session.csrfToken ?? '');
      } catch { /* locked — sections show their own sign-in state */ }
    };
    void fetchToken();
    // [Stream C, 25 Nov 2026] The admin signs in on the unified sign-in
    // page AFTER this panel mounts, so the mount-time
    // fetch above runs with no admin cookie and every admin section
    // stays in its locked state with an empty CSRF
    // token (mutations would 403). Re-fetch when the admin session
    // changes; the sections reload on the new token via their own
    // [csrfToken] deps and mutations get a valid token.
    const onSessionChanged = () => { void fetchToken(); };
    window.addEventListener('ali-admin-session-changed', onSessionChanged);
    return () => { cancelled = true; window.removeEventListener('ali-admin-session-changed', onSessionChanged); };
  }, []);
  // D4 (26 Nov 2026, item 3) + Phase 3B (26 Nov 2026): publish the
  // LIVE rendered-section count — measured from this panel's own DOM
  // — so the DashboardHome "Admin Panel — N sections" card shows the
  // actual rendered sections, not the 57-anchor inventory and not a
  // measured default (the old default 62 was stale: the live panel
  // renders 64). Re-published when the provider changes (the D2
  // section is Heed-only) and once more after 1 s for any
  // sub-section that mounts asynchronously.
  // 26 Nov probe finding: the panel mounts on admin sign-in with 61
  // sections and the 62nd mounts a few seconds later (async/locked
  // sub-section), so a MutationObserver re-publishes whenever the
  // panel's DOM changes — the card converges to the true count
  // instead of freezing at the mount-time 61.
  useEffect(() => {
    const publish = () => {
      const root = panelRef.current;
      if (!root) return;
      setAdminSectionCount(root.querySelectorAll('.admin-section').length);
    };
    publish();
    const raf = requestAnimationFrame(publish);
    const timer = setTimeout(publish, 1000);
    let pendingRaf = 0;
    const observer = new MutationObserver(() => {
      if (pendingRaf) return;
      pendingRaf = requestAnimationFrame(() => { pendingRaf = 0; publish(); });
    });
    if (panelRef.current) observer.observe(panelRef.current, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      if (pendingRaf) cancelAnimationFrame(pendingRaf);
      observer.disconnect();
    };
  }, [admin.providerId]);
  // Provider-relative registry view (merged store, design R8):
  // status is derived per provider at read time; the stored record
  // keeps the verification facts (modelRef / format / modelVerified)
  // — a verified file for the WRONG provider stays stored (e.g. Hey
  // Jarvis's bundled openWakeWord model under Heed) and only the
  // status says Missing.
  const registryRecords = getPhraseRecords(admin.providerId);
  const changeHistory = listConfigChanges();
  const selectedVsApplied = compareSelectedVsApplied(admin, clientWake, appliedConfig);
  const fourStates = getFourModelStates({
    providerId: admin.providerId,
    wakePhrase: admin.wakePhrase,
    engine,
    audioContextState,
    adapterModelLoaded,
    adapterLoadedFile,
    runningPhrase,
  });
  // Live threshold under the precedence rule (client wins) vs the
  // stored Admin default — the Apply button exists exactly when they differ.
  const liveThreshold = sensitivityToThreshold(clientWake.sensitivity, admin.providerId);
  const adminThresholdPending = Math.abs(admin.detectionThreshold - liveThreshold) > 0.0005;
  // §AL: the server-verified session overrides the local test-role
  // switch when App passes isAdminSession (see Props). Without it,
  // the previous local behaviour is preserved.
  const isAdmin = isAdminSession ?? canChangeWakePhrase(role);
  /** Same precedence as `isAdmin`, for the mutation handlers below. */
  const requireSessionAdmin = (): { ok: true } | { ok: false; error: string } => {
    if (isAdminSession !== undefined) {
      return isAdminSession
        ? { ok: true }
        : { ok: false, error: 'Only an Admin can change this. Sign in with the admin account first.' };
    }
    return requireAdmin(role);
  };
  const support = phraseSupport(admin.providerId, draft.trim() || admin.wakePhrase);
  const activeStatus = resolvePhraseStatus(
    admin.providerId,
    admin.wakePhrase,
    { engineError: engine.listeningActive ? null : (engine.reason.includes('failed') || engine.reason.includes('cannot start') ? engine.reason : null) },
  );

  const updateAdmin = (next: AdminVoiceSettings) => {
    // Config-change history (Stream F): every Admin edit is logged
    // with old → new values, so a divergence between Admin defaults
    // and the live detector is traceable to the change that caused it.
    if (next.detectionThreshold !== admin.detectionThreshold) {
      logConfigChange('admin', 'detectionThreshold', String(admin.detectionThreshold), String(next.detectionThreshold));
    }
    if (next.cooldownMs !== admin.cooldownMs) {
      logConfigChange('admin', 'cooldownMs', String(admin.cooldownMs), String(next.cooldownMs));
    }
    if (next.providerId !== admin.providerId) {
      logConfigChange('admin', 'provider', admin.providerId, next.providerId);
    }
    if (next.wakePhrase !== admin.wakePhrase) {
      logConfigChange('admin', 'wakePhrase', admin.wakePhrase, next.wakePhrase);
    }
    if (next.wakeWordEnabled !== admin.wakeWordEnabled) {
      logConfigChange('admin', 'wakeWordEnabled', String(admin.wakeWordEnabled), String(next.wakeWordEnabled));
    }
    saveAdminSettings(next);
    onChange(next);
  };

  const savePhrase = () => {
    const gate = requireSessionAdmin();
    if (!gate.ok) { setNotice({ kind: 'error', text: gate.error }); return; }
    const check = validateWakePhrase(draft);
    if (!check.ok) { setNotice({ kind: 'error', text: check.reason }); return; }
    const next: AdminVoiceSettings = {
      ...admin,
      wakePhrase: check.phrase,
      updatedAt: Date.now(),
      updatedBy: 'admin (local development gate)',
    };
    updateAdmin(next);
    const s = resolvePhraseStatus(next.providerId, next.wakePhrase);
    setNotice({
      kind: s.handsFreeBlocked ? 'info' : 'ok',
      text: `Wake phrase changed to “${next.wakePhrase}” and is now active everywhere in the app. Status: ${PHRASE_STATUS_LABELS[s.status]} — ${s.reason}`,
    });
  };

  const restoreDefault = () => {
    const gate = requireSessionAdmin();
    if (!gate.ok) { setNotice({ kind: 'error', text: gate.error }); return; }
    const next: AdminVoiceSettings = {
      ...admin,
      wakePhrase: DEFAULT_WAKE_PHRASE,
      updatedAt: Date.now(),
      updatedBy: 'admin (local development gate)',
    };
    updateAdmin(next);
    setDraft(DEFAULT_WAKE_PHRASE);
    setNotice({ kind: 'ok', text: `Wake phrase restored to the default “${DEFAULT_WAKE_PHRASE}”.` });
  };

  const setProvider = (providerId: WakeWordProviderId) => {
    const gate = requireSessionAdmin();
    if (!gate.ok) { setNotice({ kind: 'error', text: gate.error }); return; }
    const next: AdminVoiceSettings = { ...admin, providerId, updatedAt: Date.now(), updatedBy: 'admin (local development gate)' };
    updateAdmin(next);
    // Registry rule R8: a provider switch re-resolves every phrase's
    // status (Hey Ali is Ready under Heed, Missing under openWakeWord;
    // Hey Jarvis is the mirror image). If the primary becomes
    // non-Ready while hands-free is on, primary falls back to Hey Ali.
    reresolveRegistry(providerId, { handsFreeOn: next.wakeWordEnabled });
    setNotice({
      kind: 'info',
      text: providerId === 'heed'
        ? 'Provider set to Heed (browser engine, on-device). Hands-free detection starts when wake-word listening is on and the active phrase is “Hey Ali” — its Heed model is bundled (hey_ali/wake.onnx, threshold 0.75). Any other phrase keeps tap-to-talk only.'
        : providerId === 'openwakeword'
          ? 'Provider set to openWakeWord (browser engine, on-device). Hands-free detection starts when wake-word listening is on and the active phrase has a bundled model — currently only “Hey Jarvis”. Any other phrase keeps tap-to-talk only.'
          : providerId === 'porcupine'
            ? 'Provider set to Picovoice Porcupine. Its engine is not integrated into this build and it needs a Picovoice AccessKey, so detection does not start.'
            : 'Provider cleared. No wake-word engine will run; tap-to-talk still works.',
    });
  };

  const setEnabled = (enabled: boolean) => {
    const gate = requireSessionAdmin();
    if (!gate.ok) { setNotice({ kind: 'error', text: gate.error }); return; }
    updateAdmin({ ...admin, wakeWordEnabled: enabled, updatedAt: Date.now(), updatedBy: 'admin (local development gate)' });
  };

  const setThreshold = (value: number) => {
    const gate = requireSessionAdmin();
    if (!gate.ok) { setNotice({ kind: 'error', text: gate.error }); return; }
    updateAdmin({ ...admin, detectionThreshold: value, updatedAt: Date.now(), updatedBy: 'admin (local development gate)' });
  };

  const setCooldown = (value: number) => {
    const gate = requireSessionAdmin();
    if (!gate.ok) { setNotice({ kind: 'error', text: gate.error }); return; }
    updateAdmin({ ...admin, cooldownMs: value, updatedAt: Date.now(), updatedBy: 'admin (local development gate)' });
  };

  const checkModelFile = async () => {
    const gate = requireSessionAdmin();
    if (!gate.ok) { setNotice({ kind: 'error', text: gate.error }); return; }
    setProbe({ at: Date.now(), text: 'Checking the model file on this server…' });
    const live = await resolveModelLive(admin.wakePhrase);
    setProbe({
      at: Date.now(),
      text: live.status === 'available'
        ? `Live check: model file ${live.modelFile} responded OK on this server — “${admin.wakePhrase}” can be detected hands-free.`
        : `Live check: ${live.explanation}`,
    });
  };

  const probeModelFiles = async () => {
    const gate = requireSessionAdmin();
    if (!gate.ok) { setNotice({ kind: 'error', text: gate.error }); return; }
    setProbing(true);
    try {
      setValidation(await validateModelFiles());
    } finally {
      setProbing(false);
    }
  };

  const clearLog = () => {
    const removed = clearErrorLog();
    setErrorLog([]);
    setNotice({ kind: 'info', text: `Error log cleared — ${removed} entr${removed === 1 ? 'y' : 'ies'} removed from this device.` });
  };

  return (
    <aside ref={panelRef} id="control-center" className="settings-panel admin-panel glass-panel glass-admin glass-panel-enter" aria-label="Admin Control Center — Voice Agent Settings">
      <div className="settings-head">
        <h2>Admin Control Center</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close admin panel">✕</button>
      </div>

      {/* §AL: when the server-verified session is a non-admin, say so
          plainly — the panel is normally hidden entirely by
          <AdminGate>, so reaching this notice means the gate was
          bypassed or the prop was passed without the gate. */}
      {isAdminSession === false && (
        <p className="notice notice-error" role="status">
          Sign in with the admin account on the sign-in page to change admin settings. You are viewing as a regular user.
        </p>
      )}

      {/* Stream 6 (16 Nov 2026): the "Not real security yet" banner was
          REMOVED here — the §7 auth tests now pass against the live
          server (tests/server-auth.test.js, tests/server-csrf.test.js,
          tests/server-key-management.test.js): unauthenticated admin
          calls → 401, missing/wrong CSRF → 403 csrf_failed, foreign
          Origin → 403 origin_rejected, logout revokes server-side.
          The local role switch below still exists, but it gates ONLY
          local wake-phrase / settings controls on this device — it
          grants nothing on the server. API keys, limits and usage are
          gated by the server admin session inside AdminProviderManager. */}
      <label className="field">
        <span>Viewing as (test role — not authentication)</span>
        <select value={role} onChange={(e) => onRoleChange(e.target.value as Role)}>
          <option value="admin">Admin</option>
          <option value="user">Regular user</option>
        </select>
        {!isAdmin && <small>You are viewing as a regular user: wake-phrase controls are read-only.</small>}
      </label>
      <div className="admin-actions">
        {isAdmin ? (
          <button className="btn" onClick={() => onRoleChange('user')}>Switch to User view</button>
        ) : (
          <button className="btn primary" onClick={() => onRoleChange('admin')}>Switch to Admin</button>
        )}
        <small>This switch gates only local controls on this device; it grants nothing on the server.</small>
      </div>

      {/* Agent C (23 Nov 2026) — section jump-list. Navigation only:
          it changes no section order, content or handler. Every link
          targets an id on the section (inline) or its mount wrapper. */}
      <nav className="admin-jumpnav" aria-label="Admin sections">
        <p className="admin-jumpnav-title">Admin sections — jump to</p>
        <div className="admin-jumpnav-groups">
          <div className="admin-jumpnav-group">
            <h4>Voice &amp; Detection</h4>
            <ul>
              <li><a href="#admin-wake-phrase">Wake phrase</a></li>
              <li><a href="#admin-phrase-registry">Phrase registry</a></li>
              <li><a href="#admin-live-detector">Live detector</a></li>
              <li><a href="#admin-model-states">Model — four states</a></li>
              <li><a href="#admin-mic">Microphone</a></li>
              <li><a href="#admin-detection-settings">Detection settings</a></li>
              <li><a href="#admin-d2">Noise-rejection pre-gate (D2)</a></li>
              <li><a href="#admin-model-status">Model status</a></li>
              <li><a href="#admin-training">Training status</a></li>
              <li><a href="#admin-test-results">Test results</a></li>
              <li><a href="#admin-platforms">Supported platforms</a></li>
              <li><a href="#admin-voice-system">Voice &amp; system settings</a></li>
              <li><a href="#admin-default-theme">Default theme</a></li>
              <li><a href="#admin-four-way">Four-way settings</a></li>
              <li><a href="#admin-recommended">Recommended defaults</a></li>
              <li><a href="#admin-presets">Presets</a></li>
              <li><a href="#admin-languages">Languages</a></li>
              <li><a href="#admin-features-ai">Features &amp; AI provider</a></li>
              <li><a href="#admin-model-health">Model availability &amp; health</a></li>
              <li><a href="#admin-client-settings">Client settings</a></li>
            </ul>
          </div>
          <div className="admin-jumpnav-group">
            <h4>Diagnostics</h4>
            <ul>
              <li><a href="#admin-diagnostics">Diagnostics console</a></li>
              <li><a href="#admin-error-log">Error log</a></li>
              <li><a href="#admin-event-history">Detector event history</a></li>
              <li><a href="#admin-config-history">Config change history</a></li>
              <li><a href="#admin-caps">Caps &amp; dropped counts</a></li>
            </ul>
          </div>
          <div className="admin-jumpnav-group">
            <h4>Users &amp; Clients</h4>
            <ul>
              <li><a href="#admin-analytics">Analytics</a></li>
              <li><a href="#admin-client-profiles">Client profiles</a></li>
              <li><a href="#admin-referrals">Referrals</a></li>
              <li><a href="#admin-offscreen">Off-screen allowlist</a></li>
            </ul>
          </div>
          <div className="admin-jumpnav-group">
            <h4>Providers &amp; APIs</h4>
            <ul>
              <li><a href="#admin-providers">Providers &amp; API keys</a></li>
              <li><a href="#admin-api-limits">API-call limits</a></li>
              <li><a href="#admin-cache">Cache</a></li>
            </ul>
          </div>
          <div className="admin-jumpnav-group">
            <h4>Content &amp; Knowledge</h4>
            <ul>
              <li><a href="#admin-kb">Knowledge training</a></li>
              <li><a href="#admin-final">Analytics, branding &amp; plans</a></li>
              <li><a href="#admin-store">Store</a></li>
              <li><a href="#admin-books">Books</a></li>
            </ul>
          </div>
          <div className="admin-jumpnav-group">
            <h4>Plans &amp; Payments</h4>
            <ul>
              <li><a href="#admin-subscriptions">Subscriptions</a></li>
              <li><a href="#admin-social-limits">Social limits</a></li>
              <li><a href="#admin-free-plan">Free-plan limits</a></li>
              <li><a href="#admin-feature-manager">Feature manager</a></li>
              <li><a href="#admin-whatsapp-1to1">WhatsApp 1:1 limits</a></li>
              <li><a href="#admin-whatsapp-posts">WhatsApp posts</a></li>
              <li><a href="#admin-feature-flags">Feature flags</a></li>
              <li><a href="#admin-licenses">Licenses</a></li>
              <li><a href="#admin-payment-methods">Payment methods</a></li>
            </ul>
          </div>
          <div className="admin-jumpnav-group">
            <h4>Control Center</h4>
            <ul>
              <li><a href="#admin-control-overview">Overview</a></li>
              <li><a href="#admin-control-features">Feature management</a></li>
              <li><a href="#admin-control-releases">Release management</a></li>
              <li><a href="#admin-control-clients">Client management</a></li>
              <li><a href="#admin-control-pages">Page management</a></li>
              <li><a href="#admin-control-analytics">Usage analytics</a></li>
              <li><a href="#admin-control-feedback">Feedback management</a></li>
              <li><a href="#admin-control-audit">Audit log</a></li>
            </ul>
          </div>
          <div className="admin-jumpnav-group">
            <h4>Community</h4>
            <ul>
              <li><a href="#admin-community-moderation">Community moderation</a></li>
              <li><a href="#admin-community-verified">Verified users — blue badge</a></li>
            </ul>
          </div>
          <div className="admin-jumpnav-group">
            <h4>Security &amp; App</h4>
            <ul>
              <li><a href="#admin-security">Security alerts</a></li>
              <li><a href="#admin-apk">APK management</a></li>
              <li><a href="#admin-agency">Agency info</a></li>
            </ul>
          </div>
        </div>
      </nav>

      <ScrollReveal><section className="admin-section" id="admin-wake-phrase">
        <h3>Voice Agent Settings — Wake Phrase</h3>
        <p className="current-phrase">Currently active: <strong>“{admin.wakePhrase}”</strong></p>
        <p className="engine-status">
          <strong>Hands-free status: {PHRASE_STATUS_LABELS[activeStatus.status]}</strong> — {activeStatus.reason}
        </p>

        <label className="field">
          <span>Wake phrase</span>
          <input
            type="text"
            value={draft}
            disabled={!isAdmin}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Hey Ali"
            aria-label="Wake phrase"
          />
          <small>1–4 words, letters only.</small>
        </label>

        <div className="admin-actions">
          <button className="btn primary" onClick={savePhrase} disabled={!isAdmin}>Save &amp; activate</button>
          <button className="btn" onClick={restoreDefault} disabled={!isAdmin}>Restore default “Hey Ali”</button>
        </div>

        {notice && <p className={`notice notice-${notice.kind}`} role="status">{notice.text}</p>}

        <div className={`support-box support-${support.status}`}>
          <strong>Provider support for “{draft.trim() || admin.wakePhrase}”:</strong>
          <p>{support.explanation}</p>
        </div>
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-phrase-registry">
        <h3>Phrase registry — which phrases can actually wake the agent</h3>
        <p className="privacy-note">
          One row per registry record (design docs/PHRASE-REGISTRY-DESIGN.md).
          Registry status is <strong>Ready / Missing / Unsupported</strong> — the
          display status next to it is the per-provider detail from
          resolvePhraseStatus. A phrase that is not <strong>Ready</strong> is visibly
          blocked from hands-free activation — the engine refuses to start for it
          and never silently listens for a different phrase instead. It still works
          for tap-to-talk commands. “Hi Ali”, “Hello Ali” and “Hey Ally” fire
          through the Hey Ali model as confusables (measured 3/3, 2/3, 2/3) — those
          fires are <strong>not</strong> support, so the rows stay Missing.
        </p>
        <table className="data-table">
          <thead><tr><th>Phrase</th><th>Registry</th><th>Display status</th><th>Model</th><th>Hands-free</th></tr></thead>
          <tbody>
            {registryRecords.map((record) => {
              const s = resolvePhraseStatus(admin.providerId, record.displayName);
              return (
                <tr key={record.phrase}>
                  <td>“{record.displayName}”{record.primary ? ' (primary)' : ''}{!record.enabled ? ' (disabled)' : ''}</td>
                  <td><span className={`chip chip-${record.status === 'Ready' ? 'ready' : record.status === 'Missing' ? 'model_required' : 'unsupported'}`}>{record.status}</span></td>
                  <td><span className={`chip chip-${s.status}`}>{PHRASE_STATUS_LABELS[s.status]}</span></td>
                  <td>{record.modelRef ? <><code>{record.modelRef}</code><br /><small>{record.format} · {record.modelVerified ? 'verified' : 'unverified'}</small></> : <small>no verified model{record.expectedModelFile ? ` (expected ${record.expectedModelFile})` : ''}</small>}</td>
                  <td>{s.handsFreeBlocked ? 'Blocked — tap-to-talk only' : 'Enabled'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <ul className="privacy-list">
          {registryRecords.map((record) => {
            const s = resolvePhraseStatus(admin.providerId, record.displayName);
            return <li key={record.phrase}><strong>“{record.displayName}”:</strong> {s.reason}{record.note ? <> <em>Registry note: {record.note}</em></> : null}</li>;
          })}
        </ul>
        <div className="admin-actions">
          <button className="btn" onClick={async () => { const gate = requireSessionAdmin(); if (!gate.ok) { setNotice({ kind: 'error', text: gate.error }); return; } const primary = registryRecords.find((r) => r.primary); if (!primary) { setNotice({ kind: 'error', text: 'No primary phrase in the registry.' }); return; } const result = await verifyPhraseModel(primary.phrase, admin.providerId); setNotice(result.ok ? { kind: 'ok', text: `Live probe for “${primary.displayName}”: status ${result.status} (file fetched and classified by its real ONNX signature).` } : { kind: 'error', text: `Live probe could not run: ${result.reason}` }); }} disabled={!isAdmin}>Verify primary phrase model (live probe)</button>
        </div>
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-live-detector">
        <h3>Live detector — client-selected vs actually applied</h3>
        <p className="privacy-note">{PRECEDENCE_RULE}</p>
        <p className="privacy-note">
          Client settings (sensitivity {clientWake.sensitivity}%, noise filter {clientWake.noiseFilter}%, phrase tolerance {clientWake.phraseTolerance}%, preset {clientWake.preset}) are the source of truth. “Applied” is read live.
        </p>
        <table className="data-table">
          <thead><tr><th>Setting</th><th>Selected</th><th>Applied (live)</th><th>Note</th></tr></thead>
          <tbody>
            {selectedVsApplied.map((row) => (
              <tr key={row.label}>
                <td><strong>{row.label}</strong>{row.diverged ? ' ⚠ divergent' : ''}</td>
                <td>{row.selected}</td>
                <td>{row.applied}</td>
                <td><small>{row.note}</small></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="admin-actions">
          <button className="btn primary" onClick={() => { const gate = requireSessionAdmin(); if (!gate.ok) { setNotice({ kind: 'error', text: gate.error }); return; } onApplyAdminToDetector(); setNotice({ kind: 'ok', text: `Admin threshold ${admin.detectionThreshold.toFixed(3)} applied to the detector via the client settings (sensitivity now ${loadClientWakeSettings().sensitivity}%). A later client change re-asserts the client values.` }); }} disabled={!isAdmin || !adminThresholdPending}>
            Apply Admin settings to detector
          </button>
        </div>
        <p className="privacy-note">
          {adminThresholdPending
            ? `Admin default threshold ${admin.detectionThreshold.toFixed(3)} is stored but NOT live — live is ${liveThreshold.toFixed(3)}.`
            : `Admin default threshold ${admin.detectionThreshold.toFixed(3)} agrees with the live threshold ${liveThreshold.toFixed(3)} — nothing to apply.`}
        </p>
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-model-states">
        <h3>Model — four states, never conflated</h3>
        <p className="privacy-note">
          Available, Loaded, Active and Working hands-free are four different facts. “Listening” is shown only for the Working state.
        </p>
        <table className="data-table">
          <thead><tr><th>State</th><th>Value</th><th>Detail</th></tr></thead>
          <tbody>
            <tr><td><strong>Available</strong> (bundled + verified)</td><td>{fourStates.available.label}</td><td>{fourStates.available.detail}</td></tr>
            <tr><td><strong>Loaded</strong> (session in memory)</td><td>{fourStates.loaded.label}</td><td>{fourStates.loaded.detail}</td></tr>
            <tr><td><strong>Active</strong> (detector running)</td><td>{fourStates.active.label}</td><td>{fourStates.active.detail}</td></tr>
            <tr><td><strong>Working hands-free</strong> (audio flowing)</td><td>{fourStates.working.label}</td><td>{fourStates.working.detail}</td></tr>
          </tbody>
        </table>
        <p className="privacy-note">
          AudioContext state: <strong>{audioContextState ?? 'none (no detector context)'}</strong>
          {runningPhrase ? <> · Detector phrase: <strong>“{runningPhrase}”</strong></> : null}
          {audioContextState === 'suspended' ? ' — suspended: tap anywhere to enable hands-free listening.' : ''}
        </p>
      </section></ScrollReveal>

      <label className="field switch-row">
        <span>Wake-word listening</span>
        <button
          className={`switch ${admin.wakeWordEnabled ? 'on' : ''}`}
          role="switch"
          aria-checked={admin.wakeWordEnabled}
          disabled={!isAdmin}
          onClick={() => setEnabled(!admin.wakeWordEnabled)}
        >
          <span className="knob" />
        </button>
      </label>
      <p className="engine-status"><strong>Engine status:</strong> {engine.listeningActive ? 'Listening' : 'Not listening'} — {engine.reason}</p>
      <p className="privacy-note">
        “Listening” only when the detector is running and audio is flowing. Current context: <strong>{audioContextState ?? 'none'}</strong>.
      </p>

      <ScrollReveal><section className="admin-section" id="admin-mic">
        <h3>Microphone — mute now</h3>
        <p className="privacy-note">
          {micMuted
            ? 'Microphone is MUTED. Nothing is listening.'
            : 'Mute stops the detector, speech recognition and mic tracks. Session-only.'}
        </p>
        <div className="admin-actions">
          {micMuted ? (
            <button className="btn primary" onClick={() => { const gate = requireSessionAdmin(); if (!gate.ok) { setNotice({ kind: 'error', text: gate.error }); return; } onUnmute(); setNotice({ kind: 'ok', text: 'Microphone unmuted. Wake-word listening resumes if it is enabled and the active phrase has a model.' }); }} disabled={!isAdmin}>Unmute microphone</button>
          ) : (
            <button className="btn danger" onClick={() => { const gate = requireSessionAdmin(); if (!gate.ok) { setNotice({ kind: 'error', text: gate.error }); return; } onMuteNow(); setNotice({ kind: 'ok', text: 'Microphone muted now — wake-word detector, speech recognition and mic tracks stopped.' }); }} disabled={!isAdmin}>🔇 Mute microphone now</button>
          )}
        </div>
        <small>“Stop Listening” alone does NOT mute — the detector keeps listening for the wake phrase.</small>
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-detection-settings">
        <h3>Detection settings (wired to the real detector)</h3>
        <p className="privacy-note">
          These sliders are shared: they apply to whichever engine is currently selected above
          ({admin.providerId === 'heed' ? 'Heed' : admin.providerId === 'openwakeword' ? 'openWakeWord' : 'no engine selected'}).
          Heed defaults are threshold 0.75 (the §AL shipped default; the model's own wake.json records its file threshold) with a 0.7 s internal refractory on top of the cooldown below;
          openWakeWord defaults are threshold 0.50. Switching provider re-applies the values shown here to the new engine.
        </p>
        <label className="field">
          <span>Detection threshold: {admin.detectionThreshold.toFixed(2)} {admin.providerId === 'heed' ? '(Heed engine — model default 0.75)' : admin.providerId === 'openwakeword' ? '(openWakeWord engine — default 0.50)' : ''}</span>
          <input
            type="range" min={0.1} max={0.9} step={0.05}
            value={admin.detectionThreshold}
            disabled={!isAdmin}
            onChange={(e) => setThreshold(parseFloat(e.target.value))}
            aria-label="Detection threshold"
          />
          <small>Higher = fewer false wakes, more missed wakes. Stored as the Admin default — it does NOT move the live detector.</small>
        </label>
        <label className="field">
          <span>Cooldown between detections: {(admin.cooldownMs / 1000).toFixed(1)} s {admin.providerId === 'heed' ? '(Heed engine — outer cooldown, on top of its 0.7 s internal refractory)' : admin.providerId === 'openwakeword' ? '(openWakeWord engine)' : ''}</span>
          <input
            type="range" min={500} max={10000} step={250}
            value={admin.cooldownMs}
            disabled={!isAdmin}
            onChange={(e) => setCooldown(parseInt(e.target.value, 10))}
            aria-label="Cooldown between detections"
          />
          <small>Default 2.0 s. Applies immediately.</small>
        </label>
      </section></ScrollReveal>

      {admin.providerId === 'heed' && (
        <ScrollReveal><section className="admin-section" id="admin-d2">
          <h3>Noise-rejection pre-gate (D2)</h3>
          <p className="privacy-note">
            Before the model scores a 1 s window, D2 checks it is speech-like: amplitude
            modulation ≥ {D2_MOD_THRESHOLD_DB} dB and spectral flatness in [{D2_FLAT_FFT_LO}, {D2_FLAT_FFT_HI}]. A window that
            fails is skipped — the model never sees it — so steady noise and pure tones
            cannot false-wake the agent. Genuine “Hey Ali” passes; a quiet “Hey Ali” may
            take longer (measured live-cadence D2 delay up to ~560 ms) while it waits for a passing window. The shipped default threshold of 0.75,
            2-frame trigger and 2 s cooldown are unchanged.
          </p>
          {engine.d2 ? (
            <ul className="privacy-list">
              <li><strong>Gate:</strong> {engine.d2.enabled ? 'On' : 'Off (measurement only — shipped default is on)'}</li>
              <li><strong>Client-selected bounds:</strong> flatness [{clientWake.d2.flatLo}, {clientWake.d2.flatHi}], modulation ≥ {clientWake.d2.modThreshold} dB, gate {clientWake.d2.enabled ? 'on' : 'off'} (noise filter {clientWake.noiseFilter}%)</li>
              <li><strong>Actually applied bounds:</strong> flatness [{engine.d2.appliedFlatLo ?? '—'}, {engine.d2.appliedFlatHi ?? '—'}], modulation ≥ {engine.d2.appliedModDb ?? '—'} dB{appliedConfig?.d2 ? ` (live adapter config)` : ' (adapter has not run yet — showing the last mirrored values)'}</li>
              <li><strong>Last gated window:</strong> {engine.d2.lastPass === null ? 'none yet' : engine.d2.lastPass ? 'Passed — scored by the model' : `Skipped${engine.d2.lastFailedRule ? ` (failed: ${engine.d2.lastFailedRule})` : ''}`}</li>
              <li><strong>Last gated at:</strong> {engine.d2.lastD2DecisionAt === null ? '—' : new Date(engine.d2.lastD2DecisionAt).toLocaleTimeString()}</li>
              <li><strong>Last modulation:</strong> {engine.d2.lastModDb === null ? '—' : `${engine.d2.lastModDb.toFixed(2)} dB (needs ≥ ${D2_MOD_THRESHOLD_DB})`}</li>
              <li><strong>Last flatness:</strong> {engine.d2.lastFlatFft === null ? '—' : `${engine.d2.lastFlatFft.toExponential(2)} (needs ${D2_FLAT_FFT_LO}–${D2_FLAT_FFT_HI})`}</li>
              <li><strong>Windows gated:</strong> {engine.d2.passedWindows} passed, {engine.d2.failedWindows} skipped</li>
            </ul>
          ) : (
            <p className="engine-status">No window gated yet.</p>
          )}
        </section></ScrollReveal>
      )}

      <label className="field">
        <span>Wake-word provider</span>
        <select value={admin.providerId} disabled={!isAdmin} onChange={(e) => setProvider(e.target.value as WakeWordProviderId)}>
          {(Object.keys(PROVIDERS) as WakeWordProviderId[]).map((id) => (
            <option key={id} value={id}>{PROVIDERS[id].label}</option>
          ))}
        </select>
        <small>
          Licence: {PROVIDERS[admin.providerId].licence}.
          {PROVIDERS[admin.providerId].needsAccount ? ' Needs a provider account.' : ' No account needed.'}
          {PROVIDERS[admin.providerId].needsKey ? ' Needs an access key (never in frontend code).' : ''}
          <br />{PROVIDERS[admin.providerId].customPhraseRequirement}
        </small>
      </label>

      <ScrollReveal><section className="admin-section" id="admin-model-status">
        <h3>Model status</h3>
        <p className="privacy-note">
          Model set: <strong>{MODEL_VERSION}</strong> · Last model update (files downloaded into
          this project): <strong>{MODEL_LAST_UPDATE}</strong>. Hashes below are the real SHA-256
          values of the files in <code>public/models/</code> (and <code>public/models/hey_ali/</code>),
          verified 14–15 Nov 2026 — see public/models/MODELS.md and public/models/hey_ali/MODELS.md.
          No remote update has ever run from this panel.
        </p>
        <table className="data-table">
          <thead><tr><th>Model file</th><th>Size</th><th>SHA-256</th><th>Status</th></tr></thead>
          <tbody>
            {MODEL_FILES.map((m) => (
              <tr key={m.file}>
                <td><code>{m.file}</code><br /><small>{m.purpose}</small></td>
                <td>{(m.sizeBytes / 1024).toFixed(0)} KB</td>
                <td title={m.sha256}><code>{shortHash(m.sha256)}</code><br /><small>{m.verifiedAgainstRelease ? '✓ matches release' : '⚠ observed only — no published checksum'}</small></td>
                <td><span className="chip chip-ready">Bundled</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="privacy-note">
          Active phrase model: <strong>{resolveModel(admin.wakePhrase).modelFile ?? 'none'}</strong> —{' '}
          {resolveModel(admin.wakePhrase).status === 'available' ? 'bundled and available.' : 'not available in this build.'}
        </p>
        <div className="admin-actions">
          <button className="btn" onClick={checkModelFile} disabled={!isAdmin}>Check model file on this server</button>
          <button className="btn" onClick={probeModelFiles} disabled={!isAdmin || probing}>{probing ? 'Probing model files…' : 'Probe all model signatures'}</button>
        </div>
        {probe && <p className="notice notice-info" role="status">{probe.text}</p>}
        {validation && (
          <>
            <p className="privacy-note">
              Live ONNX signature probe (fetched on this server just now — the manifest SHA-256 is the measured value from 14–15 Nov 2026, not re-hashed in the browser):
            </p>
            <table className="data-table">
              <thead><tr><th>Model file</th><th>Signature probe</th><th>Validation</th><th>Detail</th></tr></thead>
              <tbody>
                {validation.map((v) => (
                  <tr key={v.file}>
                    <td><code>{v.file}</code><br /><small>SHA-256 <code>{shortHash(v.expectedSha256)}</code> · {v.verifiedAgainstRelease ? '✓ matches release' : '⚠ observed only — no published checksum'}</small></td>
                    <td>{v.signature ?? 'not classified'}</td>
                    <td><span className={`chip ${v.status === 'verified' ? 'chip-ready' : v.status === 'mismatch' ? 'chip-failed' : v.status === 'present' ? 'chip-testing' : 'chip-unsupported'}`}>{v.status}</span></td>
                    <td><small>{v.detail}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        <p className="privacy-note">
          Model updates are local-file only: a new model appears when its file is placed in{' '}
          <code>public/models/</code> and verified.
        </p>
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-training">
        <h3>Training status</h3>
        <ul className="privacy-list">
          <li><strong>“Hey Ali” model: trained and bundled as a Heed export</strong> (<code>public/models/hey_ali/wake.onnx</code>, threshold 0.75). Trained by Ali, uploaded {MODEL_LAST_UPDATE}.</li>
          <li>The Heed model runs only in the Heed provider. openWakeWord still has no “Hey Ali” model.</li>
          <li>No LiveKit WakeWord 2.x “Hey Ali” model was ever trained here.</li>
          <li>10–15 real recordings of Ali saying “Hey Ali” are the <strong>evaluation set</strong> for the Heed model. No recordings have been collected yet.</li>
          <li>Per-group evaluation (male / female / child voices) is planned, not measured.</li>
        </ul>
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-test-results">
        <h3>Test results (measured, not simulated)</h3>
        <p className="privacy-note">Real-audio inference — full scores in tests/audio/results.json.</p>
        <ul className="privacy-list">
          <li>“Hey Jarvis”: <strong>5 of 8</strong> positive clips detected (scores 0.988–0.999).</li>
          <li>False positives: <strong>0 in 7</strong> negative files (max score 0.21 for similar names).</li>
          <li>False negatives: <strong>3 of 8</strong> files — one utterance was missed in all 3 renders.</li>
          <li>“Hey Ali” audio against the hey_jarvis model: <strong>does not trigger</strong> (max score 0.359, threshold 0.5).</li>
          <li>All clips were one synthetic English voice; real human voices, far-field and noisy conditions are untested.</li>
          <li>“Hey Ali” (Heed model — measured at the earlier default threshold, before the §AL default of 0.75): <strong>11 of 11</strong> positive clips detected — but <strong>8 of 13</strong> negatives also fire, including “Hey Ollie”, “Hey Alley”, “Hey Ali Baba”, “Hey Alex”, “Really”, pink noise and sine tones. No threshold separates the classes.</li>
          <li><strong>Live microphone detection in a real browser is unproven</strong> — it needs Ali&apos;s device test.</li>
        </ul>
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-platforms">
        <h3>Supported platforms</h3>
        <ul className="privacy-list">
          <li><strong>Web (this build):</strong> Chrome/Edge on desktop, Chrome on Android. Wake-word detection needs AudioContext + onnxruntime-web WASM.</li>
          <li><strong>Android app: not built.</strong> iOS app: not built. Desktop app: not built.</li>
          <li><strong>Background / locked-screen listening: not possible in a plain web page.</strong></li>
          <li>Not tested on a real Android phone, iPhone, or desktop install.</li>
        </ul>
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-voice-system">
        <h3>Voice &amp; system settings</h3>
        <label className="field">
          <span>Default language</span>
          <select value={settings.language} disabled={!isAdmin} onChange={(e) => onSettingsChange({ ...settings, language: e.target.value as LanguageChoice })}>
            {(Object.keys(LANGUAGE_LABELS) as LanguageChoice[]).map((k) => (
              <option key={k} value={k}>{LANGUAGE_LABELS[k]}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Default assistant voice</span>
          <select value={settings.voiceName ?? ''} disabled={!isAdmin} onChange={(e) => onSettingsChange({ ...settings, voiceName: e.target.value || null })}>
            <option value="">Browser default</option>
            {availableVoices.map((v) => (
              <option key={v.name + v.lang} value={v.name}>{v.name} ({v.lang})</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Speech speed: {settings.speechRate.toFixed(2)}×</span>
          <input
            type="range" min={0.5} max={2} step={0.05}
            value={settings.speechRate}
            disabled={!isAdmin}
            onChange={(e) => onSettingsChange({ ...settings, speechRate: parseFloat(e.target.value) })}
            aria-label="Speech speed"
          />
        </label>
        <label className="field switch-row">
          <span>Voice response</span>
          <button
            className={`switch ${settings.voiceResponseEnabled ? 'on' : ''}`}
            role="switch"
            aria-checked={settings.voiceResponseEnabled}
            disabled={!isAdmin}
            onClick={() => onSettingsChange({ ...settings, voiceResponseEnabled: !settings.voiceResponseEnabled })}
          >
            <span className="knob" />
          </button>
        </label>
      </section></ScrollReveal>

      {/* Stream 6 — Backend connection, API provider configuration, Usage
          limits + Usage analytics, wired to the real chat backend. When the
          backend is not running every section shows the honest "chat
          backend unavailable" state — never fake data.
          API-key management round (16 Nov 2026): the key-management,
          limits and usage sections are gated ONLY by the server admin
          session (HttpOnly cookie + in-memory CSRF token) inside
          AdminProviderManager — locked shows a sign-in form and no tables.
          The "Not real security yet" banner above was REMOVED by Stream 6
          once the §7 auth tests passed against the live server
          (tests/server-auth.test.js, tests/server-csrf.test.js). */}
      <div className="admin-mount" id="admin-providers">
<AdminProviderManager
        isAdmin={isAdmin}
        chatUserEmail={chatUserEmail ?? null}
        onChatUserEmailChange={onChatUserEmailChange ?? (() => {})}
      />
      </div>

      {/* Stream 5 — LOCAL-FIRST training UI: Admin-gated knowledge-base
          management (add / edit / delete facts, re-index, test retrieval,
          import / export, audit log), wired to the real chat backend.
          Gated only by the server admin session inside the section. */}
      <div className="admin-mount" id="admin-kb">
<KnowledgeTrainingSection />
      </div>

      {/* MASTER FINAL (Stream 7) — Stream 2 admin analytics (top
          questions / searches / most active users / commands / service
          usage) and admin user search (by email / name, with settings
          + usage), Stream 1 agency info (SHANNI SERVICES record —
          name/services/phone/details, admin-entered only, never
          invented). Each section enforces its own server admin
          session; a locked section shows its own sign-in state. */}
      <div className="admin-mount" id="admin-analytics">
<AdminAnalyticsSection />
      </div>
      {/* [Stage B1, 25 Nov 2026 — canonical client search] The old
          AdminUserSearch mount was removed here: client search is
          the Control Center's ClientManagementSection below (search
          by name/email/user ID + plan/date/status filters + per-client
          profile/activity). The AdminUserSearch component file and the
          GET /api/v1/admin/users routes are kept (server-side, still
          tested) — Stage C decides delete vs reuse. Do not re-mount it
          without reversing this decision in
          ~/workspace/verify-logs/next-phase/architecture/ARCHITECTURE-NOTE.md
          (workspace-root path — the note lives outside this project tree). */}
      {/* [138-feature round] N12 subscription limits + N1 OTA feature
          flags — Admin Panel only, never the Client Panel. */}
      <div className="admin-mount" id="admin-subscriptions">
<SubscriptionAdminSection csrfToken={adminCsrfToken} />
      </div>
      <div className="admin-mount" id="admin-social-limits">
<SocialLimitsAdminSection csrfToken={adminCsrfToken} />
      </div>
      {/* [Round §AD, Stream 6 — FREE plan, 20 Nov 2026] Free ($0)
          per-feature daily limits (5 uses/feature/day by default,
          admin-settable global + per-user). Binds only Free-plan users. */}
      <div className="admin-mount" id="admin-free-plan">
<FreePlanLimitsAdminSection csrfToken={adminCsrfToken} />
      </div>
      {/* [Round §AI, Stream 1 — per-user API-call limits, 20 Nov 2026]
          Ali's binding rule: max 1 API call/user/day by default
          (admin-settable global + per-user). Binds every non-admin
          user, whatever their plan; admins are never limited. Local
          layers (KB / local model) never spend the budget. */}
      <div className="admin-mount" id="admin-api-limits">
<ApiCallLimitsAdminSection csrfToken={adminCsrfToken} />
      </div>
      {/* [Admin Feature Manager, 19 Nov 2026] Toggle features on/off
          (global + per-client), per-client limits, custom voice
          commands + canned replies (migration v26; backlog §AC-B).
          The panel manages features that EXIST — a brand-new native
          capability still needs a code build. */}
      <div className="admin-mount" id="admin-feature-manager">
<FeatureManagerAdminSection csrfToken={adminCsrfToken} />
      </div>
      {/* [WhatsApp 1:1 limits, 19 Nov 2026] Semi-auto 1:1 daily limits
          (migration v25; backlog §W). Default 10/day per kind. */}
      <div className="admin-mount" id="admin-whatsapp-1to1">
<WhatsApp1to1AdminSection csrfToken={adminCsrfToken} />
      </div>
      {/* [WhatsApp posts, 19 Nov 2026] All clients' scheduled WhatsApp
          group/channel posts (migration v24; backlog §T2). Read-only —
          the admin never posts; only the owning client posts, by
          their own tap. */}
      <div className="admin-mount" id="admin-whatsapp-posts">
<WhatsAppPostsAdminSection csrfToken={adminCsrfToken} />
      </div>
      <div className="admin-mount" id="admin-feature-flags">
<FeatureFlagsAdminSection csrfToken={adminCsrfToken} />
      </div>
      {/* [Client delivery model v2, 19 Nov 2026] Licenses: issue, pause,
          block, device binding (1 license = 1 device), deactivation
          approvals, per-client daily limits, grace period (backlog §AC-E). */}
      <div className="admin-mount" id="admin-licenses">
<LicenseAdminSection csrfToken={adminCsrfToken} />
      </div>
      {/* [Round §AE, Stream 3 — Admin Panel NEXT LEVEL, 20 Nov 2026;
          wired to the real client-profiles API (v29) in round §AF
          Stream 3] Client Profiles: search clients by email / name /
          UID (JS-0001 …), open a profile (rating, statement card,
          per-feature usage, peak hours, searches, feedback, licences,
          tamper/audit events) from GET /api/v1/admin/clients/:uid,
          and act on it (plan, per-feature limits, rating,
          pause/block, JSON export). */}
      <div className="admin-mount" id="admin-client-profiles">
<ClientProfilesAdminSection csrfToken={adminCsrfToken} selectedUid={deepProfileUid} />
      </div>
      {/* [Round §AF, Stream 2 — Referral system, 20 Nov 2026;
          migration v30] Bonus credits per activated referral
          (default 5, admin-settable 1–10000), referral totals,
          recent referrals and per-client referral stats from
          GET /api/v1/admin/referrals/*. 1 credit = 1 extra chat
          message beyond the daily allowance; the bonus is credited
          only after the referred client sends their first counted
          chat message. No payments involved. */}
      <div className="admin-mount" id="admin-referrals">
<ReferralAdminSection csrfToken={adminCsrfToken} />
      </div>
      {/* [Round §AH Stream 9 — Off-screen wake allowlist, 20 Nov 2026;
          Ali's binding rule] Which commands may run on a background /
          lock-screen wake (default: answer a call, dial a dictated
          number after read-back + yes, flashlight on/off). Admin-only
          GET/PUT /api/v1/admin/offscreen-allowlist, stored in the
          existing app_settings table (no new migration); every change
          is written to audit_log. The list is never silently expanded. */}
      <div className="admin-mount" id="admin-offscreen">
<OffscreenAllowlistAdminSection csrfToken={adminCsrfToken} />
      </div>
      {/* [Finalization round, Worker C] analytics charts, logos, naats,
          key management, plan management, automation limits + list,
          feedback inbox — full admin control. */}
      <div className="admin-mount" id="admin-final">
<AdminFinalSections csrfToken={adminCsrfToken} />
      </div>
      {/* [Round §AD, Stream 7 — payment methods] Bank card, JazzCash,
          Easypaisa, Binance config — all empty by default; no payment
          provider is integrated, so checkout always answers 501 and
          no payment is ever taken. Mounted after the subscription
          plans section (AdminFinalSections). */}
      <div className="admin-mount" id="admin-payment-methods">
<PaymentMethodsAdminSection csrfToken={adminCsrfToken} />
      </div>
      {/* [Phase 4 — security alerts + live sessions, 22 Nov 2026]
          Intrusion events + live sessions with two-step revoke. */}
      <div className="admin-mount" id="admin-security">
<SecurityAlertsSection csrfToken={adminCsrfToken} />
      </div>
      {/* [Phase 8 — central cache, 22 Nov 2026] Per-source cache status + manual refresh. */}
      <div className="admin-mount" id="admin-cache">
<CacheAdminSection csrfToken={adminCsrfToken} />
      </div>
      {/* [Phase 6 Shared Consistency, 22 Nov 2026] APK management —
          ported from the Lovable package (see import note above).
          Admin Panel only, never the Client Panel. Until the admin
          publishes through the panel, the website serves the Drive
          fallback link (brand.ts APK_DOWNLOAD_PATH). */}
      <div className="admin-mount" id="admin-apk">
<ApkManagementSection />
      </div>
      <div className="admin-mount" id="admin-agency">
<AgencyInfoSection />
      </div>
      {/* [JSS FINAL ADMIN CONTROL CENTER, Stream B (UI), 24 Nov 2026]
          The 7 Control Center mounts. Each section is admin-only (the
          whole panel sits behind <AdminGate> in App.tsx) and fetches
          only through the control-center adapter. */}
      <div className="admin-mount" id="admin-control-overview">
<AdminControlOverview csrfToken={adminCsrfToken} />
      </div>
      {/* Stage C1 duplicate-id fix (25 Nov 2026): this mount div
          used to share the id "admin-control-features" with the
          FeatureManagementCenter section itself. The section keeps
          the id (jump-nav + tests target it); the mount div is
          renamed so the id is unique in the document. */}
      <div className="admin-mount" id="admin-control-features-mount">
<FeatureManagementCenter csrfToken={adminCsrfToken} />
      </div>
      <div className="admin-mount" id="admin-control-releases">
<ReleaseManagementSection csrfToken={adminCsrfToken} />
      </div>
      <div className="admin-mount" id="admin-control-clients">
<ClientManagementSection
  csrfToken={adminCsrfToken}
  onOpenDeepProfile={(uid) => {
    setDeepProfileUid(uid);
    document.getElementById('admin-client-profiles')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }}
/>
      </div>
      {/* Stage C4 (§6) — dedicated Page Management (existing
          sections only: edit / publish / unpublish / archive /
          order / plan+group visibility; no create, no delete). */}
      <div className="admin-mount" id="admin-control-pages-mount">
<PageManagementSection csrfToken={adminCsrfToken} />
      </div>
      <div className="admin-mount" id="admin-control-analytics">
<ControlCenterAnalyticsSection csrfToken={adminCsrfToken} />
      </div>
      <div className="admin-mount" id="admin-control-feedback">
<AdminFeedbackSection csrfToken={adminCsrfToken} />
      </div>
      <div className="admin-mount" id="admin-control-audit">
<AdminAuditLogSection csrfToken={adminCsrfToken} />
      </div>
      {/* Stage C3 (§2) — admin announcements with honest delivery reporting. */}
      <div className="admin-mount" id="admin-control-announcements">
<AdminAnnouncementsSection csrfToken={adminCsrfToken} />
      </div>
      {/* [MASTER UPGRADE, 26 Nov 2026] Community moderation queue +
          verified-user (blue badge) management. Plain mount divs, not
          ScrollReveal — the panel's pinned 24 ScrollReveal sections
          are unchanged. Each section is admin-only (whole panel
          behind <AdminGate>) and counts as an .admin-section, so the
          DashboardHome "Admin Panel — N sections" card picks them up. */}
      <div className="admin-mount" id="admin-community-moderation-mount">
<ModerationAdminSection csrfToken={adminCsrfToken} />
      </div>
      <div className="admin-mount" id="admin-community-verified-mount">
<VerifiedUsersAdminSection csrfToken={adminCsrfToken} />
      </div>
      {/* [Big round, 18 Nov 2026] Store + Books admin management
          (add/edit/delete products and books; orders list). */}
      <div className="admin-mount" id="admin-store">
<StorePanel userEmail={chatUserEmail ?? null} csrfToken={adminCsrfToken} isAdmin />
      </div>
      <div className="admin-mount" id="admin-books">
<BooksPanel userEmail={chatUserEmail ?? null} csrfToken={adminCsrfToken} isAdmin />
      </div>

      {/* MASTER FINAL (Stream 7) — Stream 5 default theme: the theme a
          fresh install starts with. A user's own stored theme always
          wins over this (themes.ts resolveTheme). */}
      <ScrollReveal><section className="admin-section" id="admin-default-theme">
        <h3>Default theme for fresh installs</h3>
        <p className="privacy-note">
          A user&apos;s own stored theme always wins over this.
        </p>
        <label className="field">
          <span>Default theme</span>
          <select
            value={adminDefaultTheme(admin)}
            onChange={(e) => {
              const gate = requireSessionAdmin();
              if (!gate.ok) { setNotice({ kind: 'error', text: gate.error }); return; }
              const next = e.target.value;
              if (!isThemeId(next)) return;
              updateAdmin({ ...admin, defaultTheme: next, updatedAt: Date.now(), updatedBy: 'admin (local development gate)' });
              setNotice({ kind: 'ok', text: `Default theme for fresh installs set to “${THEMES.find((t) => t.id === next)?.name ?? next}”.` });
            }}
          >
            {THEMES.map((t) => (<option key={t.id} value={t.id}>{t.name}</option>))}
          </select>
        </label>
      </section></ScrollReveal>

      {/* Agent C (23 Nov 2026) — ONE diagnostics area: the error log,
          the detector event history, the config change history and the
          Diagnostics console below are a single admin-only console
          (grouped visually; section order inside is unchanged). */}
      <div className="admin-diagnostics-group" aria-label="Diagnostics — admin console">
      <ScrollReveal><section className="admin-section" id="admin-error-log">
        <h3>Error log (this device only)</h3>
        <p className="privacy-note">
          Client errors captured by the app, newest last. Nothing is uploaded.
        </p>
        {errorLog.length === 0
          ? <p className="privacy-note">No errors logged.</p>
          : (
            <ul className="log-list">
              {errorLog.slice(-20).map((entry) => (
                <li key={entry.id}>
                  <time>{new Date(entry.at).toLocaleString()}</time>{' '}
                  <strong>[{entry.source}]</strong> {entry.message}
                </li>
              ))}
            </ul>
          )}
        <div className="admin-actions">
          <button className="btn" onClick={() => setErrorLog(listErrorLog())}>Refresh log</button>
          <button className="btn" onClick={clearLog} disabled={errorLog.length === 0}>Clear error log</button>
        </div>
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-event-history">
        <h3>Diagnostic event history (this session)</h3>
        <p className="privacy-note">
          The full detector event log, newest first. The log holds the last 50 entries.
        </p>
        <label className="field">
          <span>Filter by event type</span>
          <select value={eventFilter} onChange={(e) => setEventFilter(e.target.value as 'all' | DetectorEventType)}>
            <option value="all">All event types</option>
            {([...new Set(detectorEvents.map((e) => e.type))] as DetectorEventType[]).map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </label>
        {detectorEvents.length === 0 ? (
          <p className="privacy-note">No detector events yet.</p>
        ) : (
          <ul className="log-list">
            {[...detectorEvents].reverse()
              .filter((e) => eventFilter === 'all' || e.type === eventFilter)
              .map((e) => (
                <li key={e.id}>
                  <time>{new Date(e.at).toLocaleString()}</time>{' '}
                  <strong>[{e.type}]</strong> {e.detail}
                </li>
              ))}
          </ul>
        )}
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-config-history">
        <h3>Configuration change history</h3>
        <p className="privacy-note">
          Append-only log of who changed what — old value → new value and timestamp. Capped at 100 entries.
        </p>
        <ul className="privacy-list">
          <li>Last Admin change: <strong>{admin.updatedAt ? new Date(admin.updatedAt).toLocaleString() : 'never (default “Hey Ali” in use)'}</strong></li>
          <li>Changed by: <strong>{admin.updatedBy ?? '—'}</strong></li>
          <li>Provider: <strong>{PROVIDERS[admin.providerId].label}</strong></li>
        </ul>
        {changeHistory.length === 0 ? (
          <p className="privacy-note">No configuration changes logged yet.</p>
        ) : (
          <ul className="log-list">
            {[...changeHistory].reverse().map((entry) => (
              <li key={entry.id}>
                <time>{new Date(entry.at).toLocaleString()}</time>{' '}
                <strong>[{CONFIG_CHANGE_SOURCE_LABELS[entry.source]}]</strong> {entry.field}: {entry.oldValue} → {entry.newValue}
              </li>
            ))}
          </ul>
        )}
        <div className="admin-actions">
          <button className="btn" onClick={() => { clearConfigChangeHistory(); setNotice({ kind: 'info', text: 'Configuration change history cleared on this device.' }); }} disabled={changeHistory.length === 0}>Clear change history</button>
        </div>
      </section></ScrollReveal>


      {/* Agent C (23 Nov 2026) — Diagnostics console: the one place that
          receives everything removed from normal users (Client §12
          diagnostics + the main-view detector panel): live runtime, last
          wake score / last engine error (raw string is fine here —
          admins only), last gate decision + last failed rule, the 17
          pipeline stages, the last 10 detector events, the export and
          the caps. The full logs stay in their own sections in this
          same group. wakeRuntime / stages / onExportDiagnostics are
          optional props until App passes them (sync step); until then
          the console shows the engine-derived values and says plainly
          what is not connected yet. */}
      <section className="admin-section admin-diagnostics" id="admin-diagnostics" aria-label="Diagnostics — admin console">
        <h3><span className="admin-diag-badge">Admin diagnostics</span> Diagnostics — admin console</h3>
        <p className="privacy-note">
          Admin-only console — not a user settings page. Live detector state, the D2 pre-gate, pipeline stages and the diagnostics export live here, with the error log, event history and change history in this group.
        </p>
        <h4>Live detector runtime</h4>
        <p>
          <span className={`admin-diag-status ${engine.listeningActive ? 'is-live' : 'is-idle'}`}>{engine.listeningActive ? 'Listening' : 'Not listening'}</span>{' '}
          {engine.reason}
        </p>
        <div className="admin-stat-row">
          <div className="admin-stat">
            <span className="admin-stat-label">Last wake score</span>
            <strong className="admin-stat-value">{wakeRuntime?.lastDetectionScore === null || wakeRuntime?.lastDetectionScore === undefined ? '—' : wakeRuntime.lastDetectionScore.toFixed(3)}</strong>
            <span className="admin-stat-hint">{wakeRuntime?.lastDetectedAt ? `Last detection ${new Date(wakeRuntime.lastDetectedAt).toLocaleString()}` : 'No detection yet'}</span>
          </div>
          <div className="admin-stat">
            <span className="admin-stat-label">Last engine error</span>
            <strong className="admin-stat-value">{wakeRuntime?.lastError ?? '—'}</strong>
            <span className="admin-stat-hint">Raw string — admins only. Also carried in the engine status above when the engine stopped.</span>
          </div>
          <div className="admin-stat">
            <span className="admin-stat-label">AudioContext</span>
            <strong className="admin-stat-value">{audioContextState ?? 'none'}</strong>
            <span className="admin-stat-hint">{runningPhrase ? `Listening for “${runningPhrase}”` : 'No detector phrase'}</span>
          </div>
          <div className="admin-stat">
            <span className="admin-stat-label">D2 windows gated</span>
            <strong className="admin-stat-value">{engine.d2 ? `${engine.d2.passedWindows} passed · ${engine.d2.failedWindows} skipped` : '—'}</strong>
            <span className="admin-stat-hint">{engine.d2?.lastPass === null || engine.d2?.lastPass === undefined ? 'No window gated yet' : engine.d2.lastPass ? 'Last gate decision: passed — model ran' : `Last gate decision: skipped${engine.d2.lastFailedRule ? ` (failed: ${engine.d2.lastFailedRule})` : ''}`}</span>
          </div>
        </div>
        {!wakeRuntime && (
          <p className="admin-diag-note">Live runtime (last wake score, last detection time, last engine error) is not connected to this panel yet — App still has to pass <code>wakeRuntime</code>. Until then the values above come from the live engine status.</p>
        )}
        <h4>Pipeline stages (17)</h4>
        {stages ? (
          <table className="data-table">
            <thead><tr><th>Stage</th><th>Value</th><th>Status</th><th>Bound</th></tr></thead>
            <tbody>
              {stages.map((s) => (
                <tr key={s.id}>
                  <td><strong>{s.label}</strong>{s.detail ? <><br /><small>{s.detail}</small></> : null}{s.at ? <><br /><small>{new Date(s.at).toLocaleTimeString()}</small></> : null}</td>
                  <td>{stageDisplayValue(s)}{s.failureLabel ? <><br /><small className="warning-text">{stageFailureLabelText(s.failureLabel)}</small></> : null}</td>
                  <td>{stageDisplayStatus(s)}</td>
                  <td><small>{s.bound ?? '—'}</small></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="admin-diag-note">Pipeline stages are not connected to this panel yet — App still has to pass <code>stages</code>. The 17 stages (mic → state machine) stay visible in the Client diagnostics section until the sync step wires them here. A stage with no data reports “no data” — never a success.</p>
        )}
        <h4>Recent detector events (last 10)</h4>
        {detectorEvents.length === 0 ? (
          <p className="privacy-note">No detector events yet.</p>
        ) : (
          <ul className="log-list">
            {[...detectorEvents].slice(-10).reverse().map((e) => (
              <li key={e.id}>
                <time>{new Date(e.at).toLocaleTimeString()}</time>{' '}
                <strong>[{e.type}]</strong> {e.detail}
              </li>
            ))}
          </ul>
        )}
        <p className="admin-diag-note">Full filterable log: <button type="button" className="admin-jump-link" onClick={() => document.getElementById('admin-event-history')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Diagnostic event history</button> in this group.</p>
        <h4>Export diagnostics report</h4>
        <label className="field switch-row">
          <span>Include contacts (phone numbers)</span>
          <button className={`switch ${exportContacts ? 'on' : ''}`} role="switch" aria-checked={exportContacts} disabled={!onExportDiagnostics} onClick={() => setExportContacts(!exportContacts)} aria-label="Include contacts in export">
            <span className="knob" />
          </button>
        </label>
        <label className="field switch-row">
          <span>Include conversation turns</span>
          <button className={`switch ${exportConversation ? 'on' : ''}`} role="switch" aria-checked={exportConversation} disabled={!onExportDiagnostics} onClick={() => setExportConversation(!exportConversation)} aria-label="Include conversation in export">
            <span className="knob" />
          </button>
        </label>
        <div className="admin-actions admin-diag-actions">
          <button className="btn" disabled={!onExportDiagnostics} onClick={() => onExportDiagnostics?.({ includeContacts: exportContacts, includeConversation: exportConversation })}>Export report (JSON download)</button>
          {!onExportDiagnostics && <small>Export is not connected to this panel yet — App still has to pass <code>onExportDiagnostics</code>.</small>}
        </div>
        <small>Client-side download, no upload. Secrets are refused.</small>
        <h4>Caps &amp; dropped counts</h4>
        <ul className="privacy-list">
          <li>Detector events dropped by the 50-entry cap: <strong>{getDetectorEventsDroppedCount()}</strong></li>
          <li>Error-log entries dropped by the 100-entry cap: <strong>{getErrorLogDroppedCount()}</strong></li>
          <li>Config-change history entries dropped by the 100-entry cap: <strong>{getConfigChangeHistoryDroppedCount()}</strong></li>
        </ul>
        <p className="admin-diag-note">Full section: <button type="button" className="admin-jump-link" onClick={() => document.getElementById('admin-caps')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Diagnostics — caps &amp; dropped counts</button> at the end of this panel.</p>
      </section>
      </div>

      {/* Wave 3 INTEGRATION — four-way settings, presets, languages, features, model health, client reset. */}
      <ScrollReveal><section className="admin-section" id="admin-four-way">
        <h3>Four-way settings — global recommended / client personal / Admin enforced / live applied</h3>
        <p className="privacy-note">
          Precedence (highest wins): system hard floors &gt; Admin enforced &gt; client personal &gt; Admin recommended &gt; built-in defaults.
        </p>
        <table className="data-table">
          <thead><tr><th>Setting</th><th>Admin recommended</th><th>Client personal</th><th>Admin enforced</th><th>Live applied</th></tr></thead>
          <tbody>
            <tr>
              <td>Sensitivity</td>
              <td>{admin.recommended.sensitivity ?? '—'}</td>
              <td>{clientWake.sensitivity}%</td>
              <td>{admin.enforced.minSensitivity !== undefined || admin.enforced.maxSensitivity !== undefined ? <span className="enforced-badge">⛔ ENFORCED {admin.enforced.minSensitivity ?? 0}–{admin.enforced.maxSensitivity ?? 100}%</span> : '— (none)'}</td>
              <td>{appliedConfig ? appliedConfig.detectionThreshold.toFixed(3) : '—'}</td>
            </tr>
            <tr>
              <td>Noise filter</td>
              <td>{admin.recommended.noiseFilter ?? '—'}</td>
              <td>{clientWake.noiseFilter}%{clientWake.d2Detached ? ' (D2 detached)' : ''}</td>
              <td>— (none)</td>
              <td>{appliedConfig?.d2 ? `flatness ${appliedConfig.d2.flatLo}–${appliedConfig.d2.flatHi}, mod ≥ ${appliedConfig.d2.modThresholdDb} dB` : 'no D2 gate (openWakeWord)'}</td>
            </tr>
            <tr>
              <td>Phrase tolerance</td>
              <td>{admin.recommended.phraseTolerance ?? '—'}</td>
              <td>{clientWake.phraseTolerance}%</td>
              <td>— (none)</td>
              <td>{appliedConfig?.confirmationBar === null || appliedConfig?.confirmationBar === undefined ? 'off' : appliedConfig.confirmationBar.toFixed(4)}</td>
            </tr>
            <tr>
              <td>Volume</td>
              <td>—</td>
              <td>{Math.round(settings.volume * 100)}%</td>
              <td>{admin.enforced.maxVolume !== undefined ? <span className="enforced-badge">⛔ ENFORCED max {Math.round(admin.enforced.maxVolume * 100)}%</span> : '— (none)'}</td>
              <td>{Math.round(settings.volume * 100)}%</td>
            </tr>
            <tr>
              <td>Barge-in</td>
              <td>—</td>
              <td>{settings.bargeIn ? 'on' : 'off'}</td>
              <td>{admin.enforced.requireBargeInOff ? <span className="enforced-badge">⛔ ENFORCED off</span> : '— (none)'}</td>
              <td>{settings.bargeIn && !admin.enforced.requireBargeInOff ? 'on' : 'off'}</td>
            </tr>
          </tbody>
        </table>
        <small>Admin-enforced bounds start empty. Each enforced bound is announced in the client panel and logged when it bites.</small>
        {admin.providerId === 'openwakeword' && (
          <p className="warning-text">C-30: openWakeWord ignores the noise filter and confirmation controls (no D2 pre-gate, no confirmation bar).</p>
        )}
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-recommended">
        <h3>Recommended defaults &amp; enforced bounds</h3>
        <p className="privacy-note">Recommended values apply only to fresh installs and on “Restore Recommended Defaults”.</p>
        <div className="field">
          <span>Recommended sensitivity / noise filter / tolerance</span>
          <div className="add-phrase-row">
            <input type="number" min={0} max={100} value={admin.recommended.sensitivity ?? ''} disabled={!isAdmin} placeholder="Sensitivity" aria-label="Recommended sensitivity"
              onChange={(e) => updateAdmin({ ...admin, recommended: { ...admin.recommended, sensitivity: e.target.value === '' ? undefined : parseInt(e.target.value, 10), updatedAt: Date.now(), updatedBy: 'admin (local development gate)' } })} />
            <input type="number" min={0} max={100} value={admin.recommended.noiseFilter ?? ''} disabled={!isAdmin} placeholder="Noise filter" aria-label="Recommended noise filter"
              onChange={(e) => updateAdmin({ ...admin, recommended: { ...admin.recommended, noiseFilter: e.target.value === '' ? undefined : parseInt(e.target.value, 10), updatedAt: Date.now(), updatedBy: 'admin (local development gate)' } })} />
            <input type="number" min={0} max={100} value={admin.recommended.phraseTolerance ?? ''} disabled={!isAdmin} placeholder="Tolerance" aria-label="Recommended tolerance"
              onChange={(e) => updateAdmin({ ...admin, recommended: { ...admin.recommended, phraseTolerance: e.target.value === '' ? undefined : parseInt(e.target.value, 10), updatedAt: Date.now(), updatedBy: 'admin (local development gate)' } })} />
          </div>
          <small>Last updated: {admin.recommended.updatedAt ? new Date(admin.recommended.updatedAt).toLocaleString() : 'never'} by {admin.recommended.updatedBy ?? '—'}.</small>
        </div>
        <div className="field">
          <span>Enforced bounds (empty by default)</span>
          <div className="add-phrase-row">
            <input type="number" min={0} max={1} step={0.05} value={admin.enforced.maxVolume ?? ''} disabled={!isAdmin} placeholder="Max volume 0–1" aria-label="Enforced max volume"
              onChange={(e) => updateAdmin({ ...admin, enforced: { ...admin.enforced, maxVolume: e.target.value === '' ? undefined : parseFloat(e.target.value), updatedAt: Date.now(), updatedBy: 'admin (local development gate)' } })} />
            <input type="number" min={0} max={100} value={admin.enforced.minSensitivity ?? ''} disabled={!isAdmin} placeholder="Min sensitivity" aria-label="Enforced min sensitivity"
              onChange={(e) => updateAdmin({ ...admin, enforced: { ...admin.enforced, minSensitivity: e.target.value === '' ? undefined : parseInt(e.target.value, 10), updatedAt: Date.now(), updatedBy: 'admin (local development gate)' } })} />
            <input type="number" min={0} max={100} value={admin.enforced.maxSensitivity ?? ''} disabled={!isAdmin} placeholder="Max sensitivity" aria-label="Enforced max sensitivity"
              onChange={(e) => updateAdmin({ ...admin, enforced: { ...admin.enforced, maxSensitivity: e.target.value === '' ? undefined : parseInt(e.target.value, 10), updatedAt: Date.now(), updatedBy: 'admin (local development gate)' } })} />
          </div>
          <label className="field switch-row">
            <span>Require barge-in off</span>
            <button className={`switch ${admin.enforced.requireBargeInOff ? 'on' : ''}`} role="switch" aria-checked={!!admin.enforced.requireBargeInOff} disabled={!isAdmin}
              onClick={() => updateAdmin({ ...admin, enforced: { ...admin.enforced, requireBargeInOff: !admin.enforced.requireBargeInOff, updatedAt: Date.now(), updatedBy: 'admin (local development gate)' } })} aria-label="Require barge-in off">
              <span className="knob" />
            </button>
          </label>
        </div>
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-presets">
        <h3>Available presets — actual values &amp; measured trade-offs</h3>
        <table className="data-table">
          <thead><tr><th>Preset</th><th>Values</th><th>Applied</th><th>Measured trade-off (recorded clips)</th></tr></thead>
          <tbody>
            {(Object.keys(WAKE_PRESETS) as Array<keyof typeof WAKE_PRESETS>).map((id) => {
              const def = WAKE_PRESETS[id];
              const applied = presetToAppliedConfig(id, admin.providerId);
              return (
                <tr key={id}>
                  <td><strong>{def.label}</strong>{clientWake.preset === id ? ' (active)' : ''}</td>
                  <td>sensitivity {def.values.sensitivity}%, noise {def.values.noiseFilter}%, tolerance {def.values.phraseTolerance}%</td>
                  <td>threshold {applied.threshold.toFixed(3)}{applied.d2 ? `, flatness ${applied.d2.flatLo}–${applied.d2.flatHi}` : ', no D2'}{applied.confirmationBar === null ? ', confirmation off' : `, bar ${applied.confirmationBar.toFixed(4)}`}</td>
                  <td><small>{def.description}</small></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <small>“Custom” is the client’s own current sliders, never Balanced values in disguise.</small>
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-languages">
        <h3>Available languages</h3>
        <table className="data-table">
          <thead><tr><th>Language</th><th>Script</th><th>Command coverage</th></tr></thead>
          <tbody>
            {EXTENDED_LANGUAGE_IDS.map((id: ExtendedLanguageId) => {
              const entry = LANGUAGE_REGISTRY[id];
              return (
                <tr key={id}>
                  <td><strong>{entry.displayName}</strong> ({entry.nativeName}){entry.rtl ? ' · RTL' : ''}</td>
                  <td>{entry.scripts.join(', ')}</td>
                  <td>{entry.parserCoverage}<br /><small>{entry.coverageNotes}</small></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <small>Fresh installs default to English. Support is unknown-until-tried except English.</small>
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-features-ai">
        <h3>Features &amp; AI provider</h3>
        <ul className="privacy-list">
          <li>Hands-free wake-word listening: <strong>{admin.wakeWordEnabled ? 'enabled' : 'disabled'}</strong></li>
          <li>Barge-in (client): <strong>{settings.bargeIn ? 'on' : 'off'}</strong>{admin.enforced.requireBargeInOff ? ' — Admin requires off (ENFORCED)' : ''}</li>
          <li>Continuous conversation (client): <strong>{settings.continuousConversation ? 'on (opt-in)' : 'off'}</strong></li>
          <li>AI provider: <strong>{admin.aiProvider.provider === 'unconfigured' ? AI_ADMIN_COPY.statusNotConfigured : AI_ADMIN_COPY.statusConfigured(admin.aiProvider.provider, admin.aiProvider.model)}</strong></li>
          <li>{AI_ADMIN_COPY.noKeysInClient}</li>
          <li>{AI_ADMIN_COPY.authContract}</li>
          <li>Provider options (configuration shapes only — no keys, no calls, no accounts): {Object.keys(AI_PROVIDER_DESCRIPTIONS).join(', ')}. No paid API, subscription or billing is activated without Ali’s explicit approval.</li>
        </ul>
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-model-health">
        <h3>Model availability &amp; health</h3>
        <table className="data-table">
          <thead><tr><th>Model file</th><th>SHA-256 (short)</th><th>Purpose</th></tr></thead>
          <tbody>
            {MODEL_FILES.map((f) => (
              <tr key={f.file}>
                <td><code>{f.file}</code></td>
                <td><code>{shortHash(f.sha256)}</code></td>
                <td><small>{f.purpose}</small></td>
              </tr>
            ))}
          </tbody>
        </table>
        <small>Model set version: {MODEL_VERSION} (last update {MODEL_LAST_UPDATE}). A file is Ready only after it passes the live probe.</small>
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-client-settings">
        <h3>Client settings — personal vs recommended</h3>
        <p className="privacy-note">
          This client uses <strong>{clientWake.preset === 'balanced' && clientWake.sensitivity === 50 && clientWake.noiseFilter === 50 && clientWake.phraseTolerance === 100 ? 'the recommended defaults (Balanced)' : 'personal settings'}</strong>: sensitivity {clientWake.sensitivity}%, noise filter {clientWake.noiseFilter}%, tolerance {clientWake.phraseTolerance}%, preset {clientWake.preset}.
          Last changed: {clientWake.lastChangedAt ? new Date(clientWake.lastChangedAt).toLocaleString() : 'never'}.
        </p>
        <div className="admin-actions">
          <button className="btn" onClick={() => {
            const gate = requireSessionAdmin();
            if (!gate.ok) { setNotice({ kind: 'error', text: gate.error }); return; }
            const next = restoreRecommendedDefaults();
            logConfigChange('admin', 'client-reset', `sensitivity ${clientWake.sensitivity}`, `sensitivity ${next.sensitivity}`);
            setNotice({ kind: 'ok', text: 'Client settings reset to the recommended defaults (Balanced). The client is informed by the change itself — their sliders now show the recommended values.' });
          }} disabled={!isAdmin}>Reset this client’s settings to recommended defaults</button>
        </div>
        <small>Resetting a client’s settings is an Admin-only action, logged in the change history.</small>
      </section></ScrollReveal>

      <ScrollReveal><section className="admin-section" id="admin-caps">
        <h3>Diagnostics — caps &amp; dropped counts</h3>
        <ul className="privacy-list">
          <li>Detector events dropped by the 50-entry cap: <strong>{getDetectorEventsDroppedCount()}</strong></li>
          <li>Error-log entries dropped by the 100-entry cap: <strong>{getErrorLogDroppedCount()}</strong></li>
          <li>Config-change history entries dropped by the 100-entry cap: <strong>{getConfigChangeHistoryDroppedCount()}</strong></li>
        </ul>
        <small>The config-change history drop counter was missing (S9 note) and is now counted in the store, so the diagnostics export states a real number instead of “unknown”.</small>
      </section></ScrollReveal>
    </aside>
  );
}

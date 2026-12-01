// @ts-nocheck
import { Component, Fragment, useCallback, useEffect, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import { getApiBaseUrl } from './modules/config';
import Waveform from './components/Waveform';
import CustomCursor from './components/CustomCursor';
import ScrollProgress from './components/ScrollProgress';
import ScrollReveal from './components/ScrollReveal';
import SettingsPanel from './components/SettingsPanel';
import AdminPanel from './components/AdminPanel';
import PrivacyPanel from './components/PrivacyPanel';
import HelpPanel from './components/HelpPanel';
import FirstRunSetup from './components/FirstRunSetup';
import { isSetupComplete, resetSetupState } from './modules/setup/setup';
import { sttLocalesForLanguage } from './modules/speech-to-text/locales';
import { LANGUAGE_REGISTRY, isExtendedLanguageId } from './modules/language/registry';
import { logError, listErrorLog } from './modules/privacy/error-log';
import { deleteAllLocalAppData, countLocalVoiceSamples } from './modules/privacy/local-data';
import { loadSettings, saveSettings, type VoiceSettingsV2 } from './modules/settings/settings';
import { validateLanguage } from './modules/settings/validation';
import { loadAdminSettings, adminDefaultTheme, type AdminVoiceSettings } from './modules/settings/admin-settings';
import {
  loadClientWakeSettings, saveClientWakeSettings, subscribeClientWakeSettings,
  sensitivityToThreshold, toleranceToConfirmationBar, type ClientWakeSettings,
} from './modules/settings/client-wake-settings';
import { applyAdminThresholdToClient, resolveLiveDetectorConfig } from './modules/settings/wake-precedence';
import { logClientWakeDiff, logConfigChange, getConfigChangeHistoryDroppedCount } from './modules/settings/config-change-history';
import { loadRole, saveRole, type Role } from './modules/settings/roles';
import { CLIENT_FREE_FLAG_KEY } from './modules/tools-s3/client-gate';
import { engineStatus } from './modules/wake-word/providers';
import { DEFAULT_OFFSCREEN_ALLOWLIST, sanitizeOffscreenAllowlist } from './modules/wake-word/offscreen-allowlist';
import { isJssNativeAvailable, jssNative } from './modules/jss-native-bridge';
import { OpenWakeWordAdapter } from './modules/wake-word/openwakeword-adapter';
import { HeedAdapter } from './modules/wake-word/heed-adapter';
import { UnavailableWakeWordDetector, type WakeWordDetector } from './modules/wake-word/types';
import { resolveModel } from './modules/wake-word/model-registry';
import { MODEL_FILES } from './modules/wake-word/model-checksums';
import {
  getWakeWordRuntime, setWakeWordRuntime, subscribeWakeWordRuntime, type WakeWordRuntimeState,
} from './modules/wake-word/engine-state';
import {
  logDetectorEvent, listDetectorEvents, subscribeDetectorEvents, type DetectorEvent,
} from './modules/wake-word/detector-events';
import { BrowserSpeechToText } from './modules/speech-to-text/browser-provider';
import { BrowserTextToSpeech } from './modules/text-to-speech/browser-provider';
import { listReminders } from './modules/reminders/reminders';
import {
  LANGUAGE_LABELS, speechLocale,
  type AssistantMessage, type AssistantState, type LanguageChoice, type MicPermission, type TranscriptEntry,
} from './lib/types';
/* ULTIMATE MASTER — Wave 3 INTEGRATION wiring (S1–S9 modules, never re-implemented here). */
import { createConversationMachine, SPEAK_DELAY_MS, type ConversationMachine } from './modules/conversation/machine';
import {
  clearConversation, conversationTurnCount, createConversationContext,
  isConversationPersistenceOptIn, saveConversation, setConversationPersistenceOptIn,
  type ConversationContext, type PendingConfirmation,
} from './modules/conversation/context';
import { createTurnProcessorContext, matchShortcut, processTurn } from './modules/conversation/turn';
import { CONVERSATION_STATE_LABELS, type ConversationState } from './modules/voice-core/state-machine';
import { buildAudioConstraints, applyAudioConstraints, probeAppliedConstraints, type ApplyConstraintsResult } from './modules/audio/mic-chain';
import { BargeInDetector, isEchoSuspect, isTtsTextEcho } from './modules/audio/vad';
import { resolveAiClient } from './modules/ai/http-client';
import { createLicenseClient, type LicenseStatus } from './modules/license-client';
import type { CustomCommand } from './modules/custom-commands';
import { ANSWER_LAYER_LABELS } from './modules/ai/answer-layers';
import { loadChatUserEmail, saveChatUserEmail } from './modules/ai/chat-identity';
import { UserApi, getUserCsrfToken, type UserProfile } from './modules/ai/settings-api';
import { applyServerAppearance, applyTheme, initAppearance, loadTheme, saveUserAppearance, THEMES, type ThemeId } from './modules/settings/themes';
import { createStopController } from './modules/voice/stop';
import { isNative } from './modules/platform';
import type { CallChannel } from './modules/contacts/contacts';
/* MASTER FINAL (Stream 7) — the Stream 1–6 sections, mounted below. */
import LoginPage from './components/LoginPage';
/* Q1 SIGNUP TOGGLE (Batch A, Lovable-repo completion round, 1 Dec 2026,
   Ali's Q1 order): the signed-out screen offers both Sign in and
   Create account. The toggle lives HERE in App.tsx — LoginPage.tsx
   itself is untouched (its §AL header note, "do not mount or link
   SignupPage from this page", is superseded for the App-level toggle
   by Ali's Q1 order; the note inside LoginPage is left as-is and the
   page still contains no signup link). SignupPage already contains
   both the Node + Supabase signup paths and the 8–15-char password
   rule; it is only now mounted. Default view stays sign-in. */
import SignupPage from './components/SignupPage';
/* Verification + Repair round, Stream S1 — AUTH (22 Nov 2026):
   Supabase JWT session restore / refresh / sign-out, wired next to
   the Node cookie session (which stays the local-dev path). */
import {
  fetchSupabaseServerProfile,
  getSupabaseSessionUser,
  refreshSupabaseSession,
  subscribeSupabaseAuthChange,
  supabaseSignOut,
} from './modules/auth/supabase-auth';
import { checkSupabaseAuthReady } from './modules/auth/supabase-readiness';
/* §AL Stream 1 — dashboard shell (new). StartupPermissions + AdminGate
   are the Stream 4 / Stream 2 mount contracts (default / named export). */
import StartupPermissions from './components/StartupPermissions';
import { AdminGate } from './components/AdminGate';
import DashboardHome from './components/DashboardHome';
import { canAccessAdmin } from './components/UnifiedDashboard';
import { roleLabel } from './modules/settings/role-matrix';
import HamburgerMenu, { type DrawerTarget } from './components/HamburgerMenu';
import { Select, StatusPill } from './components/_shared/premium-ui';
import { DASHBOARD_CATEGORIES, categoryById } from './components/SectionRegistry';
import { createControlCenterApi, type PageItem } from './modules/admin/control-center-api';
import { categoryVisibleCounts } from './modules/pages/visible-pages';
import BriefingSection from './components/BriefingSection';
import PricesBoard from './components/PricesBoard';
import CryptoPricesPanel from './components/CryptoPricesPanel';
import ProfileSection from './components/ProfileSection';
import PublicProfileSearch from './components/PublicProfileSearch';
import NotificationCenter from './components/NotificationCenter';
import ModerationAppealsSection from './components/ModerationAppealsSection';
import PrayerNotificationsSection from './components/PrayerNotificationsSection';
import RemindersSection from './components/RemindersSection';
import WebReminderWatcher from './components/WebReminderWatcher';
import CallingSection from './components/CallingSection';
import ShortcutsSection from './components/ShortcutsSection';
import StopButton from './components/StopButton';
import TranslatorPanel from './components/TranslatorPanel';
import BillsSection from './components/BillsSection';
import RoutinesSection from './components/RoutinesSection';
import EmergencySection from './components/EmergencySection';
/* [§AM Stream S4, 22 Nov 2026] time-aware greeting, personal
   preferences + quick voice shortcuts (new modules only). */
import { buildTimeAwareGreeting, markGreetedToday, shouldGreetToday } from './modules/greeting/time-aware-greeting';
import { loadPersonalPreferences, resolveDisplayName, savePersonalPreferences } from './modules/settings/personal-preferences';
import { handleQuickShortcut } from './modules/voice-shortcuts/quick-shortcuts';
/* [§AM Stream S9, 22 Nov 2026] daily briefing scheduler: home-city +
   news-topic compose params and the Android briefing notification
   (native alarm path — no other App wiring for the briefing changes). */
import { briefingComposeUrl, getBriefingNewsTopic, scheduleBriefingNotification } from './modules/briefing/daily-briefing';
import PersonalPreferencesSection from './components/PersonalPreferencesSection';
/* [138-feature round, Track S4] client sections, mounted below next to
   BillsSection. Each takes { userEmail, csrfToken } (or a subset); the
   server routes they call are wired in server/lib/handlers.js. */
import BirthdaysSection from './components/BirthdaysSection';
import ExpensesSection from './components/ExpensesSection';
import BudgetSection from './components/BudgetSection';
import MedicineSection from './components/MedicineSection';
import ElderlyHealthSection from './components/ElderlyHealthSection';
import RecipeSection from './components/RecipeSection';
import NewsSection from './components/NewsSection';
import CryptoSection from './components/CryptoSection';
import SportsSection from './components/SportsSection';
import EncyclopediaSection from './components/EncyclopediaSection';
import LearningSection from './components/LearningSection';
import BusinessSection from './components/BusinessSection';
import FinanceSection from './components/FinanceSection';
import CommsSection from './components/CommsSection';
import AutomationSection from './components/AutomationSection';
import TravelSection from './components/TravelSection';
import { Phase21FeaturesSection } from './components/Phase21FeaturesSection';
import ResearchSection from './components/ResearchSection';
import DataExportSection from './components/DataExportSection';
import KidsModeSection from './components/KidsModeSection';
import ReelCounterSection from './components/ReelCounterSection';
import BatterySection from './components/BatterySection';
/* [Big round, 18 Nov 2026] L1/L2/L3/L5/L8 + L4/M1/M2 panels. */
import StorePanel from './components/StorePanel';
import BooksPanel from './components/BooksPanel';
import GamesPanel from './components/GamesPanel';
import MessagesPanel from './components/MessagesPanel';
import { WhatsAppMessagesStatus } from './components/WhatsAppMessagesStatus';
import MyAgentsPanel from './components/MyAgentsPanel';
import WeatherPanel from './components/WeatherPanel';
import FlightTrackerPanel from './components/FlightTrackerPanel';
import TrainTrackerPanel from './components/TrainTrackerPanel';
import { SocialPanel } from './components/SocialPanel';
/* [MASTER UPGRADE, 26 Nov 2026] Community feed + saved posts.
   Dedicated Community / Navigation destinations below (see
   extraSectionStyle): they are NOT registry categories — the
   registry section count is pinned at 67 by the v42 pages seed
   (tests/visible-pages.test.ts) and the hamburger categories are
   pinned at 18 (tests/phase6-design.test.tsx) — so the nav items
   are header + dash-nav buttons that select these ids, and the
   blocks hide like any other category when another one is active. */
import { CommunityFeed } from './components/CommunityFeed';
import { CommunityPostDetail } from './components/CommunityPostDetail';
import { COMMUNITY_POST_CLOSE_EVENT, COMMUNITY_POST_OPEN_EVENT, parseCommunityPostDeepLink } from './modules/community/community-api';
import { SavedPostsView } from './components/SavedPostsView';
/* [MASTER UPGRADE, 26 Nov 2026] Navigation panel — built by the
   Navigation worker (Worker D); mounted here by contract only
   (default export, no required props, self-contained). Do not edit
   the component from this file. */
import NavigationPanel from './components/NavigationPanel';
import { WhatsAppPostsPanel } from './components/WhatsAppPostsPanel';
import { WhatsApp1to1Panel } from './components/WhatsApp1to1Panel';
import { ScrollPanel } from './components/ScrollPanel';
import { DialerPanel } from './components/DialerPanel';
import { DailyPostAssistantPanel } from './components/DailyPostAssistantPanel';
import { YouTubeSearchPanel } from './components/YouTubeSearchPanel';
import { HumanizePanel } from './components/HumanizePanel';
import { LanguagePanel } from './components/LanguagePanel';
/* [138-feature round, Track S3] voice/audio/wake panel (mic indicator,
   hard mute, music-vs-voice, slow scroll, elderly mode, accessibility). */
import S3VoicePanel from './components/S3VoicePanel';
/* [§AH Stream 5, 20 Nov 2026] Uploaded features (live registry list)
   + client-side update check ("Update available" prompt). */
import { UploadedFeaturesSection } from './components/UploadedFeaturesSection';
import { UpdateCheckSection } from './components/UpdateCheckSection';
/* [§AG 100 tools, 20 Nov 2026] Tools area panels (#1–100). */
import { TimeToolsPanel, TravelToolsPanel } from './components/tools/s2-index';
import { FitnessToolsPanel, CalculatorToolsPanel, ConverterToolsPanel } from './components/tools/s3-index';
import { QrToolsPanel, MobileDailyPanel, SmartToolsPanel, DeviceToolsPanel } from './components/tools/s4-index';
import { TOOLS_S5_ALL_PANELS } from './components/tools/s5-index';
import { S6_TOOL_PANELS } from './components/tools/s6-index';
import { setIncomeOwner } from './modules/tools-s6/stores';
import { currencyCodeForCountry } from './modules/currency/country-currency';
import { setMicState, subscribeMicIndicator, isHardMuted } from './modules/voice/mic-indicator';
import HealthTipsToggle from './components/HealthTipsToggle';
import OffscreenWakeOptIn from './components/OffscreenWakeOptIn';
import LockScreenWakeSection from './components/LockScreenWakeSection';
import ThemePicker from './components/ThemePicker';
import ApkDownloadSection from './components/ApkDownloadSection';
import BrandHeader from './components/BrandHeader';
import { buildDiagnosticsReport, downloadDiagnosticsReport } from './modules/diagnostics/export';
import { createEmptyStageSnapshots, updateStageSnapshot, type PipelineStageSnapshot } from './modules/diagnostics/stages';
import { HttpTxsTransport, setTxsTransport } from './modules/integration/transport';
import { hasTxsAccessToken } from './modules/integration/auth';
import { listContractAvailability } from './modules/integration/mapping';

const stt = new BrowserSpeechToText();
const tts = new BrowserTextToSpeech();
const owwDetector = new OpenWakeWordAdapter();
const heedDetector = new HeedAdapter();
const unavailableDetector = new UnavailableWakeWordDetector();

// Stream 8 — TXS transport: the voice actions call TXS through the
// same-origin server proxy (/api/v1/txs/call). The default Null
// transport (no calls) stays in place until this line runs; with no
// chat server, no endpoint, or no pasted TXS token, the actions keep
// answering `not_connected` honestly instead of attempting a call.
setTxsTransport(new HttpTxsTransport());

/** §AL Stream 1 — first-run startup-permissions gate (Stream 4 owns the screen). */
const STARTUP_PERMISSIONS_KEY = 'ali-ai-voice-agent.startup-permissions.v1';

function getWakeDetector(providerId: string): WakeWordDetector {
  if (providerId === 'heed') return heedDetector;
  if (providerId === 'openwakeword') return owwDetector;
  return unavailableDetector;
}

/**
 * Agent A (23 Nov 2026) — the welcome note never names a provider or
 * model. Hands-free listening is either ready or it is not; the
 * provider/model choice stays in Admin settings.
 */
function welcomeWakeNote(phrase: string, _providerId: string): string {
  const model = resolveModel(phrase);
  if (model.status !== 'available') return 'it has no trained model yet, so tap the microphone to talk.';
  return 'hands-free listening is ready.';
}

const STATE_LABEL: Record<ConversationState, string> = {
  'wake-standby': 'Wake Standby — listening for “Hey Ali”',
  listening: 'Listening…',
  processing: 'Processing…',
  speaking: 'Speaking…',
  interrupted: 'Interrupted — capturing your command…',
  continuous: 'Continuous Conversation — listening for your next turn…',
  'returning-to-standby': 'Returning to Wake Standby…',
};

/** Legacy 4-state label for the components that still render AssistantState (Waveform, PrivacyPanel). */
function legacyStateOf(conv: ConversationState): AssistantState {
  switch (conv) {
    case 'wake-standby': return 'idle';
    case 'listening': return 'listening';
    case 'processing': return 'processing';
    case 'speaking': return 'speaking';
    case 'interrupted': return 'listening';
    case 'continuous': return 'listening';
    case 'returning-to-standby': return 'idle';
  }
}

const ERROR_TEXT: Record<string, string> = {
  'not-allowed': 'Microphone access was denied. Allow the microphone in your browser address bar (or site settings), then try again.',
  'no-speech': 'I did not hear any speech. Try again, a little closer to the microphone.',
  'audio-capture': 'No microphone was found, or it could not be opened. Check that a microphone is connected and not used by another app.',
  network: 'Speech recognition could not reach its service. Check your internet connection and try again.',
  'not-supported': 'Speech recognition is not supported in this browser. Try Chrome or Edge on desktop, or Chrome on Android.',
  aborted: 'Listening was stopped.',
  unknown: 'Speech recognition failed. Try again.',
};

class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; message: string }> {
  state = { hasError: false, message: '' };
  static getDerivedStateFromError(e: unknown) {
    return { hasError: true, message: e instanceof Error ? e.message : 'Unknown error' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="recovery">
          <h2>Something went wrong</h2>
          <p>{this.state.message}</p>
          <button onClick={() => window.location.reload()}>Reload the assistant</button>
        </div>
      );
    }
    return this.props.children;
  }
}

function uid(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now() + Math.random());
}

/** Phase 6 — Settings drawer section number for AI Chat (SettingsPanel
 *  section 14). The menu's AI Chat item opens the drawer scrolled here. */
const AI_CHAT_SETTINGS_SECTION = 14;
/** Agent A — Settings drawer deep-links for the 18-category menu:
 *  1 = Wake-word Settings, 6 = Language Settings,
 *  13 = Privacy & Permissions, 17 = Business Automation. */
const VOICE_SETTINGS_SECTION = 1;
const LANGUAGE_SETTINGS_SECTION = 6;
const PERMISSIONS_SECTION = 13;
const BUSINESS_AUTOMATION_SECTION = 17;

/** Honesty sweep fix (25 Nov 2026): a tel: handoff is a phone link, not
 *  a page navigation — open it with a real <a href="tel:…"> click so
 *  the app itself never navigates away (on desktop, or in a preview
 *  frame, location.href = 'tel:…' silently did nothing while the UI
 *  claimed the dialer had opened). wa.me / m.me links still navigate
 *  the page as before. */
function openHandoffUrl(url: string): void {
  if (url.startsWith('tel:')) {
    const a = document.createElement('a');
    a.href = url;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }
  window.location.href = url;
}

export default function App() {
  const [settings, setSettings] = useState<VoiceSettingsV2>(() => loadSettings());
  const [adminSettings, setAdminSettings] = useState<AdminVoiceSettings>(() => loadAdminSettings());
  const [clientWake, setClientWake] = useState<ClientWakeSettings>(() => loadClientWakeSettings());
  const [role, setRole] = useState<Role>(() => loadRole());
  const [view, setView] = useState<'assistant' | 'admin' | 'privacy' | 'help'>('assistant');
  // Q1 SIGNUP TOGGLE (Batch A, 1 Dec 2026, Ali's Q1 order): which
  // half of the signed-out screen shows — 'signin' (default, the
  // LoginPage mount, unchanged) or 'signup' (the SignupPage mount,
  // previously unmounted). Declared with the other top-level state
  // so it sits above every early return (Rules of Hooks). Nothing
  // else reads it; signing in still goes through handleAuthSuccess.
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  // FINAL REMAINING WORK (27 Nov 2026, Worker 5 — F2 share deep
  // links): the post id from /community/post/:id, or null. Read from
  // the pathname on mount so a direct open / refresh lands on the
  // post; kept in sync by the popstate + open/close listeners below.
  // Renders CommunityPostDetail instead of the dashboard (see the
  // <main> block); the server serves index.html for the path (app.js
  // SPA fallback) and GET /community/posts/:id enforces visibility
  // server-side, so a deep link never leaks a hidden post.
  const [sharedPostId, setSharedPostId] = useState<string | null>(() =>
    parseCommunityPostDeepLink(typeof window !== 'undefined' ? window.location.pathname : null));
  const closeSharedPost = useCallback(() => {
    setSharedPostId(null);
    try { window.history.pushState(null, '', '/'); } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    const syncFromUrl = () => setSharedPostId(parseCommunityPostDeepLink(window.location.pathname));
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<{ postId?: string }>).detail?.postId;
      if (typeof id === 'string' && id) {
        try { window.history.pushState(null, '', `/community/post/${encodeURIComponent(id)}`); } catch { /* ignore */ }
        setSharedPostId(id);
      }
    };
    const onClose = () => setSharedPostId(null);
    syncFromUrl();
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener(COMMUNITY_POST_OPEN_EVENT, onOpen);
    window.addEventListener(COMMUNITY_POST_CLOSE_EVENT, onClose);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener(COMMUNITY_POST_OPEN_EVENT, onOpen);
      window.removeEventListener(COMMUNITY_POST_CLOSE_EVENT, onClose);
    };
  }, []);
  // §AL Stream 1 — dashboard navigation (home = category cards, a
  // category id = that category's sections, 'all' = every section),
  // hamburger drawer state, header theme, and the first-run
  // startup-permissions gate (Stream 4's screen, shown once).
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string>('home');
  const [theme, setTheme] = useState<ThemeId>(() => loadTheme());
  // Cross-device appearance sync — the account's saved theme / text
  // size (GET /me settings) wins over this device's local copy, once
  // per sign-in. The guard is keyed by email so a different account
  // signing in re-syncs; logout clears it. Font size has no React
  // state — applyServerAppearance sets the data-font-size attribute
  // + localStorage and CSS reads it, so only the theme needs
  // setTheme here to keep the dashboard theme select in sync.
  const appearanceSyncedForRef = useRef<string | null>(null);
  const syncAppearanceFromServer = useCallback((settings: { theme?: unknown; font_size?: unknown } | null | undefined, email: string | null | undefined) => {
    if (!settings || !email || appearanceSyncedForRef.current === email) return;
    appearanceSyncedForRef.current = email;
    const applied = applyServerAppearance(settings);
    if (applied.theme !== null) setTheme(applied.theme);
  }, []);
  const [permissionsDone, setPermissionsDone] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(STARTUP_PERMISSIONS_KEY) === 'done';
    } catch {
      return false;
    }
  });
  // 7-state conversation machine (S4) — the ONLY state authority.
  // Every state change goes through machine.transition(); the legacy
  // 4-state shim is deleted. React mirrors the machine state so the
  // UI re-renders on every transition (including the machine's own
  // silence-timer expiry, via onTransition).
  const machineRef = useRef<ConversationMachine | null>(null);
  // §AC-E: license client (client delivery model v2) — created once,
  // started in the startup effect below, gated in handleFinalTranscript.
  const licenseClientRef = useRef(createLicenseClient());
  if (machineRef.current === null) {
    machineRef.current = createConversationMachine({
      continuousEnabled: settings.continuousConversation,
      continuousTimeoutSec: settings.continuousTimeoutSec,
      onTransition: () => setConvState(machineRef.current!.getState()),
    });
  }
  const [convState, setConvState] = useState<ConversationState>(() => machineRef.current!.getState());
  const state: AssistantState = legacyStateOf(convState);
  const [micPermission, setMicPermission] = useState<MicPermission>('unknown');
  const [micLive, setMicLive] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  // [138-feature round, Track S3, N10] hard mute — the microphone stays
  // off permanently until the user says "open your mic". Mirrors the
  // localStorage flag via subscribeMicIndicator (S3VoicePanel toggles it).
  const [hardMuted, setHardMuted] = useState(() => isHardMuted());
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [interim, setInterim] = useState('');
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [messages, setMessages] = useState<AssistantMessage[]>([
    { id: uid(), kind: 'info', at: Date.now(), text: `Hello, I'm Ali. Say “${adminSettings.wakePhrase}” to start — ${welcomeWakeNote(adminSettings.wakePhrase, adminSettings.providerId)} Try: “create task buy milk”.` },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [wakeRuntime, setWakeRuntime] = useState<WakeWordRuntimeState>(() => getWakeWordRuntime());
  const [detectorEvents, setDetectorEvents] = useState<DetectorEvent[]>(() => listDetectorEvents());
  const [wakeAttempt, setWakeAttempt] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** Phase 6 — Settings drawer deep-link: the section number to scroll
   *  to when the drawer opens (14 = AI Chat, from the menu's AI Chat
   *  item). Null = open at the top. */
  const [settingsFocusSection, setSettingsFocusSection] = useState<number | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [reminderCount, setReminderCount] = useState(() => listReminders().filter((r) => !r.done).length);
  const [setupDone, setSetupDone] = useState(() => isSetupComplete());
  // Conversation context (S4) — in-memory by default, opt-in persistence (Q12).
  const conversationRef = useRef<ConversationContext>(createConversationContext());
  const [conversationTurns, setConversationTurns] = useState(0);
  const [conversationPersisted, setConversationPersisted] = useState(() => isConversationPersistenceOptIn());
  // Stream 6 — Admin-assigned chat user email (no accounts; the email is
  // the identity the chat server counts per-user limits against). Voice
  // turns send it via resolveAiClient; the client chat reads the same
  // value. Null = none assigned → the shared device placeholder is sent.
  const [chatUserEmail, setChatUserEmail] = useState<string | null>(() => loadChatUserEmail());
  const changeChatUserEmail = useCallback((email: string | null) => {
    saveChatUserEmail(email);
    setChatUserEmail(loadChatUserEmail());
  }, []);
  // MASTER FINAL (Stream 7) — user session (Stream 2) + Stream 3 data.
  // The user session is best-effort: a missing session only means the
  // auth panel offers sign-in; voice keeps working ungated, exactly as
  // before. Shortcuts are fetched at login and passed to the turn
  // processor; the owner name comes from the signed-in profile.
  const userApiRef = useRef(new UserApi());
  const [user, setUser] = useState<UserProfile | null>(null);
  // Stage C4 (§6) — pages visible to the signed-in user, from
  // GET /api/v1/pages (published, plan/group-filtered). Null = not
  // fetched / signed out / fetch failed: fail open — the dashboard
  // nav and category blocks render exactly as before. Fetched once
  // per sign-in; an admin page change reaches the client on their
  // next sign-in (a live refresh is a Stage D follow-up).
  const [visiblePages, setVisiblePages] = useState<PageItem[] | null>(null);
  useEffect(() => {
    if (!user) { setVisiblePages(null); return; }
    let cancelled = false;
    void createControlCenterApi().listVisiblePages().then((r) => {
      if (!cancelled) setVisiblePages(r.ok ? (r.data ?? []) : null);
    });
    return () => { cancelled = true; };
  }, [user?.email]);
  const [shortcuts, setShortcuts] = useState<Array<{ phrase: string; response: string }>>([]);
  const shortcutsRef = useRef(shortcuts);
  shortcutsRef.current = shortcuts;
  // §AC-E: license status for the banner under the header + the
  // first-run key-entry input (Patch 3f). Null until the startup
  // effect runs its first check.
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus | null>(null);
  const [licenseKeyInput, setLicenseKeyInput] = useState('');
  // §AC-B (migration v26): admin-defined custom voice commands,
  // fetched at login; the turn processor matches them before the AI
  // fallback. Mirrors the shortcuts ref pattern (fresh per send).
  const [customCommands, setCustomCommands] = useState<CustomCommand[]>([]);
  const customCommandsRef = useRef(customCommands);
  customCommandsRef.current = customCommands;
  // §AH Stream 9 — off-screen wake allowlist. offScreenWakeRef is set
  // by the native `wakeWordDetected` event (the APK background service
  // heard "Hey Ali" while the screen was off) or by a web Heed
  // detection while the document is hidden; it is read by
  // handleFinalTranscript for 'wake'-source turns and cleared by a
  // tap turn (a tap means the user is looking at the screen). A new
  // on-screen web detection resets it to false, so the flag always
  // reflects the MOST RECENT wake detection. offscreenAllowlistRef
  // holds the admin-set list fetched at login (default when the fetch
  // fails — fail closed to what Ali named, never to "allow all").
  const offScreenWakeRef = useRef(false);
  const offscreenAllowlistRef = useRef<readonly string[]>(DEFAULT_OFFSCREEN_ALLOWLIST);
  const userRef = useRef(user);
  userRef.current = user;
  const [briefingNotice, setBriefingNotice] = useState<string | null>(null);
  // One stop controller per chat send: reset before each send, aborted
  // by the Stop button (see handleStopButton below).
  const stopControllerRef = useRef(createStopController());
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);
  // Diagnostics stages (S9) — empty = no data, never success.
  const [stages, setStages] = useState<PipelineStageSnapshot[]>(() => createEmptyStageSnapshots());
  const [appliedConstraints, setAppliedConstraints] = useState<ApplyConstraintsResult | null>(null);
  const [bargeInState, setBargeInState] = useState<{ rmsDbfs: number; active: boolean; persistedMs: number; aboveSinceMs: number | null } | null>(null);
  const [lastBargeInEchoSuspect, setLastBargeInEchoSuspect] = useState<boolean | null>(null);
  const [ttsStatus, setTtsStatus] = useState<ReturnType<typeof tts.getStatus> | null>(null);
  const [continuousRemainingMs, setContinuousRemainingMs] = useState(0);

  const streamRef = useRef<MediaStream | null>(null);
  const micPromiseRef = useRef<Promise<MediaStream | null> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const wakeCaptureActiveRef = useRef(false);
  const settingsRef = useRef(settings);
  const adminRef = useRef(adminSettings);
  const clientWakeRef = useRef(clientWake);
  const startListeningRef = useRef<() => Promise<void>>(async () => { /* replaced after startListening is defined */ });
  const speakTokenRef = useRef(0);
  /** WAIT keep-alive (Stream 6): set when the last turn parsed as the
   *  WAIT intent. The wait reply's `reply-end` then routes into
   *  Continuous Conversation even when continuous conversation is OFF
   *  — pausing never ends the session. Consumed + cleared in `speak`
   *  `onEnd` (one reply only). */
  const waitPauseRef = useRef(false);
  const currentReplyRef = useRef<string | null>(null);
  const bargeInRef = useRef(new BargeInDetector());
  const stagesRef = useRef(stages);
  stagesRef.current = stages;
  settingsRef.current = settings;
  adminRef.current = adminSettings;
  clientWakeRef.current = clientWake;

  /** The one transition helper: machine → React mirror → hint. */
  const go = useCallback((event: Parameters<ConversationMachine['transition']>[0], opts?: Parameters<ConversationMachine['transition']>[1]) => {
    const r = machineRef.current!.transition(event, opts);
    setConvState(machineRef.current!.getState());
    if (r.hint) {
      setHint(r.hint);
      window.setTimeout(() => setHint((h) => (h === r.hint ? null : h)), 3000);
    }
    return r;
  }, []);

  /** Patch one diagnostics stage (S9). Status is always explicit — never inferred. */
  const updateStage = useCallback((id: PipelineStageSnapshot['id'], patch: Parameters<typeof updateStageSnapshot>[1]) => {
    setStages((prev) => {
      const next = prev.map((s) => (s.id === id ? updateStageSnapshot(s, patch) : s));
      stagesRef.current = next;
      return next;
    });
  }, []);

  // Mirror stage snapshots into engine-state so the panel + export read one store.
  useEffect(() => { setWakeWordRuntime({ stages }); }, [stages]);

  // Keep the machine's continuous settings in sync with the client settings.
  useEffect(() => {
    machineRef.current!.setContinuousEnabled(settings.continuousConversation);
    machineRef.current!.setContinuousTimeoutSec(settings.continuousTimeoutSec);
  }, [settings.continuousConversation, settings.continuousTimeoutSec]);

  // Continuous countdown display (polled — the machine owns the deadline).
  useEffect(() => {
    if (convState !== 'continuous') { setContinuousRemainingMs(0); return; }
    const iv = window.setInterval(() => setContinuousRemainingMs(machineRef.current!.remainingSilenceMs()), 250);
    return () => window.clearInterval(iv);
  }, [convState]);

  // MASTER FINAL (Stream 7): apply the stored theme (or the admin
  // default on a fresh install) at startup, then restore the user
  // session best-effort. A failed restore is not an error — the auth
  // panel below offers sign-in and voice keeps working.
  //
  // Verification + Repair round, Stream S1 — AUTH (22 Nov 2026):
  // cross-origin session restore is the Supabase JWT path — but
  // ONLY when the F-LOGIN-1 readiness gate has verified the project
  // (27 Nov 2026: config alone chose Supabase on an EMPTY project
  // and broke restore/sign-in). When the gate has not passed, the
  // Node cookie restore below is unchanged (local-dev path). The
  // gate is async, so restore waits for the probe; a failed probe
  // restores the Node session, never a Supabase one.
  useEffect(() => {
    try { initAppearance(adminDefaultTheme(adminRef.current)); } catch { /* appearance is cosmetic */ }
    let cancelled = false;
    const applyProfile = (profile: UserProfile | null) => {
      if (cancelled || !profile) return;
      setUser(profile);
      // §AL Stream 4 — owner/admin device is license-exempt, never blocked.
      licenseClientRef.current.setAdminExempt(profile?.role === 'admin');
    };
    const restoreSupabaseSession = async () => {
      let profile = await getSupabaseSessionUser();
      if (!profile) profile = await refreshSupabaseSession();
      if (!profile) return;
      const serverProfile = await fetchSupabaseServerProfile(fetch, {
        name: profile.name,
      });
      applyProfile(serverProfile ?? profile);
    };
    const restoreNodeSession = () => {
      void userApiRef.current.getMe().then((me) => {
        if (cancelled) return;
        // Cross-device appearance sync: apply the account's saved
        // theme / text size BEFORE revealing the dashboard, so its
        // first paint already has the server theme (React batches
        // this with setUser below).
        syncAppearanceFromServer(me.settings, me.user.email);
        setUser(me.user);
        // §AL Stream 4 — owner/admin device is license-exempt, never blocked.
        licenseClientRef.current.setAdminExempt(me.user?.role === 'admin');
      }).catch(() => { /* not signed in */ });
    };
    let unsubscribeSupabase: (() => void) | undefined;
    void checkSupabaseAuthReady().then((ready) => {
      if (cancelled) return;
      if (ready) {
        void restoreSupabaseSession();
        unsubscribeSupabase = subscribeSupabaseAuthChange((event, profile) => {
          if (cancelled) return;
          if (event === 'SIGNED_OUT' || !profile) {
            setUser(null);
            setView('assistant');
            licenseClientRef.current.setAdminExempt(false);
            return;
          }
          if (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') {
            void fetchSupabaseServerProfile(fetch, { name: profile.name }).then((serverProfile) => {
              applyProfile(serverProfile ?? profile);
            });
          }
        });
      } else {
        restoreNodeSession();
      }
    });
    // §AC-E: license check (start + hourly). The gate in
    // handleFinalTranscript refuses sends while unlicensed/locked;
    // the banner under the header shows the status + key entry.
    const unsubscribeLicense = licenseClientRef.current.onStatusChange((s) => setLicenseStatus(s));
    setLicenseStatus(licenseClientRef.current.getStatus());
    void licenseClientRef.current.checkNow();
    licenseClientRef.current.startPeriodicCheck();
    return () => { cancelled = true; unsubscribeLicense(); unsubscribeSupabase?.(); licenseClientRef.current.stopPeriodicCheck(); };
  }, []);

  // §AM Stream S4 — proactive time-aware greeting on open: first open
  // of the day only (local date), never on every open. Visible only —
  // the greeting is added to the conversation as a message, not spoken
  // aloud: at open time the machine is in wake-standby with no user
  // gesture yet, so speaking would fire a reply transition the machine
  // rejects. The marker is written BEFORE the message is added, so a
  // double mount (React StrictMode) can only ever greet once.
  const greetedOnOpenRef = useRef(false);
  useEffect(() => {
    if (greetedOnOpenRef.current) return;
    greetedOnOpenRef.current = true;
    const prefs = loadPersonalPreferences();
    if (!prefs.greetingEnabled) return;
    const now = new Date();
    if (!shouldGreetToday(now)) return;
    markGreetedToday(now);
    const lang = settingsRef.current.language;
    const greeting = buildTimeAwareGreeting({
      now,
      displayName: resolveDisplayName(prefs, userRef.current?.name),
      pendingReminders: listReminders().filter((r) => !r.done).length,
      language: lang === 'ur' || lang === 'ur-en' ? 'ur' : 'en',
      variant: 'roman',
      style: prefs.greetingStyle,
    });
    setMessages((m) => [...m, { id: uid(), kind: 'info', at: Date.now(), text: greeting }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // MASTER FINAL (Stream 7): fetch the caller's voice shortcuts at
  // login (GET /api/v1/shortcuts) — the turn processor matches them
  // before the generic parser. Signed out = no shortcuts, as before.
  const loadShortcuts = useCallback(async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/shortcuts`, { credentials: 'include' });
      if (!res.ok) return;
      const data = (await res.json()) as { shortcuts?: Array<{ phrase: string; response: string }> };
      if (Array.isArray(data.shortcuts)) setShortcuts(data.shortcuts);
    } catch { /* shortcuts stay empty — voice still works */ }
  }, []);

  useEffect(() => {
    if (user) void loadShortcuts();
    else setShortcuts([]);
  }, [user, loadShortcuts]);

  // §AC-B (migration v26): fetch the admin-defined custom voice
  // commands at login (GET /api/v1/custom-commands, enabled only) —
  // the turn processor matches them before the AI fallback.
  // Signed out = no custom commands, as before.
  const loadCustomCommands = useCallback(async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/custom-commands`, { credentials: 'include' });
      if (!res.ok) return;
      const data = (await res.json()) as { commands?: CustomCommand[] };
      if (Array.isArray(data.commands)) setCustomCommands(data.commands);
    } catch { /* custom commands stay empty — voice still works */ }
  }, []);

  useEffect(() => {
    if (user) void loadCustomCommands();
    else setCustomCommands([]);
  }, [user, loadCustomCommands]);

  // §AH Stream 9 (20 Nov 2026): fetch the admin-set off-screen
  // allowlist at login (GET /api/v1/offscreen-allowlist, read-only) —
  // the turn processor enforces it for background / lock-screen wake
  // turns. Signed out = the default list; a failed fetch = the
  // default list (fail closed to what Ali named, never "allow all").
  const loadOffscreenAllowlist = useCallback(async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/offscreen-allowlist`, { credentials: 'include' });
      if (!res.ok) return;
      const data = (await res.json()) as { allowlist?: unknown };
      offscreenAllowlistRef.current = sanitizeOffscreenAllowlist(data.allowlist);
    } catch { /* default list stays — voice still works */ }
  }, []);

  useEffect(() => {
    if (user) void loadOffscreenAllowlist();
    else offscreenAllowlistRef.current = [...DEFAULT_OFFSCREEN_ALLOWLIST];
  }, [user, loadOffscreenAllowlist]);

  // §AH Stream 5 (20 Nov 2026): re-fetch the live feature set after
  // an "Update available" prompt — custom commands first (the voice
  // path), then the registry list below (registryRefreshKey makes
  // UploadedFeaturesSection reload). After this runs, a newly
  // published feature's triggers work at once, without a restart.
  const [registryRefreshKey, setRegistryRefreshKey] = useState(0);
  const refreshFeatures = useCallback(async () => {
    await loadCustomCommands();
    setRegistryRefreshKey((k) => k + 1);
  }, [loadCustomCommands]);

  // MASTER FINAL (Stream 7): the turn processor's call-log sink —
  // POST /api/v1/calls/log with the user-session CSRF token.
  // Best-effort: a failed log never blocks the call handoff.
  const logCall = useCallback((entry: { contactName: string; number: string; channel: CallChannel; outcome: 'handoff' | 'cancelled' }) => {
    const csrf = getUserCsrfToken();
    void fetch(`${getApiBaseUrl()}/calls/log`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
      body: JSON.stringify({ contactName: entry.contactName, number: entry.number, channel: entry.channel, outcome: entry.outcome }),
    }).catch(() => { /* ignore */ });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const nav = navigator as Navigator & { permissions?: { query: (o: { name: string }) => Promise<{ state: string; onchange: (() => void) | null }> } };
    nav.permissions?.query({ name: 'microphone' }).then((status) => {
      if (cancelled) return;
      const map: Record<string, MicPermission> = { granted: 'granted', denied: 'denied', prompt: 'prompt' };
      setMicPermission(map[status.state] ?? 'unknown');
      status.onchange = () => setMicPermission(map[status.state] ?? 'unknown');
    }).catch(() => { /* Permissions API unavailable */ });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => subscribeWakeWordRuntime(() => setWakeRuntime(getWakeWordRuntime())), []);
  useEffect(() => subscribeDetectorEvents(() => setDetectorEvents(listDetectorEvents())), []);

  useEffect(() => {
    if (!tts.isSupported) return;
    const load = () => setVoices(tts.listVoices());
    load();
    window.speechSynthesis.addEventListener('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load);
  }, []);

  useEffect(() => { saveSettings(settings); }, [settings]);
  useEffect(() => { saveClientWakeSettings(clientWake); }, [clientWake]);
  // P1 PRIVACY FIX (25 Nov 2026) — scope the on-device Income Tracker
  // to the signed-in account, on every sign-in, account switch and
  // sign-out. This covers the voice income actions too (they share
  // the store in this realm); the panel re-scopes itself from its
  // own userEmail prop as well. Identity is the account email ONLY —
  // never the admin-assigned chat email. Signed out (user null) the
  // owner clears, so the store fails closed and the previous user's
  // entries are invisible until another account signs in.
  useEffect(() => {
    setIncomeOwner(user?.email ?? null, currencyCodeForCountry(user?.locationCountry) ?? 'PKR');
  }, [user?.email, user?.locationCountry]);
  useEffect(() => subscribeClientWakeSettings(() => setClientWake(loadClientWakeSettings())), []);

  const prevClientWakeRef = useRef(clientWake);
  const suppressClientDiffLogRef = useRef(false);
  useEffect(() => {
    if (suppressClientDiffLogRef.current) {
      suppressClientDiffLogRef.current = false;
      prevClientWakeRef.current = clientWake;
      return;
    }
    logClientWakeDiff(prevClientWakeRef.current, clientWake);
    prevClientWakeRef.current = clientWake;
  }, [clientWake]);

  // PRECEDENCE RULE (Stream F, unchanged) — client settings are the source of truth
  // for the live detector; Admin defaults must not
  // overwrite them unless explicitly requested. This is the ONLY effect
  // that writes live detector / audio config, and it NEVER depends on
  // admin.detectionThreshold, so an Admin threshold edit cannot move
  // the live threshold. Admin threshold changes apply only via the
  // explicit "Apply Admin settings to detector" action (which writes
  // the converted value into the CLIENT store) or when the client
  // restores defaults. Cooldown IS Admin-only, so Admin cooldown edits
  // apply live, immediately.
  //
  // Wave 3 extension (same single-writer effect, same precedence):
  // mic gain (detector.setMicGain), VAD (setVadConfig / OWW hangover),
  // audio constraints (applyAudioConstraints on the LIVE track — no
  // stream re-open, no detector restart; per-constraint notApplied
  // flags are shown, never silently reverted), D2, threshold,
  // confirmation bar, continuous timeout and language/voice are all
  // applied live here. No restart, no model reload. The four-way
  // precedence (system floors > Admin enforced > client personal >
  // Admin recommended > defaults) is resolved by
  // resolveLiveDetectorConfig + the S1 validators; the panel shows
  // which layer supplied each live value via liveSources below.
  useEffect(() => {
    const detector = getWakeDetector(adminSettings.providerId);
    const resolved = resolveLiveDetectorConfig(adminSettings, clientWake);
    if (typeof detector.setThreshold === 'function') detector.setThreshold(resolved.threshold);
    else detector.setDetectionConfig({ detectionThreshold: resolved.threshold });
    detector.setDetectionConfig({ cooldownMs: resolved.cooldownMs });
    if (typeof detector.setD2Config === 'function' && resolved.d2) {
      detector.setD2Config({
        enabled: resolved.d2.enabled,
        flatLo: resolved.d2.flatLo,
        flatHi: resolved.d2.flatHi,
        modThresholdDb: resolved.d2.modThreshold,
      });
    }
    if (typeof detector.setConfirmationBar === 'function') {
      detector.setConfirmationBar(toleranceToConfirmationBar(clientWake.phraseTolerance));
    }
    // Mic gain — live, no restart (GainNode in the adapter audio path).
    if (typeof (detector as unknown as { setMicGain?: (g: number) => void }).setMicGain === 'function') {
      (detector as unknown as { setMicGain: (g: number) => void }).setMicGain(settings.micGain ?? 1);
    }
    // VAD — Heed setVadConfig, OWW hangover. Both no-restart.
    if (typeof (detector as unknown as { setVadConfig?: (v: Partial<ClientWakeSettings['vad']>) => void }).setVadConfig === 'function') {
      (detector as unknown as { setVadConfig: (v: Partial<ClientWakeSettings['vad']>) => void }).setVadConfig(clientWake.vad);
    }
    if (typeof (detector as unknown as { setOwwHangoverFrames?: (f: number) => void }).setOwwHangoverFrames === 'function') {
      (detector as unknown as { setOwwHangoverFrames: (f: number) => void }).setOwwHangoverFrames(clientWake.vad.owwHangoverFrames);
    }
    // Gain/VAD diagnostics mirrors.
    if (typeof (detector as unknown as { getGainStatus?: () => WakeWordRuntimeState['gain'] }).getGainStatus === 'function') {
      setWakeWordRuntime({ gain: (detector as unknown as { getGainStatus: () => WakeWordRuntimeState['gain'] }).getGainStatus() });
    }
    if (typeof (detector as unknown as { getVadStatus?: () => WakeWordRuntimeState['vad'] }).getVadStatus === 'function') {
      setWakeWordRuntime({ vad: (detector as unknown as { getVadStatus: () => WakeWordRuntimeState['vad'] }).getVadStatus() });
    }
    updateStage('gain', {
      value: `gain ${(settings.micGain ?? 1).toFixed(2)}×`,
      detail: (settings.micGain ?? 1) > 2 ? 'Above 2.0× — may clip loud speech.' : 'Within the measured range.',
      status: 'pass', bound: 'Gain 0.5–4.0×; warn above 2.0×.',
    });
    // Audio constraints on the LIVE track (no stream re-open).
    const track = streamRef.current?.getAudioTracks()?.[0] ?? null;
    if (track) {
      void applyAudioConstraints(track, {
        noiseSuppression: settings.noiseSuppression ?? true,
        echoCancellation: settings.echoCancellation ?? true,
        autoGainControl: settings.autoGainControl ?? true,
      }).then((result) => {
        setAppliedConstraints(result);
        const applied = probeAppliedConstraints(track);
        setWakeWordRuntime({
          mic: {
            noiseSuppression: applied?.noiseSuppression ?? null,
            echoCancellation: applied?.echoCancellation ?? null,
            autoGainControl: applied?.autoGainControl ?? null,
            notApplied: result.notApplied.map((n) => n.constraint),
            probeAt: Date.now(),
          },
        });
        updateStage('mic', {
          value: applied ? `NS ${applied.noiseSuppression ? 'ON' : 'OFF'} · EC ${applied.echoCancellation ? 'ON' : 'OFF'} · AGC ${applied.autoGainControl ? 'ON' : 'OFF'}` : 'track live, settings unknown',
          detail: result.notApplied.length > 0 ? `Not applied: ${result.notApplied.map((n) => n.constraint).join(', ')}` : 'All requested constraints applied.',
          status: result.notApplied.length > 0 ? 'fail' : 'pass',
          failureLabel: result.notApplied.length > 0 ? 'no-audio-received' : null,
          bound: 'A live audio track must exist; constraints shown are the browser’s actual values.',
        });
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientWake, settings, adminSettings.providerId, adminSettings.cooldownMs]);

  const applyAdminToDetector = useCallback(() => {
    const prev = loadClientWakeSettings();
    const next = applyAdminThresholdToClient(adminRef.current, prev);
    suppressClientDiffLogRef.current = true;
    logConfigChange('admin-apply-to-detector', 'sensitivity', String(prev.sensitivity), String(next.sensitivity));
    if (next.preset !== prev.preset) {
      logConfigChange('admin-apply-to-detector', 'preset', prev.preset, next.preset);
    }
    saveClientWakeSettings(next);
    setClientWake(next);
  }, []);

  useEffect(() => {
    const onError = (e: ErrorEvent) => logError('window', e.message || 'Uncaught error');
    const onRejection = (e: PromiseRejectionEvent) => logError('window', `Unhandled rejection: ${e.reason instanceof Error ? e.reason.message : String(e.reason)}`);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  const ensureMicStream = useCallback(async (): Promise<MediaStream | null> => {
    const current = streamRef.current;
    if (current) {
      const tracks = typeof current.getAudioTracks === 'function' ? current.getAudioTracks() : [];
      if (tracks.length === 0 || tracks.some((t) => t.readyState === 'live')) return current;
      streamRef.current = null;
    }
    if (micPromiseRef.current) return micPromiseRef.current;
    const promise = (async (): Promise<MediaStream | null> => {
      try {
        // Explicit constraints (S2 mic-chain) — no longer `{audio: true}`.
        const stream = await navigator.mediaDevices.getUserMedia(buildAudioConstraints({
          noiseSuppression: settingsRef.current.noiseSuppression ?? true,
          echoCancellation: settingsRef.current.echoCancellation ?? true,
          autoGainControl: settingsRef.current.autoGainControl ?? true,
        }));
        streamRef.current = stream;
        setMicPermission('granted');
        setMicLive(true);
        const track = stream.getAudioTracks()[0] ?? null;
        const applied = probeAppliedConstraints(track);
        setWakeWordRuntime({
          mic: {
            noiseSuppression: applied?.noiseSuppression ?? null,
            echoCancellation: applied?.echoCancellation ?? null,
            autoGainControl: applied?.autoGainControl ?? null,
            notApplied: [],
            probeAt: Date.now(),
          },
        });
        updateStage('mic', {
          value: applied ? `NS ${applied.noiseSuppression ? 'ON' : 'OFF'} · EC ${applied.echoCancellation ? 'ON' : 'OFF'} · AGC ${applied.autoGainControl ? 'ON' : 'OFF'}` : 'track live, settings unknown',
          status: 'pass', bound: 'A live audio track must exist; constraints shown are the browser’s actual values.',
        });
        logDetectorEvent('mic-stream-active', 'Microphone stream active — audio track live.');
        return stream;
      } catch (e) {
        const name = e instanceof DOMException ? e.name : '';
        setMicPermission(name === 'NotAllowedError' ? 'denied' : 'unknown');
        setError(name === 'NotAllowedError' ? ERROR_TEXT['not-allowed'] : ERROR_TEXT['audio-capture']);
        updateStage('mic', { value: 'no live track', status: 'fail', failureLabel: name === 'NotAllowedError' ? 'mic-permission-denied' : 'no-audio-received' });
        return null;
      } finally {
        micPromiseRef.current = null;
      }
    })();
    micPromiseRef.current = promise;
    return promise;
  }, [updateStage]);

  const stopMicTracks = useCallback(() => {
    const detectorHoldsStream =
      owwDetector.isRunning || heedDetector.isRunning ||
      owwDetector.isStarting || heedDetector.isStarting ||
      owwDetector.isSuspended || heedDetector.isSuspended;
    if (detectorHoldsStream) {
      audioCtxRef.current?.close().catch(() => { /* ignore */ });
      audioCtxRef.current = null;
      setAnalyser(null);
      return;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    audioCtxRef.current?.close().catch(() => { /* ignore */ });
    audioCtxRef.current = null;
    setAnalyser(null);
    setMicLive(false);
    // [138-feature round, Track S3, G27] the microphone tracks are
    // stopped and no detector holds the stream — the mic is off.
    setMicState(false, null);
  }, []);

  /** stopAll(): end the command session, return to Wake Standby. NEVER stops the detector. */
  const stopAll = useCallback((machineEvent: 'stop' | 'tab-hidden' = 'stop') => {
    stt.abort();
    tts.cancel();
    speakTokenRef.current++;
    wakeCaptureActiveRef.current = false;
    stopMicTracks();
    setInterim('');
    setPendingConfirmation(null);
    go(machineEvent);
  }, [stopMicTracks, go]);

  /** MASTER FINAL (Stream 7): the visible Stop button — aborts the
   *  in-flight chat send (the chat fetch AbortController) and then
   *  stops the session via stopAll (STT abort + TTS cancel + speak
   *  token invalidation, so a late AI reply is never spoken). */
  const handleStopButton = useCallback(() => {
    stopControllerRef.current.abortInFlight();
    stopAll();
  }, [stopAll]);

  const muteMicNow = useCallback(async () => {
    setMicMuted(true);
    stt.abort();
    tts.cancel();
    speakTokenRef.current++;
    wakeCaptureActiveRef.current = false;
    setInterim('');
    setPendingConfirmation(null);
    go('mute'); // the ONLY transition that stops the detector
    await owwDetector.stop();
    await heedDetector.stop();
    stopMicTracks();
    setMicLive(false);
    logDetectorEvent('microphone-muted', 'Microphone muted — wake-word detector stopped and mic stream closed. Tap Start Listening to unmute.');
  }, [stopMicTracks, go]);

  const unmuteMic = useCallback(() => { setMicMuted(false); }, []);

  const resumeWakeDetector = useCallback(() => {
    const detector = getWakeDetector(adminRef.current.providerId);
    if (!detector.isSuspended) return;
    void detector.resume().then((ok) => { if (ok) setError(null); });
  }, []);

  const unlockWakeAudio = useCallback(() => {
    const detector = getWakeDetector(adminRef.current.providerId);
    if (detector.isRunning || detector.isStarting) return;
    resumeWakeDetector();
  }, [resumeWakeDetector]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        if (machineRef.current!.getState() !== 'wake-standby') stopAll('tab-hidden');
      } else {
        unlockWakeAudio();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [stopAll, unlockWakeAudio]);

  useEffect(() => {
    window.addEventListener('pointerdown', unlockWakeAudio);
    window.addEventListener('keydown', unlockWakeAudio);
    return () => {
      window.removeEventListener('pointerdown', unlockWakeAudio);
      window.removeEventListener('keydown', unlockWakeAudio);
    };
  }, [unlockWakeAudio]);

  const emitWakeListeningResumed = useCallback(() => {
    if (!wakeCaptureActiveRef.current) return;
    wakeCaptureActiveRef.current = false;
    logDetectorEvent('wake-listening-resumed', 'Command handled — listening for the wake phrase again.');
  }, []);

  const speak = useCallback((text: string) => {
    currentReplyRef.current = text;
    if (!settingsRef.current.voiceResponseEnabled || !tts.isSupported) {
      go('no-speech-reply');
      emitWakeListeningResumed();
      return;
    }
    go('reply-ready');
    updateStage('tts', { value: `speaking (${text.length} chars)`, status: 'pass', bound: 'Rate 0.5–2.0× (browser-clamped outside, warned).' });
    tts.speak(text, {
      rate: settingsRef.current.speechRate,
      volume: settingsRef.current.volume,
      lang: speechLocale(settingsRef.current.language),
      voiceName: settingsRef.current.voiceName,
      onChunk: (_chunk, index) => {
        setTtsStatus(tts.getStatus());
        updateStage('tts', { value: `chunk ${index + 1} of ${tts.getStatus().totalChunks}`, status: 'pass' });
      },
      onInterruption: (interruption) => {
        setTtsStatus(tts.getStatus());
        // No 'tts-interrupted' detector-event type exists in this build
        // (detector-events.ts is not integration-owned) — the interruption
        // is recorded in the TTS diagnostics stage + TTS status instead.
        updateStage('tts', { value: `interrupted (${interruption.reason}) at chunk ${interruption.chunkIndex + 1}/${interruption.totalChunks}`, status: 'fail', failureLabel: 'action-failed' });
      },
      onEnd: () => {
        currentReplyRef.current = null;
        setTtsStatus(tts.getStatus());
        // WAIT keep-alive: a wait reply ends in Continuous Conversation
        // (silence timer decides when to stand by), never in standby —
        // even when continuous conversation is OFF. One reply only.
        const keepAlive = waitPauseRef.current;
        waitPauseRef.current = false;
        go('reply-end', { continuousEnabled: machineRef.current!.isContinuousEnabled() || keepAlive });
        if (machineRef.current!.getState() === 'continuous') {
          void startListeningRef.current();
        } else {
          emitWakeListeningResumed();
        }
      },
      onError: () => {
        currentReplyRef.current = null;
        logError('text-to-speech', 'Voice output failed in this browser.');
        setMessages((m) => [...m, { id: uid(), kind: 'error', at: Date.now(), text: 'Voice output failed in this browser. The written reply above is still available.' }]);
        go('error');
        emitWakeListeningResumed();
      },
    });
  }, [emitWakeListeningResumed, go, updateStage]);

  /** Turn processing (S4/S8): replaces the old ad-hoc handleFinalTranscript.
   *  processTurn runs context + local action + AI routing + clarification
   *  + per-language replies. The registry's create_reminder action performs
   *  the local write itself — App NEVER calls addReminder() directly any
   *  more (double-save hazard: the old line 522 call is deleted). */
  const handleFinalTranscript = useCallback(async (text: string, source: 'tap' | 'wake' | 'barge-in' | 'continuous') => {
    setTranscripts((t) => [...t, { id: uid(), text, isFinal: true, at: Date.now() }]);
    setInterim('');
    if (wakeCaptureActiveRef.current) {
      const shown = text.length > 80 ? `${text.slice(0, 80)}…` : text;
      logDetectorEvent('command-capture-completed', `Command captured: “${shown}” — processing the reply.`);
    }
    // Echo guard: an STT result that matches the reply currently being
    // spoken is the assistant hearing itself — suppress it, never act on it.
    if (currentReplyRef.current && isTtsTextEcho(text, currentReplyRef.current)) {
      // Echo suppression is shown in the message list + STT stage (no
      // dedicated detector-event type exists for it in this build).
      setMessages((m) => [...m, { id: uid(), kind: 'info', at: Date.now(), text: 'That sounded like my own reply, so I ignored it.' }]);
      go('no-speech-reply');
      return;
    }
    updateStage('stt', { value: `final: “${text.length > 60 ? `${text.slice(0, 60)}…` : text}”`, status: 'pass', bound: 'One locale per session from the language chain.' });
    // Chat backend selection (design §3.1): probe the local chat server
    // first. Server reachable + configured → HTTP client; otherwise the
    // stored-config path runs unchanged (honest unconfigured). The reply
    // text is stored server-side only when conversation persistence is
    // opted in (design §5 privacy note).
    // MASTER FINAL (Stream 7): a fresh stop controller per send — the
    // Stop button aborts exactly this send, never the next one.
    stopControllerRef.current.reset();
    // §AC-E: license gate — a locked/refused/unlicensed client spends
    // no credit and no provider call. The status message (Roman Urdu
    // + English) is shown in the message list; the turn stops here.
    const licenseGateStatus = licenseClientRef.current.getStatus();
    setLicenseStatus(licenseGateStatus);
    if (!licenseGateStatus.allowed) {
      setMessages((m) => [...m, { id: uid(), kind: 'error', at: Date.now(), text: licenseGateStatus.message ?? 'License check failed — please check your license key.' }]);
      go('error');
      return;
    }
    // §AM Stream S4 — local quick voice shortcuts: checked after the
    // license gate (a shortcut turn is still a served turn) and before
    // the generic turn processor, so they never reach the AI fallback
    // and never cost a provider call. A user's own server shortcut
    // wins over a built-in quick shortcut with the same phrase (the
    // same match turn.ts uses). The shortcut reply is spoken through
    // the normal delayed-speak path, exactly like a processed turn.
    if (!matchShortcut(shortcutsRef.current, text)) {
      const quick = handleQuickShortcut(text, {
        now: new Date(),
        preferences: loadPersonalPreferences(),
        savePreferences: (next) => savePersonalPreferences(next),
        pendingReminders: () => listReminders().filter((r) => !r.done),
      });
      if (quick) {
        void licenseClientRef.current.recordUsage();
        updateStage('parser', { value: `intent quick-shortcut:${quick.id}`, status: 'pass' });
        updateStage('action', { value: 'done_locally', status: 'pass' });
        setReminderCount(listReminders().filter((r) => !r.done).length);
        setMessages((m) => [...m, { id: uid(), kind: 'parsed', at: Date.now(), text: quick.reply }]);
        const token = ++speakTokenRef.current;
        window.setTimeout(() => {
          if (token === speakTokenRef.current && machineRef.current!.getState() === 'processing') speak(quick.reply);
        }, SPEAK_DELAY_MS);
        return;
      }
    }
    const { client: aiClient, configured: aiBackendConfigured } = await resolveAiClient(adminRef.current.aiProvider, {
      storeReply: conversationPersistedRef.current,
      // Stream 6 (fixes the placeholder deviation): the Admin-assigned
      // email is sent with chat requests; null falls back to the
      // documented shared-device placeholder inside HttpAiProviderClient.
      userEmail: chatUserEmailRef.current ?? undefined,
      abortSignal: stopControllerRef.current.signal,
    });
    const primaryLanguage = settingsRef.current.language === 'ur-en' ? 'ur' : settingsRef.current.language;
    const turnCtx = createTurnProcessorContext({
      conversation: conversationRef.current,
      wakePhrase: adminRef.current.wakePhrase,
      primaryLanguage,
      responseLanguage: settingsRef.current.responseLanguage === 'ur-en' ? 'ur' : (settingsRef.current.responseLanguage ?? 'same-as-input'),
      ai: aiClient,
      aiConfigured: aiBackendConfigured,
      isAdmin: role === 'admin',
      diallingDefault: '+92',
      csrfToken: getUserCsrfToken() ?? null,
      // MASTER FINAL (Stream 7): owner name (signed-in profile),
      // voice shortcuts (fetched at login), and the call-log sink.
      // §AM Stream S4: a stored personal display name wins over the
      // account name (the user told the assistant directly).
      ownerName: resolveDisplayName(loadPersonalPreferences(), userRef.current?.name),
      // P6 gaps (25 Nov 2026): the signed-in user's signup country,
      // so voice fuel/dollar answers are per-country, not Pakistan's.
      locationCountry: userRef.current?.locationCountry ?? null,
      shortcuts: shortcutsRef.current,
      customCommands: customCommandsRef.current,
      logCall,
      // §AH Stream 9: only a 'wake'-source turn can be off-screen
      // (tap / barge-in / continuous mean the app is open and the
      // screen is on). A tap turn clears the flag — a tap means the
      // user is looking at the screen. The flag otherwise persists
      // across the wake session's follow-ups (a dial read-back yes is
      // still an off-screen turn until the user engages); a new
      // on-screen web detection resets it.
      offscreenAllowlist: offscreenAllowlistRef.current,
      openApp: async () => {
        try {
          const res = await jssNative.openApp('com.ali.voiceagent');
          return res.opened === true;
        } catch {
          return false;
        }
      },
    });
    const offScreenTurn = source === 'wake' ? offScreenWakeRef.current : false;
    if (source === 'tap') offScreenWakeRef.current = false;
    let result;
    try {
      result = await processTurn({ text, source, offScreen: offScreenTurn }, turnCtx);
    } catch (e) {
      logError('conversation', e instanceof Error ? e.message : String(e));
      setMessages((m) => [...m, { id: uid(), kind: 'error', at: Date.now(), text: 'I could not process that command. Try again.' }]);
      go('error');
      return;
    }
    setConversationTurns(conversationTurnCount(conversationRef.current));
    // §AC-E: count one served message against the license's daily
    // limit — only when the turn was actually served (an answer was
    // produced), never for policy-blocked / refused / unavailable turns.
    if (result.outcome?.status === 'ai_answered' || result.outcome?.status === 'done_locally') {
      void licenseClientRef.current.recordUsage();
    }
    // WAIT keep-alive: the wait reply must end in Continuous
    // Conversation, not standby — see `waitPauseRef` / `speak` onEnd.
    // (Voice-off path: `speak` fires `no-speech-reply` → Returning to
    // Standby, so a wait with voice responses off still ends the turn
    // visibly; the spoken "I'm still listening" promise only holds
    // when voice responses are on. That limit is honest, not hidden.)
    if (result.parsed.kind === 'wait') waitPauseRef.current = true;
    if (conversationPersistedRef.current) saveConversation(conversationRef.current);
    updateStage('parser', {
      value: `intent ${result.parsed.kind}`,
      detail: result.parsed.kind === 'unknown' ? 'No known command matched.' : undefined,
      status: result.parsed.kind === 'unknown' ? 'fail' : 'pass',
      failureLabel: result.parsed.kind === 'unknown' ? 'intent-not-understood' : null,
    });
    updateStage('action', {
      value: result.outcome ? result.outcome.status : 'no action',
      status: result.outcome && (result.outcome.status === 'invalid' || result.outcome.status === 'unavailable') ? 'fail' : 'pass',
      failureLabel: result.outcome?.status === 'not_connected' ? 'integration-unavailable' : result.outcome?.status === 'invalid' ? 'action-failed' : null,
    });
    if (result.outcome?.status === 'ai_answered') {
      // A real AI answer: the AI stage passes — it must never read as
      // "provider unconfigured" (Stream 4 fix: turn.ts used to report
      // AI success with the 'unavailable' outcome status). The stage
      // also names the local-first layer that actually answered
      // (Stream 3), never the provider or model.
      updateStage('ai', { value: result.answerLayer ? `AI answered — ${ANSWER_LAYER_LABELS[result.answerLayer]}` : 'AI answered', status: 'pass' });
    } else if (result.outcome?.status === 'unavailable') {
      updateStage('ai', { value: 'provider unconfigured — honest unavailable reply', status: 'fail', failureLabel: 'integration-unavailable' });
    } else if (result.parsed.kind !== 'unknown') {
      updateStage('ai', { value: 'not invoked — local intent', status: 'pass' });
    }
    // Reminder count refreshes from the store — the action wrote it, App did not.
    setReminderCount(listReminders().filter((r) => !r.done).length);
    const reply = result.note ? `${result.note} ${result.reply}` : result.reply;
    setMessages((m) => [...m, { id: uid(), kind: 'parsed', at: Date.now(), text: reply }]);
    if (result.pendingConfirmation) {
      // Confirmation flow (Q13): voice AND visual. The prompt is spoken
      // and shown with Confirm/Cancel buttons; yes/no voice answers are
      // the next turn (processTurn answers the pending confirmation first).
      setPendingConfirmation(result.pendingConfirmation);
    } else {
      setPendingConfirmation(null);
    }
    // A confirmed call hands off to the device dialer — App only, after
    // explicit confirmation via either channel. The action module never navigates.
    // [WhatsApp 1:1, 19 Nov 2026] A WhatsApp handoff (wa.me chat) navigates
    // the same way — the action only returns the link; App opens it and
    // the user sends the message / voice note themselves.
    const outcome = result.outcome;
    if (outcome?.status === 'done_locally') {
      const navUrl = outcome.handoffUrl ?? outcome.telUrl;
      if (navUrl) {
        const isWhatsApp = outcome.channel === 'whatsapp';
        setMessages((m) => [...m, { id: uid(), kind: 'info', at: Date.now(), text: isWhatsApp
          ? `Opening WhatsApp for ${outcome.contactName ?? ''} (${outcome.phone ?? ''}) — you send the message yourself from here.`
          : `Opening the dialer for ${outcome.contactName ?? ''} (${outcome.phone ?? ''}) — your phone handles the call from here.` }]);
        window.location.href = navUrl;
      }
    }
    const token = ++speakTokenRef.current;
    window.setTimeout(() => {
      if (token === speakTokenRef.current && machineRef.current!.getState() === 'processing') speak(reply);
    }, SPEAK_DELAY_MS);
  }, [go, updateStage, logCall]);

  const conversationPersistedRef = useRef(conversationPersisted);
  conversationPersistedRef.current = conversationPersisted;
  const chatUserEmailRef = useRef(chatUserEmail);
  chatUserEmailRef.current = chatUserEmail;

  /** Answer a pending confirmation by voice or by the visual buttons — one path.
   *  The answer is itself a turn: interrupt any spoken prompt, move to
   *  Processing via FINAL_RESULT, then let processTurn answer the pending
   *  confirmation (exactly as a spoken "yes"/"no" would). */
  const answerConfirmation = useCallback((answer: 'yes' | 'no') => {
    const s = machineRef.current!.getState();
    if (s === 'processing') return; // a turn is already running
    if (s === 'speaking') {
      tts.interrupt('mic-tap');
      speakTokenRef.current++;
      go('barge-in');
    } else if (s === 'wake-standby' || s === 'returning-to-standby') {
      go('tap-mic');
    }
    go('final-result');
    void handleFinalTranscript(answer, 'tap');
  }, [handleFinalTranscript, go]);

  const startListening = useCallback(async (source: 'tap' | 'wake' | 'barge-in' | 'continuous' = 'tap', skipTransition = false) => {
    // [138-feature round, Track S3, N10] a hard-muted mic refuses to
    // start — the user must un-mute it first (button in S3VoicePanel).
    if (isHardMuted()) {
      setError('Microphone is hard-muted. Say or tap “open your mic” to un-mute it.');
      return;
    }
    setError(null);
    setMicMuted(false);
    if (!stt.isSupported) {
      setError(ERROR_TEXT['not-supported']);
      setMicPermission('unsupported');
      return;
    }
    if (!skipTransition) {
      const s = machineRef.current!.getState();
      if (s === 'listening' || s === 'interrupted') { go('tap-mic'); return; } // hint: Already listening
      if (s === 'processing') { go('tap-mic'); return; } // hint: Still processing
      if (s === 'continuous') { /* re-open STT in the same Continuous window — no transition */ }
      else if (s === 'speaking') {
        tts.interrupt(source === 'wake' ? 'wake-phrase' : 'mic-tap');
        go(source === 'wake' ? 'barge-in' : 'tap-mic');
      } else {
        go(source === 'wake' ? 'wake-detected' : 'tap-mic');
      }
    }
    const stream = await ensureMicStream();
    if (!stream) return;
    // [138-feature round, Track S3, G27] the microphone is now
    // capturing — the mic indicator shows it live.
    setMicState(true, 'mic');
    const detector = getWakeDetector(adminRef.current.providerId);
    if (detector.isSuspended) resumeWakeDetector();
    else if (!detector.isRunning && !detector.isStarting) setWakeAttempt((a) => a + 1);
    if (!audioCtxRef.current) {
      try {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const srcNode = ctx.createMediaStreamSource(stream);
        const an = ctx.createAnalyser();
        an.fftSize = 256;
        srcNode.connect(an);
        setAnalyser(an);
      } catch { setAnalyser(null); }
    }
    const lang = speechLocale(settingsRef.current.language);
    stt.start(lang, {
      onResult: (r) => {
        if (r.isFinal) {
          stt.stop();
          stopMicTracks();
          machineRef.current!.noteInterim();
          go('final-result');
          void handleFinalTranscript(r.transcript, source === 'wake' ? 'wake' : source === 'barge-in' ? 'barge-in' : source === 'continuous' ? 'continuous' : 'tap');
        } else {
          setInterim(r.transcript);
          machineRef.current!.noteInterim(); // restarts the Continuous silence timer
          go('interim-result');
        }
      },
      onError: (code) => {
        stopMicTracks();
        setInterim('');
        go('error');
        updateStage('stt', { value: `error: ${code}`, status: 'fail', failureLabel: 'stt-failed' });
        if (code !== 'aborted') {
          logError('speech-to-text', `Speech recognition error: ${code}`);
          setError(ERROR_TEXT[code] ?? ERROR_TEXT['unknown'] ?? 'Speech recognition failed.');
        }
      },
      onEnd: () => {
        const s = machineRef.current!.getState();
        if (s === 'listening' || s === 'continuous' || s === 'interrupted') {
          stopMicTracks();
          go('silence-timeout');
        }
      },
    }, { locales: sttLocalesForLanguage(settingsRef.current.language) });
  }, [handleFinalTranscript, stopMicTracks, ensureMicStream, resumeWakeDetector, go, updateStage]);

  startListeningRef.current = () => startListening('continuous', true);

  // Barge-in energy fallback (Q4): while Speaking, feed the mic
  // AnalyserNode's time-domain data to BargeInDetector. Primary trigger
  // is the wake detector firing mid-reply (see the wake effect below);
  // this is the fallback when the wake detector is off (tap-to-talk).
  // Energy must persist ≥ 300 ms — a TTS transient must not interrupt.
  useEffect(() => {
    if (convState !== 'speaking' || !analyser || !micLive || !(settings.bargeIn ?? true)) return;
    bargeInRef.current = new BargeInDetector({ thresholdDbfs: clientWake.vad.bargeInRmsDbfs, persistenceMs: 300 });
    let raf = 0;
    let last = 0;
    const buf = new Float32Array(analyser.fftSize);
    const tick = (t: number) => {
      if (machineRef.current!.getState() !== 'speaking') return;
      if (t - last > 100) {
        last = t;
        try {
          analyser.getFloatTimeDomainData(buf);
          const st = bargeInRef.current.update(buf, t);
          setBargeInState({ ...st });
          if (st.active) {
            const suspect = isEchoSuspect(tts.getStatus().ttsStartedAt, tts.getStatus().ttsEndedAt, Date.now());
            setLastBargeInEchoSuspect(suspect);
            logDetectorEvent('command-capture-started', `Barge-in: sustained speech energy during the reply (${st.rmsDbfs.toFixed(1)} dBFS) — interrupting to capture the new command.${suspect ? ' Overlapped TTS output (echo suspect, diagnostics only).' : ''}`);
            tts.cancel();
            speakTokenRef.current++;
            go('barge-in');
            void startListening('barge-in', true);
            return;
          }
        } catch { /* analyser torn down */ }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [convState, analyser, micLive, settings.bargeIn, clientWake.vad.bargeInRmsDbfs, go, startListening]);

  // Wake-word engine: same start conditions as before, plus the live
  // mic gain passed via the new 5th start() param (types.ts).
  // Barge-in (Q4): a detection while Speaking interrupts the reply and
  // the interrupting speech becomes the next command (never discarded).
  const wakeModel = resolveModel(adminSettings.wakePhrase);
  const wakeFormatMatchesProvider =
    (adminSettings.providerId === 'heed' && wakeModel.format === 'heed') ||
    (adminSettings.providerId === 'openwakeword' && wakeModel.format === 'openwakeword');
  const wakeWanted = adminSettings.wakeWordEnabled
    && wakeFormatMatchesProvider
    && wakeModel.status === 'available'
    && !micMuted
    && !hardMuted;
  // §AH Stream 9 — off-screen wake flag (native). The APK background
  // service (WakeWordService) broadcasts ACTION_WAKE_WORD_DETECTED and
  // JssNativePlugin re-emits it as the Capacitor `wakeWordDetected`
  // event ({ phrase, detectedAt, source: 'native-service' }). That
  // event ONLY fires for a background-service detection, so receiving
  // it marks the next 'wake' turn off-screen gated. Web-only builds
  // never see this event (the web detector path below covers them).
  // No listener / no plugin = no flag = on-screen behaviour, exactly
  // as before.
  useEffect(() => {
    if (!isJssNativeAvailable()) return;
    let remove: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      try {
        const plugin = (window as unknown as { Capacitor?: { Plugins?: { JssNative?: { addListener?: (event: string, cb: (data: unknown) => void) => Promise<{ remove: () => void }> | { remove: () => void } } } } }).Capacitor?.Plugins?.JssNative;
        if (!plugin || typeof plugin.addListener !== 'function') return;
        const sub = await plugin.addListener('wakeWordDetected', (data) => {
          if (cancelled) return;
          offScreenWakeRef.current = true;
          const detail = data as { phrase?: unknown; detectedAt?: unknown } | null;
          logDetectorEvent('wake-detected', `Background wake detected${typeof detail?.phrase === 'string' ? ` (“${detail.phrase}”)` : ''} — the next turn is off-screen gated (small commands only).`);
        });
        remove = () => { sub.remove(); };
      } catch {
        // Listener unavailable — off-screen flag stays unset; voice
        // keeps working on-screen, exactly as before.
      }
    })();
    return () => {
      cancelled = true;
      remove?.();
    };
  }, []);
  useEffect(() => {
    const detector = getWakeDetector(adminSettings.providerId);
    if (!wakeWanted) {
      void owwDetector.stop();
      void heedDetector.stop();
      setMicState(false, null);
      return;
    }
    let cancelled = false;
    void (async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const stream = await ensureMicStream();
        if (cancelled) return;
        if (!stream) {
          logDetectorEvent('detector-start-failed', 'Wake-word detector could not start: no microphone stream (access denied, dismissed, or unavailable in this browser). Tap the microphone to retry.');
          return;
        }
        try {
          await detector.start(
            stream,
            adminSettings.wakePhrase,
            (detail) => {
              const s = machineRef.current!.getState();
              // §AH Stream 9: a web detection while the tab is hidden
              // is the web analogue of a background wake — the turn it
              // starts is off-screen gated. A visible detection resets
              // the flag (the user is looking at the app).
              offScreenWakeRef.current = typeof document !== 'undefined' && document.hidden;
              updateStage('detection', {
                value: `detected${detail ? ` (score ${detail.score.toFixed(3)})` : ''}`,
                detail: detail ? `score ${detail.score.toFixed(3)} at ${new Date(detail.at).toLocaleTimeString()}` : null,
                status: 'pass',
              });
              updateStage('model', {
                value: detail ? `score ${detail.score.toFixed(3)}` : 'detected',
                status: 'pass',
                bound: `Score must exceed the live threshold (${sensitivityToThreshold(clientWakeRef.current.sensitivity, adminSettings.providerId).toFixed(3)}).`,
              });
              if (s === 'wake-standby' || s === 'returning-to-standby') {
                wakeCaptureActiveRef.current = true;
                logDetectorEvent('command-capture-started', `Wake phrase detected${detail ? ` (score ${detail.score.toFixed(3)})` : ''} — automatically capturing the following command.`);
                void startListening('wake', true);
                go('wake-detected');
              } else if (s === 'speaking' && (settingsRef.current.bargeIn ?? true)) {
                // Wake-phrase barge-in (primary trigger, Q4).
                const suspect = isEchoSuspect(tts.getStatus().ttsStartedAt, tts.getStatus().ttsEndedAt, Date.now());
                setLastBargeInEchoSuspect(suspect);
                logDetectorEvent('command-capture-started', `Barge-in: wake phrase heard during the reply — interrupting to capture the new command.${suspect ? ' Overlapped TTS output (echo suspect, diagnostics only).' : ''}`);
                tts.interrupt('wake-phrase');
                speakTokenRef.current++;
                go('barge-in');
                void startListening('barge-in', true);
              }
              // In Listening/Processing/Interrupted/Continuous the user is
              // already in a turn — the detection is ignored, never queued.
            },
            (e) => {
              logError('wake-word', e);
              if (!cancelled && !e.startsWith('wake-word-stream-ended:')) setError(`Wake-word engine: ${e}`);
            },
            { gain: settingsRef.current.micGain ?? 1 },
          );
          if (detector.isRunning) {
            setError(null);
            // [138-feature round, Track S3, G27] the detector now holds
            // the microphone — the mic indicator shows it live.
            setMicState(true, 'mic');
          }
          return;
        } catch (err) {
          if (cancelled) return;
          const message = err instanceof Error ? err.message : String(err);
          if (message.startsWith('wake-word-stream-ended:') && attempt === 0) continue;
          logError('wake-word', message);
          logDetectorEvent('detector-start-failed', message);
          setError(`Wake-word engine failed to start: ${message}`);
          return;
        }
      }
    })();
    return () => {
      cancelled = true;
      void detector.stop();
    };
  }, [wakeWanted, adminSettings.providerId, adminSettings.wakePhrase, ensureMicStream, startListening, wakeAttempt, go, updateStage]);

  // [138-feature round, Track S3, N10] hard-mute subscription: when the
  // mic is hard-muted, stop the command session, the STT and the mic
  // tracks immediately; the wake detector stops via `wakeWanted`
  // (hardMuted is part of it). Voice un-mute is NOT possible on the
  // web — the muted mic cannot hear "open your mic" — so S3VoicePanel
  // restores it from a button; on the APK the native layer can do it.
  useEffect(() => subscribeMicIndicator(({ hardMuted: hm }) => {
    setHardMuted(hm);
    if (hm) {
      stt.abort();
      tts.cancel();
      stopMicTracks();
      setMicState(false, null);
    }
  }), [stopMicTracks]);

  // D2 stage mirror: the adapter writes wakeRuntime.d2; the stage shows it.
  useEffect(() => {
    const d2 = wakeRuntime.d2;
    if (!d2) return;
    updateStage('d2', {
      value: d2.lastPass === null ? 'no window gated yet' : d2.lastPass ? `passed — flatness ${d2.lastFlatFft?.toExponential(2) ?? '—'}, modulation ${d2.lastModDb?.toFixed(2) ?? '—'} dB` : `skipped — failed: ${d2.lastFailedRule ?? 'unknown'}`,
      detail: `Windows gated: ${d2.passedWindows} passed, ${d2.failedWindows} skipped.`,
      status: d2.lastPass === null ? 'no-data' : d2.lastPass ? 'pass' : 'fail',
      failureLabel: d2.lastPass === false ? 'audio-rejected-by-d2' : null,
      bound: `Modulation ≥ ${d2.appliedModDb ?? 2.153} dB AND flatness in [${d2.appliedFlatLo ?? 0.00304}, ${d2.appliedFlatHi ?? 0.15}].`,
    });
    updateStage('energy-gate', {
      value: d2.lastPass === null ? 'no window gated yet' : d2.lastPass ? 'window passed the energy gate' : 'window failed before the model',
      status: d2.lastPass === null ? 'no-data' : 'pass',
      bound: 'RMS ≥ −55 dBFS AND voice-band fraction ≥ 0.15.',
    });
  }, [wakeRuntime.d2, updateStage]);

  // State-machine stage mirror.
  useEffect(() => {
    updateStage('state-machine', { value: CONVERSATION_STATE_LABELS[convState], status: 'pass' });
  }, [convState, updateStage]);

  const micLabel = state === 'listening' ? 'Stop listening' : 'Start listening';
  const engine = engineStatus(adminSettings.providerId, adminSettings.wakeWordEnabled, wakeRuntime, adminSettings.wakePhrase, micMuted);
  const changeRole = (next: Role) => { saveRole(next); setRole(next); };

  // §AL Stream 1 — dashboard navigation + header controls.
  const handlePermissionsComplete = useCallback(() => {
    try {
      window.localStorage.setItem(STARTUP_PERMISSIONS_KEY, 'done');
    } catch { /* first-run gate is best-effort without storage */ }
    setPermissionsDone(true);
  }, []);
  const selectCategory = useCallback((id: string) => {
    setActiveCategory(id);
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);
  /** Sections stay mounted and are only hidden (never unmounted) when
   *  another category is active — every feature stays reachable.
   *  Stage C4 (§6): a category with zero visible pages (admin
   *  unpublished/archived every section in it, or restricted it
   *  away from this user's plan/group) is hidden the same way.
   *  visiblePages null = fail open, no category is hidden. */
  const sectionStyle = useCallback((id: string): CSSProperties | undefined => {
    if (visiblePages !== null) {
      const counts = categoryVisibleCounts(visiblePages, DASHBOARD_CATEGORIES);
      if ((counts?.get(id) ?? 0) === 0) return { display: 'none' };
    }
    if (activeCategory === 'home' || activeCategory === 'all' || activeCategory === id) return undefined;
    return { display: 'none' };
  }, [activeCategory, visiblePages]);
  /** MASTER UPGRADE (26 Nov 2026) — visibility for the Community /
   *  Navigation destinations. They are not registry categories (the
   *  registry + hamburger counts are pinned by tests — see the import
   *  note above), so they have no page rows and must NOT be hidden
   *  by the pages gate: they show on home / all / their own id and
   *  hide like any other category otherwise. */
  const extraSectionStyle = useCallback((id: 'community' | 'navigation'): CSSProperties | undefined => {
    if (activeCategory === 'home' || activeCategory === 'all' || activeCategory === id) return undefined;
    return { display: 'none' };
  }, [activeCategory]);
  const handleDrawerNavigate = useCallback((target: DrawerTarget) => {
    setMenuOpen(false);
    if (target === 'settings') { setView('assistant'); setSettingsFocusSection(null); setSettingsOpen(true); }
    else if (target === 'chat') { setView('assistant'); setSettingsFocusSection(AI_CHAT_SETTINGS_SECTION); setSettingsOpen(true); }
    else if (target === 'voice-settings') { setView('assistant'); setSettingsFocusSection(VOICE_SETTINGS_SECTION); setSettingsOpen(true); }
    else if (target === 'business-agents') { setView('assistant'); setSettingsFocusSection(BUSINESS_AUTOMATION_SECTION); setSettingsOpen(true); }
    else if (target === 'security') { setView('assistant'); setSettingsFocusSection(PERMISSIONS_SECTION); setSettingsOpen(true); }
    else if (target === 'appearance') { setView('assistant'); setSettingsFocusSection(LANGUAGE_SETTINGS_SECTION); setSettingsOpen(true); }
    else { setSettingsOpen(false); setSettingsFocusSection(null); setView(target); }
  }, []);
  // Admin Control Center landing (24 Nov 2026, Ali): the panel mounts
  // at the bottom of a ~59,000px single page, so opening it must also
  // scroll it into view — otherwise the browser keeps showing the
  // assistant view with scrollY 0. Every entry point funnels through
  // `view === 'admin'` (header button, hamburger, dashboard card,
  // Settings drawer, post-login landing below), so one effect covers
  // them all. Reduced-motion users get an instant jump, not a smooth
  // scroll. No second sign-in anywhere in this flow: the unified
  // sign-in already minted both sessions.
  //
  // P3 follow-up (25 Nov 2026) — measured root cause of the heading
  // landing at top ~759 instead of near the top at 1280: the panel
  // is a fixed-height (100vh-120) internally-scrolling box
  // (styles.css .admin-panel) and the last thing on the page, so at
  // max scroll its heading could only reach ~100px from the top —
  // and the settle loop below used to stop as soon as the heading was
  // merely *in* the viewport (top < innerHeight), so a heading at
  // 759px was accepted and later content growth above the panel
  // (doc +~3,500px after the first scroll, scroll anchoring holding
  // the viewport steady) was never corrected: scrollY settled ~660px
  // short of maxScroll. The fix: the settle loop now retries until
  // the heading is NEAR THE TOP (<=200px), and .admin-panel carries
  // 200px of bottom margin so max scroll lets the heading reach the
  // top at all. Mobile (390) already landed at top ~30 and is
  // unchanged by either half.
  const ADMIN_LANDING_NEAR_TOP_PX = 200;
  const scrollToAdminControlCenter = useCallback(() => {
    const el = document.getElementById('control-center');
    if (!el) return;
    const reduceMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (typeof el.scrollIntoView !== 'function') return; // jsdom has no scrollIntoView — skip silently there; real browsers scroll.
    el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }, []);
  useEffect(() => {
    if (view !== 'admin') return;
    // The panel mounts on this render; wait a frame (plus the
    // view-transition animation) before scrolling so layout is final.
    let raf = 0;
    let timer = 0;
    let settleTimer: number | undefined;
    let settleDeadline = 0;
    // Layout drift: the sections above the panel keep growing as
    // their data loads (prices, calls, images), so one scroll can
    // undershoot by thousands of pixels — the heading ends up below
    // the fold even though scrollIntoView ran. Re-check after the
    // content settles and re-scroll (instantly) while the heading is
    // still NOT near the top. "Near the top" (<=200px) is the bar,
    // not merely "in the viewport": a heading at 759px is visible
    // but mid-screen, and accepting it lets late growth above the
    // panel strand scrollY hundreds of pixels short of maxScroll
    // (measured 660px short, 25 Nov 2026). Bounded to ~3s and stops
    // as soon as the heading is near the top, so it never fights the
    // user's own scrolling beyond the landing moment.
    const ensureVisible = () => {
      const el = document.getElementById('control-center');
      if (!el) return;
      const heading = el.querySelector('h2');
      const rect = (heading ?? el).getBoundingClientRect();
      if (rect.top >= 0 && rect.top <= ADMIN_LANDING_NEAR_TOP_PX) return;
      // Explicit scrollTo to the panel's absolute top (the browser
      // clamps to maxScroll, which the .admin-panel bottom margin
      // now makes roomy enough for the heading to reach the top).
      // Re-runnable on every settle tick, unlike a one-shot
      // scrollIntoView whose target goes stale as content grows.
      const target = el.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: target, behavior: 'auto' });
      if (Date.now() < settleDeadline) settleTimer = window.setTimeout(ensureVisible, 250);
    };
    raf = window.requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        scrollToAdminControlCenter();
        settleDeadline = Date.now() + 3000;
        settleTimer = window.setTimeout(ensureVisible, 900);
      }, 50);
    });
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      if (settleTimer !== undefined) window.clearTimeout(settleTimer);
    };
  }, [view, scrollToAdminControlCenter]);
  /** Phase 6 — which non-category menu destination is active, for the
   *  drawer's active state. Null on the plain dashboard/voice view. */
  const drawerActiveTarget: DrawerTarget | null = view === 'admin' ? 'admin'
    : view === 'privacy' ? 'privacy'
    : view === 'help' ? 'help'
    : settingsOpen ? (settingsFocusSection === AI_CHAT_SETTINGS_SECTION ? 'chat'
      : settingsFocusSection === BUSINESS_AUTOMATION_SECTION ? 'business-agents'
      : settingsFocusSection === VOICE_SETTINGS_SECTION ? 'voice-settings'
      : settingsFocusSection === PERMISSIONS_SECTION ? 'security'
      : settingsFocusSection === LANGUAGE_SETTINGS_SECTION ? 'appearance'
      : 'settings')
    : null;
  const pickTheme = useCallback((id: ThemeId) => {
    applyTheme(id);
    setTheme(id);
    void saveUserAppearance({ theme: id });
  }, []);
  const pickLanguage = useCallback((value: string) => {
    const out = validateLanguage(value, settingsRef.current.language ?? 'en');
    if (out.ok) setSettings((prev) => ({ ...prev, language: out.value as LanguageChoice }));
  }, []);

  const clearHistory = useCallback((): number => {
    const count = transcripts.length + messages.length;
    setTranscripts([]);
    setMessages([]);
    setInterim('');
    return count;
  }, [transcripts.length, messages.length]);

  const handleClearConversation = useCallback(() => {
    clearConversation(conversationRef.current);
    setConversationTurns(0);
  }, []);

  const deleteLocalData = useCallback(() => {
    const result = deleteAllLocalAppData();
    setReminderCount(0);
    return result;
  }, []);

  const replaySetup = useCallback(() => {
    stopAll();
    resetSetupState();
    setSettingsOpen(false);
    setSetupDone(false);
  }, [stopAll]);

  /** Diagnostics export (S9): client-side Blob download, secrets refused. */
  const exportDiagnostics = useCallback((opts: { includeContacts: boolean; includeConversation: boolean }) => {
    const model = resolveModel(adminSettings.wakePhrase);
    const modelFile = MODEL_FILES.find((f) => model.modelFile && f.file.endsWith(model.modelFile)) ?? null;
    const detector = getWakeDetector(adminSettings.providerId);
    const applied = typeof detector.getAppliedConfig === 'function' ? detector.getAppliedConfig() : null;
    const report = buildDiagnosticsReport({
      provider: {
        id: adminSettings.providerId,
        phrase: adminSettings.wakePhrase,
        modelFile: model.modelFile ?? null,
        modelChecksum: modelFile?.sha256 ?? null,
        modelVersion: modelFile ? 'openWakeWord v0.5.1 + Heed (hey ali)' : null,
      },
      appliedConfig: applied ? {
        threshold: applied.detectionThreshold,
        cooldownMs: applied.cooldownMs,
        d2: applied.d2,
        confirmationBar: applied.confirmationBar ?? null,
        vad: { ...clientWake.vad },
        gain: settings.micGain ?? 1,
        constraintsActual: appliedConstraints?.applied ? { ...appliedConstraints.applied } : null,
      } : {},
      settings: {
        language: settings.language, responseLanguage: settings.responseLanguage,
        speechRate: settings.speechRate, volume: settings.volume,
        micGain: settings.micGain, noiseSuppression: settings.noiseSuppression,
        echoCancellation: settings.echoCancellation, autoGainControl: settings.autoGainControl,
        bargeIn: settings.bargeIn, continuousConversation: settings.continuousConversation,
        continuousTimeoutSec: settings.continuousTimeoutSec,
        sensitivity: clientWake.sensitivity, noiseFilter: clientWake.noiseFilter,
        phraseTolerance: clientWake.phraseTolerance, preset: clientWake.preset,
        d2: clientWake.d2, vad: clientWake.vad,
        providerId: adminSettings.providerId, wakePhrase: adminSettings.wakePhrase,
        cooldownMs: adminSettings.cooldownMs,
      },
      stages,
      configChangeHistoryDropped: getConfigChangeHistoryDroppedCount(),
      conversation: {
        optedIn: opts.includeConversation && conversationPersisted,
        turns: opts.includeConversation && conversationPersisted
          ? conversationRef.current.turns.map((t) => ({ role: t.role, text: t.text, at: t.at, lang: t.lang, source: t.source }))
          : [],
      },
      contacts: { include: opts.includeContacts, contacts: [] },
      calibrationSampleCount: countLocalVoiceSamples(),
      // Stream 8 — TXS connection state (booleans + per-contract states
      // only; the access token itself is never in a report).
      txs: {
        signedIn: hasTxsAccessToken(),
        contracts: listContractAvailability(),
      },
    });
    try {
      downloadDiagnosticsReport(report);
    } catch (e) {
      // Agent A — friendly message in the UI; the raw error goes only
      // to the Admin diagnostics log (error-log), never to the screen.
      logError('diagnostics-export', e instanceof Error ? e.message : 'Diagnostics export failed.');
      setError("Couldn't export the diagnostics report. Please try again.");
    }
  }, [adminSettings, settings, clientWake, stages, conversationPersisted]);

  const onConversationPersistChange = useCallback((enabled: boolean) => {
    setConversationPersistenceOptIn(enabled);
    setConversationPersisted(enabled);
    if (enabled) saveConversation(conversationRef.current);
    else clearConversation(conversationRef.current);
    setConversationTurns(conversationTurnCount(conversationRef.current));
  }, []);

  /** Four-way precedence source labels for the panel's live values. */
  const liveSources: Record<string, string> = {
    threshold: 'client personal',
    confirmationBar: 'client personal',
    d2: clientWake.d2Detached ? 'client personal (hand-edited, detached)' : 'client personal',
    micGain: 'client personal',
    gain: 'client personal',
  };
  if (adminSettings.enforced.maxVolume !== undefined) liveSources.volume = 'admin enforced';
  if (adminSettings.enforced.minSensitivity !== undefined || adminSettings.enforced.maxSensitivity !== undefined) liveSources.sensitivity = 'admin enforced';

  // Rules of Hooks (fix 22 Nov 2026 — same class of bug as the
  // FirstRunSetup conditional-hook crash, minified error #310):
  // these three hooks MUST stay above the `if (!setupDone)` early
  // return below. They used to sit after it, so the render where
  // setup completed called 3 more hooks than the previous render
  // and React threw "Rendered more hooks than during the previous
  // render" — the app went blank, because the ErrorBoundary is
  // rendered BY App and cannot catch errors in App's own render.
  // Moving them here changes no behaviour: handleAuthSuccess /
  // handleLogout are only *called* from the signed-in UI, and the
  // briefing effect is a no-op while `user` is null.
  // MASTER FINAL (Stream 7): auth success / logout. Sign-in loads the
  // caller's shortcuts (the turn processor matches them) and the owner
  // name (the assistant addresses the owner by it). Sign-out clears
  // both — and the in-memory CSRF token via UserApi.logout().
  // Admin landing (24 Nov 2026, Ali) — armed by handleAuthSuccess,
  // consumed by the effect below once the dashboard is revealed.
  const adminLandingPendingRef = useRef(false);
  const handleAuthSuccess = useCallback((profile: UserProfile) => {
    // Admin landing: an admin signing in lands straight on the Admin
    // Control Center — no second sign-in; the unified sign-in already
    // minted both sessions. Only a fresh sign-in (no user yet) arms
    // it, so profile updates while signed in (ProfileSection
    // onProfileChange) never yank the user away from what they were
    // doing. Clients never arm it and keep landing on the dashboard.
    // The gate is canAccessAdmin (role 'admin' or the admin email —
    // the same check every entry point uses), so a Supabase-signed-in
    // admin (role 'user', admin email) lands too.
    if (canAccessAdmin(profile) && !userRef.current) adminLandingPendingRef.current = true;
    // Confirm via GET /me before revealing the dashboard so the
    // account's saved theme / text size can be applied first. The
    // email check guards against a stale Node cookie for a different
    // account (Supabase sign-in path). A hung backend must not trap
    // the user on the login screen, so the probe races a 5s timeout —
    // on timeout (or on getMe failure, e.g. 401 on the Supabase
    // path) the dashboard appears with the local appearance.
    let revealed = false;
    const reveal = () => {
      if (revealed) return;
      revealed = true;
      setUser(profile);
    };
    const probeTimeoutId = window.setTimeout(reveal, 5000);
    void userApiRef.current.getMe().then((me) => {
      window.clearTimeout(probeTimeoutId);
      if (revealed) return;
      if (me?.user?.email === profile.email) syncAppearanceFromServer(me.settings, me.user.email);
      reveal();
    }).catch(() => {
      window.clearTimeout(probeTimeoutId);
      reveal();
    });
    // §AL Stream 4 — owner/admin device is license-exempt, never blocked.
    licenseClientRef.current.setAdminExempt(profile?.role === 'admin');
    void loadShortcuts();
    void loadCustomCommands();
  }, [loadShortcuts, loadCustomCommands, syncAppearanceFromServer]);

  // Consume the pending admin landing once the signed-in user is
  // revealed: admins land on the Control Center (the view effect
  // above then scrolls it into view); clients stay on the Client
  // Dashboard — view is untouched for them. Fail closed: a non-admin
  // profile never lands on the panel even if the flag was armed.
  // Session restores (getMe on reload) do NOT arm the flag, so a
  // returning admin reopens on the dashboard, not the panel.
  useEffect(() => {
    if (!adminLandingPendingRef.current) return;
    if (!user) return;
    adminLandingPendingRef.current = false;
    if (canAccessAdmin(user)) { setSettingsOpen(false); setView('admin'); }
  }, [user]);

  const handleLogout = useCallback(() => {
    // Landing state is per-session: an admin who signs out must not
    // leave view='admin' behind for the next sign-in on this page —
    // a client signing in afterwards lands on the Client Dashboard.
    setView('assistant');
    // Cross-device appearance sync: clear the once-per-sign-in guard
    // so the next sign-in re-syncs from the server.
    appearanceSyncedForRef.current = null;
    // Stage D: the Free-plan flag is a per-user server verdict —
    // a different account signing in afterwards on this device
    // must not inherit it (the S6 local gate reads it).
    try { window.localStorage.removeItem(CLIENT_FREE_FLAG_KEY); } catch { /* best effort */ }
    // Stream S1 — AUTH: revoke BOTH sessions — the Supabase JWT
    // (Supabase sign-out revokes the token server-side and clears
    // the persisted session) and the Node cookie session. Each is
    // best-effort; the local user is cleared either way.
    void supabaseSignOut();
    void userApiRef.current.logout().finally(() => {
      setUser(null);
      // §AL Stream 4 — the exemption belongs to the admin session, not the device.
      licenseClientRef.current.setAdminExempt(false);
      setShortcuts([]);
      setCustomCommands([]);
    });
  }, []);

  // MASTER FINAL (Stream 7): morning briefing trigger — the honest
  // web version, extended by §AM Stream 9: the compose call now
  // carries the user's home city (?city=) and chosen news topic
  // (?topic=) instead of always defaulting to Karachi, and the next
  // briefing is also armed as an Android notification via the proven
  // native alarm path (JssLocationPlugin.scheduleAlarm →
  // JssAlarmReceiver) so it fires even when the app is closed; the
  // tap re-opens the app and this same check composes, speaks and
  // shows the briefing. On the web there is no native alarm, so the
  // briefing is delivered when the app is next opened after the
  // time — the once-a-minute check below, once per day, unchanged.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    let briefingTime = '07:00';
    let timer: number | undefined;
    const todayKey = () => `ali-ai-voice-agent.briefing-delivered.${new Date().toISOString().slice(0, 10)}`;
    const check = async () => {
      if (cancelled) return;
      try {
        const now = new Date();
        const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        if (hhmm < briefingTime) return;
        if (window.localStorage.getItem(todayKey())) return;
        const res = await fetch(briefingComposeUrl(getApiBaseUrl(), {
          city: loadPersonalPreferences().homeCity ?? undefined,
          topic: getBriefingNewsTopic(),
        }), { credentials: 'include' });
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; text?: string };
        if (!data.ok || typeof data.text !== 'string' || !data.text.trim()) return;
        window.localStorage.setItem(todayKey(), String(Date.now()));
        setBriefingNotice('Morning briefing delivered.');
        setMessages((m) => [...m, { id: uid(), kind: 'parsed', at: Date.now(), text: data.text as string }]);
        speak(data.text);
        // Arm tomorrow's Android notification now that today's fired.
        void scheduleBriefingNotification(briefingTime);
      } catch { /* briefing is best-effort */ }
    };
    void fetch(`${getApiBaseUrl()}/briefing`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d || typeof d.time !== 'string') return;
        briefingTime = d.time;
        // Arm the Android notification for the next briefing time.
        void scheduleBriefingNotification(briefingTime);
        void check();
        timer = window.setInterval(() => void check(), 60_000);
      })
      .catch(() => { /* briefing stays off until the next open */ });
    return () => { cancelled = true; if (timer !== undefined) window.clearInterval(timer); };
  }, [user, speak]);

  if (!setupDone) {
    return (
      <ErrorBoundary>
        <div className="app-shell">
          <header className="topbar">
            <div className="brand">
              <span className="brand-mark" aria-hidden>◉</span>
              <div>
                <h1>Ali AI Voice Agent</h1>
                <p>Welcome to Ali AI — let’s set up your voice assistant</p>
              </div>
            </div>
          </header>
          <main className="main-grid">
            <FirstRunSetup
              wakePhrase={adminSettings.wakePhrase}
              onComplete={() => setSetupDone(true)}
              onSkip={() => setSetupDone(true)}
            />
          </main>
        </div>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <CustomCursor />
      <ScrollProgress />
      <div className="app-shell" dir={isExtendedLanguageId(settings.language) && LANGUAGE_REGISTRY[settings.language].rtl ? 'rtl' : 'ltr'}>
        {!permissionsDone ? (
          <StartupPermissions onComplete={handlePermissionsComplete} />
        ) : !user ? (
          <div className="auth-page">
            <div className="brand">
              <span className="brand-mark" aria-hidden>◉</span>
              <div>
                <h1>Ali AI Voice Agent</h1>
                <p>{authMode === 'signup' ? 'Create your account — then sign in with it.' : 'Sign in with the account you created on the website.'}</p>
              </div>
            </div>
            {/* Q1 SIGNUP TOGGLE (Batch A, 1 Dec 2026, Ali's Q1 order):
                sign-in is the default; "Create account" mounts the
                existing SignupPage (Node + Supabase paths, 8–15-char
                password rule) — it was previously unmounted. The
                LoginPage mount below is unchanged, and SignupPage's
                onSuccess reuses handleAuthSuccess, exactly like
                LoginPage's (a verified signup signs straight in;
                an unverified one shows its "check your email"
                notice and stays on this screen). */}
            <div className="auth-toggle" role="tablist" aria-label="Sign in or create account">
              <button type="button" className="btn" role="tab" aria-selected={authMode === 'signin'} onClick={() => setAuthMode('signin')}>Sign in</button>
              <button type="button" className="btn" role="tab" aria-selected={authMode === 'signup'} onClick={() => setAuthMode('signup')}>Create account</button>
            </div>
            {authMode === 'signup' ? (
              <SignupPage onSuccess={handleAuthSuccess} />
            ) : (
              <LoginPage onSuccess={handleAuthSuccess} />
            )}
          </div>
        ) : (
          <>
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark" aria-hidden>◉</span>
            <div>
              <h1>Ali AI Voice Agent</h1>
              <p>Wake phrase: “{adminSettings.wakePhrase}” · {engine.listeningActive ? 'Wake-word listening on' : wakeRuntime.audioContextState === 'suspended' ? 'Wake-word suspended — tap anywhere to enable' : 'Tap-to-talk'}</p>
            </div>
          </div>
          <div className="top-actions">
            <span className={`state-pill state-${convState}`} aria-live="polite">{STATE_LABEL[convState]}</span>
            <div className="header-controls">
              <label className="header-control">
                Language
                <Select
                  id="header-language"
                  aria-label="Language"
                  value={settings.language}
                  onChange={(e) => pickLanguage(e.target.value)}
                  options={Object.entries(LANGUAGE_LABELS).map(([id, label]) => ({ value: id, label }))}
                />
              </label>
              <label className="header-control">
                Theme
                <Select
                  id="header-theme"
                  aria-label="Theme"
                  value={theme}
                  onChange={(e) => pickTheme(e.target.value as ThemeId)}
                  options={THEMES.map((t) => ({ value: t.id, label: t.name }))}
                />
              </label>
            </div>
            {canAccessAdmin(user) && (
              <button className="btn admin-btn" onClick={() => { setSettingsOpen(false); setView('admin'); }}>
                Admin Panel
              </button>
            )}
            {/* [MASTER UPGRADE, 26 Nov 2026] Dedicated Community +
                Navigation nav items — they select the community /
                navigation destinations mounted below (not registry
                categories; see the import note). */}
            <button className="btn admin-btn" onClick={() => { setSettingsOpen(false); setView('assistant'); selectCategory('community'); }}>
              Community
            </button>
            <button className="btn admin-btn" onClick={() => { setSettingsOpen(false); setView('assistant'); selectCategory('navigation'); }}>
              Navigation
            </button>
            <button className="btn admin-btn" onClick={() => { setSettingsOpen(false); setView(view === 'privacy' ? 'assistant' : 'privacy'); }}>
              {view === 'privacy' ? '← Back to assistant' : 'Privacy'}
            </button>
            <button className="icon-btn" onClick={() => { setView('assistant'); setSettingsOpen((v) => !v); }} aria-label="Open settings" aria-expanded={settingsOpen}>⚙️</button>
            <HamburgerMenu
              open={menuOpen}
              onToggle={() => setMenuOpen((v) => !v)}
              onClose={() => setMenuOpen(false)}
              activeCategory={activeCategory}
              onSelect={selectCategory}
              onNavigate={handleDrawerNavigate}
              activeTarget={drawerActiveTarget}
              isAdmin={canAccessAdmin(user)}
              signedIn={user !== null}
              onSignOut={handleLogout}
            />
          </div>
        </header>

        {licenseStatus && licenseStatus.kind !== 'ok' && (
          <div className="license-banner" role="status">
            <p>{licenseStatus.message}</p>
            {licenseStatus.kind === 'unlicensed' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!licenseKeyInput.trim()) return;
                  licenseClientRef.current.setLicenseKey(licenseKeyInput.trim());
                  setLicenseKeyInput('');
                  void licenseClientRef.current.checkNow();
                }}
              >
                <label>
                  License key
                  <input
                    type="text"
                    value={licenseKeyInput}
                    onChange={(e) => setLicenseKeyInput(e.target.value)}
                    placeholder="Paste the license key from your admin"
                    autoComplete="off"
                  />
                </label>
                <button type="submit" className="btn primary">Save license key</button>
              </form>
            )}
            {licenseStatus.kind === 'grace' && licenseStatus.graceRemainingMs > 0 && (
              <p>Grace period: about {Math.ceil(licenseStatus.graceRemainingMs / 3600000)} hour(s) left to reconnect.</p>
            )}
          </div>
        )}

        <main className="main-grid">
          {/* [§AH Stream 5] Update check — shows "Update available"
              when the Admin Panel published something newer than this
              device last saw (registry version / APK build). Only
              when signed in; a failed check renders nothing. */}
          {user ? <UpdateCheckSection onRefreshFeatures={() => void refreshFeatures()} /> : null}
          {sharedPostId ? (
            <CommunityPostDetail
              postId={sharedPostId}
              baseUrl={getApiBaseUrl()}
              csrfToken={getUserCsrfToken() ?? undefined}
              onBack={closeSharedPost}
            />
          ) : (
          <>
          <section className="voice-card" aria-label="Voice assistant">
            <div className="mic-zone">
              <button
                className={`mic-btn ${state}`}
                onClick={state === 'listening' ? () => stopAll() : () => void startListening('tap')}
                aria-label={micLabel}
                aria-pressed={state === 'listening'}
              >
                <span className="mic-icon" aria-hidden>🎙️</span>
                <img className="mic-logo" src="/logos/jss-mic-logo.png" alt="" aria-hidden />
                {state === 'listening' && <span className="mic-ring" aria-hidden />}
              </button>
              <p className="mic-hint">{STATE_LABEL[convState]}</p>
              {convState === 'wake-standby' && <p className="mic-hint">Idle — tap the microphone to talk, or say “Hey Ali”.</p>}
              {convState === 'continuous' && (
                <p className="mic-hint continuous-countdown" aria-live="polite">
                  Continuous Conversation — listening for your next turn. Returning to standby in {Math.ceil(continuousRemainingMs / 1000)} s of silence.
                </p>
              )}
              <div className="mic-status" aria-live="polite">
                <span className={`dot ${micLive && !micMuted ? 'live' : ''}`} aria-hidden />
                {micMuted ? 'Microphone muted — tap Start Listening to unmute' : micLive ? 'Microphone live' : micPermission === 'denied' ? 'Microphone blocked' : micPermission === 'unsupported' ? 'Speech not supported here' : 'Microphone off'}
                {reminderCount > 0 && <span className="reminder-chip">{reminderCount} local reminder{reminderCount === 1 ? '' : 's'}</span>}
              </div>
            </div>

            <Waveform state={state} analyser={analyser} />

            <div className="controls">
              <button className="btn primary" onClick={() => void startListening('tap')} disabled={convState === 'listening' || convState === 'processing' || convState === 'speaking' || convState === 'interrupted' || convState === 'continuous'}>
                ▶ Start Listening
              </button>
              <button className="btn" onClick={() => stopAll()} disabled={convState === 'wake-standby' || convState === 'returning-to-standby'}>
                ■ Stop Listening
              </button>
              <button className="btn danger" onClick={() => void muteMicNow()}>
                🔇 Mute Mic
              </button>
            </div>
            {hint && <p className="hint-text" role="status">{hint}</p>}

            {pendingConfirmation && (
              <div className="confirm-box" role="alertdialog" aria-label="Confirm action">
                <p><strong>Please confirm:</strong> {pendingConfirmation.prompt}</p>
                <div className="admin-actions">
                  <button className="btn primary" onClick={() => answerConfirmation('yes')}>✓ Yes, confirm</button>
                  <button className="btn" onClick={() => answerConfirmation('no')}>✕ No, cancel</button>
                </div>
              </div>
            )}

            {error && (
              <div className="error-banner" role="alert">
                <strong>Microphone / speech issue:</strong> {error}
                <button className="link-btn" onClick={() => setError(null)}>Dismiss</button>
              </div>
            )}

            <div className="panels">
              <div className="panel">
                <h2>You said</h2>
                {interim && <p className="interim">“{interim}” <em>(hearing…)</em></p>}
                {transcripts.length === 0 && !interim && <p className="empty">Nothing heard yet. Tap Start Listening and speak.</p>}
                <ul className="transcript-list">
                  {transcripts.slice(-5).map((t) => (
                    <li key={t.id}>“{t.text}” <time>{new Date(t.at).toLocaleTimeString()}</time></li>
                  ))}
                </ul>
              </div>
              <div className="panel">
                <h2>Ali answered</h2>
                <ul className="message-list">
                  {messages.slice(-6).map((m) => (
                    <li key={m.id} className={`msg-${m.kind}`}>{m.text}</li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Agent A (23 Nov 2026) — the raw Wake-word detector panel
                is gone from the main user view: no scores, no D2
                windows, no "Constraints not applied", no detector
                event list. The detectorEvents / wakeRuntime data still
                flows to AdminPanel + SettingsPanel diagnostics (see
                the AdminPanel mount below), where the diagnostics
                agent consolidates it. Normal users see one concise
                status pill instead. */}
            <div className="detector-status">
              {engine.listeningActive ? (
                <StatusPill tone="success">Listening</StatusPill>
              ) : micMuted || wakeRuntime.audioContextState === 'suspended' ? (
                <StatusPill tone="warning" onClick={() => void startListening('tap')}>Paused — tap to enable</StatusPill>
              ) : (
                <StatusPill tone="idle">Ready</StatusPill>
              )}
              <span className="detector-status-label">Say “{adminSettings.wakePhrase}” or tap the microphone.</span>
            </div>
          </section>

          {activeCategory === 'home' && (
            <DashboardHome
              wakePhrase={adminSettings.wakePhrase}
              stateLabel={STATE_LABEL[convState]}
              listeningActive={engine.listeningActive}
              onSelect={selectCategory}
              isAdmin={canAccessAdmin(user)}
              onOpenAdmin={() => { setSettingsOpen(false); setView('admin'); }}
              visiblePages={visiblePages}
            />
          )}
          {activeCategory !== 'home' && (
            <div className="dash-nav">
              <button type="button" className="btn" onClick={() => selectCategory('home')}>← Dashboard</button>
              <strong>{activeCategory === 'all' ? 'All sections' : activeCategory === 'community' ? 'Community' : activeCategory === 'navigation' ? 'Navigation' : categoryById(activeCategory)?.label ?? 'Sections'}</strong>
              {activeCategory !== 'all' && (
                <button type="button" className="btn" onClick={() => selectCategory('all')}>View all</button>
              )}
              <button type="button" className="btn" onClick={() => selectCategory('community')}>Community</button>
              <button type="button" className="btn" onClick={() => selectCategory('navigation')}>Navigation</button>
            </div>
          )}

          {/* MASTER FINAL (Stream 7) — account + daily-assistant sections
              (Streams 1–6). Voice works without signing in; signing in
              saves shortcuts, briefing, bills and routines to the
              account and lets the assistant address the owner by name. */}
          <section className="assistant-sections" aria-label="Account and daily assistant">
            <ScrollReveal className="dash-section-reveal" style={sectionStyle('account')}>
            <div className="dash-section">
              <h2 className="dash-section-title">Account &amp; Daily</h2>
              <p className="dash-section-sub">Your account, briefing, prices, calls and bills.</p>
            <BrandHeader />
            {user && (
              <div className="panel">
                <h2>Your account</h2>
                <p>Signed in as <strong>{user.email}</strong>{user.name ? ` (${user.name})` : ''} · {roleLabel(user)}</p>
                <div className="admin-actions">
                  <button className="btn" onClick={handleLogout}>Sign out</button>
                </div>
              </div>
            )}
            {/* §AI Stream 2 — profile (country + mobile) + live prices
                board. Both need a signed-in user; the board reads the
                location from the profile server-side. */}
            {user ? <ProfileSection user={user} onProfileChange={handleAuthSuccess} /> : null}
            {/* Stage C2 (§5) — public profile search: its own view,
                not bolted onto the dashboard home. */}
            {user ? <PublicProfileSearch /> : null}
            {/* Stage C3 (§2) — notifications: inbox, prayer alarms,
                server reminders. The watcher fires due reminders in-app
                while open (mirrors the briefing once-a-minute check). */}
            {user ? <NotificationCenter /> : null}
            {/* FINAL RELEASE (28 Nov 2026 — Worker 5): user-facing
                moderation appeals — the entry point for appealing a
                remove/restrict decision on the user's own post, with
                appeal status + history. Rendered with the inbox so a
                moderation notification and its appeal sit together. */}
            {user ? <ModerationAppealsSection /> : null}
            {user ? <PrayerNotificationsSection /> : null}
            {user ? <RemindersSection /> : null}
            {user ? (
              <WebReminderWatcher
                onDue={(reminder) => {
                  const text = `Reminder: ${reminder.title}${reminder.body ? ` — ${reminder.body}` : ''}`;
                  setMessages((m) => [...m, { id: uid(), kind: 'parsed', at: Date.now(), text }]);
                  speak(text);
                }}
              />
            ) : null}
            <StopButton onStop={handleStopButton} disabled={convState === 'wake-standby' || convState === 'returning-to-standby'} />
            <BriefingSection csrfToken={getUserCsrfToken() ?? undefined} authIdentity={user?.email ?? null} />
            {user ? <PricesBoard /> : null}
            {/* §AI Stream 2 — dedicated crypto panel (top 100, search).
                PKR shown only for Pakistan users, like the board. */}
            {user ? <CryptoPricesPanel showPkr={user.locationCountry === 'PK'} /> : null}
            {briefingNotice && <p className="hint-text" role="status">{briefingNotice}</p>}
            <CallingSection csrfToken={getUserCsrfToken() ?? undefined} onHandoff={(url) => { openHandoffUrl(url); }} />
            <ShortcutsSection csrfToken={getUserCsrfToken() ?? undefined} onShortcutsChange={setShortcuts} />
            {/* §AM Stream S4 — your preferences (name, home city, greeting). Local only. */}
            <PersonalPreferencesSection />
            <TranslatorPanel userEmail={user?.email ?? chatUserEmail} />
            <BillsSection userEmail={user?.email ?? chatUserEmail} />
            </div>
            </ScrollReveal>
            <ScrollReveal className="dash-section-reveal" style={sectionStyle('life')}>
            <div className="dash-section">
              <h2 className="dash-section-title">Life &amp; Family</h2>
              <p className="dash-section-sub">Birthdays, health, money, learning and everyday life.</p>
            {/* [138-feature round] S4 client sections (in backlog order)
                + S3 voice panel. All share the signed-in user email and
                the user CSRF token, like BillsSection above. */}
            <BirthdaysSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <ExpensesSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} locationCountry={user?.locationCountry ?? null} />
            <BudgetSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} locationCountry={user?.locationCountry ?? null} />
            <MedicineSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <ElderlyHealthSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <RecipeSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <NewsSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} locationCountry={user?.locationCountry ?? null} />
            <CryptoSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <SportsSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <EncyclopediaSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <LearningSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <BusinessSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <FinanceSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} locationCountry={user?.locationCountry ?? null} />
            <CommsSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <AutomationSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <TravelSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} onOpenNavigation={() => selectCategory('navigation')} />
            <Phase21FeaturesSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <ResearchSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <DataExportSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <KidsModeSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <ReelCounterSection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <BatterySection userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            </div>
            </ScrollReveal>
            <ScrollReveal className="dash-section-reveal" style={sectionStyle('apps')}>
            <div className="dash-section">
              <h2 className="dash-section-title">Apps &amp; Travel</h2>
              <p className="dash-section-sub">Store, books, games, messages, weather and trips.</p>
            {/* [Big round, 18 Nov 2026] Store, Books, Games, Messages,
                My Agents, Weather, Flight + Train trackers. */}
            <StorePanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} locationCountry={user?.locationCountry ?? null} />
            <BooksPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <GamesPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <MessagesPanel userEmail={user?.email ?? chatUserEmail} />
            {/* [WhatsApp message reading, 19 Nov 2026] Digest/lookup of
                WhatsApp notifications the APK synced with permission
                (backlog §AC-D). Web cannot read WhatsApp; without synced
                data the panel says so honestly — never invents a message. */}
            <WhatsAppMessagesStatus csrfToken={getUserCsrfToken() ?? undefined} />
            <MyAgentsPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <WeatherPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <FlightTrackerPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <TrainTrackerPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            </div>
            </ScrollReveal>
            <ScrollReveal className="dash-section-reveal" style={sectionStyle('social')}>
            <div className="dash-section">
              <h2 className="dash-section-title">Social &amp; Content</h2>
              <p className="dash-section-sub">Social posts, WhatsApp, dialer and daily content.</p>
            {/* [Big round §P, 18 Nov 2026] Social automation, Humanize
                (memory + greetings), Language learning. */}
            <SocialPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            {/* [WhatsApp posts, 19 Nov 2026] WhatsApp group/channel post
                preparation + one-tap posting (migration v24; backlog §T2).
                Prepare-only, semi-auto, zero ban risk — no official API
                exists to post into WhatsApp groups/channels, and no
                unofficial tool is used. The client posts by their own tap. */}
            <WhatsAppPostsPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            {/* [WhatsApp 1:1, 19 Nov 2026] Semi-auto 1:1 WhatsApp handoffs
                (migration v25; backlog §W). Agent WhatsApp chat / dialer
                khol deta hai, message ya call user khud karta hai —
                agent kabhi nahi bhejta. Default 10/day per kind. */}
            <WhatsApp1to1Panel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            {/* [Scroll + reel counter, 19 Nov 2026] Voice scroll of the foreground app's feed + approximate reel count (backlog §Y). Android APK only; consent-gated; counts are local only and labelled approximate. */}
            <ScrollPanel />
            {/* [Default dialer, 19 Nov 2026] JSS as the default Phone
                app — pickup + call control + dial pad + call log +
                contacts (backlog §AA). Android APK only; the panel
                says so honestly on the web build. */}
            <DialerPanel />
            {/* [Daily Post Assistant, 19 Nov 2026] "Aaj kya post karoon?"
                (backlog §U). Real Tavily research + verified images +
                caption + hashtags + ChatGPT image prompt. Nothing is
                invented; the client copies the caption or saves a
                WhatsApp post. */}
            <DailyPostAssistantPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            {/* [YouTube search, 19 Nov 2026] Official YouTube Data API v3
                search.list (backlog §AC-A). Client's own API key (BYOC);
                100 searches/day per project; never downloads a video. */}
            <YouTubeSearchPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <HumanizePanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <LanguagePanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            </div>
            </ScrollReveal>
            {/* [MASTER UPGRADE, 26 Nov 2026] Community destination:
                chronological feed of permitted public posts + saved
                posts. Reached from the Community nav item (header +
                dash-nav). Not a registry category — see the import
                note; visibility uses extraSectionStyle. The wrapper
                carries no section-reveal class name: that class is
                pinned to exactly 7 occurrences in App.tsx
                (tests/phase9-animations.test.tsx, W3) for the seven
                registry sections. The ScrollReveal wrapper still
                animates the block. */}
            <ScrollReveal style={extraSectionStyle('community')}>
            <div className="dash-section">
              <h2 className="dash-section-title">Community</h2>
              <p className="dash-section-sub">Posts from JSS clients, newest first — share, save and discuss.</p>
            <CommunityFeed
              baseUrl={getApiBaseUrl()}
              csrfToken={getUserCsrfToken() ?? undefined}
            />
            <SavedPostsView
              baseUrl={getApiBaseUrl()}
              csrfToken={getUserCsrfToken() ?? undefined}
            />
            </div>
            </ScrollReveal>
            {/* [MASTER UPGRADE, 26 Nov 2026] Navigation destination:
                Hey Ali live GPS navigation (Navigation worker's panel,
                mounted by contract only). Reached from the Navigation
                nav item. Same no-class note as the Community block. */}
            <ScrollReveal style={extraSectionStyle('navigation')}>
            <div className="dash-section">
              <h2 className="dash-section-title">Navigation</h2>
              <p className="dash-section-sub">Live GPS navigation with Hey Ali — route, speed and arrival time.</p>
            <NavigationPanel />
            </div>
            </ScrollReveal>
            <ScrollReveal className="dash-section-reveal" style={sectionStyle('voice')}>
            <div className="dash-section">
              <h2 className="dash-section-title">Voice &amp; Wake</h2>
              <p className="dash-section-sub">Voice controls, wake-word options and new features.</p>
            <S3VoicePanel baseUrl={getApiBaseUrl()} />
            {/* [§AH Stream 5] Uploaded features — the live registry
                list for this user (Admin Panel uploads, live at once).
                Renders nothing when no uploaded feature is live. */}
            <UploadedFeaturesSection refreshKey={registryRefreshKey} />
            </div>
            </ScrollReveal>
            <ScrollReveal className="dash-section-reveal" style={sectionStyle('tools')}>
            <div className="dash-section">
              <h2 className="dash-section-title">Tools</h2>
              <p className="dash-section-sub">Time, fitness, calculators, converters, files and more.</p>
            {/* [§AG 100 tools, 20 Nov 2026] Tools area (#1–100):
                S2 time/travel, S3 fitness/calculators/converters,
                S4 QR/mobile/smart/device, S5 image-file/network,
                S6 daily life. S6 #93 Expense Tracker + #98 Birthday
                Reminder are already mounted above — filtered out here
                so they are not rendered twice. */}
            <TimeToolsPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <TravelToolsPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <FitnessToolsPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <CalculatorToolsPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} locationCountry={user?.locationCountry ?? null} />
            <ConverterToolsPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <QrToolsPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <MobileDailyPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <SmartToolsPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            <DeviceToolsPanel userEmail={user?.email ?? chatUserEmail} csrfToken={getUserCsrfToken() ?? undefined} />
            {TOOLS_S5_ALL_PANELS.map((p) => (
              <Fragment key={p.key}>{p.render({ userEmail: user?.email ?? chatUserEmail, csrfToken: getUserCsrfToken() ?? undefined })}</Fragment>
            ))}
            {S6_TOOL_PANELS.filter((p) => p.id !== 93 && p.id !== 98).map((p) => {
              // S6 panels take no props; the union type
              // (ComponentType<Record<string, never>> | ComponentType<never>)
              // is not usable as JSX directly, so narrow it here.
              // P6 gaps (c): the Income Tracker (#94) is the one S6
              // panel that shows money, so it alone gets the user's
              // country (spread: no excess-prop error on the others).
              // P1 fix: it also gets the signed-in account email, so
              // its entries are scoped to that account — never the
              // admin-assigned chat email, never a shared device key.
              const Panel = p.Component as ComponentType<{}>;
              const extraProps = p.id === 94 ? { locationCountry: user?.locationCountry ?? null, userEmail: user?.email ?? null } : {};
              return <Panel key={p.id} {...extraProps} />;
            })}
            </div>
            </ScrollReveal>
            <ScrollReveal className="dash-section-reveal" style={sectionStyle('settings')}>
            <div className="dash-section">
              <h2 className="dash-section-title">Routines &amp; App</h2>
              <p className="dash-section-sub">Routines, emergency, wake options, theme and updates.</p>
            <RoutinesSection userEmail={user?.email ?? chatUserEmail} />
            <EmergencySection userEmail={user?.email ?? chatUserEmail} native={isNative()} />
            <HealthTipsToggle />
            <OffscreenWakeOptIn />
            <LockScreenWakeSection />
            <ThemePicker adminDefaultTheme={adminDefaultTheme(adminSettings)} />
            <ApkDownloadSection />
            </div>
            </ScrollReveal>
          </section>

          {settingsOpen && (
            <SettingsPanel
              settings={settings}
              onChange={setSettings}
              onClose={() => { setSettingsOpen(false); setSettingsFocusSection(null); }}
              focusSection={settingsFocusSection}
              availableVoices={voices}
              micPermission={micPermission}
              sttSupported={stt.isSupported}
              activeWakePhrase={adminSettings.wakePhrase}
              isAdmin={canAccessAdmin(user)}
              onOpenAdmin={() => { setSettingsOpen(false); setView('admin'); }}
              onReplaySetup={replaySetup}
              clientWake={clientWake}
              wakeRuntime={wakeRuntime}
              detectorEvents={detectorEvents}
              micLive={micLive}
              micMuted={micMuted}
              providerId={adminSettings.providerId}
              liveApplied={
                (() => {
                  const detector = getWakeDetector(adminSettings.providerId);
                  return typeof detector.getAppliedConfig === 'function' ? detector.getAppliedConfig() : null;
                })()
              }
              handsFreeOn={adminSettings.wakeWordEnabled}
              analyser={analyser}
              liveSources={liveSources}
              adminRecommended={adminSettings.recommended}
              adminEnforced={adminSettings.enforced}
              stages={stages}
              onExportDiagnostics={exportDiagnostics}
              conversationTurns={conversationTurns}
              conversationPersisted={conversationPersisted}
              onConversationPersistChange={onConversationPersistChange}
              onClearConversation={handleClearConversation}
              aiProvider={adminSettings.aiProvider}
              bargeInState={bargeInState}
              ttsStatus={ttsStatus}
              lastBargeInEchoSuspect={lastBargeInEchoSuspect}
              chatUserEmail={chatUserEmail}
            />
          )}

          {/* Phase 9 — Animations: the view panels crossfade/slide
              briefly when the view changes (keyed wrapper). */}
          <div key={view} className="view-transition">
          {view === 'admin' && (
            <AdminGate isAdmin={canAccessAdmin(user)}>
              <AdminPanel
              admin={adminSettings}
              onChange={setAdminSettings}
              role={role}
              onRoleChange={changeRole}
              onClose={() => setView('assistant')}
              engine={engine}
              settings={settings}
              onSettingsChange={(next) => setSettings((prev) => ({ ...prev, ...next }))}
              availableVoices={voices}
              micMuted={micMuted}
              onMuteNow={() => void muteMicNow()}
              onUnmute={unmuteMic}
              clientWake={clientWake}
              appliedConfig={
                (() => {
                  const detector = getWakeDetector(adminSettings.providerId);
                  return typeof detector.getAppliedConfig === 'function' ? detector.getAppliedConfig() : null;
                })()
              }
              detectorEvents={detectorEvents}
              audioContextState={wakeRuntime.audioContextState ?? null}
              runningPhrase={wakeRuntime.phrase}
              adapterModelLoaded={
                adminSettings.providerId === 'heed' ? heedDetector.isModelLoaded
                  : adminSettings.providerId === 'openwakeword' ? owwDetector.isModelLoaded : false
              }
              adapterLoadedFile={
                adminSettings.providerId === 'heed' ? heedDetector.loadedModelFile
                  : adminSettings.providerId === 'openwakeword' ? owwDetector.loadedModelFile : null
              }
              onApplyAdminToDetector={applyAdminToDetector}
              chatUserEmail={chatUserEmail}
              onChatUserEmailChange={changeChatUserEmail}
              isAdminSession={canAccessAdmin(user)}
              wakeRuntime={wakeRuntime}
              stages={stages}
              onExportDiagnostics={exportDiagnostics}
              />
            </AdminGate>
          )}

          {view === 'privacy' && (
            <PrivacyPanel
              assistantState={state}
              micLive={micLive}
              micPermission={micPermission}
              sttSupported={stt.isSupported}
              historyCount={transcripts.length + messages.length}
              reminderCount={reminderCount}
              voiceSampleCount={countLocalVoiceSamples()}
              errorLogCount={listErrorLog().length}
              onStopListening={() => void muteMicNow()}
              wakeWordListening={engine.listeningActive}
              onClearHistory={clearHistory}
              onDeleteLocalData={deleteLocalData}
              onClose={() => setView('assistant')}
            />
          )}

          {view === 'help' && (
            <HelpPanel
              wakePhrase={adminSettings.wakePhrase}
              onClose={() => setView('assistant')}
              onOpenSettings={() => { setView('assistant'); setSettingsFocusSection(null); setSettingsOpen(true); }}
              onOpenChat={() => { setView('assistant'); setSettingsFocusSection(AI_CHAT_SETTINGS_SECTION); setSettingsOpen(true); }}
              onOpenPrivacy={() => setView('privacy')}
              onSelectCategory={(id) => { setView('assistant'); selectCategory(id); }}
            />
          )}
          </div>
          </>
          )}
        </main>

        <footer className="footer">
          <span>Language: {LANGUAGE_LABELS[settings.language]}</span>
          <span>Voice response: {settings.voiceResponseEnabled ? 'On' : 'Off'}</span>
          <span>Speed: {settings.speechRate.toFixed(2)}×</span>
          <span>Volume: {Math.round(settings.volume * 100)}%</span>
          <span>State: {CONVERSATION_STATE_LABELS[convState]}</span>
          <span>Voice-first assistant · Answers from its own knowledge first</span>
          <span>Powered by 494 Companies Limited</span>
        </footer>
          </>
        )}
      </div>
    </ErrorBoundary>
  );
}

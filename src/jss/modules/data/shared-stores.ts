// @ts-nocheck
/**
 * Shared data stores — CANONICAL REGISTRY (Phase 6 Shared Consistency,
 * 22 Nov 2026).
 *
 * ONE source of truth for WHERE each piece of JSS data lives, shared by
 * the website (main project), the Android app (same Vite bundle) and the
 * Lovable package (byte-identical copy via `scripts/sync-shared.mjs`).
 * This file does NOT move data — it records the home of every store so
 * a new setting can never silently fork into two independent copies.
 * Full audit: `docs/SHARED-DATA-STORES-2026-11-22.md`.
 *
 * The four homes:
 *   - Node SQLite `server/data/chat.db` — 121 tables, KB 909 facts,
 *     features 313 rows. The live server of record while self-hosted.
 *   - Supabase Postgres — 24 tables (migrations 0001–0008), KB 12
 *     starter facts. The hosted path; NOTHING proven live (no project
 *     exists yet — Ali's 5 setup steps).
 *   - Browser localStorage — the keys registered below. Same
 *     `ali-ai-voice-agent.*.v1` namespace in BOTH trees (verified by
 *     grep 22 Nov 2026) — a user keeps their settings moving between
 *     the website and the Lovable preview.
 *   - Android native SharedPreferences (Java) — on-device wake /
 *     off-screen / dialer state. Must stay local: it is the device's
 *     own listening service state, not user data.
 *
 * Local-key homes:
 *   - 'server-mirrored' — the client writes local FIRST and best-effort
 *     PUTs the same value to the server (the ONLY keys with a live
 *     client→server write today: theme + font-size, themes.ts).
 *   - 'server-mirror-unsynced' — the SAME logical data exists in
 *     SQLite and (where ported) Supabase, but the client keeps its own
 *     local copy and does NOT sync it. Unifying these needs the live
 *     Supabase project + the sign-in UI workstream (Supabase Auth JWT
 *     is wired for chat only, Phase 5/6) — documented divergence,
 *     not a silent fork. See the audit doc for the per-key route.
 *   - 'local-only' — device-specific by design (wake/mic/permissions/
 *     caches/device identity). Must NEVER be synced: syncing the
 *     backend URL, the device fingerprint, or the TXS access token
 *     would leak one device's identity into another's.
 *
 * No secrets here — key NAMES only, never values. No network, no I/O.
 */

export const SHARED_STORES_VERSION = 'phase6-shared-1';

export type LocalKeyHome = 'server-mirrored' | 'server-mirror-unsynced' | 'local-only';

export interface LocalKeyEntry {
  key: string;
  home: LocalKeyHome;
  /** What the value is, in one line. */
  purpose: string;
  /** Server table holding the same logical data, if one exists. */
  serverTable?: string;
}

/**
 * Every literal localStorage key used in `src/` (grep 22 Nov 2026).
 * A new key MUST be added here when it is introduced — the Phase 6
 * test fails if a literal key in `src/` is missing from this table.
 * Dynamic/prefixed keys are listed in DYNAMIC_KEY_PREFIXES below.
 */
export const LOCAL_STORAGE_KEYS: readonly LocalKeyEntry[] = [
  // -- server-mirrored (client writes local + best-effort server PUT) --
  { key: 'ali-ai-voice-agent.theme.v1', home: 'server-mirrored', purpose: 'Chosen theme (7 themes, default Light).', serverTable: 'user_settings' },
  { key: 'ali-ai-voice-agent.font-size.v1', home: 'server-mirrored', purpose: 'Chosen text size (small/medium/large).', serverTable: 'user_settings' },

  // -- server-mirror-unsynced (same data exists server-side, not synced) --
  { key: 'ali-ai-voice-agent.settings.v1', home: 'server-mirror-unsynced', purpose: 'Client settings bundle (v1).', serverTable: 'user_settings' },
  { key: 'ali-ai-voice-agent.settings.v2', home: 'server-mirror-unsynced', purpose: 'Client settings bundle (v2).', serverTable: 'user_settings' },
  { key: 'ali-ai-voice-agent.admin-settings.v1', home: 'server-mirror-unsynced', purpose: 'Admin settings bundle (v1).', serverTable: 'app_settings' },
  { key: 'ali-ai-voice-agent.admin-settings.v2', home: 'server-mirror-unsynced', purpose: 'Admin settings bundle (v2).', serverTable: 'app_settings' },
  { key: 'ali-ai-voice-agent.profiles.v1', home: 'server-mirror-unsynced', purpose: 'Named profiles (multi-profile switching).', serverTable: 'client_profiles' },
  { key: 'ali-ai-voice-agent.contacts.v1', home: 'server-mirror-unsynced', purpose: 'User contacts (dial / WhatsApp).', serverTable: 'mobile_contacts' },
  { key: 'ali-ai-voice-agent.contact-notes.v1', home: 'server-mirror-unsynced', purpose: 'Notes attached to contacts.', serverTable: 'mobile_contacts' },
  { key: 'ali-ai-voice-agent.reminders.v1', home: 'server-mirror-unsynced', purpose: 'User reminders.', serverTable: 'routines' },
  { key: 'ali-ai-voice-agent.language.v1', home: 'server-mirror-unsynced', purpose: 'Chosen UI language (50 languages).', serverTable: 'profiles' },
  { key: 'ali-ai-voice-agent.chat-user-email.v1', home: 'server-mirror-unsynced', purpose: 'Chat identity (email, per-user limits).', serverTable: 'users' },
  { key: 'ali-ai-voice-agent.conversation.v1', home: 'server-mirror-unsynced', purpose: 'Conversation history (opt-in persisted).', serverTable: 'logical_requests' },
  { key: 'ali-ai-voice-agent.conversation.v1.opt-in', home: 'server-mirror-unsynced', purpose: 'Whether conversation persistence is opted in.', serverTable: 'logical_requests' },
  { key: 'ali-ai-voice-agent.license.v1', home: 'server-mirror-unsynced', purpose: 'Client licence state (v2 model, 72h grace).', serverTable: 'user_subscriptions' },
  { key: 'ali-ai-voice-agent.role.v1', home: 'server-mirror-unsynced', purpose: 'Client role (admin/user) as last seen.', serverTable: 'admin_users' },
  { key: 'ali-ai-voice-agent.setup.v1', home: 'server-mirror-unsynced', purpose: 'First-run setup completion state.', serverTable: 'app_settings' },
  { key: 'ali-ai-voice-agent.personal-preferences.v1', home: 'server-mirror-unsynced', purpose: 'Personal preferences (humanize).', serverTable: 'user_memory' },
  { key: 'ali-ai-voice-agent.twin-profile.v1', home: 'server-mirror-unsynced', purpose: 'Personal AI twin profile.', serverTable: 'user_memory' },
  { key: 'ali-ai-voice-agent.briefing-news-topic.v1', home: 'server-mirror-unsynced', purpose: 'Daily-briefing news topic choice.', serverTable: 'briefing_settings' },
  { key: 'ali-ai-voice-agent.news-topics.v1', home: 'server-mirror-unsynced', purpose: 'Followed BBC news topics (§AM routine).', serverTable: 'briefing_settings' },
  { key: 'ali-ai-voice-agent.followed-topics.v1', home: 'server-mirror-unsynced', purpose: 'Followed topics (news feed).', serverTable: 'briefing_settings' },
  { key: 'ali-ai-voice-agent.voice-notes.v1', home: 'server-mirror-unsynced', purpose: 'Voice-to-text notes.', serverTable: 'user_memory' },
  { key: 'ali-ai-voice-agent.habit-plans.v1', home: 'server-mirror-unsynced', purpose: 'Habit plans + progress.', serverTable: 'language_plans' },
  { key: 'ali-ai-voice-agent.doctor-visits.v1', home: 'server-mirror-unsynced', purpose: 'Doctor-visit reminders (elderly health).', serverTable: 'buzurg_reminders' },
  { key: 'ali-ai-voice-agent.battery-reminders.v1', home: 'server-mirror-unsynced', purpose: 'Battery reminder state.', serverTable: 'routines' },

  // -- local-only (device-specific by design; never sync) --
  { key: 'ali-ai-voice-agent.backend-url.v1', home: 'local-only', purpose: 'Per-device backend URL override (Settings → Backend URL).' },
  { key: 'ali-ai-voice-agent.device-fingerprint.v1', home: 'local-only', purpose: 'Licence device fingerprint (1 licence = 1 device).' },
  { key: 'jss-device-id', home: 'local-only', purpose: 'Stable per-device id (licence + referral device binding).' },
  { key: 'jss-supabase-auth', home: 'local-only', purpose: 'Supabase client session persistence (managed by supabase-js).' },
  { key: 'ali-ai-voice-agent.txs-access-token', home: 'local-only', purpose: 'TXS access token — a credential-adjacent token; never synced, never logged.' },
  { key: 'ali-ai-voice-agent.client-wake-settings.v1', home: 'local-only', purpose: 'On-device wake-word settings (v1).' },
  { key: 'ali-ai-voice-agent.client-wake-settings.v2', home: 'local-only', purpose: 'On-device wake-word settings (v2).' },
  { key: 'ali-ai-voice-agent.lock-screen-wake.v1', home: 'local-only', purpose: 'Lock-screen / off-screen wake opt-in + allowlist state.' },
  { key: 'ali-ai-voice-agent.hard-mute.v1', home: 'local-only', purpose: 'Hard-mute mic state (tap to re-enable).' },
  { key: 'ali-ai-voice-agent.speaker-template.v1', home: 'local-only', purpose: 'On-device speaker-recognition template.' },
  { key: 'ali-ai-voice-agent.startup-permissions.v1', home: 'local-only', purpose: 'Startup permission-flow answers (Allow/Deny/once).' },
  { key: 'ali-ai-voice-agent.startup-permissions.session.v1', home: 'local-only', purpose: 'This-session startup permission answers.' },
  { key: 'ali-ai-voice-agent.scroll-consent.v1', home: 'local-only', purpose: 'Scroll/reel-counter Accessibility consent.' },
  { key: 'ali-ai-voice-agent.scroll-reel-counter.v1', home: 'local-only', purpose: 'Scroll/reel-counter on-device state.' },
  { key: 'ali-ai-voice-agent.reel-sessions.v1', home: 'local-only', purpose: 'Reel-counting sessions (on-device).' },
  { key: 'ali-ai-voice-agent.offline-queue.v1', home: 'local-only', purpose: 'Offline action queue (syncs out, never in).' },
  { key: 'ali-ai-voice-agent.ondevice-dollar.v1', home: 'local-only', purpose: 'On-device dollar-rate cache (no-backend fallback).' },
  { key: 'ali-ai-voice-agent.ondevice-weather.v1', home: 'local-only', purpose: 'On-device weather cache (Open-Meteo, no-backend fallback).' },
  { key: 'ali-ai-voice-agent.phrase-registry.v1', home: 'local-only', purpose: 'Custom wake-phrase registry (per device).' },
  { key: 'ali-ai-voice-agent.previous-settings.v1', home: 'local-only', purpose: 'Previous settings snapshot (migration rollback).' },
  { key: 'ali-ai-voice-agent.theme.al-migration.v1', home: 'local-only', purpose: 'One-time §AL dark→Light migration marker.' },
  { key: 'ali-ai-voice-agent.daily-greeting.v1', home: 'local-only', purpose: 'Daily greeting shown state.' },
  { key: 'ali-ai-voice-agent.ai-status.v1', home: 'local-only', purpose: 'On-device AI-provider status cache.' },
  { key: 'ali-ai-voice-agent.activity-log.v1', home: 'local-only', purpose: 'On-device activity log.' },
  { key: 'ali-ai-voice-agent.error-log.v1', home: 'local-only', purpose: 'On-device error log.' },
  { key: 'ali-ai-voice-agent.config-change-history.v1', home: 'local-only', purpose: 'On-device config-change history.' },
  { key: 'ali-ai-voice-agent.accessibility-modes.v1', home: 'local-only', purpose: 'Accessibility modes (eye-free / one-hand / etc.).' },
  { key: 'ali-ai-voice-agent.whatsapp-last-sync.v1', home: 'local-only', purpose: 'Last WhatsApp message-sync timestamp.' },
  { key: 'ali-ai-voice-agent.whatsapp-message-consent.v1', home: 'local-only', purpose: 'WhatsApp message-reading consent.' },
  { key: 'jss-last-apk-sha256', home: 'local-only', purpose: 'Last seen APK SHA (update check).' },
  { key: 'jss-last-registry-version', home: 'local-only', purpose: 'Last seen action-registry version (update check).' },
];

/** Dynamic / prefixed keys (built at runtime, not literals). */
export const DYNAMIC_KEY_PREFIXES: readonly { prefix: string; home: LocalKeyHome; purpose: string }[] = [
  { prefix: 'ali-ai-voice-agent.voice-sample.', home: 'local-only', purpose: 'Per-voice recorded samples (device microphones).' },
];

/** Supabase Postgres tables (migrations 0001–0008, identical in both trees). */
export const SUPABASE_TABLES: readonly string[] = [
  'profiles', 'app_admins', 'plans', 'user_subscriptions', 'client_profiles',
  'daily_values', 'price_history', 'cmc_daily_slots', 'cmc_keepalive', 'cmc_slot_usage',
  'logical_requests', 'knowledge_facts', 'knowledge_audit',
  'referral_settings', 'referrals', 'referral_credits', 'referral_devices',
  'api_call_global_limit', 'user_api_call_limits', 'api_call_usage',
  'free_plan_feature_limits', 'user_free_plan_feature_limits', 'free_plan_feature_usage',
  'app_settings',
];

/** Node SQLite tables: 121 in `server/data/chat.db` (verified 22 Nov 2026). */
export const NODE_SQLITE_TABLE_COUNT = 121;
/** Seeded KB facts in Node SQLite (live DB read 22 Nov 2026). */
export const NODE_KB_FACT_COUNT = 909;
/** Feature-manager rows in Node SQLite (live DB read 22 Nov 2026). */
export const NODE_FEATURE_COUNT = 313;
/** Starter KB facts on the Supabase path (12, not 909 — migration 0003 seed). */
export const SUPABASE_KB_FACT_COUNT = 12;

/** Home of a literal localStorage key, or null when unregistered. */
export function localKeyHome(key: string): LocalKeyHome | null {
  return LOCAL_STORAGE_KEYS.find((e) => e.key === key)?.home ?? null;
}

/** True when the key is registered in this table (literal or dynamic prefix). */
export function isRegisteredLocalKey(key: string): boolean {
  if (LOCAL_STORAGE_KEYS.some((e) => e.key === key)) return true;
  return DYNAMIC_KEY_PREFIXES.some((p) => key.startsWith(p.prefix));
}

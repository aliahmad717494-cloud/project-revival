// @ts-nocheck
/**
 * Local-data deletion — what the Privacy screen actually deletes.
 *
 * Voice samples: the ONLY voice audio this app stores is the optional
 * first-run calibration recordings (up to 10, ~2–3 s each, base64 data
 * URLs) saved by the setup wizard under the shared prefix
 * `ali-ai-voice-agent.voice-sample.` — see the shared contract in
 * `modules/setup/calibration-samples.ts`. They are mic-calibration /
 * audio-quality samples for local evaluation only: NOT training data,
 * and they never leave the device. `countLocalVoiceSamples()` scans that
 * prefix and reports the real count (0 when setup never saved any); the
 * same delete function removes them.
 *
 * What the app DOES store locally, and what "Delete local data" removes:
 * - calibration voice samples (prefix above)
 * - local reminders (`ali-ai-voice-agent.reminders.v1`)
 * - the client error log (`ali-ai-voice-agent.error-log.v1`)
 * - conversation turns (`ali-ai-voice-agent.conversation.v1`, opt-in persisted only)
 * - contacts (`ali-ai-voice-agent.contacts.v1`)
 * - named profiles (`ali-ai-voice-agent.profiles.v1`)
 * - AI status cache (`ali-ai-voice-agent.ai-status.v1`, reserved key — see below)
 * - the v2 settings stores (`settings.v2`, `admin-settings.v2`,
 *   `client-wake-settings.v2`)
 * - the saved Backend URL override (§AK Stream 3,
 *   `ali-ai-voice-agent.backend-url.v1` — Settings → Backend URL)
 *
 * NOTE (ULTIMATE MASTER, Stream S9): the v2 settings stores ARE
 * configuration, and this function previously deliberately did NOT
 * delete settings so a data wipe would not silently reset the
 * assistant. The ULTIMATE MASTER task explicitly requires the v2
 * settings stores to be cleared here, so "Delete local data" now
 * resets configuration as well — the Privacy screen must say so
 * before the user confirms. The v1 settings keys are NOT deleted
 * here (they are superseded by v2; the v2 migration carries them
 * forward, and deleting only v2 leaves no live configuration behind).
 *
 * It deliberately does NOT delete the role: that is configuration,
 * not voice data. Conversation history shown on screen lives only in
 * memory in the app unless the user opted into persistence — clearing
 * the in-memory turns is done by the app state, not here; see
 * `clearConversationHistory` in App.tsx.
 */
import { clearAllReminders, listReminders } from '../reminders/reminders';
import { clearErrorLog, listErrorLog } from './error-log';
import { BACKEND_URL_STORAGE_KEY, deleteStoredBackendUrl } from '../config';

const VOICE_SAMPLE_KEY_PREFIX = 'ali-ai-voice-agent.voice-sample.';

/**
 * New-store keys (ULTIMATE MASTER design §4.2). One deletion line per
 * store in `deleteAllLocalAppData` below. Keys that do not exist yet —
 * the v2 stores and the conversation/contacts/profiles stores are
 * created by other Wave 2 streams, and the AI status cache key is
 * reserved (design §4.2 stores AI config inside Admin v2; no store
 * writes `ai-status.v1` yet, so the line is a no-op until one does) —
 * are still deleted here, so a store added later is covered by the
 * wipe instead of silently surviving it.
 */
const CONVERSATION_KEY = 'ali-ai-voice-agent.conversation.v1';
const CONTACTS_KEY = 'ali-ai-voice-agent.contacts.v1';
const PROFILES_KEY = 'ali-ai-voice-agent.profiles.v1';
const AI_STATUS_CACHE_KEY = 'ali-ai-voice-agent.ai-status.v1';
const SETTINGS_V2_KEY = 'ali-ai-voice-agent.settings.v2';
const ADMIN_SETTINGS_V2_KEY = 'ali-ai-voice-agent.admin-settings.v2';
const CLIENT_WAKE_SETTINGS_V2_KEY = 'ali-ai-voice-agent.client-wake-settings.v2';

export interface LocalDataDeletion {
  voiceSamplesDeleted: number;
  remindersDeleted: number;
  errorLogEntriesDeleted: number;
  conversationTurnsDeleted: number;
  contactsDeleted: number;
  profilesDeleted: number;
  aiStatusCacheDeleted: number;
  settingsV2Deleted: number;
  adminSettingsV2Deleted: number;
  clientWakeSettingsV2Deleted: number;
  /** §AK Stream 3: the saved Backend URL override (1 when one was saved). */
  backendUrlDeleted: number;
}

/** Read a stored JSON object, or null when the key is missing/corrupt. */
function readStoredObject(key: string): Record<string, unknown> | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Remove one key. Returns 1 when the key existed, 0 when it did not. */
function removeStoredKey(key: string): number {
  try {
    const existed = localStorage.getItem(key) !== null;
    localStorage.removeItem(key);
    return existed ? 1 : 0;
  } catch {
    return 0;
  }
}

/** Remove one key, counting the array entries under `field` first. */
function removeStoredKeyCounting(key: string, field: string): number {
  const stored = readStoredObject(key);
  const count = Array.isArray(stored?.[field]) ? (stored[field] as unknown[]).length : 0;
  removeStoredKey(key);
  return count;
}

function voiceSampleKeys(): string[] {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(VOICE_SAMPLE_KEY_PREFIX)) keys.push(key);
    }
    return keys;
  } catch {
    return [];
  }
}

/** How many voice audio samples are stored on this device by this app. */
export function countLocalVoiceSamples(): number {
  return voiceSampleKeys().length;
}

/** Delete every stored voice sample. Returns how many were deleted. */
export function deleteLocalVoiceSamples(): number {
  const keys = voiceSampleKeys();
  try {
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    /* storage blocked — nothing was stored there anyway */
  }
  return keys.length;
}

/**
 * Delete all locally stored voice data: voice samples, local reminders,
 * the client error log, and the new ULTIMATE MASTER stores (conversation,
 * contacts, profiles, AI status cache, settings v2, Admin settings v2,
 * client wake settings v2) — one line per store. Returns the real counts
 * deleted.
 */
export function deleteAllLocalAppData(): LocalDataDeletion {
  const voiceSamplesDeleted = deleteLocalVoiceSamples();
  const remindersDeleted = clearAllReminders();
  const errorLogEntriesDeleted = clearErrorLog();
  const conversationTurnsDeleted = removeStoredKeyCounting(CONVERSATION_KEY, 'turns');
  const contactsDeleted = removeStoredKeyCounting(CONTACTS_KEY, 'contacts');
  const profilesDeleted = removeStoredKeyCounting(PROFILES_KEY, 'profiles');
  const aiStatusCacheDeleted = removeStoredKey(AI_STATUS_CACHE_KEY);
  const settingsV2Deleted = removeStoredKey(SETTINGS_V2_KEY);
  const adminSettingsV2Deleted = removeStoredKey(ADMIN_SETTINGS_V2_KEY);
  const clientWakeSettingsV2Deleted = removeStoredKey(CLIENT_WAKE_SETTINGS_V2_KEY);
  // §AK Stream 3: "Delete local data" also clears the saved Backend URL
  // override (it is on-device configuration, like the v2 settings
  // stores) so a wipe returns the app to its own server.
  // deleteStoredBackendUrl clears the memory fallback too when storage
  // is blocked.
  const backendUrlDeleted = removeStoredKey(BACKEND_URL_STORAGE_KEY);
  deleteStoredBackendUrl();
  return {
    voiceSamplesDeleted,
    remindersDeleted,
    errorLogEntriesDeleted,
    conversationTurnsDeleted,
    contactsDeleted,
    profilesDeleted,
    aiStatusCacheDeleted,
    settingsV2Deleted,
    adminSettingsV2Deleted,
    clientWakeSettingsV2Deleted,
    backendUrlDeleted,
  };
}

/** Counts shown on the Privacy screen before anything is deleted. */
export function localDataCounts(): { voiceSamples: number; reminders: number; errorLogEntries: number } {
  return {
    voiceSamples: countLocalVoiceSamples(),
    reminders: listReminders().length,
    errorLogEntries: listErrorLog().length,
  };
}

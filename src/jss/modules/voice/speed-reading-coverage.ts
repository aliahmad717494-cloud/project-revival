// @ts-nocheck
/**
 * S3 — H3-90 Speed-reading coach + H3-51 Full voice control of the
 * phone (in-app coverage map).
 *
 * H3-90: trainer with built-in static local passages + WPM
 * measurement. Passages are static local text — no invented claims
 * about their source beyond that.
 * H3-51: every panel/action reachable by voice IN THE APP is mapped
 * here (panel -> voice phrase). OS-level control (other apps, system
 * settings) is APK-native and labelled as such — the web cannot
 * control the phone OS.
 */
export interface Passage {
  id: string;
  title: string;
  text: string;
}

/** Static local passages (written for this trainer, no source claims). */
export const SPEED_READING_PASSAGES: Passage[] = [
  {
    id: 'passage-1',
    title: 'The Morning Market',
    text: 'The morning market wakes before the city does. Vendors arrange fruit in neat rows, bread steams in baskets, and the first customers walk slowly between the stalls, choosing carefully. A good reader moves the same way through a page: steadily, without rushing, noticing what matters and letting the rest pass.',
  },
  {
    id: 'passage-2',
    title: 'The River Road',
    text: 'The river road follows the water for twenty kilometres, bending with every curve of the bank. Travellers who hurry miss the herons standing in the shallows and the old bridge that has carried carts for a hundred years. Reading quickly is useful, but reading well means knowing when to slow down and look.',
  },
];

/** Words per minute from word count + elapsed milliseconds. */
export function measureWpm(wordCount: number, elapsedMs: number): number {
  if (elapsedMs <= 0 || wordCount <= 0) return 0;
  return Math.round((wordCount / (elapsedMs / 60000)) * 10) / 10;
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/* ---------------- H3-51 voice-control coverage ---------------- */

export interface VoiceControlEntry {
  panel: string;
  voicePhrase: string;
  inApp: boolean;
  note: string;
}

/** In-app panels and the voice phrase that reaches each one. */
export const VOICE_CONTROL_COVERAGE: VoiceControlEntry[] = [
  { panel: 'Dashboard / home', voicePhrase: 'Hey Ali, go home', inApp: true, note: 'Opens the main panel.' },
  { panel: 'Reminders', voicePhrase: 'Hey Ali, remind me to …', inApp: true, note: 'Creates a local reminder.' },
  { panel: 'Tasks', voicePhrase: 'Hey Ali, create task …', inApp: true, note: 'Creates a task.' },
  { panel: 'Calendar', voicePhrase: 'Hey Ali, schedule a meeting …', inApp: true, note: 'Creates a calendar event.' },
  { panel: 'Calls / contacts', voicePhrase: 'Hey Ali, call …', inApp: true, note: 'Confirms, then hands off to the dialer.' },
  { panel: 'Translator', voicePhrase: 'Hey Ali, translate …', inApp: true, note: 'Opens the translator panel.' },
  { panel: 'Voice notes', voicePhrase: 'Hey Ali, take a note …', inApp: true, note: 'Saves a note on this device.' },
  { panel: 'Medicine', voicePhrase: 'Hey Ali, my medicine …', inApp: true, note: 'Opens the medicine manager (server store when present).' },
  { panel: 'Settings / themes', voicePhrase: 'Hey Ali, open settings', inApp: true, note: 'Opens settings.' },
  { panel: 'Phone OS / other apps', voicePhrase: 'Hey Ali, open …', inApp: false, note: 'APK-native only — the website cannot control the phone OS or other apps.' },
];

export const VOICE_CONTROL_NOTE =
  'Every panel inside this app is reachable by voice. Controlling the phone itself (system settings, other apps) needs the JSS phone app.';

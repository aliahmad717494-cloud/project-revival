// @ts-nocheck
/**
 * S3 — Accessibility modes (H3-52 eye-free, H3-53 hearing assistance,
 * H3-54 slow-speech for elderly, H3-55 simple mode for children,
 * H3-56 dyslexia-friendly reading, H3-57 one-hand / gesture-free,
 * H3-60 complete hands-free) + G28 kids-safe tie-in.
 *
 * Real client features: each mode is a persisted toggle in
 * src/modules/settings/ style storage (local, this device) with
 * concrete rendering/speech parameters. Honest scope notes travel
 * with each mode — e.g. eye-free mode is voice-first navigation of
 * THIS app, not a full OS screen reader; hearing assistance is live
 * captions for STT + TTS for all text inside the app.
 */
import { s3Load, s3Save } from '../voice/local-store';

export type AccessibilityModeId =
  | 'eyeFree'
  | 'hearingAssistance'
  | 'slowSpeech'
  | 'simpleMode'
  | 'dyslexiaFriendly'
  | 'oneHand'
  | 'handsFree';

export interface AccessibilityMode {
  id: AccessibilityModeId;
  label: string;
  description: string;
  scopeNote: string;
  /** TTS rate multiplier applied while the mode is on (1 = normal). */
  ttsRate: number;
  /** Base font size multiplier for app text while the mode is on. */
  fontScale: number;
  /** Word-by-word highlight while reading aloud. */
  wordHighlight: boolean;
  /** Simplified vocabulary + short sentences in replies. */
  simplifiedLanguage: boolean;
}

export const ACCESSIBILITY_MODES: AccessibilityMode[] = [
  {
    id: 'eyeFree', label: 'Eye-free mode (blind users)', ttsRate: 0.9, fontScale: 1,
    wordHighlight: false, simplifiedLanguage: false,
    description: 'Complete voice-first navigation of this app — every panel and action by voice, everything spoken aloud.',
    scopeNote: 'Covers this app only; it is not a full OS screen reader.',
  },
  {
    id: 'hearingAssistance', label: 'Hearing assistance', ttsRate: 1, fontScale: 1.15,
    wordHighlight: false, simplifiedLanguage: false,
    description: 'Live captions for everything heard (STT) and everything spoken (TTS) — all app text is also spoken aloud.',
    scopeNote: 'Captions cover speech inside this app, not sounds from other apps.',
  },
  {
    id: 'slowSpeech', label: 'Slow-speech mode (elderly)', ttsRate: 0.65, fontScale: 1.3,
    wordHighlight: false, simplifiedLanguage: true,
    description: 'Slow, clear speech and large text for elderly users.',
    scopeNote: 'Speech rate and text size change; reply content stays the same.',
  },
  {
    id: 'simpleMode', label: 'Simple mode (children)', ttsRate: 0.85, fontScale: 1.2,
    wordHighlight: false, simplifiedLanguage: true,
    description: 'Safe, simple interface with short, easy replies (ties to kids-safe mode G28).',
    scopeNote: 'Safe answers only inside this app; it does not filter the wider web.',
  },
  {
    id: 'dyslexiaFriendly', label: 'Dyslexia-friendly reading', ttsRate: 0.9, fontScale: 1.15,
    wordHighlight: true, simplifiedLanguage: false,
    description: 'Reads text aloud word by word, highlighting each word as it is spoken.',
    scopeNote: 'Highlighting applies to passages and replies shown in this app.',
  },
  {
    id: 'oneHand', label: 'One-hand / gesture-free operation', ttsRate: 1, fontScale: 1.1,
    wordHighlight: false, simplifiedLanguage: false,
    description: 'Voice-first navigation — no swipes or multi-finger gestures needed.',
    scopeNote: 'Covers navigation inside this app.',
  },
  {
    id: 'handsFree', label: 'Complete hands-free (paralyzed users)', ttsRate: 0.9, fontScale: 1.1,
    wordHighlight: false, simplifiedLanguage: false,
    description: 'Everything by voice: wake, navigate, act, confirm — no touch needed inside the app.',
    scopeNote: 'Inside this app; the phone’s lock screen and OS still need the JSS phone app.',
  },
];

export const ACCESSIBILITY_KEY = 'ali-ai-voice-agent.accessibility-modes.v1';

export function loadAccessibilityModes(): Record<AccessibilityModeId, boolean> {
  const stored = s3Load<Partial<Record<AccessibilityModeId, boolean>>>(ACCESSIBILITY_KEY, {});
  const out = {} as Record<AccessibilityModeId, boolean>;
  for (const m of ACCESSIBILITY_MODES) out[m.id] = stored[m.id] ?? false;
  return out;
}

export function setAccessibilityMode(id: AccessibilityModeId, on: boolean): Record<AccessibilityModeId, boolean> {
  const modes = loadAccessibilityModes();
  modes[id] = on;
  s3Save(ACCESSIBILITY_KEY, modes);
  return modes;
}

/** Effective TTS rate multiplier from all enabled modes (slowest wins). */
export function effectiveTtsRate(modes: Record<AccessibilityModeId, boolean>): number {
  let rate = 1;
  for (const m of ACCESSIBILITY_MODES) if (modes[m.id]) rate = Math.min(rate, m.ttsRate);
  return rate;
}

/** Effective font scale from all enabled modes (largest wins). */
export function effectiveFontScale(modes: Record<AccessibilityModeId, boolean>): number {
  let scale = 1;
  for (const m of ACCESSIBILITY_MODES) if (modes[m.id]) scale = Math.max(scale, m.fontScale);
  return scale;
}

// @ts-nocheck
/** Assistant state machine — the single source of truth for
 * Idle / Listening / Processing / Speaking transitions.
 *
 * ULTIMATE MASTER §5.5 (Stream S4): this file holds the 7-state
 * conversation machine (`ConversationState`, `transitionConversation`)
 * — the ENFORCED machine. App calls it (via `createConversationMachine`
 * in `modules/conversation/machine.ts`) instead of calling `setState`
 * directly; an event that is not valid from the current state is
 * rejected with a reason, never applied. States: Wake Standby,
 * Listening, Processing, Speaking, Interrupted, Continuous
 * Conversation, Returning to Standby.
 *
 * The LEGACY 4-state machine (`transition` / `canTransition` /
 * `VoiceEvent`, over `AssistantState`) was DELETED by the Wave 3
 * integration stream after App migrated to the 7-state machine.
 * Nothing in the app imports it any more.
 *
 * Rules carried over from today (do not regress — enforced here, not
 * just documented):
 * - `stopAll()` never stops the detector (`detector: 'keep-running'`
 *   on every STOP transition); `muteMicNow()` stops everything
 *   (`detector: 'stop'` on every MUTE transition).
 * - Tab-hidden stops the command session but not the detector
 *   (TAB_HIDDEN → Wake Standby, `detector: 'keep-running'`).
 * - The interrupting speech IS the next command: Interrupted leaves
 *   only via FINAL_RESULT → Processing (never discarded) or via an
 *   explicit stop/mute/error.
 * - A suspended AudioContext is reported honestly, never as
 *   "listening" — that is the adapter's job; this machine never
 *   claims a listening state it did not enter through a transition.
 */

/* ------------------------------------------------------------------ */
/* 7-state conversation machine (design §5.5) — the enforced machine.  */
/* ------------------------------------------------------------------ */

export type ConversationState =
  | 'wake-standby'
  | 'listening'
  | 'processing'
  | 'speaking'
  | 'interrupted'
  | 'continuous'
  | 'returning-to-standby';

export const CONVERSATION_STATES: readonly ConversationState[] = [
  'wake-standby',
  'listening',
  'processing',
  'speaking',
  'interrupted',
  'continuous',
  'returning-to-standby',
];

/** Human labels for the UI (integration stream renders these). */
export const CONVERSATION_STATE_LABELS: Record<ConversationState, string> = {
  'wake-standby': 'Wake Standby',
  listening: 'Listening',
  processing: 'Processing',
  speaking: 'Speaking',
  interrupted: 'Interrupted',
  continuous: 'Continuous Conversation',
  'returning-to-standby': 'Returning to Standby',
};

export type ConversationEvent =
  | 'wake-detected' // Heed/OWW detector fired while in Wake Standby
  | 'tap-mic' // user tapped the microphone
  | 'final-result' // STT produced a final transcript
  | 'interim-result' // STT interim result (restarts the silence timer; self-transition)
  | 'reply-ready' // processing produced a reply to speak
  | 'reply-end' // TTS finished the reply (continuous? → Continuous : Returning to Standby)
  | 'no-speech-reply' // processing finished with nothing to speak (voice off)
  | 'barge-in' // user spoke / wake fired while Speaking
  | 'silence-timeout' // no speech for continuousTimeoutSec (Listening → Standby; Continuous → Returning)
  | 'settle' // Returning to Standby settles into Wake Standby (transient)
  | 'stop' // stopAll(): command session ends, detector KEEPS running
  | 'mute' // muteMicNow(): everything stops, detector included
  | 'tab-hidden' // tab hidden mid-session: command session ends, detector keeps running
  | 'error'; // STT / mic / TTS error

export interface ConversationTransitionOptions {
  /**
   * Only read on `reply-end` from Speaking: true → Continuous
   * Conversation, false → Returning to Standby. Defaults to false
   * (continuous conversation is opt-in, Decisions Q2).
   */
  continuousEnabled?: boolean;
}

export interface ConversationTransitionResult {
  next: ConversationState;
  /** Present when the event was rejected from this state. */
  rejected?: string;
  /** Transient hint for the UI when the tap did nothing useful
   *  (C-39: "Already listening" / "Still processing your last
   *  command") instead of a dead tap. */
  hint?: string;
  /**
   * What happens to the wake-word detector on this transition.
   * 'stop' ONLY on MUTE — stopAll() never stops the detector,
   * tab-hidden never stops the detector.
   */
  detector: 'keep-running' | 'stop';
}

type ConversationTable = Record<
  ConversationState,
  Partial<Record<ConversationEvent, ConversationState | ((opts: ConversationTransitionOptions) => ConversationState)>>
>;

const CONVERSATION_TABLE: ConversationTable = {
  'wake-standby': {
    'wake-detected': 'listening',
    'tap-mic': 'listening',
    stop: 'wake-standby',
    mute: 'wake-standby',
    'tab-hidden': 'wake-standby',
    error: 'wake-standby',
    settle: 'wake-standby',
  },
  listening: {
    'final-result': 'processing',
    'interim-result': 'listening',
    'silence-timeout': 'wake-standby',
    'tap-mic': 'listening', // hint: Already listening (C-39)
    stop: 'wake-standby',
    mute: 'wake-standby',
    'tab-hidden': 'wake-standby',
    error: 'wake-standby',
  },
  processing: {
    'reply-ready': 'speaking',
    'no-speech-reply': 'returning-to-standby',
    'tap-mic': 'processing', // hint: Still processing (C-39)
    stop: 'wake-standby',
    mute: 'wake-standby',
    'tab-hidden': 'wake-standby',
    error: 'wake-standby',
  },
  speaking: {
    'reply-end': (opts) => (opts.continuousEnabled ? 'continuous' : 'returning-to-standby'),
    'barge-in': 'interrupted',
    'tap-mic': 'interrupted',
    stop: 'wake-standby',
    mute: 'wake-standby',
    'tab-hidden': 'wake-standby',
    error: 'wake-standby',
  },
  interrupted: {
    // The interrupting speech IS the next command — it is processed,
    // never discarded. Interrupted leaves via FINAL_RESULT only.
    'final-result': 'processing',
    'interim-result': 'interrupted',
    'silence-timeout': 'wake-standby',
    'tap-mic': 'interrupted', // hint: Already listening (C-39)
    stop: 'wake-standby',
    mute: 'wake-standby',
    'tab-hidden': 'wake-standby',
    error: 'wake-standby',
  },
  continuous: {
    'final-result': 'processing',
    'interim-result': 'continuous', // restarts the silence timer
    'silence-timeout': 'returning-to-standby',
    'tap-mic': 'continuous', // hint: Already listening (C-39)
    stop: 'wake-standby',
    mute: 'wake-standby',
    'tab-hidden': 'wake-standby',
    error: 'wake-standby',
  },
  'returning-to-standby': {
    settle: 'wake-standby',
    'wake-detected': 'listening',
    'tap-mic': 'listening',
    stop: 'wake-standby',
    mute: 'wake-standby',
    'tab-hidden': 'wake-standby',
    error: 'wake-standby',
  },
};

const TAP_HINTS: Partial<Record<ConversationState, string>> = {
  listening: 'Already listening',
  processing: 'Still processing your last command',
  interrupted: 'Already listening — speak your command',
  continuous: 'Already listening',
};

export function transitionConversation(
  state: ConversationState,
  event: ConversationEvent,
  opts: ConversationTransitionOptions = {},
): ConversationTransitionResult {
  const detector: 'keep-running' | 'stop' = event === 'mute' ? 'stop' : 'keep-running';
  const entry = CONVERSATION_TABLE[state][event];
  if (entry === undefined) {
    return { next: state, rejected: `Event ${event} is not valid while ${CONVERSATION_STATE_LABELS[state]}.`, detector };
  }
  const next = typeof entry === 'function' ? entry(opts) : entry;
  const result: ConversationTransitionResult = { next, detector };
  if (next === state && event === 'tap-mic') {
    const hint = TAP_HINTS[state];
    if (hint) result.hint = hint;
  }
  return result;
}

export function canTransitionConversation(
  state: ConversationState,
  event: ConversationEvent,
): boolean {
  // 'reply-end' from Speaking is always valid (its target depends on opts).
  return CONVERSATION_TABLE[state][event] !== undefined;
}

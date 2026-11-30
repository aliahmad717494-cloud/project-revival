// @ts-nocheck
/**
 * Default-dialer voice intents (backlog §AA, 19 Nov 2026).
 *
 * Pure phrase matcher — NO parser.ts edit. The coordinator wires it in
 * (see docs/DIALER-INTEGRATION-PATCH.md for the exact snippet): the
 * parser gains kinds `answer_call` / `reject_call` / `end_call` /
 * `who_is_calling` / `hold_call` / `resume_call` / `speaker_on` /
 * `speaker_off` / `mute_call` / `unmute_call` / `get_missed_calls`,
 * and `src/modules/actions/dialer-control.ts` handles them through
 * the native dialer (src/dialer/dialer.ts).
 *
 * Commands (EN + Roman Urdu + Urdu script):
 *   answer:  "call utha lo" / "call uthao" / "pick up the call" /
 *            "answer the call" / "call attend karo" / "کال اٹھا لو"
 *   reject:  "call kaat do" / "call cut karo" / "reject the call" /
 *            "کال کاٹ دو"
 *   end:     "call band karo" / "call khatam karo" / "end the call" /
 *            "hang up" / "کال بند کرو"
 *   who:     "kis ki call hai" / "kis ki call aa rahi hai" /
 *            "who is calling" / "کس کی کال ہے"
 *   hold:    "call hold karo" / "hold the call" / "کال ہولڈ کرو"
 *   resume:  "call wapas lo" / "call resume karo" / "resume the call" /
 *            "کال واپس لو"
 *   speaker: "speaker on karo" / "speaker off karo" /
 *            "call speaker par karo" / "turn the speaker on" /
 *            "سپیکر آن کرو" / "سپیکر آف کرو"
 *   mute:    "mute karo" / "mic band karo" / "mute the call" /
 *            "میوٹ کرو"
 *   unmute:  "unmute karo" / "mic on karo" / "unmute the call" /
 *            "ان میوٹ کرو"
 *   missed:  "kitni missed calls hain" / "koi missed call hai" /
 *            "missed calls dikhao" / "how many missed calls" /
 *            "کتنی مسڈ کالز ہیں"
 *
 * Deliberately NOT matched (so existing behaviour is untouched):
 * - "call karo <name>" → the existing call_contact intent.
 * - "call karo <digits>" / "dial karo ..." → §Z dial_number (the
 *   dictated-number flow). This matcher returns null for any
 *   "call karo" / "dial karo" that carries a name or digits, and for
 *   bare "call karo" (ambiguous — §Z's flow asks for the number).
 * - "whatsapp call karo" → the WhatsApp 1:1 flow.
 * - "call karo" with no other token → null, never a guessed dial.
 * - "scroll ..." / "stop scrolling" → other intents; null here.
 *
 * The agent NEVER speaks into a SIM call: answering means the agent
 * picks up and the USER talks. The matcher only routes the command;
 * the action layer refuses honestly when JSS is not the default
 * dialer or there is no live call (NOT_DEFAULT_DIALER /
 * NO_RINGING_CALL / NO_ACTIVE_CALL).
 */

export type DialerIntent =
  | { kind: 'answer_call' }
  | { kind: 'reject_call' }
  | { kind: 'end_call' }
  | { kind: 'who_is_calling' }
  | { kind: 'hold_call' }
  | { kind: 'resume_call' }
  | { kind: 'speaker_on' }
  | { kind: 'speaker_off' }
  | { kind: 'mute_call' }
  | { kind: 'unmute_call' }
  | { kind: 'get_missed_calls' };

const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Urdu-script tokens are matched on the raw (lower-cased) text. */
const WHO_PATTERNS: RegExp[] = [
  /\bkis\s+ki\s+call\b/,
  /\bkis\s+ka\s+(phone|call)\b/,
  /\bwho\s+is\s+calling\b/,
  /\bwho'?s\s+calling\b/,
  /کس\s+کی\s+کال/,
  /کس\s+کا\s+فون/,
];

const MISSED_PATTERNS: RegExp[] = [
  /\bkitni\s+missed\s+calls?\b/,
  /\bkoi\s+missed\s+call\b/,
  /\bmissed\s+calls?\s+(dikhao|batao|hain|hai)\b/,
  /\bhow many missed calls?\b/,
  /\bany missed calls?\b/,
  /کتنی\s+مسڈ\s+کالز?/,
  /کوئی\s+مسڈ\s+کال/,
  /مسڈ\s+کالز?\s+دکھاؤ/,
];

const ANSWER_PATTERNS: RegExp[] = [
  /\bcall\s+utha\s+(lo|lo ji)\b/,
  /\bcall\s+uthao\b/,
  /\bcall\s+attend\s+karo\b/,
  /\banswer\s+the\s+call\b/,
  /\bpick\s+up\s+the\s+call\b/,
  /کال\s+اٹھا\s+لو/,
  /کال\s+اٹھاؤ/,
];

const REJECT_PATTERNS: RegExp[] = [
  /\bcall\s+kaat\s+do\b/,
  /\breject\s+the\s+call\b/,
  /\bdecline\s+the\s+call\b/,
  /کال\s+کاٹ\s+دو/,
];

const END_PATTERNS: RegExp[] = [
  /\bcall\s+band\s+karo\b/,
  /\bcall\s+khatam\s+karo\b/,
  /\bcall\s+cut\s+karo\b/,
  /\bcall\s+cut\s+do\b/,
  /\bend\s+the\s+call\b/,
  /\bhang\s+up\b/,
  /کال\s+بند\s+کرو/,
  /کال\s+ختم\s+کرو/,
];

const HOLD_PATTERNS: RegExp[] = [
  /\bcall\s+hold\s+karo\b/,
  /\bcall\s+ko\s+hold\s+karo\b/,
  /\bhold\s+the\s+call\b/,
  /\bput\s+the\s+call\s+on\s+hold\b/,
  /کال\s+ہولڈ\s+کرو/,
];

const RESUME_PATTERNS: RegExp[] = [
  /\bcall\s+wapas\s+lo\b/,
  /\bcall\s+resume\s+karo\b/,
  /\bresume\s+the\s+call\b/,
  /کال\s+واپس\s+لو/,
];

const SPEAKER_ON_PATTERNS: RegExp[] = [
  /\bspeaker\s+on\s+karo\b/,
  /\bcall\s+speaker\s+par\s+karo\b/,
  /\bturn\s+the\s+speaker\s+on\b/,
  /\bspeaker\s+on\b/,
  /سپیکر\s+آن\s+کرو/,
  /سپیکر\s+پر\s+کرو/,
];

const SPEAKER_OFF_PATTERNS: RegExp[] = [
  /\bspeaker\s+off\s+karo\b/,
  /\bturn\s+the\s+speaker\s+off\b/,
  /\bspeaker\s+off\b/,
  /سپیکر\s+آف\s+کرو/,
];

const MUTE_PATTERNS: RegExp[] = [
  /\bmute\s+karo\b/,
  /\bmic\s+band\s+karo\b/,
  /\bmute\s+the\s+call\b/,
  /میوٹ\s+کرو/,
  /مائک\s+بند\s+کرو/,
];

const UNMUTE_PATTERNS: RegExp[] = [
  /\bunmute\s+karo\b/,
  /\bmic\s+on\s+karo\b/,
  /\bunmute\s+the\s+call\b/,
  /ان\s*میوٹ\s+کرو/,
  /مائک\s+آن\s+کرو/,
];

/** "call karo" / "dial karo" belongs to §Z dial_number (or the
 *  contact call) — never to this matcher, even bare. */
const DIAL_TOKENS: RegExp[] = [
  /\bcall\s+karo\b/,
  /\bdial\s+karo\b/,
  /\bcall\s+lagao\b/,
  /\bcall\s+milao\b/,
  /کال\s+کرو/,
  /ڈائل\s+کرو/,
];

/**
 * Match a normalised transcript to a dialer intent, or null.
 * Order matters: "who is calling" and "missed calls" are questions
 * and must never act on a call; speaker-off before speaker-on
 * ("speaker off" contains "speaker"); unmute before mute ("unmute"
 * contains "mute"); reject/end are distinct ("kaat do" rejects a
 * ringing call, "band karo" ends a live one).
 */
export function parseDialerIntent(input: string): DialerIntent | null {
  const text = norm(input);
  if (!text) return null;
  if (DIAL_TOKENS.some((p) => p.test(text))) return null;
  if (/whatsapp/i.test(text)) return null;
  if (WHO_PATTERNS.some((p) => p.test(text))) return { kind: 'who_is_calling' };
  if (MISSED_PATTERNS.some((p) => p.test(text))) return { kind: 'get_missed_calls' };
  if (SPEAKER_OFF_PATTERNS.some((p) => p.test(text))) return { kind: 'speaker_off' };
  if (SPEAKER_ON_PATTERNS.some((p) => p.test(text))) return { kind: 'speaker_on' };
  if (UNMUTE_PATTERNS.some((p) => p.test(text))) return { kind: 'unmute_call' };
  if (MUTE_PATTERNS.some((p) => p.test(text))) return { kind: 'mute_call' };
  if (HOLD_PATTERNS.some((p) => p.test(text))) return { kind: 'hold_call' };
  if (RESUME_PATTERNS.some((p) => p.test(text))) return { kind: 'resume_call' };
  if (ANSWER_PATTERNS.some((p) => p.test(text))) return { kind: 'answer_call' };
  if (REJECT_PATTERNS.some((p) => p.test(text))) return { kind: 'reject_call' };
  if (END_PATTERNS.some((p) => p.test(text))) return { kind: 'end_call' };
  return null;
}

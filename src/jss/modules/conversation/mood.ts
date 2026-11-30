// @ts-nocheck
/**
 * Mood-aware tone (§AM Stream S1, HUMANIZE).
 *
 * Light-touch mood detection from the user's own words — happy / sad /
 * tired — so a reply can soften or brighten to match. The detection is
 * deliberately narrow (explicit words only, never inferred from tone of
 * voice, typing speed, or anything the user did not say), and the
 * replies never claim empathy the agent cannot have: no "I feel your
 * pain", no "I know exactly how you feel" — only "I'm here", "take it
 * slow", "no rush". A mood the agent cannot know is never invented.
 *
 * Pure functions, no I/O. English + Roman Urdu + Urdu script.
 */

export type Mood = 'happy' | 'sad' | 'tired';

/** Substring cues, checked in priority order sad → tired → happy (a
 *  down mood takes precedence for softening). All lowercase, matched
 *  against the normalised (lowercased, punctuation-stripped) text. */
const MOOD_CUES: Array<{ mood: Mood; cues: readonly string[] }> = [
  {
    mood: 'sad',
    cues: [
      "i'm sad", 'i am sad', 'i feel sad', 'feeling sad', 'feeling down', 'i feel low',
      'lonely', 'tanha', 'akela', 'akeeli', 'udaas', 'dukh', 'dil toot', 'rona aa raha',
      'i am lonely', "i'm lonely",
    ],
  },
  {
    mood: 'tired',
    cues: [
      "i'm tired", 'i am tired', "i'm exhausted", 'i am exhausted', 'sleepy',
      'thak gaya', 'thak gayi', 'thakan', 'neend aa rahi', 'neend aa rahee',
      'bohat thak', 'bohot thak',
    ],
  },
  {
    mood: 'happy',
    cues: [
      "i'm happy", 'i am happy', 'so happy', 'great day', 'amazing day', 'wonderful day',
      'bohat khush', 'bohot khush', 'khush hoon', 'khush hun', 'mazay', 'maza aa raha',
      'bohat acha din', 'feeling great', 'feeling wonderful',
    ],
  },
];

/** Normalise for substring matching: lowercase, collapse spaces. */
function normaliseMoodText(text: string): string {
  return ` ${text.trim().toLowerCase().replace(/[?!.,،۔]+/g, ' ').replace(/\s+/g, ' ')} `;
}

/**
 * Detect the user's mood from explicit words in the utterance, or
 * null when nothing clearly detectable is said. Never guesses from
 * anything but the words.
 */
export function detectMood(text: string): Mood | null {
  if (!text || !text.trim()) return null;
  const haystack = normaliseMoodText(text);
  // The haystack is space-padded on both sides, so ` ${cue} ` is a
  // whole-word / whole-phrase match ("tanha" never matches "tanhaai").
  for (const { mood, cues } of MOOD_CUES) {
    for (const cue of cues) {
      if (haystack.includes(` ${cue} `)) return mood;
    }
  }
  return null;
}

/** A leading mood clause ("I'm sad, tell me a joke") — stripped by
 *  the humanize matcher so the small-talk intent behind it still
 *  matches. English + Roman Urdu. */
const LEADING_MOOD_CLAUSE =
  /^(?:i'?m|i am)\s+(?:sad|tired|happy|exhausted|lonely|sleepy|feeling (?:down|sad|tired|low))\b[,\s]*(?:and\s+)?/;

/** Strip a leading mood clause, if the utterance opens with one. */
export function stripLeadingMoodClause(text: string): string {
  return text.replace(LEADING_MOOD_CLAUSE, '').trim();
}

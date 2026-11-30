// @ts-nocheck
/**
 * S3 — G6 Emotion detection from voice prosody.
 *
 * Prosody features computed from the mic stream (no audio stored, no
 * audio sent anywhere): pitch variance, mean energy, speech rate.
 * Output is a coarse mood label used ONLY to adapt reply tone
 * (e.g. a tense voice gets a calmer, shorter reply). It is NEVER
 * stored without consent, NEVER claimed as clinical or diagnostic,
 * and NEVER used to make decisions about the user — tone only.
 * Accuracy limit: prosody overlaps heavily between moods (a loud
 * happy voice and a loud angry voice look alike); treat the label as
 * a hint, not a measurement.
 */
export type MoodLabel = 'calm' | 'energetic' | 'tense' | 'quiet';

export interface ProsodyFeatures {
  /** Variance of the fundamental-frequency track (Hz^2), 0 when flat/monotone. */
  pitchVarianceHz2: number;
  /** Mean RMS energy of voiced frames (0–1). */
  energyMean: number;
  /** Words (or syllables) per minute, 0 when unknown. */
  speechRateWpm: number;
}

export interface EmotionResult {
  mood: MoodLabel;
  /** 0–1 confidence in the label (low = ambiguous prosody). */
  confidence: number;
  /** How the reply tone should adapt — tone only, never a decision. */
  toneHint: string;
  note: string;
}

export const EMOTION_NOTE =
  'Prosody hint only — not a clinical or diagnostic measurement. Used only to adapt reply tone, never stored without consent.';

export function detectEmotionFromProsody(f: ProsodyFeatures): EmotionResult {
  const { pitchVarianceHz2, energyMean, speechRateWpm } = f;
  // Quiet: very low energy regardless of the rest.
  if (energyMean < 0.08) {
    return { mood: 'quiet', confidence: 0.7, toneHint: 'Reply quietly and briefly.', note: EMOTION_NOTE };
  }
  // Tense: high pitch variance + high energy + fast rate (raised, uneven voice).
  if (pitchVarianceHz2 > 2500 && energyMean > 0.45 && speechRateWpm > 170) {
    return { mood: 'tense', confidence: 0.6, toneHint: 'Reply calmly, slowly, and briefly. Do not mirror the tension.', note: EMOTION_NOTE };
  }
  // Energetic: high energy + fast rate, pitch variance moderate.
  if (energyMean > 0.45 && speechRateWpm > 160) {
    return { mood: 'energetic', confidence: 0.6, toneHint: 'Reply warmly and energetically, matching the user’s pace.', note: EMOTION_NOTE };
  }
  // Calm: steady pitch, moderate energy, unhurried rate.
  return { mood: 'calm', confidence: 0.65, toneHint: 'Reply in the normal friendly tone.', note: EMOTION_NOTE };
}

/** Clamp helper for feature extraction callers (defensive, pure). */
export function clampProsody(f: Partial<ProsodyFeatures>): ProsodyFeatures {
  const clamp = (v: number | undefined, lo: number, hi: number, dflt: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt;
  return {
    pitchVarianceHz2: clamp(f.pitchVarianceHz2, 0, 100000, 0),
    energyMean: clamp(f.energyMean, 0, 1, 0),
    speechRateWpm: clamp(f.speechRateWpm, 0, 400, 0),
  };
}

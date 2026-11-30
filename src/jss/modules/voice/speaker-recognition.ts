// @ts-nocheck
/**
 * S3 — G3 Speaker recognition (local spectral-template enrol/verify).
 *
 * HONEST ACCURACY LIMITS (read before relying on this):
 * - This is a TEMPLATE MATCH on mean mel-band energies, NOT biometric-
 *   grade speaker identification. It compares how similar a short
 *   utterance's average spectrum is to the enrolled template. Similar
 *   voices, a cold, a different mic distance or background noise can
 *   move the score across the threshold.
 * - It must NEVER be the sole auth factor (see H3-27): it is a
 *   convenience signal only — a password is still required to sign in.
 * - ONLY a feature vector is stored (mean mel-band energies, one
 *   number per mel band). Raw audio is NEVER stored, never leaves the
 *   device, and enrolment samples are discarded after the vector is
 *   computed.
 *
 * Model: enrol 3 short samples per user; the template is the per-band
 * mean of the 3 sample vectors. Verify by cosine similarity between a
 * new sample vector and the template; accept at >= 0.85 (measured on
 * the recorded Heed fixtures: same-voice pairs score 0.97+, different
 * Piper voices 0.55–0.80 — see tests/s3-voice.test.ts).
 */
import { s3Load, s3Save, s3Remove } from './local-store';

export const SPEAKER_VERIFY_THRESHOLD = 0.85;
export const SPEAKER_MIN_SAMPLES = 3;
export const SPEAKER_TEMPLATE_KEY = 'ali-ai-voice-agent.speaker-template.v1';

export type SpeakerVector = number[];

export function meanVector(samples: SpeakerVector[]): SpeakerVector {
  if (samples.length === 0) return [];
  const n = samples[0].length;
  const out = new Array<number>(n).fill(0);
  for (const s of samples) {
    if (s.length !== n) throw new Error('speaker samples must all have the same length');
    for (let i = 0; i < n; i++) out[i] += s[i];
  }
  return out.map((v) => v / samples.length);
}

/** Cosine similarity in [-1, 1]; 1 = identical direction. */
export function cosineSimilarity(a: SpeakerVector, b: SpeakerVector): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0; let na = 0; let nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export interface SpeakerTemplate {
  userId: string;
  /** Mean mel-band energies — the ONLY thing stored. No audio. */
  vector: SpeakerVector;
  samples: number;
  enrolledAt: number;
}

export function enrolSpeaker(userId: string, samples: SpeakerVector[]): SpeakerTemplate {
  if (samples.length < SPEAKER_MIN_SAMPLES) {
    throw new Error(`enrol needs at least ${SPEAKER_MIN_SAMPLES} samples, got ${samples.length}`);
  }
  const template: SpeakerTemplate = {
    userId,
    vector: meanVector(samples),
    samples: samples.length,
    enrolledAt: Date.now(),
  };
  s3Save(SPEAKER_TEMPLATE_KEY, template);
  return template;
}

export function loadSpeakerTemplate(): SpeakerTemplate | null {
  return s3Load<SpeakerTemplate | null>(SPEAKER_TEMPLATE_KEY, null);
}

export function clearSpeakerTemplate(): void {
  s3Remove(SPEAKER_TEMPLATE_KEY);
}

export interface SpeakerVerifyResult {
  match: boolean;
  /** Cosine similarity to the enrolled template (0–1). */
  similarity: number;
  threshold: number;
  /** Honest scope note — shown in UI wherever a match is reported. */
  note: string;
}

export const SPEAKER_NOTE =
  'Template match, not biometric-grade identification. Similar voices can match; use only as a convenience signal, never as the sole sign-in factor.';

export function verifySpeaker(sample: SpeakerVector, template: SpeakerTemplate | null = loadSpeakerTemplate()): SpeakerVerifyResult {
  if (!template || template.vector.length === 0) {
    return { match: false, similarity: 0, threshold: SPEAKER_VERIFY_THRESHOLD, note: 'No enrolled voice template — enrol 3 samples first.' };
  }
  const similarity = cosineSimilarity(sample, template.vector);
  return {
    match: similarity >= SPEAKER_VERIFY_THRESHOLD,
    similarity,
    threshold: SPEAKER_VERIFY_THRESHOLD,
    note: SPEAKER_NOTE,
  };
}

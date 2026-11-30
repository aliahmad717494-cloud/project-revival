// @ts-nocheck
/** Calibration voice samples — optional first-run recordings.
 *
 * SHARED CONTRACT with modules/privacy/local-data.ts: samples are stored
 * as JSON under the localStorage prefix `ali-ai-voice-agent.voice-sample.`,
 * so the Privacy screen's existing count/delete functions see and remove
 * them. Audio is stored as a base64 data URL (a ~2–3 s clip is tens of KB);
 * at most MAX_SAMPLES (10) are kept and a quota failure is reported, never
 * silently dropped. Samples NEVER leave the device: no upload, no backend.
 *
 * Honest labelling (enforced by the setup UI, not just docs): these are
 * microphone-calibration / audio-quality samples for local evaluation
 * only. They are NOT training data for a universal wake-word model, and
 * saving them does not make "Hey Ali" detectable hands-free.
 *
 * The storage is injectable (a Storage-like) so tests run without a browser.
 */
export const VOICE_SAMPLE_KEY_PREFIX = 'ali-ai-voice-agent.voice-sample.';
export const MAX_CALIBRATION_SAMPLES = 10;

export interface CalibrationSample {
  id: string;
  /** The phrase spoken, e.g. "Hey Ali". */
  phrase: string;
  at: number;
  durationMs: number;
  /** Peak mic level 0–1 observed while recording. */
  peakLevel: number;
  mimeType: string;
  /** Base64 audio, or null when only the level check was saved (e.g. MediaRecorder unavailable). */
  dataUrl: string | null;
  audioStored: boolean;
}

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export function sampleKey(id: string): string {
  return `${VOICE_SAMPLE_KEY_PREFIX}${id}`;
}

export function listCalibrationSamples(storage: StorageLike): CalibrationSample[] {
  const out: CalibrationSample[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key || !key.startsWith(VOICE_SAMPLE_KEY_PREFIX)) continue;
      try {
        const parsed = JSON.parse(storage.getItem(key) ?? '') as CalibrationSample;
        if (parsed && typeof parsed.id === 'string') out.push(parsed);
      } catch { /* corrupt entry — skipped, not fatal */ }
    }
  } catch { /* storage blocked */ }
  return out.sort((a, b) => a.at - b.at);
}

export type SaveSampleResult =
  | { ok: true; sample: CalibrationSample }
  | { ok: false; reason: 'max-reached' | 'quota' | 'storage-blocked' };

export function saveCalibrationSample(
  storage: StorageLike,
  sample: CalibrationSample,
): SaveSampleResult {
  const existing = listCalibrationSamples(storage);
  if (existing.length >= MAX_CALIBRATION_SAMPLES) {
    return { ok: false, reason: 'max-reached' };
  }
  try {
    storage.setItem(sampleKey(sample.id), JSON.stringify(sample));
    return { ok: true, sample };
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (/quota/i.test(msg)) return { ok: false, reason: 'quota' };
    return { ok: false, reason: 'storage-blocked' };
  }
}

export function deleteCalibrationSample(storage: StorageLike, id: string): boolean {
  try {
    storage.removeItem(sampleKey(id));
    return true;
  } catch {
    return false;
  }
}

/** Delete every calibration sample. Returns how many were removed. */
export function deleteAllCalibrationSamples(storage: StorageLike): number {
  const samples = listCalibrationSamples(storage);
  let removed = 0;
  for (const s of samples) {
    try { storage.removeItem(sampleKey(s.id)); removed++; } catch { /* ignore */ }
  }
  return removed;
}

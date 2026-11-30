// @ts-nocheck
/**
 * Stored-calibration-sample → live-setting wiring (Stream 2, completion
 * round, 16 Nov 2026).
 *
 * THE GAP IT CLOSES (audit item 2, docs/COMPLETION-GAP-AUDIT.md): stored
 * calibration samples (`src/modules/setup/calibration-samples.ts`) were
 * saved and counted but nothing ever mapped one to a live detector
 * setting. This module is that wiring — as far as it can honestly go.
 *
 * WHAT A STORED SAMPLE ACTUALLY CONTAINS (calibration-samples.ts:17-32):
 *   id, phrase, at, durationMs, peakLevel (0-1), mimeType,
 *   dataUrl (base64 MediaRecorder blob, or null), audioStored.
 * `peakLevel` is the first-run setup meter's loudness proxy
 * (FirstRunSetup.tsx `startMeter`: mean absolute byte deviation / 18,
 * capped at 1, peak held over the recording). It is NOT dBFS, NOT an
 * RMS series, NOT a noise-floor reading, and NOT a Heed score.
 *
 * WHAT CAN HONESTLY BE DERIVED FROM THAT — MIC GAIN ONLY:
 *   A median peak across the stored samples says, roughly, how loud
 *   the user's voice arrives at the mic. Gain is the one live setting
 *   that (a) is driven by loudness alone and (b) is measured almost
 *   entirely inert (0.35x-16x) except for genuinely quiet voices
 *   (`src/modules/audio/mic-chain.ts` header; `tests/audio-gain.test.ts`:
 *   quiet speech lost below 0.35x, rescued by gain; loud speech
 *   identical at 0.5/1/2/4x). So the suggestion is conservative and
 *   only ever raises gain for a clearly quiet voice, never above 2.0x
 *   from stored samples alone — the live guided calibration (real dBFS
 *   RMS, SettingsPanel `sampleRms`) stays the authoritative check and
 *   is the only place higher gains are explored.
 *
 *   Median (not mean) so one loud cough / clap in a single sample
 *   cannot drag the suggestion. Samples with no usable peak (0,
 *   non-finite, missing) are ignored, never treated as "quiet".
 *
 * WHAT CANNOT BE DERIVED — AND WHY (see NOT_DERIVABLE_FROM_SAMPLES):
 *   - Sensitivity / Heed threshold: samples were never scored by the
 *     model. FirstRunSetup `recordOne` saves peakLevel only; no
 *     inference ever ran on a sample, so there is no score to fit a
 *     threshold to. Fitting 0.617 from ≤10 unscored clips would be
 *     invention, not calibration.
 *   - Noise filter / D2 bounds: the gate needs per-window modulation
 *     + flatness computed from 16 kHz PCM through the exact STFT/mel
 *     framing (`src/modules/wake-word/d2-pregate.ts`). Stored audio is
 *     a MediaRecorder blob (usually Opus-in-WebM) or null, and no
 *     decode-to-PCM + score path exists anywhere in the app. Fitting
 *     bounds measured over 69 clips to ≤10 short clips would also
 *     overfit: a single flatness reading cannot move a bound whose
 *     safety case is the full sweep (brown noise sits inside the
 *     0.15 band and is rejected by modulation alone).
 *   - VAD thresholds: they need an RMS time series and a noise floor.
 *     One scalar peak per sample carries neither.
 *   - The guided calibration's noise measurement (background-noise
 *     RMS) has no stored-sample equivalent at all: samples are only
 *     ever recorded while the user is speaking.
 *
 * ACCEPTANCE RULE (binding, same as the guided calibration in
 * SettingsPanel): this module is PURE — it reads samples and returns a
 * suggestion object (or null). It never writes storage, never touches
 * the adapter, never changes a setting. A setting changes only when
 * the user presses the explicit "Apply suggestion" button in
 * SettingsPanel, which routes through the normal validated
 * `updateGain` path. There is no auto-apply path anywhere.
 */

import type { CalibrationSample } from './calibration-samples';

/** One stored sample's usable peak, or null when it carries no level. */
function usablePeak(sample: CalibrationSample): number | null {
  const p = sample.peakLevel;
  if (typeof p !== 'number' || !Number.isFinite(p)) return null;
  if (p <= 0 || p > 1) return null;
  return p;
}

/**
 * Median of a non-empty sorted number list (mean of the middle two
 * for an even count). Pure helper, exported for tests.
 */
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] as number;
  return ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/**
 * Peak bands for the gain suggestion. The cut points are deliberately
 * coarse: `peakLevel` is an uncalibrated 0-1 proxy, so the mapping
 * only distinguishes "clearly quiet" from "loud enough". A median
 * peak of 0.25 corresponds, very roughly, to a voice well inside the
 * measured inert gain band; below 0.10 the voice barely moves the
 * setup meter, which is the quiet-voice case where gain is measured
 * to help (audio-gain tests: quiet speech lost below 0.35x).
 */
export function peakLevelToSuggestedGain(medianPeak: number): number {
  if (medianPeak < 0.1) return 2.0;
  if (medianPeak < 0.25) return 1.5;
  return 1.0;
}

export interface CalibrationGainSuggestion {
  /** Suggested mic gain (1.0, 1.5 or 2.0 — never above 2.0 from samples). */
  micGain: number;
  /** Median peak level (0-1) across the usable stored samples. */
  medianPeakLevel: number;
  /** Samples that carried a usable peak. */
  validSampleCount: number;
  /** Stored samples in total (including ones with no usable peak). */
  totalSampleCount: number;
  /** Human-readable basis, shown next to the suggestion. */
  basis: string;
  /** The limit of this suggestion, shown with it (see module header). */
  note: string;
}

export const CALIBRATION_SUGGESTION_NOTE =
  'From stored samples only: they record a peak loudness proxy, not a ' +
  'noise floor, Heed score, or D2 measurement — so this suggestion covers ' +
  'mic gain only. Sensitivity, noise filter and VAD cannot be derived ' +
  'from stored samples; use the guided calibration below (live noise + ' +
  'voice RMS) for those.';

/**
 * Derive a mic-gain suggestion from stored calibration samples.
 * Pure: no storage access, no writes, no adapter calls. Returns null
 * when there is nothing to derive from (no samples, or none with a
 * usable peak) — the caller shows "no suggestion" instead of guessing.
 */
export function deriveCalibrationGainSuggestion(
  samples: readonly CalibrationSample[],
): CalibrationGainSuggestion | null {
  const peaks: number[] = [];
  for (const s of samples ?? []) {
    const p = usablePeak(s);
    if (p !== null) peaks.push(p);
  }
  if (peaks.length === 0) return null;
  const medianPeakLevel = median(peaks);
  const micGain = peakLevelToSuggestedGain(medianPeakLevel);
  const loudness =
    micGain > 1
      ? 'your voice arrives quietly at the microphone'
      : 'your voice arrives loud enough at the microphone';
  return {
    micGain,
    medianPeakLevel,
    validSampleCount: peaks.length,
    totalSampleCount: samples.length,
    basis:
      `Median peak level ${Math.round(medianPeakLevel * 100)}% across ` +
      `${peaks.length} stored “Hey Ali” sample${peaks.length === 1 ? '' : 's'} — ${loudness}.`,
    note: CALIBRATION_SUGGESTION_NOTE,
  };
}

/**
 * What stored calibration samples CANNOT set, and the exact reason.
 * One shared source of truth for the Settings UI copy and the docs —
 * if a future change makes one of these derivable, update this list
 * (and add the wiring + tests) instead of silently claiming it.
 */
export interface NotDerivableEntry {
  setting: string;
  why: string;
}

export const NOT_DERIVABLE_FROM_SAMPLES: readonly NotDerivableEntry[] = [
  {
    setting: 'Sensitivity / Heed threshold (0.617)',
    why: 'Samples were never scored by the model — FirstRunSetup recordOne saves peakLevel only (src/components/FirstRunSetup.tsx), and no inference ever ran on a sample, so there is no score to fit a threshold to.',
  },
  {
    setting: 'Noise filter / D2 bounds (flatness 0.00304–0.15, modulation ≥ 2.153 dB)',
    why: 'The gate needs per-window modulation + flatness from 16 kHz PCM through the exact STFT/mel framing (src/modules/wake-word/d2-pregate.ts). Stored audio is a MediaRecorder blob (usually Opus-in-WebM) or null, and no decode-to-PCM + score path exists; fitting 69-clip measured bounds to ≤10 short clips would overfit.',
  },
  {
    setting: 'VAD thresholds (energy gate, D2 active threshold, barge-in)',
    why: 'They need an RMS time series and a noise floor. One scalar peakLevel per sample carries neither, and samples are only ever recorded while the user is speaking — there is no stored background-noise measurement.',
  },
];

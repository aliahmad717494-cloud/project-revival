// @ts-nocheck
/**
 * D2 noise-rejection PRE-GATE for the Heed "Hey Ali" wake word.
 *
 * Frozen settings (measured offline, docs/NOISE-REJECTION-INVESTIGATION.md
 * §5; do NOT re-fit on the recorded clips):
 *   - modulation threshold: mod_std_active_db >= 2.153 dB
 *   - spectral-flatness band: flat_fft in [0.00304, 0.15] (upper edge
 *     raised from 0.02793 on 15 Nov 2026 — see the D2_FLAT_FFT_HI note
 *     below; Ali's live reading was 0.117 against the old band)
 *   - Heed threshold 0.75, trigger 2 frames (unchanged), refractory
 *     0.7 s, cooldown 2,000 ms — §AL (21 Nov 2026) stricter
 *     threshold, owned by the adapter. Trigger 3 was probed live and
 *     REJECTED (loses genuine positives — see heed-adapter.ts).
 *     The energy gate stays at -55 dBFS: raising it to -30 dBFS would
 *     remove only pink noise the modulation gate already blocks, while
 *     its margin over the quietest genuine positive is just 1.6 dB.
 *
 * Semantics — PRE-GATE, not veto: at each scoring tick, on the triggering
 * 1 s window, the gate is evaluated BEFORE the model is run. A window that
 * fails the gate is skipped (the model never sees it) and detection can
 * only happen on a later passing window. This matters: as a veto D2 loses
 * the quiet positive `pos-fresh-joe-weather-quiet.wav` (mod 1.960 at its
 * 300 ms tick); as a pre-gate the same clip is rescued at 500 ms (+200 ms).
 *
 * Features (exact offline definitions, same STFT/mel framing as the model):
 *   - mod_std_active_db: standard deviation (population, ddof=0) of the
 *     10 ms RMS in dB over ACTIVE frames only (active = 10 ms RMS >
 *     -42 dBFS). Fewer than 3 active frames -> mod = 0.0 (fail closed).
 *     The 1 s window is 100 x 160-sample frames of the FILTERED window.
 *   - flat_fft: geomean / arithmean of the MEAN power spectrum over the
 *     window's STFT frames (512 FFT, 400 Hann @ offset 56, hop 160),
 *     bin 0 excluded, exactly as the offline evaluation computed it
 *     (mean over the 100 frames with centres in [window start, window
 *     end); the model's 101st frame, centred on the window end, is
 *     excluded here). The mean power spectrum must come from the
 *     already-computed window features — see
 *     StreamingPreprocessor.computeMelWithSpectrum() — never a second
 *     STFT pass over the audio.
 *
 * Measured offline result of these exact settings (pre-gate):
 *   original 24: 11/11 TP, 0/3 non-speech FP; held-out 24: 11/11 TP, 0/3;
 *   fresh 21: 6/6 TP, 0/15 non-speech FP. Combined 0/21 audible
 *   non-speech false fires at 11/11 TP.
 *
 * This module is pure DSP (no ONNX / mic / DOM) so the offline numbers
 * can be reproduced in tests without a browser.
 */

export const D2_MOD_THRESHOLD_DB = 2.153;
export const D2_FLAT_FFT_LO = 0.00304;
/**
 * Flatness upper edge — 0.15 since 15 Nov 2026 (was 0.02793).
 *
 * Why 0.15: Ali's own-device test showed a real "Hey Ali" reading
 * flatness 0.117, which the old 0.02793 band skipped. 0.15 gives 28%
 * headroom over that live reading; 0.10 was too small and 0.12 left
 * only a 2.6% margin against observed ±6–20% per-tick jitter. Do not
 * go above 0.15 without a fresh measurement.
 *
 * Safety (measured over all 69 recorded clips, real adapter,
 * tests/audio/flatness-sweep/FLATNESS-SWEEP-REPORT.md): TP never
 * changes at any hi up to 0.20, and audible non-speech false fires
 * stay 0/21 at every hi up to 0.20. The only change at 0.05+ is three
 * confusable phrases re-admitted (Ali Baba, Alley, Alan Alex) —
 * accepted per Ali's criteria. Brown noise reads flat 0.104–0.120
 * in this band and is rejected by the MODULATION half alone (its
 * modulation is 0.000 on every tick vs the 2.153 dB cut, because the
 * HPF strips it) — at hi = 0.15 flatness no longer rejects brown
 * noise at all, so the modulation threshold must NEVER be weakened
 * to compensate. The low edge 0.00304 is unchanged (one positive's
 * firing pair sits at 0.00307, only 0.9% above it).
 *
 * 0.15 is the RECOMMENDED default, not a hard floor any more (Stream E,
 * FINAL MASTER, 15 Nov 2026 — see `D2_FLAT_FFT_HI_MIN_CALIBRATED`):
 * Stream C measured the noise-filter sweep and found 0.02793 keeps
 * 28/28 TP with FEWER false fires (8/41 vs 11/41), so the calibrated
 * 100% noise-filter position legitimately uses it. The hard clamp
 * floor is now the tightest MEASURED bound (0.02793); anything below
 * 0.15 is a WARNING in the UI ("may reject your own voice — Ali's
 * live voice read 0.117"), not a silent clamp. See
 * `d2FlatHiWarning()` and docs/STREAM-E-SMART-WAKE-CONTROLS.md.
 */
export const D2_FLAT_FFT_HI = 0.15;
/**
 * Tightest CALIBRATED flatness upper edge (Stream C, noise-filter
 * sweep, 15 Nov 2026): hi = 0.02793 keeps 28/28 TP, 8/41 FP, 0/21
 * non-speech FP on the 69 recorded clips. This is the HARD floor for
 * `clampD2GateConfig` — a flatHi below this value is unmeasured, so
 * it is clamped up to it. Values between 0.02793 and 0.15 pass
 * through unclamped and are surfaced as a UI warning instead.
 */
export const D2_FLAT_FFT_HI_MIN_CALIBRATED = 0.02793;
/**
 * Recommended minimum flatHi (the shipped default, 0.15). Below this
 * the gate can reject a genuine voice: Ali's live "Hey Ali" read
 * flatness 0.117, which the 0.02793 bound rejects outright. Use
 * `d2FlatHiWarning()` to explain that to the user; never silently
 * clamp a deliberate choice back up to this value.
 */
export const D2_FLAT_FFT_HI_RECOMMENDED_MIN = D2_FLAT_FFT_HI;
/** Active-frame threshold for the modulation feature (10 ms RMS in dB). */
export const D2_ACTIVE_RMS_DBFS = -42;
/** Fewer active frames than this -> mod = 0.0, fail closed. */
export const D2_MIN_ACTIVE_FRAMES = 3;
/** Frames per 1 s window at 10 ms (160 samples @ 16 kHz). */
export const D2_FRAMES_PER_WINDOW = 100;
export const D2_FRAME_SAMPLES = 160;

export interface D2GateFeatures {
  /** std of 10 ms RMS (dB) over active frames; 0.0 when <3 active frames. */
  modStdActiveDb: number;
  /** geomean / arithmean of the mean power spectrum (bin 0 excluded). */
  flatFft: number;
  /** Number of active 10 ms frames in the window. */
  nActive: number;
}

/**
 * Mutable runtime configuration for the D2 pre-gate. The FROZEN
 * constants above are the DEFAULTS (single source of truth) — a
 * runtime config is always a copy of them, possibly adjusted live by
 * the client wake settings (noise filter slider). The filtering LOGIC
 * below never changes: `evaluateD2Gate` / `d2GateForWindow` take an
 * optional config and default to the frozen constants, so there is
 * exactly one code path for the gate decision.
 *
 * SAFETY FLOORS (Stream E re-scope, FINAL MASTER, 15 Nov 2026 —
 * resolving the Stream A floor vs Stream C measurement conflict):
 *   - modThresholdDb must stay >= D2_MOD_THRESHOLD_DB (2.153) — at
 *     flatHi 0.15 flatness no longer rejects brown noise at all, so
 *     the modulation gate is the only thing rejecting it. HARD clamp.
 *   - flatFftHi must stay >= D2_FLAT_FFT_HI_MIN_CALIBRATED (0.02793,
 *     the tightest MEASURED bound — Stream C: 28/28 TP, 8/41 FP,
 *     0/21 non-speech FP). The old floor of 0.15 BLOCKED the
 *     calibrated 75% (hi 0.05) and 100% (hi 0.02793) noise-filter
 *     positions, so it is now a WARNING, not a clamp: values below
 *     0.15 pass through and the UI must warn that they may reject
 *     the user's own voice (Ali's live voice read flatness 0.117,
 *     which 0.02793 rejects). See `d2FlatHiWarning()`.
 *   - flatFftLo must stay <= D2_FLAT_FFT_LO (0.00304) — one genuine
 *     positive's firing pair sits at 0.00307, 0.9% above the edge.
 *     HARD clamp.
 * Callers that apply a config (the Heed adapter's `setD2Config`, the
 * client wake settings store) MUST enforce these floors by clamping.
 */
export interface D2GateConfig {
  /** Modulation cut, dB. Frozen default 2.153; never weaken below it. */
  modThresholdDb: number;
  /** Flatness band lower edge. Frozen default 0.00304; never raise it. */
  flatFftLo: number;
  /**
   * Flatness band upper edge. Frozen default 0.15; the HARD floor is
   * now the tightest measured bound 0.02793 (see above) — 0.15 is the
   * recommended minimum and is enforced as a UI warning, not a clamp.
   */
  flatFftHi: number;
}

/** The frozen D2 defaults, as a runtime config object. */
export const DEFAULT_D2_GATE_CONFIG: D2GateConfig = {
  modThresholdDb: D2_MOD_THRESHOLD_DB,
  flatFftLo: D2_FLAT_FFT_LO,
  flatFftHi: D2_FLAT_FFT_HI,
};

/**
 * Safety floors for a live D2 config (see the D2GateConfig comment):
 * modulation is never weakened below 2.153 dB (HARD), flatLo never
 * above 0.00304 (HARD), flatHi never below the tightest MEASURED
 * bound 0.02793 (HARD — Stream E re-scope; the old 0.15 floor is now
 * a warning via `d2FlatHiWarning()`, not a clamp). Upper/lower sanity
 * bounds keep a caller from pushing a value somewhere meaningless.
 * Used by the client wake settings store AND by the adapter's
 * `setD2Config` — one implementation, so the store can never persist
 * a config the adapter would have to refuse.
 *
 * ULTIMATE MASTER (C-4): `current` is the fallback for non-finite
 * fields — leave the current value alone, never reset to the frozen
 * defaults. Callers that have a live config MUST pass it; the frozen
 * defaults are only the fallback when no live config exists.
 */
export function clampD2GateConfig(config: Partial<D2GateConfig> | undefined, current: D2GateConfig = DEFAULT_D2_GATE_CONFIG): D2GateConfig {
  const mod = typeof config?.modThresholdDb === 'number' && Number.isFinite(config.modThresholdDb)
    ? config.modThresholdDb
    : current.modThresholdDb;
  const lo = typeof config?.flatFftLo === 'number' && Number.isFinite(config.flatFftLo)
    ? config.flatFftLo
    : current.flatFftLo;
  const hi = typeof config?.flatFftHi === 'number' && Number.isFinite(config.flatFftHi)
    ? config.flatFftHi
    : current.flatFftHi;
  return {
    modThresholdDb: Math.min(3.0, Math.max(D2_MOD_THRESHOLD_DB, mod)),
    flatFftLo: Math.min(D2_FLAT_FFT_LO, Math.max(0.0001, lo)),
    flatFftHi: Math.min(0.3, Math.max(D2_FLAT_FFT_HI_MIN_CALIBRATED, hi)),
  };
}

/**
 * Warning (not a clamp) for a flatness upper edge below the
 * recommended 0.15. Returns null when the value is at/above the
 * recommended minimum or is not a number. The caller (client UI)
 * must show the returned text next to the control: a tighter bound
 * removes a few confusable false fires on recorded clips (Stream C:
 * FP 11/41 → 8/41 at hi 0.02793, TP still 28/28) but it can reject a
 * genuine voice — Ali's live "Hey Ali" read flatness 0.117, which
 * the 0.02793 bound rejects outright. The choice stays the user's;
 * this warning is the safeguard, not a silent clamp.
 */
export function d2FlatHiWarning(flatHi: unknown): string | null {
  if (typeof flatHi !== 'number' || !Number.isFinite(flatHi)) return null;
  if (flatHi >= D2_FLAT_FFT_HI_RECOMMENDED_MIN) return null;
  return `Tighter than recommended (below ${D2_FLAT_FFT_HI_RECOMMENDED_MIN}): this may reject your own voice — Ali's live “Hey Ali” measured flatness 0.117, which a bound of ${flatHi} would skip. On recorded clips it removes a few similar-phrase false fires (FP 11/41 → 8/41) without losing genuine detections (28/28), but live voices vary.`;
}

export interface D2GateDecision extends D2GateFeatures {
  /** True only when mod >= 2.153 AND flat_fft in [0.00304, 0.15]. */
  pass: boolean;
  /** Which half failed, for Admin display / diagnostics. */
  failedRule: 'modulation' | 'flatness' | 'both' | null;
}

/**
 * Modulation feature from the FILTERED 1 s window (16,000 samples).
 * Matches the offline Python: 10 ms RMS frames, dB via 20*log10 with a
 * 1e-18 floor inside the RMS (so a silent frame reads -180 dB, never
 * -Infinity), active = RMS dB > -42, population std over active frames.
 */
export function computeD2Modulation(filteredWindow: ArrayLike<number>): {
  modStdActiveDb: number;
  nActive: number;
} {
  const frameDb = new Float64Array(D2_FRAMES_PER_WINDOW);
  let nActive = 0;
  for (let f = 0; f < D2_FRAMES_PER_WINDOW; f++) {
    const base = f * D2_FRAME_SAMPLES;
    let sumSq = 0;
    for (let i = 0; i < D2_FRAME_SAMPLES; i++) {
      const v = filteredWindow[base + i] ?? 0;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / D2_FRAME_SAMPLES + 1e-18);
    const db = 20 * Math.log10(rms);
    frameDb[f] = db;
    if (db > D2_ACTIVE_RMS_DBFS) nActive++;
  }
  if (nActive < D2_MIN_ACTIVE_FRAMES) return { modStdActiveDb: 0, nActive };
  let mean = 0;
  for (let f = 0; f < D2_FRAMES_PER_WINDOW; f++) {
    if (frameDb[f] > D2_ACTIVE_RMS_DBFS) mean += frameDb[f];
  }
  mean /= nActive;
  let varSum = 0;
  for (let f = 0; f < D2_FRAMES_PER_WINDOW; f++) {
    if (frameDb[f] > D2_ACTIVE_RMS_DBFS) {
      const d = frameDb[f] - mean;
      varSum += d * d;
    }
  }
  return { modStdActiveDb: Math.sqrt(varSum / nActive), nActive };
}

/**
 * Spectral flatness from the MEAN power spectrum of the window's STFT
 * frames (257 bins, n_fft 512). Bin 0 is excluded, exactly as in the
 * offline evaluation; a 1e-18 floor matches the Python `+ 1e-18`.
 * Scale-invariant: a uniform gain on the spectrum cancels in the ratio.
 */
export function computeD2FlatFft(meanPowerSpectrum: ArrayLike<number>): number {
  // Bins 1..256 (257 bins total, bin 0 excluded).
  const n = meanPowerSpectrum.length - 1;
  if (n <= 0) return 0;
  let logSum = 0;
  let arithSum = 0;
  for (let k = 1; k < meanPowerSpectrum.length; k++) {
    const p = (meanPowerSpectrum[k] ?? 0) + 1e-18;
    logSum += Math.log(p);
    arithSum += p;
  }
  const geoMean = Math.exp(logSum / n);
  const arithMean = arithSum / n;
  if (!(arithMean > 0) || !Number.isFinite(geoMean)) return 0;
  return geoMean / arithMean;
}

/** Apply the D2 rule to already-computed features.
 * `config` defaults to the frozen constants; pass a live runtime
 * config to evaluate against adjusted bounds. One code path only. */
export function evaluateD2Gate(features: D2GateFeatures, config: D2GateConfig = DEFAULT_D2_GATE_CONFIG): D2GateDecision {
  const modPass = features.modStdActiveDb >= config.modThresholdDb;
  const flatPass =
    features.flatFft >= config.flatFftLo && features.flatFft <= config.flatFftHi;
  let failedRule: D2GateDecision['failedRule'] = null;
  if (!modPass && !flatPass) failedRule = 'both';
  else if (!modPass) failedRule = 'modulation';
  else if (!flatPass) failedRule = 'flatness';
  return { ...features, pass: modPass && flatPass, failedRule };
}

/**
 * One-call gate evaluation for a scoring tick: modulation from the
 * filtered 1 s window + flatness from the mean power spectrum that the
 * shared feature computation already produced for this window.
 * `config` defaults to the frozen constants (see evaluateD2Gate).
 *
 * §AM (Stream S3 — SPEED): `precomputed` lets a caller that already
 * computed the features for this window (e.g. the adapter's music
 * gate, which needs the same modulation + flatness on the same window)
 * pass them in instead of recomputing them — the decision is identical
 * by construction (same feature values into the same `evaluateD2Gate`
 * rule). When omitted, the features are computed here exactly as before.
 */
export function d2GateForWindow(
  filteredWindow: ArrayLike<number>,
  meanPowerSpectrum: ArrayLike<number>,
  config: D2GateConfig = DEFAULT_D2_GATE_CONFIG,
  precomputed?: D2GateFeatures,
): D2GateDecision {
  if (precomputed) return evaluateD2Gate(precomputed, config);
  const { modStdActiveDb, nActive } = computeD2Modulation(filteredWindow);
  const flatFft = computeD2FlatFft(meanPowerSpectrum);
  return evaluateD2Gate({ modStdActiveDb, flatFft, nActive }, config);
}

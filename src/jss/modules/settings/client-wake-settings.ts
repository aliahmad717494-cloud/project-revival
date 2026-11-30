// @ts-nocheck
/**
 * Client wake settings — the USER-facing smart wake controls (Stream A).
 *
 * This store is SEPARATE from Admin settings
 * (`admin-settings.ts`, key `ali-ai-voice-agent.admin-settings.v2`) and
 * from the general voice settings (`settings.ts`). Admin defaults must
 * NEVER overwrite these client settings unless explicitly requested:
 * nothing in this module reads or writes the Admin key, and nothing in
 * the Admin module reads or writes this key. Both stores can hold a
 * threshold at the same time; which one is live on the running
 * detector is decided by last-writer-wins in App.tsx (the effect that
 * runs last on a render wins — see the live-apply effect there), and
 * the adapter's `getAppliedConfig()` always shows the truth.
 *
 * Schema (versioned, migration-safe):
 *   - sensitivity 0–100 (default 50) — maps to the active provider's
 *     detection threshold (see `sensitivityToThreshold`).
 *   - noiseFilter 0–100 (default 50) — maps to the D2 pre-gate config
 *     (see `noiseFilterToD2Config`). D2 is Heed-only; on openWakeWord
 *     it has no effect.
 *   - phraseTolerance 0–100 (default 100, confirmation OFF) —
 *     confirmation strictness: after a stage-1 detection the adapter
 *     re-scores the end window and only auto-captures when the score
 *     meets the bar (see `toleranceToConfirmationBar`). 100% = no
 *     confirmation (stage-1 as-is). It does NOT recognise phrases and
 *     does NOT separate "Hey Ali" from "Hey Ollie"/"Hey Alley"/
 *     "Hey Ali Baba"/"Hey Alex" — measured, Stream D.
 *
 *     DEFAULT-CHANGE (Stream H, FINAL MASTER, 15 Nov 2026): the
 *     default was 75% (Stream D's recommendation, bar 0.6276) until
 *     Stream G measured the SHIPPED adapter: at 75% only 20/28
 *     genuine positives are detected — the adapter re-scores the
 *     window ending at trigger+350 ms, one tick later than Stream D's
 *     endFresh replay, and end-window scores collapse after the
 *     phrase ends. The default is therefore 100% (confirmation OFF),
 *     which reproduces the pre-master baseline exactly (28/28 TP,
 *     FP 11/41 non-alt / 18/50 incl. alt-phrase, latency ~385 ms).
 *     Confirmation stays available as an opt-in control with its
 *     measured cost stated in the UI and docs.
 *   - preset 'strict' | 'balanced' | 'responsive' | 'custom'
 *     (default 'balanced'). Any manual slider change flips the preset
 *     to 'custom'.
 *   - d2 { enabled, flatLo, flatHi, modThreshold } — the D2 config
 *     DERIVED from noiseFilter (stored explicitly so Admin can show
 *     the exact applied values). Its defaults are the frozen measured
 *     values (flatLo 0.00304, flatHi 0.15, modThreshold 2.153 dB).
 *   - d2Detached (v2, C-12/C-13) — true after a hand D2 edit. While
 *     detached, a noise-filter slider move does NOT re-derive (and
 *     silently discard) the hand-edited D2; the UI shows the slider
 *     as detached and offers a re-link (`relinkD2ToNoiseFilter()`).
 *   - vad (v2, design §5.3) — VAD / speech-gate thresholds.
 *   - confirmationBar (v2) — the end-window bar stored explicitly
 *     (derived from phraseTolerance) so applied-vs-selected can be exact.
 *
 * SAFETY FLOORS — re-scoped by Stream E (FINAL MASTER, 15 Nov 2026)
 * to resolve the conflict between Stream A's floor and Stream C's
 * measurement (see `d2-pregate.ts` and docs/STREAM-E-SMART-WAKE-CONTROLS.md):
 *   - modThreshold never below 2.153 dB (HARD — brown noise is rejected
 *     by modulation alone at flatHi 0.15);
 *   - flatLo never above 0.00304 (HARD — a genuine positive sits at 0.00307);
 *   - flatHi never below 0.02793 (HARD — the tightest MEASURED bound;
 *     Stream C: 28/28 TP, 8/41 FP, 0/21 non-speech FP). The old 0.15
 *     floor is now a WARNING, not a clamp: calibrated slider positions
 *     at 75% (hi 0.05) and 100% (hi 0.02793) pass through unclamped,
 *     and the UI must warn that they may reject the user's own voice
 *     (Ali's live voice read flatness 0.117, which 0.02793 rejects).
 *
 * ULTIMATE MASTER (design §3/§4.2): storage key is now
 * `ali-ai-voice-agent.client-wake-settings.v2`. Validation happens
 * ONCE, at entry (load / update) through `validation.ts`; `save`
 * persists exactly what was validated, never re-clamps silently
 * (C-11). Non-finite values keep the current value + warn, never
 * reset to frozen defaults (C-4/C-6). A newer-version store is
 * preserved under `<key>.preserved-v<n>` + warned, never silently
 * dropped (C-10).
 */
import {
  D2_FLAT_FFT_HI,
  D2_FLAT_FFT_HI_MIN_CALIBRATED,
  D2_FLAT_FFT_LO,
  D2_MOD_THRESHOLD_DB,
  d2FlatHiWarning,
  type D2GateConfig,
} from '../wake-word/d2-pregate';
import {
  DEFAULT_VAD_SETTINGS,
  outcomeValue,
  preserveNewerVersion,
  recordMigrationNotice,
  recordOutcomeNotices,
  recordValidationNotice,
  validateConfirmationBar,
  validateD2FlatHi,
  validateD2FlatLo,
  validateD2GateConfig,
  validateD2ModThreshold,
  validateSlider,
  validateVadSettings,
  type VadSettings,
} from './validation';

export { d2FlatHiWarning };
export type { VadSettings };

export const CLIENT_WAKE_SETTINGS_KEY = 'ali-ai-voice-agent.client-wake-settings.v2';
export const CLIENT_WAKE_SETTINGS_KEY_V1 = 'ali-ai-voice-agent.client-wake-settings.v1';
export const CLIENT_WAKE_SETTINGS_VERSION = 2;

export type WakePresetId = 'strict' | 'balanced' | 'responsive' | 'custom';

export interface ClientD2Settings {
  enabled: boolean;
  flatLo: number;
  flatHi: number;
  modThreshold: number;
}

export interface ClientWakeSettings {
  /** Schema version — bump when the shape changes; see load(). */
  v: number;
  /** 0–100. 50 = the tested default (Heed threshold 0.75, §AL). */
  sensitivity: number;
  /** 0–100. 50 = D2 at its frozen measured defaults. */
  noiseFilter: number;
  /** 0–100. 100 = confirmation OFF (the default since Stream H — see the module header). 75 = bar 0.6276, which on the shipped adapter detects only 20/28 genuine (Stream G). */
  phraseTolerance: number;
  preset: WakePresetId;
  /** D2 pre-gate config derived from noiseFilter (Heed only). */
  d2: ClientD2Settings;
  /**
   * True after a hand D2 edit (C-12/C-13). While detached, a
   * noise-filter slider move does NOT re-derive (and silently
   * discard) the hand-edited D2. Re-link with `relinkD2ToNoiseFilter()`.
   */
  d2Detached: boolean;
  /** VAD / speech-gate thresholds (design §5.3). */
  vad: VadSettings;
  /** End-window confirmation bar stored explicitly (null = OFF). Derived from phraseTolerance. */
  confirmationBar: number | null;
  /** ms since epoch of the last change, or null when never changed. */
  lastChangedAt: number | null;
}

/** Hard safety floors for the D2 config (see the module header). */
export const D2_SAFE_BOUNDS = {
  /** Modulation threshold: never below the frozen 2.153 dB. */
  modThresholdMin: D2_MOD_THRESHOLD_DB,
  modThresholdMax: 3.0,
  /** Flatness low edge: never above the frozen 0.00304. */
  flatLoMin: 0.0001,
  flatLoMax: D2_FLAT_FFT_LO,
  /**
   * Flatness high edge: never below the tightest MEASURED bound
   * 0.02793 (Stream E re-scope). 0.15 is the RECOMMENDED minimum —
   * see `d2FlatHiWarning()` — not a clamp.
   */
  flatHiMin: D2_FLAT_FFT_HI_MIN_CALIBRATED,
  flatHiMax: 0.3,
  /** Recommended minimum flatHi (warning threshold, not a clamp). */
  flatHiRecommendedMin: D2_FLAT_FFT_HI,
} as const;

/** The recommended defaults = the currently tested values. */
export const DEFAULT_CLIENT_WAKE_SETTINGS: ClientWakeSettings = {
  v: CLIENT_WAKE_SETTINGS_VERSION,
  sensitivity: 50,
  noiseFilter: 50,
  phraseTolerance: 100,
  preset: 'balanced',
  d2: {
    enabled: true,
    flatLo: D2_FLAT_FFT_LO,
    flatHi: D2_FLAT_FFT_HI,
    modThreshold: D2_MOD_THRESHOLD_DB,
  },
  d2Detached: false,
  vad: { ...DEFAULT_VAD_SETTINGS },
  confirmationBar: null,
  lastChangedAt: null,
};

function cloneDefaults(): ClientWakeSettings {
  return {
    ...DEFAULT_CLIENT_WAKE_SETTINGS,
    d2: { ...DEFAULT_CLIENT_WAKE_SETTINGS.d2 },
    vad: { ...DEFAULT_CLIENT_WAKE_SETTINGS.vad },
  };
}

/* ------------------------------------------------------------------ */
/* Slider -> detector mappings (pure functions, no storage).           */
/* ------------------------------------------------------------------ */

/**
 * Piecewise-linear interpolation through measured anchors
 * `[[x0, y0], [x1, y1], …]` (x ascending). Outside the end anchors
 * the end values hold (no extrapolation). Used by the calibrated
 * slider mappings below so the anchors ARE the mapping.
 */
export function piecewiseLinear(x: number, anchors: ReadonlyArray<readonly [number, number]>): number {
  if (anchors.length === 0) return 0;
  if (x <= anchors[0]![0]) return anchors[0]![1];
  for (let i = 1; i < anchors.length; i++) {
    const [x0, y0] = anchors[i - 1]!;
    const [x1, y1] = anchors[i]!;
    if (x <= x1) {
      if (x1 === x0) return y1;
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return anchors[anchors.length - 1]![1];
}

/**
 * Sensitivity (0–100) -> Heed detection threshold, MEASURED anchors
 * (Stream B, real adapter, 17 thresholds x 69 clips, D2 ON; §AL
 * re-anchored 21 Nov 2026 because any speech near the phone was
 * waking it — the default threshold moved from 0.617 to 0.75; the
 * trigger stays at 2 frames because trigger 3 was probed live and
 * REJECTED — it loses genuine positives, 27/28 at 0.617–0.70 and
 * 26/28 at 0.75 — see heed-adapter.ts):
 *   0% -> 0.80 (TP 28/28, FP 10/41, onset 436.8 ms)
 *   25% -> 0.775 (TP 28/28, FP 10/41 — PROVEN, not measured directly:
 *     TP stays perfect for any threshold below the weakest
 *     positive's exact ceiling 0.8209, and FP is monotone
 *     non-increasing in threshold with FP(0.75) = FP(0.80) = 10,
 *     so FP(0.775) = 10)
 *   50% -> 0.75 (28/28, FP 10) — the §AL default: the sweep report's
 *     own "safer strict point" (margin 0.071 below the 0.8209
 *     ceiling; 0.80 keeps 28/28 too but with only 0.021 margin, and
 *     0.85 loses two genuine positives)
 *   75% -> 0.50 (28/28, FP 12)
 *   100% -> 0.10 (28/28, FP 17)
 * Non-speech FP is 0/21 at EVERY threshold (D2 blocks all non-speech
 * windows; 0 model evals). Below 0.85 no positive is ever lost or
 * gained; changes are other-speech only. Confusables fire at every
 * threshold <= 0.90. Higher sensitivity therefore increases
 * other-speech false activations, never non-speech ones.
 *
 * The old 0.617 default sat only 0.016 above the nearest
 * other-speech ceiling (neg-piper-norman-speech 0.6011) — a hair's
 * breadth from one more false alarm. The new 0.75 default sits
 * above the other-speech ceilings that 0.617 admitted.
 *
 * openWakeWord anchors: the OWW default is 0.5 at sensitivity 50;
 * the 0 / 100 ends (0.70 / 0.30) are UNCALIBRATED initial values —
 * no OWW threshold sweep has been run. Other providers fall back to
 * the Heed mapping (their adapters ignore the value or have no live
 * detector).
 */
export const HEED_SENSITIVITY_ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [0, 0.8],
  [25, 0.775],
  [50, 0.75],
  [75, 0.5],
  [100, 0.1],
] as const;

export function sensitivityToThreshold(
  sensitivity: number,
  providerId: 'heed' | 'openwakeword' | 'porcupine' | 'none',
): number {
  const s = clampSlider(sensitivity);
  if (providerId === 'openwakeword') {
    // UNCALIBRATED — see the doc comment above.
    if (s <= 50) return 0.7 - (s / 50) * (0.7 - 0.5);
    return 0.5 - ((s - 50) / 50) * (0.5 - 0.3);
  }
  // Heed (and fallback): piecewise-linear through the MEASURED anchors.
  return piecewiseLinear(s, HEED_SENSITIVITY_ANCHORS);
}

/**
 * Noise filter (0–100) -> D2 pre-gate config (Heed only). MEASURED
 * anchors (Stream C, real adapter, 54 gated configs + bypass,
 * threshold 0.617, 69 clips). The mapping is NONLINEAR / stepwise —
 * a linear interpolation would be wrong (it would predict FP ~18 at
 * 25%; the measured value is 11):
 *   0%   = gate OFF (TP 28/28, FP 26/41, non-speech FP 15/21 — the
 *          whole non-speech safety gain is lost when the gate is off)
 *   25%  = (lo 0.0005, hi 0.30, mod 2.153) — FP 11/41, ns 0/21
 *   50%  = frozen defaults (0.00304, 0.15, 2.153) — FP 11/41, ns 0/21
 *   75%  = (0.00304, 0.05, 2.153) — FP 11/41, ns 0/21
 *   100% = (0.00304, 0.02793, 2.153) — FP 8/41, ns 0/21
 * The lo and mod axes were INERT in the swept ranges (lo 0.0005–
 * 0.00304, mod 2.153–3.0 changed nothing); mod stays at the frozen
 * 2.153 at every level and is a HARD floor, never weakened. Between
 * 25% and 75% the behaviour is FLAT on recorded clips (FP 11/41 at
 * every measured point in that range) — the values between anchors
 * are interpolated linearly, but that interpolation is NOT a
 * measured point, only a smooth path between measured plateaus.
 * At 0% the gate is disabled (`enabled: false`); the stored bounds
 * are the frozen defaults so re-enabling restores them.
 *
 * WARNING: 75% (hi 0.05) and 100% (hi 0.02793) are below the
 * recommended 0.15 — Ali's live voice read flatness 0.117, which
 * 0.02793 rejects. The UI must show `d2FlatHiWarning()` there.
 */
export const NOISE_FILTER_ANCHORS: ReadonlyArray<readonly [number, number, number]> = [
  // [noiseFilter %, flatLo, flatHi] — modThreshold is 2.153 at every anchor.
  [25, 0.0005, 0.3],
  [50, D2_FLAT_FFT_LO, D2_FLAT_FFT_HI],
  [75, D2_FLAT_FFT_LO, 0.05],
  [100, D2_FLAT_FFT_LO, D2_FLAT_FFT_HI_MIN_CALIBRATED],
] as const;

export function noiseFilterToD2Config(noiseFilter: number): ClientD2Settings {
  const f = clampSlider(noiseFilter);
  if (f === 0) {
    // Gate OFF — measured consequence: non-speech FP 15/21 (vs 0/21
    // gated). The stored bounds are the frozen defaults so turning
    // the filter back up restores the gate exactly.
    return { enabled: false, flatLo: D2_FLAT_FFT_LO, flatHi: D2_FLAT_FFT_HI, modThreshold: D2_MOD_THRESHOLD_DB };
  }
  const loAnchors = NOISE_FILTER_ANCHORS.map(([x, lo]) => [x, lo] as const);
  const hiAnchors = NOISE_FILTER_ANCHORS.map(([x, , hi]) => [x, hi] as const);
  return {
    enabled: true,
    flatLo: clampD2FlatLo(piecewiseLinear(f, loAnchors)),
    flatHi: clampD2FlatHi(piecewiseLinear(f, hiAnchors)),
    modThreshold: D2_MOD_THRESHOLD_DB,
  };
}

/**
 * Phrase tolerance (0–100) -> end-window confirmation bar, MEASURED.
 * Tolerance is CONFIRMATION STRICTNESS before auto-capture, not phrase
 * recognition. The bar mapping itself is unchanged; what changed in
 * Stream H (FINAL MASTER, 15 Nov 2026) is which numbers the bars
 * actually produce ON THE SHIPPED ADAPTER (Stream G, real adapter,
 * 78 clips — see tests/audio/final-master-matrix/FINAL-MASTER-TEST-REPORT.md):
 *
 *   Tolerance | Bar    | Adapter TP (thr 0.617, D2 defaults) | FP (non-alt / incl. alt)
 *   100%      | OFF    | 28/28                             | 11/41 / 18/50
 *   75%       | 0.6276 | 20/28                             | 5/41 / 8/50
 *   50%       | 0.65   | 19/28                             | 5/41 / 8/50
 *   25%       | 0.70   | NOT measured on the adapter at thr 0.617/D2 defaults
 *   0%        | 0.80   | NOT measured on the adapter at thr 0.617/D2 defaults
 *
 * Stream D's table (22/22 TP at bar 0.6276, 21/22 at 0.70, 19/22 at
 * 0.80) was measured on its endFresh variant — a fresh preprocessor
 * scoring the window [onset−350 ms, onset+650 ms] — which the adapter
 * does NOT implement. The adapter re-scores the 1 s window ending at
 * the first tick ≥ trigger+350 ms, roughly one 100 ms tick later, and
 * end-window scores collapse after the phrase ends (arctic-quiet
 * 0.780→0.601, ryan-fast 0.467→0.120, lessac-weather 0.740→0.560).
 * Do NOT quote Stream D's TP numbers for the shipped adapter. The
 * 25%/0% rows above are endFresh-only numbers and must not be
 * presented as adapter behaviour until measured. Re-timing the
 * confirmation to Stream D's exact window is a future option, not
 * attempted here (see docs/SMART-WAKE-WORD-CONTROLS.md §7).
 *
 * Returns null at 100% (confirmation disabled — the adapter confirms
 * immediately, exactly as today). Between anchors the bar is
 * interpolated linearly; the anchors are the measured points.
 *
 * What it DOES: removes the other-speech false fires (Really and the
 * similar-phrase clips score 0.28–0.47 on the end window, below every
 * bar — other-speech FP 3 → 0). What it does NOT do: separate
 * confusables — genuine "Hey Ali" end-window scores (0.672–0.987)
 * overlap confusable scores (0.718–0.976) with margin −0.304, so
 * "Hey Ollie" / "Hey Alley" / "Hey Ali Baba" / "Hey Alex" still
 * confirm at every bar up to 0.80, and 0.80 loses three genuine
 * positives to drop two "Alex" clips. The UI must say this plainly:
 * this control does NOT recognise phrases.
 *
 * Cost: confirmation re-scores the end window ~350 ms after stage-1,
 * so total onset → confirmed detection is ~700–800 ms (vs ~415 ms
 * stage-1 only), AND on the shipped adapter it loses genuine
 * positives (8 at bar 0.6276, 9 at bar 0.65). Default 100%
 * (confirmation OFF) since Stream H — Stream D's 75% recommendation
 * is superseded by Stream G's measurement.
 */
export const TOLERANCE_CONFIRMATION_ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [0, 0.8],
  [25, 0.7],
  [50, 0.65],
  [75, 0.6276],
  [100, 0.617],
] as const;

export function toleranceToConfirmationBar(tolerance: number): number | null {
  const t = clampSlider(tolerance);
  if (t >= 100) return null; // confirmation OFF
  return piecewiseLinear(t, TOLERANCE_CONFIRMATION_ANCHORS);
}

/**
 * Phrase tolerance (0–100) -> the intended phrase-match mode.
 * @deprecated Kept for callers that still describe tolerance as a
 * mode; the live behaviour is the confirmation bar from
 * `toleranceToConfirmationBar()` (Stream E). The mode no longer
 * drives any detection path.
 *   - 'exact': only the registered phrase itself triggers.
 *   - 'close': the phrase plus close registered variants.
 *   - 'lenient': the phrase plus looser registered variants.
 */
export function phraseToleranceMode(tolerance: number): 'exact' | 'close' | 'lenient' {
  const t = clampSlider(tolerance);
  if (t < 34) return 'exact';
  if (t < 67) return 'close';
  return 'lenient';
}

/* ------------------------------------------------------------------ */
/* Presets                                                             */
/* ------------------------------------------------------------------ */

export interface WakePresetDefinition {
  id: WakePresetId;
  label: string;
  description: string;
  /** Slider values the preset sets (d2 is derived from noiseFilter). */
  values: { sensitivity: number; noiseFilter: number; phraseTolerance: number };
}

/**
 * Preset definitions — re-derived by Stream E (FINAL MASTER) from the
 * CORRECTED anchor tables (Stream B sensitivity, Stream C noise,
 * Stream D tolerance) and CORRECTED by Stream H (15 Nov 2026) from
 * Stream G's real-adapter matrix (78 clips, 8 cells — see
 * tests/audio/final-master-matrix/FINAL-MASTER-TEST-REPORT.md).
 * Every preset value is a measured anchor, not an initial guess.
 * TP is over 28 genuine positives; FP over 50 negatives (8
 * confusable + 12 other-speech + 21 non-speech + 9 alt-phrase);
 * latency is onset→activation mean. All recorded-clip results,
 * not live-mic results.
 *
 * Strict (25/75/25): threshold 0.775 (§AL anchor — the matrix
 *   'strict' cell below was measured at the old 0.70 anchor),
 *   D2 hi 0.05 (warns: below the 0.15 recommended minimum),
 *   confirmation bar 0.70. MEASURED (at 0.70): 16/28 TP, FP 6/50,
 *   latency ~859 ms. It trades 12 genuine positives for 2 fewer FP
 *   vs Balanced — it buys almost nothing. Its losses are all
 *   confirmation rejections (end-window 0.633–0.695 vs bar 0.70),
 *   not threshold/D2 — the threshold move 0.70 -> 0.775 alone keeps
 *   28/28, so Strict stays lossy because of its confirmation bar.
 * Balanced (50/50/100): the tested defaults — threshold 0.75 (§AL),
 *   D2 at its frozen values, confirmation OFF. MEASURED (at 0.617):
 *   28/28 TP, FP 18/50 (11/41 over non-alt negatives), non-speech
 *   FP 0/21, latency ~385 ms — exactly the pre-master baseline.
 *   (Was 50/50/75 with bar 0.6276 until Stream G proved the shipped
 *   adapter detects only 20/28 at that bar; see the module header.)
 *   At the §AL threshold 0.75 the 69-clip sweep measures 28/28 TP,
 *   FP 10/41, non-speech FP 0/21 — the same TP with one fewer
 *   other-speech false fire than 0.617.
 * Responsive (75/25/100): threshold 0.50, D2 at its weakest measured
 *   gated config (lo 0.0005, hi 0.30), confirmation OFF. MEASURED:
 *   28/28 TP, FP 22/50, latency ~340 ms — easiest to trigger, with
 *   the most other-speech false fires.
 *
 * For reference, the unmeasured-on-adapter extremes from the same
 * matrix: extreme-0 (0/0/0) → 12/28 TP, FP 4/50, ~816 ms;
 * extreme-100 (100/100/100) → 28/28 TP, FP 20/50, ~274 ms.
 */
export const WAKE_PRESETS: Record<Exclude<WakePresetId, 'custom'>, WakePresetDefinition> = {
  strict: {
    id: 'strict',
    label: 'Strict',
    description: 'Fewer false triggers — needs a clearer, closer “Hey Ali”. Threshold 0.775.',
    values: { sensitivity: 25, noiseFilter: 75, phraseTolerance: 25 },
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'The tested defaults — 28/28 genuine detection, 0/21 non-speech false fires, confirmation off.',
    values: { sensitivity: 50, noiseFilter: 50, phraseTolerance: 100 },
  },
  responsive: {
    id: 'responsive',
    label: 'Responsive',
    description: 'Easier to trigger — catches quieter or farther “Hey Ali”, with more false triggers.',
    values: { sensitivity: 75, noiseFilter: 25, phraseTolerance: 100 },
  },
};

/**
 * Slider values for a preset id (C-14 fix). 'custom' has no fixed
 * values — it returns the CURRENT stored sliders (or the explicitly
 * passed `current` sliders), never the Balanced sliders: resolving
 * 'custom' as Balanced silently installed Balanced values on every
 * code path that asked "what does the current preset mean?".
 */
export function presetValues(
  preset: WakePresetId,
  current?: { sensitivity: number; noiseFilter: number; phraseTolerance: number },
): { sensitivity: number; noiseFilter: number; phraseTolerance: number } {
  if (preset === 'custom') {
    const s = current ?? loadClientWakeSettings();
    return { sensitivity: s.sensitivity, noiseFilter: s.noiseFilter, phraseTolerance: s.phraseTolerance };
  }
  return { ...WAKE_PRESETS[preset].values };
}

/** The concrete detector parameters a set of slider values resolves to (for display / apply). */
export function slidersToAppliedConfig(
  values: { sensitivity: number; noiseFilter: number; phraseTolerance: number },
  providerId: 'heed' | 'openwakeword' | 'porcupine' | 'none',
): {
  threshold: number;
  d2: ClientD2Settings;
  phraseMode: 'exact' | 'close' | 'lenient';
  /** End-window confirmation bar, or null when confirmation is OFF (tolerance 100%). */
  confirmationBar: number | null;
} {
  return {
    threshold: sensitivityToThreshold(values.sensitivity, providerId),
    d2: noiseFilterToD2Config(values.noiseFilter),
    phraseMode: phraseToleranceMode(values.phraseTolerance),
    confirmationBar: toleranceToConfirmationBar(values.phraseTolerance),
  };
}

/** The concrete detector parameters a NAMED preset resolves to (for display / apply). */
export function presetToAppliedConfig(preset: Exclude<WakePresetId, 'custom'>, providerId: 'heed' | 'openwakeword' | 'porcupine' | 'none'): {
  threshold: number;
  d2: ClientD2Settings;
  phraseMode: 'exact' | 'close' | 'lenient';
  confirmationBar: number | null;
} {
  return slidersToAppliedConfig(WAKE_PRESETS[preset].values, providerId);
}

/* ------------------------------------------------------------------ */
/* Clamps — numeric legacy wrappers delegating to validation.ts        */
/* (design §3.3). Prefer the `validate*` outcomes for new code; these  */
/* exist for call sites that still expect a number, and they record    */
/* their warnings/rejections in the notice queue — never silently.     */
/* ------------------------------------------------------------------ */

/** Slider clamp: 0–100, rounded. Non-numbers keep `current` + warn (C-5) — never silently install 50. */
export function clampSlider(value: unknown, current = 50): number {
  return outcomeValue('client.sensitivity', validateSlider(value, current));
}

/** D2 modulation clamp — never below the frozen 2.153 dB (Tier B, enforced + announced). */
export function clampD2ModThreshold(value: unknown, current: number = D2_MOD_THRESHOLD_DB): number {
  return outcomeValue('client.d2.modThreshold', validateD2ModThreshold(value, current));
}

/** D2 flatness-high clamp — never below the tightest MEASURED bound 0.02793 (Tier B; 0.15 is a warning, not a clamp — see `d2FlatHiWarning`). */
export function clampD2FlatHi(value: unknown, current: number = D2_FLAT_FFT_HI): number {
  return outcomeValue('client.d2.flatHi', validateD2FlatHi(value, current));
}

/** D2 flatness-low clamp — never above the frozen 0.00304 (Tier B). */
export function clampD2FlatLo(value: unknown, current: number = D2_FLAT_FFT_LO): number {
  return outcomeValue('client.d2.flatLo', validateD2FlatLo(value, current));
}

/**
 * Clamp a stored D2 block to the safety floors (all fields).
 * Non-finite fields and contradictory bands reject the whole block
 * and keep `current` (Tier C). `enabled: false` keeps the bounds
 * as-is (they are the restore point, not live).
 */
export function clampClientD2(d2: Partial<ClientD2Settings> | undefined, current: ClientD2Settings = { ...DEFAULT_CLIENT_WAKE_SETTINGS.d2 }): ClientD2Settings {
  const enabled = typeof d2?.enabled === 'boolean' ? d2.enabled : current.enabled;
  const gate: D2GateConfig = {
    modThresholdDb: d2?.modThreshold ?? current.modThreshold,
    flatFftLo: d2?.flatLo ?? current.flatLo,
    flatFftHi: d2?.flatHi ?? current.flatHi,
  };
  const outcome = validateD2GateConfig(d2 === undefined ? undefined : gate, {
    modThresholdDb: current.modThreshold,
    flatFftLo: current.flatLo,
    flatFftHi: current.flatHi,
  }, enabled);
  if (!outcome.ok) {
    recordOutcomeNotices('client.d2', outcome);
    return { ...current };
  }
  recordOutcomeNotices('client.d2', outcome);
  return {
    enabled,
    flatLo: outcome.value.flatFftLo,
    flatHi: outcome.value.flatFftHi,
    modThreshold: outcome.value.modThresholdDb,
  };
}

/** Client D2 settings -> the adapter's runtime D2 config shape. */
export function clientD2ToGateConfig(d2: ClientD2Settings): D2GateConfig {
  return { modThresholdDb: d2.modThreshold, flatFftLo: d2.flatLo, flatFftHi: d2.flatHi };
}

/* ------------------------------------------------------------------ */
/* Store: load / save / subscribe / update / presets / reset.          */
/* ------------------------------------------------------------------ */

let memoryFallback: ClientWakeSettings | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((l) => l());
}

export function subscribeClientWakeSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate a parsed record (v1 or v2 shape) into v2 client wake
 * settings. Missing fields are filled from the defaults / derived
 * values (initialisation, not correction). Present-but-invalid fields
 * go through the §3 validators with the previous good value as
 * `current`; warnings/rejections are recorded in the notice queue.
 * Unknown keys are stripped.
 */
function validateParsedClientWake(parsed: Record<string, unknown>, previous: ClientWakeSettings | null): ClientWakeSettings {
  const prev = previous ?? cloneDefaults();
  const out = cloneDefaults();

  const preset: WakePresetId =
    parsed.preset === 'strict' || parsed.preset === 'balanced' || parsed.preset === 'responsive' || parsed.preset === 'custom'
      ? parsed.preset
      : 'custom';
  if (parsed.preset !== undefined && preset === 'custom' && parsed.preset !== 'custom') {
    recordValidationNotice({
      kind: 'warning',
      field: 'client.preset',
      message: `Stored preset ${JSON.stringify(parsed.preset)} is unknown — keeping the sliders as a custom preset.`,
      applied: 'custom',
    });
  }
  out.preset = preset;

  // Sliders present -> keep them (validated); absent -> the named
  // preset's values, or the balanced defaults for 'custom'.
  const presetDefaults = preset === 'custom' ? DEFAULT_CLIENT_WAKE_SETTINGS : { ...DEFAULT_CLIENT_WAKE_SETTINGS, ...WAKE_PRESETS[preset].values };
  const sliderField = (key: 'sensitivity' | 'noiseFilter' | 'phraseTolerance'): number => {
    if (parsed[key] === undefined) return previous ? prev[key] : presetDefaults[key];
    const outcome = validateSlider(parsed[key], previous ? prev[key] : presetDefaults[key]);
    recordOutcomeNotices(`client.${key}`, outcome);
    return outcome.ok ? outcome.value : outcome.keptValue;
  };
  out.sensitivity = sliderField('sensitivity');
  out.noiseFilter = sliderField('noiseFilter');
  out.phraseTolerance = sliderField('phraseTolerance');

  // d2 present -> keep it (validated to the safety floors); absent ->
  // derive it from the (possibly migrated) noiseFilter.
  if (parsed.d2 !== undefined && isRecord(parsed.d2)) {
    const enabled = typeof parsed.d2.enabled === 'boolean' ? parsed.d2.enabled : prev.d2.enabled;
    const outcome = validateD2GateConfig(
      {
        modThresholdDb: parsed.d2.modThreshold as number | undefined,
        flatFftLo: parsed.d2.flatLo as number | undefined,
        flatFftHi: parsed.d2.flatHi as number | undefined,
      },
      { modThresholdDb: prev.d2.modThreshold, flatFftLo: prev.d2.flatLo, flatFftHi: prev.d2.flatHi },
      enabled,
    );
    recordOutcomeNotices('client.d2', outcome);
    out.d2 = outcome.ok
      ? { enabled, flatLo: outcome.value.flatFftLo, flatHi: outcome.value.flatFftHi, modThreshold: outcome.value.modThresholdDb }
      : { ...prev.d2 };
  } else {
    if (parsed.d2 !== undefined) {
      recordValidationNotice({
        kind: 'rejected',
        field: 'client.d2',
        message: 'Stored D2 block is not an object — deriving D2 from the noise filter instead.',
        applied: 'derived from noiseFilter',
      });
    }
    out.d2 = noiseFilterToD2Config(out.noiseFilter);
  }

  out.d2Detached = typeof parsed.d2Detached === 'boolean' ? parsed.d2Detached : false;

  if (parsed.vad === undefined) {
    out.vad = { ...prev.vad };
  } else if (isRecord(parsed.vad)) {
    const outcome = validateVadSettings(parsed.vad as Partial<VadSettings>, prev.vad);
    recordOutcomeNotices('client.vad', outcome);
    out.vad = outcome.ok ? outcome.value : outcome.keptValue;
  } else {
    recordValidationNotice({
      kind: 'rejected',
      field: 'client.vad',
      message: 'Stored VAD block is not an object — keeping the previous VAD settings.',
      applied: 'previous VAD settings',
    });
    out.vad = { ...prev.vad };
  }

  // confirmationBar stored explicitly in v2; absent (v1) -> derive from tolerance.
  const derivedBar = toleranceToConfirmationBar(out.phraseTolerance);
  if (parsed.confirmationBar === undefined) {
    out.confirmationBar = derivedBar;
  } else {
    const outcome = validateConfirmationBar(parsed.confirmationBar, derivedBar);
    recordOutcomeNotices('client.confirmationBar', outcome);
    out.confirmationBar = outcome.ok ? outcome.value : outcome.keptValue;
  }

  out.lastChangedAt = typeof parsed.lastChangedAt === 'number' ? parsed.lastChangedAt : null;
  return out;
}

function writeClientWake(next: ClientWakeSettings): void {
  try {
    localStorage.setItem(CLIENT_WAKE_SETTINGS_KEY, JSON.stringify({ ...next, v: CLIENT_WAKE_SETTINGS_VERSION }));
  } catch {
    memoryFallback = { ...next, d2: { ...next.d2 }, vad: { ...next.vad } };
  }
  notify();
}

/**
 * Load the client wake settings.
 *
 * Migration-safe:
 *   - no key yet -> defaults (fresh install);
 *   - corrupt JSON / non-object -> warn + keep the previous in-memory
 *     value if one exists, else defaults;
 *   - older shape (no `v`, missing fields) -> v1 migration: the stored
 *     sliders are kept, every missing field is filled from the defaults
 *     and all numbers are validated (including the D2 safety floors);
 *     `d2Detached` starts false, `vad` starts at its defaults,
 *     `confirmationBar` is derived from the stored tolerance;
 *   - unknown future version (`v` > current) -> the raw JSON is
 *     preserved under `<key>.preserved-v<n>`, a warning is recorded,
 *     and defaults load — the newer store is never silently dropped.
 * A stored `preset: 'custom'` keeps its sliders; a stored named preset
 * keeps its sliders too (presets are applied, not re-derived, on load
 * — the sliders are the truth).
 */
export function loadClientWakeSettings(): ClientWakeSettings {
  try {
    const rawV2 = localStorage.getItem(CLIENT_WAKE_SETTINGS_KEY);
    if (rawV2) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawV2);
      } catch {
        recordValidationNotice({
          kind: 'rejected',
          field: CLIENT_WAKE_SETTINGS_KEY,
          message: 'Stored client wake settings are corrupt JSON — keeping the previous in-memory value, or defaults.',
          applied: memoryFallback ? 'previous in-memory value' : 'defaults',
        });
        return memoryFallback ? { ...memoryFallback, d2: { ...memoryFallback.d2 }, vad: { ...memoryFallback.vad } } : cloneDefaults();
      }
      if (!isRecord(parsed)) {
        recordValidationNotice({
          kind: 'rejected',
          field: CLIENT_WAKE_SETTINGS_KEY,
          message: 'Stored client wake settings are corrupt (not an object) — keeping the previous in-memory value, or defaults.',
          applied: memoryFallback ? 'previous in-memory value' : 'defaults',
        });
        return memoryFallback ? { ...memoryFallback, d2: { ...memoryFallback.d2 }, vad: { ...memoryFallback.vad } } : cloneDefaults();
      }
      if (typeof parsed.v === 'number' && parsed.v > CLIENT_WAKE_SETTINGS_VERSION) {
        preserveNewerVersion(CLIENT_WAKE_SETTINGS_KEY, rawV2, parsed.v);
        return cloneDefaults();
      }
      return validateParsedClientWake(parsed, memoryFallback);
    }
    const rawV1 = localStorage.getItem(CLIENT_WAKE_SETTINGS_KEY_V1);
    if (rawV1) {
      try {
        const parsedV1: unknown = JSON.parse(rawV1);
        if (isRecord(parsedV1)) {
          const migrated = validateParsedClientWake(parsedV1, memoryFallback);
          recordMigrationNotice('client-wake', 1, 2, 'Hand-edited D2 starts linked (d2Detached false); VAD starts at defaults.');
          writeClientWake(migrated);
          return migrated;
        }
      } catch {
        recordValidationNotice({
          kind: 'rejected',
          field: CLIENT_WAKE_SETTINGS_KEY_V1,
          message: 'Stored v1 client wake settings are corrupt JSON — keeping the previous in-memory value, or defaults.',
          applied: memoryFallback ? 'previous in-memory value' : 'defaults',
        });
        return memoryFallback ? { ...memoryFallback, d2: { ...memoryFallback.d2 }, vad: { ...memoryFallback.vad } } : cloneDefaults();
      }
    }
    return cloneDefaults();
  } catch {
    return memoryFallback ? { ...memoryFallback, d2: { ...memoryFallback.d2 }, vad: { ...memoryFallback.vad } } : cloneDefaults();
  }
}

/**
 * Persist exactly what was validated — never re-clamp silently (C-11).
 * Validation happens once, at the entry point (load / update /
 * preset / D2 edit); save is the verbatim persist step.
 */
export function saveClientWakeSettings(next: ClientWakeSettings): void {
  writeClientWake({ ...next, v: CLIENT_WAKE_SETTINGS_VERSION, d2: { ...next.d2 }, vad: { ...next.vad } });
}

/**
 * Apply a partial update. A manual slider change flips the preset to
 * 'custom'. A noise-filter move re-derives the stored d2 from the new
 * value — UNLESS the D2 is detached (hand-edited, C-12): then the
 * hand-edited D2 is preserved and a notice records the detachment, so
 * the slider move never silently discards it. An explicit `d2` patch
 * is a hand edit: validated, stored, and marks the D2 detached (C-13).
 * `preset` in the patch is only honoured via `applyClientWakePreset()`
 * — passing one here is ignored so a slider change can never silently
 * re-apply a named preset. A changed phraseTolerance re-derives the
 * stored confirmationBar.
 */
export function updateClientWakeSettings(patch: Partial<Omit<ClientWakeSettings, 'preset' | 'v' | 'lastChangedAt'>>): ClientWakeSettings {
  const current = loadClientWakeSettings();
  const next: ClientWakeSettings = { ...current, d2: { ...current.d2 }, vad: { ...current.vad } };

  const applySlider = (key: 'sensitivity' | 'noiseFilter' | 'phraseTolerance'): boolean => {
    if (typeof patch[key] !== 'number') return false;
    const outcome = validateSlider(patch[key], current[key]);
    recordOutcomeNotices(`client.${key}`, outcome);
    next[key] = outcome.ok ? outcome.value : outcome.keptValue;
    return true;
  };
  const sensitivityChanged = applySlider('sensitivity');
  const noiseChanged = applySlider('noiseFilter');
  const toleranceChanged = applySlider('phraseTolerance');
  const sliderChanged = sensitivityChanged || noiseChanged || toleranceChanged;
  if (sliderChanged) next.preset = 'custom';

  if (patch.vad !== undefined) {
    const outcome = validateVadSettings(patch.vad, current.vad);
    recordOutcomeNotices('client.vad', outcome);
    next.vad = outcome.ok ? outcome.value : outcome.keptValue;
  }

  if (patch.confirmationBar !== undefined) {
    const outcome = validateConfirmationBar(patch.confirmationBar, current.confirmationBar);
    recordOutcomeNotices('client.confirmationBar', outcome);
    next.confirmationBar = outcome.ok ? outcome.value : outcome.keptValue;
  } else if (toleranceChanged) {
    next.confirmationBar = toleranceToConfirmationBar(next.phraseTolerance);
  }

  // Explicit re-link request wins over the detached flag.
  const explicitRelink = patch.d2Detached === false && patch.d2 === undefined;
  if (patch.d2 !== undefined) {
    const enabled = typeof patch.d2.enabled === 'boolean' ? patch.d2.enabled : current.d2.enabled;
    const outcome = validateD2GateConfig(
      {
        modThresholdDb: patch.d2.modThreshold,
        flatFftLo: patch.d2.flatLo,
        flatFftHi: patch.d2.flatHi,
      },
      { modThresholdDb: current.d2.modThreshold, flatFftLo: current.d2.flatLo, flatFftHi: current.d2.flatHi },
      enabled,
    );
    recordOutcomeNotices('client.d2', outcome);
    if (outcome.ok) {
      next.d2 = { enabled, flatLo: outcome.value.flatFftLo, flatHi: outcome.value.flatFftHi, modThreshold: outcome.value.modThresholdDb };
    }
    next.d2Detached = patch.d2Detached === false ? false : true;
    if (patch.d2Detached === false) next.d2 = noiseFilterToD2Config(next.noiseFilter);
  } else if (explicitRelink || (noiseChanged && !current.d2Detached)) {
    next.d2 = noiseFilterToD2Config(next.noiseFilter);
    next.d2Detached = false;
  } else if (noiseChanged && current.d2Detached) {
    // C-12: the hand-edited D2 survives the slider move. The slider
    // itself moves (it is the user's new position); only the D2
    // derivation is skipped, and the detachment is announced.
    recordValidationNotice({
      kind: 'info',
      field: 'client.d2',
      message: `Noise filter moved to ${next.noiseFilter}% but the hand-edited D2 was kept (detached). Use “Re-link D2 to noise filter” to derive D2 from the slider again.`,
      applied: `flatHi ${current.d2.flatHi}`,
    });
    next.d2Detached = true;
  }
  if (patch.d2Detached === true && patch.d2 === undefined) next.d2Detached = true;

  next.lastChangedAt = Date.now();
  saveClientWakeSettings(next);
  return next;
}

/** Apply a named preset (sets the sliders + derived d2, marks the preset, re-links D2). */
export function applyClientWakePreset(preset: Exclude<WakePresetId, 'custom'>): ClientWakeSettings {
  const values = WAKE_PRESETS[preset].values;
  const next: ClientWakeSettings = {
    v: CLIENT_WAKE_SETTINGS_VERSION,
    sensitivity: values.sensitivity,
    noiseFilter: values.noiseFilter,
    phraseTolerance: values.phraseTolerance,
    preset,
    d2: noiseFilterToD2Config(values.noiseFilter),
    d2Detached: false,
    vad: { ...loadClientWakeSettings().vad },
    confirmationBar: toleranceToConfirmationBar(values.phraseTolerance),
    lastChangedAt: Date.now(),
  };
  saveClientWakeSettings(next);
  return next;
}

/**
 * Apply a MANUAL D2 edit from the client UI (Stream E). The D2
 * values are validated through `validateD2GateConfig` (Tier B floors
 * enforced + announced, Tier C rejects a contradictory band or a
 * non-finite field and keeps the current D2) and the preset flips to
 * 'custom' — a hand-edited gate is, by definition, not a named preset.
 * The edit sets `d2Detached: true` (C-13): the noise-filter slider is
 * left alone, and the next slider move will NOT silently discard this
 * edit (C-12). A flatHi below the recommended 0.15 is NOT clamped up
 * — the UI shows `d2FlatHiWarning()` for it instead.
 */
export function updateClientD2Settings(patch: Partial<ClientD2Settings>): ClientWakeSettings {
  const current = loadClientWakeSettings();
  const enabled = typeof patch.enabled === 'boolean' ? patch.enabled : current.d2.enabled;
  const outcome = validateD2GateConfig(
    {
      modThresholdDb: patch.modThreshold ?? current.d2.modThreshold,
      flatFftLo: patch.flatLo ?? current.d2.flatLo,
      flatFftHi: patch.flatHi ?? current.d2.flatHi,
    },
    { modThresholdDb: current.d2.modThreshold, flatFftLo: current.d2.flatLo, flatFftHi: current.d2.flatHi },
    enabled,
  );
  recordOutcomeNotices('client.d2', outcome);
  if (!outcome.ok) return current; // Tier C: rejected, previous value kept, no save.
  const next: ClientWakeSettings = {
    ...current,
    vad: { ...current.vad },
    preset: 'custom',
    d2: {
      enabled,
      flatLo: outcome.value.flatFftLo,
      flatHi: outcome.value.flatFftHi,
      modThreshold: outcome.value.modThresholdDb,
    },
    d2Detached: true,
    lastChangedAt: Date.now(),
  };
  saveClientWakeSettings(next);
  return next;
}

/**
 * Re-link path for a detached D2 (C-12): clear `d2Detached` and
 * re-derive the stored D2 from the current noise-filter slider.
 * Explicit user action — the only way a slider move re-derives a
 * hand-edited D2.
 */
export function relinkD2ToNoiseFilter(): ClientWakeSettings {
  const current = loadClientWakeSettings();
  const next: ClientWakeSettings = {
    ...current,
    d2: noiseFilterToD2Config(current.noiseFilter),
    d2Detached: false,
    lastChangedAt: Date.now(),
  };
  recordValidationNotice({
    kind: 'info',
    field: 'client.d2',
    message: `D2 re-linked to the noise filter (${current.noiseFilter}%) — the hand-edited D2 was replaced by the derived config.`,
    applied: `flatHi ${next.d2.flatHi}`,
  });
  saveClientWakeSettings(next);
  return next;
}

/**
 * Restore the recommended defaults (Balanced = the tested values).
 * Explicit only — nothing calls this on its own, and Admin defaults
 * never trigger it. NOTE (C-49): this function does NOT log history
 * itself; the caller logs the action with
 * `logRestoreDefaultsAction()` from config-change-history.ts so the
 * restore is logged by the ACTION, never inferred from the values.
 * A notice is recorded here so the drain can pick the action up.
 */
export function restoreRecommendedDefaults(): ClientWakeSettings {
  const next: ClientWakeSettings = {
    ...cloneDefaults(),
    lastChangedAt: Date.now(),
  };
  recordValidationNotice({
    kind: 'info',
    field: 'client.preset',
    message: 'Recommended defaults restored (Balanced — the tested values).',
    applied: 'balanced',
  });
  saveClientWakeSettings(next);
  return next;
}

/** Clear the stored client wake settings (fresh-install defaults on next load). */
export function resetClientWakeSettings(): ClientWakeSettings {
  try {
    localStorage.removeItem(CLIENT_WAKE_SETTINGS_KEY);
    localStorage.removeItem(CLIENT_WAKE_SETTINGS_KEY_V1);
  } catch { /* ignore */ }
  memoryFallback = null;
  notify();
  return cloneDefaults();
}

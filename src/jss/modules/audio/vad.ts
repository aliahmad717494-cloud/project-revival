// @ts-nocheck
/**
 * VAD + barge-in audio detection (ULTIMATE MASTER, design §5.3–§5.4).
 *
 * Stream S2/S3 (Wave 2b). Three different speech gates exist in the
 * codebase — they must not be conflated:
 *   1. Heed energy gate (RMS + voice-band fraction) — live-applied via
 *      `HeedAdapter.setVadConfig()`; the thresholds live in
 *      S1's `VadSettings` (`validation.ts`).
 *   2. D2 active-frame threshold — the modulation feature's active set;
 *      `D2_MIN_ACTIVE_FRAMES = 3` stays a CONSTANT, never a setting.
 *   3. openWakeWord Silero VAD (hangover frames) — published to
 *      engine-state by the OWW adapter (C-47 fix).
 *
 * This module adds the FOURTH consumer: a lightweight barge-in energy
 * detector over the waveform AnalyserNode's time-domain data (the
 * AnalyserNode already exists in App) — RMS over a sliding window,
 * threshold `vad.bargeInRmsDbfs` (default −45 dBFS, Tier A).
 *
 * Measured calibration (Stream 2, real adapter — binding):
 *   - The brief's VAD ranges are ONE FLAT PLATEAU: every cell
 *     RMS −65…−45 × active −48…−36 gives identical 28/28 TP,
 *     11/41 FP, 0/21 non-speech FP. First losses: RMS gate between
 *     −30 and −25 dBFS; active threshold first loss at −30
 *     (joe-quiet), cliff at −18 (15/28). NO cell ever admits
 *     non-speech. There is NO measured benefit anywhere — only loss
 *     past the cliffs — so the VAD Sensitivity control maps INSIDE
 *     the flat region only (RMS −60…−50, active −45…−39) with
 *     Tier-A warnings outside it, and must not claim otherwise.
 *   - Filter×sensitivity: 23/25 cells 28/28 TP; only (100% filter,
 *     thr 0.80) and (100% filter, thr 0.70) lose ryan-weather
 *     (27/28). Non-speech 0/21 in all 20 gated cells. Block or warn
 *     the (100% filter, sensitivity 0–25%) corner.
 *   - Brown noise: modulation holds at g=1.0 in every loosened-
 *     flatness config (mod 0.000 on all scored ticks); flatness
 *     0.084–0.120 sits inside even the loosened band. Never weaken
 *     modulation.
 *
 * Barge-in echo handling (Decisions Q4 + Q6 — setup-independent
 * mitigations only; Ali's listening setup is unknown):
 *   (a) energy must persist >= 300 ms (a stop-phrase is longer than
 *       a TTS transient);
 *   (b) the PRIMARY barge-in trigger is the WAKE PHRASE via the
 *       already-running Heed detector — it fires mid-reply and
 *       auto-captures; this module exposes `isEchoSuspect()` so
 *       diagnostics can flag barge-ins overlapping TTS output;
 *   (c) the detector reads the MIC stream (post-echo-cancellation),
 *       not the speaker.
 *   No second STT session runs during Speaking (Decisions Q4 —
 *   option (b) rejected: expensive, echo-prone, no echo-cancellation
 *   guarantee). `isTtsTextEcho()` suppresses STT results that match
 *   the currently-spoken TTS text instead.
 */

import type { VadSettings } from '../settings/validation';

/* ------------------------------------------------------------------ */
/* Measured flat region (Stream 2) — the ONLY region a VAD            */
/* Sensitivity control may map into.                                   */
/* ------------------------------------------------------------------ */

/** Flat region: RMS gate −60…−50 dBFS, D2 active threshold −45…−39 dBFS. */
export const VAD_FLAT_REGION = {
  energyGateRmsDbfs: [-60, -50] as const,
  d2ActiveRmsDbfs: [-45, -39] as const,
} as const;

/** Measured loss points (Stream 2): RMS gate first loses a genuine positive between −30 and −25; active first at −30, cliff at −18. */
export const VAD_LOSS_POINTS = {
  energyGateFirstLossDbfs: -30,
  energyGateAllQuietLostDbfs: -25,
  d2ActiveFirstLossDbfs: -30,
  d2ActiveCliffDbfs: -18,
} as const;

/** Barge-in energy threshold default (design §5.3): −45 dBFS, Tier A warn outside −60…−30. */
export const BARGE_IN_DEFAULT_RMS_DBFS = -45;
/** Barge-in energy must persist this long (a stop-phrase outlasts a TTS transient). */
export const BARGE_IN_PERSISTENCE_MS = 300;
/** Word-overlap fraction above which an STT result is treated as TTS echo. */
export const TTS_ECHO_WORD_OVERLAP = 0.8;

/**
 * Map a VAD Sensitivity slider (0–100) INSIDE the measured flat
 * region only: RMS −60…−50 dBFS, active −45…−39 dBFS. Linear in the
 * slider. There is no measured benefit anywhere in this mapping —
 * every point behaves identically on recorded clips (28/28 TP,
 * 0/21 non-speech FP); the control must not claim otherwise.
 */
export function vadSensitivityToThresholds(sensitivity: number): {
  energyGateRmsDbfs: number;
  d2ActiveRmsDbfs: number;
} {
  const s = Math.min(100, Math.max(0, sensitivity));
  const round2 = (v: number): number => Math.round(v * 100) / 100;
  return {
    energyGateRmsDbfs: round2(-60 + (s / 100) * 10),
    d2ActiveRmsDbfs: round2(-45 + (s / 100) * 6),
  };
}

/** Approximate inverse of `vadSensitivityToThresholds` (mean of the two axes, clamped 0–100). */
export function vadThresholdsToSensitivity(energyGateRmsDbfs: number, d2ActiveRmsDbfs: number): number {
  const fromRms = ((energyGateRmsDbfs + 60) / 10) * 100;
  const fromActive = ((d2ActiveRmsDbfs + 45) / 6) * 100;
  return Math.min(100, Math.max(0, Math.round((fromRms + fromActive) / 2)));
}

/** True when both VAD thresholds sit inside the measured flat region. */
export function isVadConfigInFlatRegion(config: Pick<VadSettings, 'energyGateRmsDbfs' | 'd2ActiveRmsDbfs'>): boolean {
  return (
    config.energyGateRmsDbfs >= VAD_FLAT_REGION.energyGateRmsDbfs[0] &&
    config.energyGateRmsDbfs <= VAD_FLAT_REGION.energyGateRmsDbfs[1] &&
    config.d2ActiveRmsDbfs >= VAD_FLAT_REGION.d2ActiveRmsDbfs[0] &&
    config.d2ActiveRmsDbfs <= VAD_FLAT_REGION.d2ActiveRmsDbfs[1]
  );
}

/**
 * Tier-A warning when a VAD config sits outside the measured flat
 * region. Returns null inside the region. The warning states the
 * measured fact: no benefit anywhere, only loss past the cliffs.
 */
export function vadFlatRegionWarning(config: Pick<VadSettings, 'energyGateRmsDbfs' | 'd2ActiveRmsDbfs'>): string | null {
  if (isVadConfigInFlatRegion(config)) return null;
  return (
    `VAD thresholds (energy gate ${config.energyGateRmsDbfs} dBFS, D2 active ${config.d2ActiveRmsDbfs} dBFS) ` +
    `are outside the measured flat region (RMS −60…−50 dBFS, active −45…−39 dBFS). ` +
    `On recorded clips every value inside that region behaves identically (28/28 genuine detections, 0/21 non-speech false fires) — ` +
    `there is no measured benefit to moving outside it. Tighter settings only lose quiet voices past the measured cliffs ` +
    `(energy gate −25 dBFS, active −30 dBFS, cliff −18 dBFS) and never admit noise.`
  );
}

/**
 * Filter×sensitivity corner warning (Stream 2): (100% filter,
 * sensitivity 0–25%) loses ryan-weather (27/28) — tight flatness
 * strands its only above-threshold windows into isolated singles.
 * Every other combination keeps 28/28 with 0/21 non-speech FP.
 * Returns the warning text, or null when the combination is safe.
 */
export function filterSensitivityCornerWarning(filterPercent: number, sensitivityPercent: number): string | null {
  if (filterPercent >= 100 && sensitivityPercent <= 25) {
    return (
      `Maximum noise filter with very low sensitivity loses a genuine voice on recorded clips ` +
      `(“Hey Ali” weather request: 27/28 detections) — the tight flatness bound strands its only ` +
      `above-threshold windows into isolated singles. Raise sensitivity to 50% or more, or lower the filter to 75%.`
    );
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Time-domain RMS (AnalyserNode data)                                 */
/* ------------------------------------------------------------------ */

/** RMS in dBFS of float time-domain samples in [−1, 1]. Silence reads −Infinity. */
export function rmsDbfsFromFloat32(samples: ArrayLike<number>): number {
  if (samples.length === 0) return -Infinity;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] ?? 0;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  return rms < 1e-9 ? -Infinity : 20 * Math.log10(rms);
}

/** RMS in dBFS of AnalyserNode byte time-domain data (0–255, silence at 128). */
export function rmsDbfsFromUint8(samples: ArrayLike<number>): number {
  if (samples.length === 0) return -Infinity;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = ((samples[i] ?? 128) - 128) / 128;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  return rms < 1e-9 ? -Infinity : 20 * Math.log10(rms);
}

/** RMS in dBFS of AnalyserNode time-domain data in either form. */
export function analyserRmsDbfs(data: Float32Array | Uint8Array | ArrayLike<number>): number {
  if (data instanceof Uint8Array) return rmsDbfsFromUint8(data);
  return rmsDbfsFromFloat32(data);
}

/* ------------------------------------------------------------------ */
/* Barge-in energy detector                                            */
/* ------------------------------------------------------------------ */

export interface BargeInDetectorOptions {
  /** Energy threshold, dBFS. Default −45 (S1's `vad.bargeInRmsDbfs`). */
  thresholdDbfs?: number;
  /** Energy must persist this long before the detector fires. Default 300 ms. */
  persistenceMs?: number;
}

export interface BargeInState {
  /** RMS of the latest update, dBFS. */
  rmsDbfs: number;
  /** True once energy has persisted >= persistenceMs. */
  active: boolean;
  /** How long energy has been continuously above threshold, ms. */
  persistedMs: number;
  /** When the current above-threshold run started (ms clock), or null. */
  aboveSinceMs: number | null;
}

/**
 * Lightweight energy detector over AnalyserNode time-domain data.
 * The caller feeds it the MIC stream's analyser data (post-echo-
 * cancellation — never the speaker) on each animation frame / tick.
 * Fires only when energy persists >= `persistenceMs` (default 300 ms):
 * a stop-phrase is longer than a TTS transient, so a brief burst of
 * speaker echo must not count as a barge-in. Any dip below threshold
 * resets the persistence clock.
 */
export class BargeInDetector {
  readonly thresholdDbfs: number;
  readonly persistenceMs: number;
  private aboveSinceMs: number | null = null;
  private lastRmsDbfs = -Infinity;
  private lastActive = false;
  private lastPersistedMs = 0;

  constructor(options: BargeInDetectorOptions = {}) {
    this.thresholdDbfs = options.thresholdDbfs ?? BARGE_IN_DEFAULT_RMS_DBFS;
    this.persistenceMs = options.persistenceMs ?? BARGE_IN_PERSISTENCE_MS;
  }

  /** Feed one analyser snapshot; `nowMs` is the caller's ms clock (e.g. performance.now()). */
  update(data: Float32Array | Uint8Array | ArrayLike<number>, nowMs: number): BargeInState {
    const rmsDbfs = analyserRmsDbfs(data);
    this.lastRmsDbfs = rmsDbfs;
    if (rmsDbfs >= this.thresholdDbfs) {
      if (this.aboveSinceMs === null) this.aboveSinceMs = nowMs;
      const persistedMs = nowMs - this.aboveSinceMs;
      this.lastPersistedMs = persistedMs;
      this.lastActive = persistedMs >= this.persistenceMs;
      return { rmsDbfs, active: this.lastActive, persistedMs, aboveSinceMs: this.aboveSinceMs };
    }
    this.aboveSinceMs = null;
    this.lastPersistedMs = 0;
    this.lastActive = false;
    return { rmsDbfs, active: false, persistedMs: 0, aboveSinceMs: null };
  }

  get state(): BargeInState {
    return {
      rmsDbfs: this.lastRmsDbfs,
      active: this.lastActive,
      persistedMs: this.lastPersistedMs,
      aboveSinceMs: this.aboveSinceMs,
    };
  }

  get isActive(): boolean {
    return this.lastActive;
  }

  get currentRmsDbfs(): number {
    return this.lastRmsDbfs;
  }

  reset(): void {
    this.aboveSinceMs = null;
    this.lastRmsDbfs = -Infinity;
    this.lastActive = false;
    this.lastPersistedMs = 0;
  }
}

/* ------------------------------------------------------------------ */
/* Echo suspects + TTS-text suppression (Decisions Q6)                 */
/* ------------------------------------------------------------------ */

/**
 * Was this barge-in an echo suspect? True when the barge-in time falls
 * inside the TTS output window [ttsStartedAt, ttsEndedAt] (plus an
 * optional grace after the end, for trailing speaker ring). A null
 * ttsEndedAt means TTS is still speaking. Null start (no TTS) is
 * never a suspect. Diagnostics flags these; it never blocks a
 * genuine wake-phrase barge-in — the wake detector is the primary
 * trigger and it fires on its own evidence.
 */
export function isEchoSuspect(
  ttsStartedAt: number | null,
  ttsEndedAt: number | null,
  bargeInAt: number,
  graceMs = 0,
): boolean {
  if (ttsStartedAt === null || ttsStartedAt === undefined) return false;
  if (bargeInAt < ttsStartedAt) return false;
  if (ttsEndedAt === null || ttsEndedAt === undefined) return true;
  return bargeInAt <= ttsEndedAt + graceMs;
}

/** Normalise text for echo comparison: lowercase, strip punctuation, collapse whitespace. */
export function normaliseForEchoComparison(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Suppress STT results that match the currently-spoken TTS text
 * (Decisions Q6): when the mic hears the assistant's own reply
 * through the speaker, the transcript is echo, not a command.
 *
 * Documented threshold: a transcript counts as echo when, after
 * normalisation, it equals the TTS text, one contains the other
 * (shorter side at least 4 characters), or at least 80% of the
 * transcript's distinct words appear in the TTS text
 * (`TTS_ECHO_WORD_OVERLAP = 0.8`). Very short transcripts (1–2
 * words) only match by equality/containment, never by word overlap
 * alone — a bare "yes" must not be swallowed because "yes" happens
 * to appear in a long reply.
 */
export function isTtsTextEcho(transcript: string, currentTtsText: string, minWordOverlap = TTS_ECHO_WORD_OVERLAP): boolean {
  const a = normaliseForEchoComparison(transcript);
  const b = normaliseForEchoComparison(currentTtsText);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 4 && b.includes(a)) return true;
  if (b.length >= 4 && a.includes(b)) return true;
  const aWords = [...new Set(a.split(' '))];
  if (aWords.length <= 2) return false;
  const bWords = new Set(b.split(' '));
  const hits = aWords.filter((w) => bWords.has(w)).length;
  return hits / aWords.length >= minWordOverlap;
}

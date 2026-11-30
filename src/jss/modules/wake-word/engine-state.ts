// @ts-nocheck
/**
 * Runtime wake-word engine state — a tiny module-level store so the truth
 * about "is a real detector actually running right now?" lives in exactly
 * one place. The adapter writes it on start/stop/error/detection; React
 * reads it via `subscribeWakeWordRuntime()` and mirrors it into state.
 */
import type { PipelineStageSnapshot } from '../diagnostics/stages';
export interface D2RuntimeStatus {
  /** D2 noise-rejection pre-gate is enabled (shipped default: on). */
  enabled: boolean;
  /** Last gate decision: true = window passed and was scored, false =
   *  window failed and was skipped, null = no window gated yet. */
  lastPass: boolean | null;
  /** Modulation (dB) and flatness of the last gated window, or null. */
  lastModDb: number | null;
  lastFlatFft: number | null;
  /** Which rule failed last, if any ('modulation' | 'flatness' | 'both'). */
  lastFailedRule: string | null;
  /** Timestamp (ms since epoch) of the last gated window, or null when
   *  no window has been gated yet. Shown in Admin so a skipped real
   *  voice shows WHEN it happened, not just its values. */
  lastD2DecisionAt: number | null;
  /** Windows gated so far in this run (passed / failed). */
  passedWindows: number;
  failedWindows: number;
  /**
   * The D2 bounds the running adapter is ACTUALLY applying right now
   * (Stream A live-apply; null/undefined = the frozen defaults, or an
   * adapter that has not run yet). Admin shows these next to the
   * client-selected values so "applied vs selected" is visible. The
   * adapter writes them whenever its live D2 config changes.
   */
  appliedFlatLo?: number | null;
  appliedFlatHi?: number | null;
  appliedModDb?: number | null;
}

/* ================================================================== */
/* ULTIMATE MASTER — Stream S2/S3 (Wave 2b) mic / gain / VAD sections */
/* (delimited block — owned by the audio stream; the diagnostics      */
/* stage sections in §9 belong to the integration stream and live     */
/* elsewhere, NOT here).                                              */
/* ================================================================== */

/**
 * Mic constraints actually applied by the browser (from
 * `track.getSettings()` via `probeAppliedConstraints` in
 * `modules/audio/mic-chain.ts`) — the browser's truth, not the
 * requested values. Null = unknown / not yet probed.
 */
export interface MicRuntimeStatus {
  noiseSuppression: boolean | null;
  echoCancellation: boolean | null;
  autoGainControl: boolean | null;
  /** Constraints the browser would not apply as requested. */
  notApplied: string[];
  /** When the probe last ran (ms since epoch), or null. */
  probeAt: number | null;
}

/**
 * Live mic-gain status. The waveform AnalyserNode taps the PRE-gain
 * stream (it shows what the mic hears); `postGainRmsDbfs` is the RMS
 * the detector actually receives (post-GainNode). Both are labelled
 * wherever they are shown. `preGainRmsDbfs` is filled by the
 * integration stream from the waveform analyser — the adapters
 * cannot see pre-gain audio.
 */
export interface GainRuntimeStatus {
  /** Live linear gain (default 1.0; shipped range 0.5–4.0). */
  gain: number;
  /** RMS (dBFS) of the audio reaching the detector, or null. */
  postGainRmsDbfs: number | null;
  /** RMS (dBFS) of the raw mic audio, or null (waveform-owned). */
  preGainRmsDbfs: number | null;
  /** Whether browser AGC is on (it counteracts a manual gain). */
  agcOn: boolean | null;
  /** Clipping warning text when gain > 2.0x, else null. */
  clippingWarning: string | null;
}

/**
 * Live VAD status. Heed fields are the live `setVadConfig` values;
 * the OWW fields are the Silero VAD state published by the
 * openWakeWord adapter (C-47 fix) — null on the Heed path, and the
 * Heed fields are null on the OWW path.
 */
export interface VadRuntimeStatus {
  /** Heed energy-gate RMS, dBFS (default −55). */
  energyGateRmsDbfs: number | null;
  /** Heed energy-gate voice-band fraction (default 0.15). */
  voiceBandMinFraction: number | null;
  /** D2 active-frame threshold, dBFS (default −42). */
  d2ActiveRmsDbfs: number | null;
  /** Barge-in energy threshold, dBFS (default −45). */
  bargeInRmsDbfs: number | null;
  /** OWW Silero VAD: speech currently active. */
  owwSpeechActive: boolean | null;
  /** OWW Silero VAD: hangover frames remaining. */
  owwHangoverRemaining: number | null;
  /** OWW Silero VAD: configured hangover, frames (default 12). */
  owwHangoverFrames: number | null;
}

/* ===================== end S2/S3 block ================================ */

/* ================================================================== */
/* ULTIMATE MASTER — Wave 3 INTEGRATION (diagnostics STAGE sections)    */
/* Delimited block owned by the integration stream (S9's 17 pipeline  */
/* stages, design §9.1). The stage snapshots live here so the panel  */
/* reads them through the same subscription as the rest of the        */
/* runtime state. A stage with no data is `no-data` — never a pass.   */
/* ================================================================== */

/** Live snapshots of S9's 17 pipeline stages (null = never reported). */
export type StageSnapshots = PipelineStageSnapshot[];

/* ===================== end INTEGRATION STAGE block ==================== */

export interface WakeWordRuntimeState {
  /** A real detector is running on a live mic stream right now. */
  running: boolean;
  /** Phrase the running detector is listening for (null when not running). */
  phrase: string | null;
  /** Last engine error, if the engine stopped because of one. */
  lastError: string | null;
  /** Timestamp of the last successful detection, or null. */
  lastDetectedAt: number | null;
  /**
   * The adapter's own AudioContext state ('running' when audio can flow).
   * Optional so older callers / test literals can omit it — undefined
   * means "unknown", never "running". The UI must not claim "listening"
   * while this is anything other than 'running'.
   */
  audioContextState?: import('./types').WakeWordAudioContextState | null;
  /** Model score of the last successful detection, or null. */
  lastDetectionScore?: number | null;
  /** D2 noise-rejection pre-gate status (Heed only; null/undefined when
   *  the Heed adapter has not run yet — the openWakeWord engine has no
   *  D2 gate). Optional so older callers can omit it. */
  d2?: D2RuntimeStatus | null;
  /** Mic constraints actually applied (S2/S3 block above). */
  mic?: MicRuntimeStatus | null;
  /** Live mic-gain status (S2/S3 block above). */
  gain?: GainRuntimeStatus | null;
  /** Live VAD status (S2/S3 block above). */
  vad?: VadRuntimeStatus | null;
  /** Live snapshots of S9's 17 pipeline stages (integration block above).
   *  Null = never reported; a stage with no data is `no-data`, never a pass. */
  stages?: PipelineStageSnapshot[] | null;
}

const INITIAL: WakeWordRuntimeState = {
  running: false,
  phrase: null,
  lastError: null,
  lastDetectedAt: null,
  audioContextState: null,
  lastDetectionScore: null,
  d2: null,
  mic: null,
  gain: null,
  vad: null,
  stages: null,
};

let state: WakeWordRuntimeState = { ...INITIAL };
const listeners = new Set<() => void>();

export function getWakeWordRuntime(): WakeWordRuntimeState {
  return { ...state };
}

export function setWakeWordRuntime(patch: Partial<WakeWordRuntimeState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function resetWakeWordRuntime(): void {
  state = { ...INITIAL };
  listeners.forEach((l) => l());
}

export function subscribeWakeWordRuntime(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

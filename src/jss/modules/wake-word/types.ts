// @ts-nocheck
/** Wake-word detector interface — providers (Porcupine, openWakeWord, Heed) plug in here.
 *  Phase 1 ships NO wake-word provider: detection needs a keyword model / access key
 *  (see docs/FREE-TECH-EVALUATION.md). The app therefore uses tap-to-talk in Phase 1,
 *  and the wake phrase setting is stored now so Phase 2 can honour it. */

/** What a detector reports when it fires: the model score and wall-clock time. */
export interface WakeWordDetection {
  /** Model score for the triggering frame (Heed: sigmoid probability; openWakeWord: keyword score). */
  score: number;
  /** Wall-clock time of the detection (Date.now()). */
  at: number;
}

/**
 * True when the stream can still deliver audio. A stream that reports
 * no audio tracks at all (unit-test fakes pass `{}`) is treated as
 * live — the check only refuses a stream that positively reports
 * every audio track ended, i.e. a dead stream a detector must never
 * attach to while claiming to run.
 */
export function isMediaStreamLive(stream: MediaStream): boolean {
  if (typeof stream.getAudioTracks !== 'function') return true;
  const tracks = stream.getAudioTracks();
  if (tracks.length === 0) return true;
  return tracks.some((t) => t.readyState === 'live');
}

/** AudioContext lifecycle states an adapter's context can be in. */
export type WakeWordAudioContextState = 'running' | 'suspended' | 'closed' | 'interrupted';

/** What a detector is ACTUALLY applying right now (Stream A live-apply).
 *  Admin shows this next to the client-selected values. `d2` is null
 *  for engines with no D2 pre-gate (openWakeWord, none). */
export interface AppliedWakeConfig {
  /** Live detection threshold (sigmoid probability for Heed, keyword score for openWakeWord). */
  detectionThreshold: number;
  /** Live outer cooldown between detections, ms. */
  cooldownMs: number;
  /** Live D2 pre-gate config (Heed only), or null when the engine has no D2 gate. */
  d2: {
    enabled: boolean;
    flatLo: number;
    flatHi: number;
    modThresholdDb: number;
  } | null;
  /**
   * Live end-window confirmation bar (Heed only, Stream E), or null
   * when confirmation is off / the engine has no confirmation gate.
   * A stage-1 detection's end-window re-score must beat this before
   * auto-capture starts; null means stage-1 fires immediately.
   */
  confirmationBar?: number | null;
}

export interface WakeWordDetector {
  readonly id: string;
  readonly label: string;
  readonly isSupported: boolean;
  /** True only while real detection is running on a live mic stream. */
  readonly isRunning: boolean;
  /**
   * True while the detector is still loading its model — the stream must
   * NOT be stopped in this window, or the detector will finish loading
   * against a dead stream (see the wake-word lifecycle fix, Nov 2026).
   */
  readonly isStarting: boolean;
  /**
   * True while the detector's audio graph is built but its AudioContext
   * is suspended by the browser (no user gesture yet) — no audio flows,
   * but the detector can be revived with resume() without a restart.
   */
  readonly isSuspended: boolean;
  /**
   * The adapter's own AudioContext state, or null when it has no context
   * (not started / stopped). The UI must not claim "listening" unless
   * this is 'running' while isRunning is true.
   */
  readonly audioContextState: WakeWordAudioContextState | null;
  /** Phrase the running detector is listening for (null when not running). */
  readonly activePhrase: string | null;
  /** Live detection config (threshold + cooldown), as set by Admin settings. */
  readonly detectionConfig: { detectionThreshold: number; cooldownMs: number };
  /**
   * Update the live detection config. Takes effect immediately, including
   * while the engine is running. Values are clamped to the Admin ranges
   * (0.1–0.9, 500–10000 ms); non-finite values are ignored.
   */
  setDetectionConfig(options: { detectionThreshold?: number; cooldownMs?: number }): void;
  /**
   * Set ONLY the live detection threshold (Stream A — the client
   * sensitivity slider's path). Same clamp as setDetectionConfig
   * (0.1–0.9); a no-op on detectors that do not implement it (callers
   * must fall back to setDetectionConfig). Never restarts the engine.
   */
  setThreshold?(threshold: number): void;
  /**
   * Set the live D2 pre-gate config (Stream A — Heed only). Applies
   * immediately to the next scored window: no restart, no new
   * AudioContext, no model reload. Values are clamped to the D2 safety
   * floors (modulation never below 2.153 dB, flatHi never below the
   * tightest measured bound 0.02793, flatLo never above 0.00304 —
   * Stream E re-scope; 0.15 is a warning, not a clamp). Detectors
   * without a D2 gate do not implement this — callers must check
   * before calling.
   */
  setD2Config?(config: { enabled?: boolean; flatLo?: number; flatHi?: number; modThresholdDb?: number }): void;
  /**
   * Set the live end-window confirmation bar (Stream E — Heed only).
   * `null` = confirmation off (stage-1 fires immediately). A number
   * is the bar a stage-1 detection's end-window re-score must beat
   * before auto-capture starts. Detectors without a confirmation gate
   * do not implement this — callers must check before calling.
   */
  setConfirmationBar?(bar: number | null): void;
  /** The live confirmation bar, or null when confirmation is off. */
  getConfirmationBar?(): number | null;
  /**
   * What this detector is ACTUALLY applying right now (threshold,
   * cooldown, live D2 config). Detectors that do not implement it
   * report nothing — callers fall back to `detectionConfig`.
   */
  getAppliedConfig?(): AppliedWakeConfig;
  /**
   * Attempt to resume the adapter's own AudioContext (e.g. from a later
   * user gesture, after the browser created it suspended). Returns true
   * when the detector is running with audio flowing afterwards. A no-op
   * (false) when there is no suspended context to resume. Never creates
   * a second AudioContext.
   */
  resume(): Promise<boolean>;
  /** Start listening for `phrase` on the given mic stream; calls onDetected on a match.
   *  Optional 5th param (ULTIMATE MASTER §5.1, S2/S3): live mic gain for
   *  this start — applied to the adapter's GainNode, no restart. */
  start(stream: MediaStream, phrase: string, onDetected: (detail?: WakeWordDetection) => void, onError: (e: string) => void, audio?: { gain?: number }): Promise<void>;
  stop(): Promise<void> | void;
}

/** Honest stub: reports itself unsupported so the UI never claims wake-word listening works. */
export class UnavailableWakeWordDetector implements WakeWordDetector {
  readonly id = 'none';
  readonly label = 'No wake-word provider configured';
  readonly isSupported = false;
  readonly isRunning = false;
  readonly isStarting = false;
  readonly isSuspended = false;
  readonly audioContextState: WakeWordAudioContextState | null = null;
  readonly activePhrase: string | null = null;
  readonly detectionConfig = { detectionThreshold: 0.5, cooldownMs: 2000 };
  setDetectionConfig(): void { /* nothing running to configure */ }
  async resume(): Promise<boolean> { return false; /* no context to resume */ }
  async start(_s: MediaStream, _p: string, _d: (detail?: WakeWordDetection) => void, onError: (e: string) => void): Promise<void> {
    onError('wake-word-not-configured');
  }
  stop(): void { /* nothing running */ }
}

// @ts-nocheck
/**
 * Heed browser adapter — REAL on-device wake-word detection for "hey ali".
 *
 * Pipeline (16 kHz mono PCM): causal biquad HPF + notches -> 1-s ring
 * buffer -> energy gate (RMS + voice-band fraction) -> log-mel + CMN ->
 * single Heed keyword model (`wake.onnx`, FP32) via `onnxruntime-web`
 * (WASM). No audio leaves the device; no simulated detection anywhere —
 * if the model or config cannot load, `start()` reports the real error
 * through `onError` and rejects.
 *
 * Provenance: the DSP and trigger rules are a faithful port of the Heed
 * reference browser example (`training/heed-reference/examples/
 * inference_browser/preprocessing.js` + `wakeword.js`, v0.1.4, Apache-2.0),
 * which mirrors `heed/audio.py` + `heed/gate.py`. The TS preprocessing
 * lives in `heed-preprocessing.ts` and is cross-checked against the Python
 * reference (see `tests/audio/verify-heed-preprocessing.mjs`).
 *
 * Detection rules: prob = sigmoid(logit); trigger when raw prob >
 * threshold (default 0.75 from `wake.json` — the threshold is on the
 * SIGMOID probability, so a logit of 0.0, prob 0.5, must NOT fire) for 3
 * consecutive scored frames, then a 0.7 s internal refractory. The Admin
 * cooldown (`cooldownMs`, default 2000 ms) is an OUTER cooldown on top of
 * the refractory: effective gap = max(admin cooldown, 700 ms). The EMA
 * (alpha 0.5) is display smoothing only and never gates detection.
 *
 * §AL defaults (21 Nov 2026 — stricter than the 0.617 shipping
 * default, because any speech near the phone was waking it):
 * threshold 0.75, trigger UNCHANGED at 2 frames. MEASURED LIVE
 * (real adapter, D2 ON, full 69-clip set, 21 Nov 2026 —
 * /tmp/s2-probe-trig2.json vs /tmp/s2-probe-trig3.json): at
 * 0.75 / trigger 2, TP is 28/28 (11/11 original + 11/11 held-out
 * + 6/6 fresh), FP 10/41 (confusables 8/8 — Hey Ollie / Alley /
 * Ali Baba / Alex — plus other-speech 2/12: "Really" and
 * "similar", both near-phrase single utterances; the other 10
 * everyday-speech clips stay silent), non-speech FP 0/21.
 * Trigger 3 was PROBED LIVE and REJECTED: it loses
 * pos-piper-ryan-alone at every threshold (27/28) and
 * pos-piper-bryce-slow too at 0.75 (26/28) — the weakest
 * positive's above-threshold run is only 2 ticks (a D2-failed
 * window resets the count), so 3 ticks can never be met. The
 * offline no-D2 simulator had said trigger 3 keeps 11/11; the
 * live adapter proves it does not — the live probe governs.
 * Threshold 0.75 (not 0.80): 0.80 also keeps 28/28 but sits
 * only 0.021 below the weakest positive's ceiling (0.8209);
 * 0.75 keeps a 0.071 margin and drops other-speech FP 3 -> 2
 * vs 0.617. The energy gate stays at -55 dBFS on purpose:
 * raising it to -30 dBFS would remove only pink noise the D2
 * modulation gate already blocks, while its margin over the
 * quietest genuine positive is just 1.6 dB. The D2 modulation
 * gate (2.153 dB) is NEVER weakened.
 *
 * End-window CONFIRMATION (Stream E, client phrase-tolerance slider):
 * when a confirmation bar is set (`setConfirmationBar`, null = off),
 * a stage-1 trigger does NOT fire immediately. It is held ~350 ms
 * while the 1 s window ending at the first scoring tick >=
 * trigger+350 ms is re-scored by the model (energy gate only, NO D2
 * gate — Stream D's variant (A) `endFresh`, [onset-350 ms,
 * onset+650 ms] within one 100 ms tick: the adapter does not know the
 * true speech onset, and stage-1 fires ~350 ms after it, so
 * trigger+350 ms approximates it). Only if the re-score beats the
 * bar does the detection fire (with the CONFIRMED score); otherwise
 * the hold is dropped with a `wake-confirmation-rejected` event and
 * no auto-capture starts. The hold is resolved by a TIMER at
 * target time as well as by the next scoring tick: a short utterance
 * followed by silence, a finite burst, or a stalled stream must
 * never leave a hold hanging (fix 15 Nov 2026 — App-level
 * hands-free tests A2/A3 hung on exactly this). If the end window
 * is not scorable at target time, the hold gets until target +
 * 1000 ms and is then rejected. Measured (Stream D, 78 recorded
 * clips): confirmation removes other-speech false fires (3 -> 0)
 * and does NOT separate confusables (genuine 0.672–0.987 vs
 * confusable 0.718–0.976) — the UI must say so. Cost: ~300–400 ms
 * after stage-1, total onset -> confirmed ~700–800 ms.
 *
 * D2 noise-rejection PRE-GATE (see `d2-pregate.ts`): before the model is
 * run on a window, the gate checks the window's amplitude modulation
 * (mod_std_active_db >= 2.153) and spectral flatness (flat_fft in
 * [0.00304, 0.15] — upper edge raised from 0.02793 on 15 Nov 2026,
 * see D2_FLAT_FFT_HI). A failing window is skipped — the model never
 * sees it — and breaks the 2-frame count. The gate's features come from
 * the same single feature pass as the model's log-mel (shared STFT),
 * so the gate adds no second feature extraction. Shipped default ON.
 * Every gate decision is traceable: skips and passes-after-skips are
 * logged to the detector event log (transition-only, so the 100 ms
 * tick cannot flood it) and the latest decision + timestamp are
 * mirrored into the shared runtime state for Admin.
 *
 * Speed: scoring happens on exact 100 ms audio boundaries (1600
 * samples @ 16 kHz — see SCORE_BOUNDARY_SAMPLES), and mel extraction
 * is incremental (cached STFT frames, see `heed-preprocessing.ts`),
 * so per-tick compute is ~1.3 ms instead of ~3.3 ms. The model, its
 * preprocessing constants and the features it receives are unchanged.
 * §AM (22 Nov 2026, Stream S3 — SPEED): worklet chunks are 40 ms
 * (was 80 ms), so a boundary is reported at most 40 ms after it
 * occurs; the config fetch and the model load run concurrently at
 * startup; one dummy inference warms the WASM kernels at load so the
 * first scored tick never pays the ~27 ms first-run spike; the
 * modulation + flatness features are computed once per tick and
 * shared by the music gate and the D2 gate; and TTS voices are
 * pre-warmed at start() so the first reply does not pay the voice
 * load. Threshold (0.75), trigger (2), D2 modulation gate
 * (≥ 2.153 dB) and the scoring grid are all untouched — speed comes
 * from latency, never from sensitivity.
 * The 100 ms boundary grid is NOT the same as scoring every 80 ms
 * worklet chunk: at the 80 ms grid the D2 gate loses one genuine
 * positive outright (`pos-piper-ryan-weather.wav`, 10/11 TP — the
 * 800 ms window scores 0.598 < 0.617, so two consecutive passing
 * frames never occur), while the 100 ms grid keeps 11/11 TP with
 * 0/21 non-speech false fires (measured through this adapter class,
 * tests/audio/latency-baseline/fix-cadence-results.json). The earlier
 * 50 ms scoring interval (score every chunk) is therefore gone — that
 * cadence gain is sacrificed to restore the missed voice; the
 * per-tick compute gains (incremental mel, shared feature pass, D2
 * skipping ~30% of model evaluations) remain.
 *
 * This adapter loads ONLY `wake.onnx` + `wake.json` from
 * `public/models/hey_ali/` (baseUrl default `/models`). It does NOT load
 * the openWakeWord melspectrogram / embedding / VAD models, adds no VAD
 * gate, and adds no LiveKit dependency.
 *
 * The adapter does NOT own the mic stream: it is given one by the app and
 * must not stop its tracks on `stop()` — the app decides the stream's life.
 * It owns its own 16 kHz AudioContext + AudioWorkletNode (inline-Blob
 * worklet pattern, same as the openWakeWord adapter) and NEVER calls
 * getUserMedia.
 *
 * `wake.json` fallback: if the sidecar fetch fails at runtime (offline,
 * stale bundle), the adapter falls back to compiled-in constants taken
 * from `wake.json` and logs a warning — it does NOT refuse to start over
 * a missing sidecar. A sidecar that fetches but is malformed (wrong
 * phrase, non-numeric threshold, n_fft != 512) is a hard
 * `heed-config-missing:` / `heed-format-mismatch:` refusal instead.
 */
import type * as ort from 'onnxruntime-web';
import { MODEL_BASE_URL } from './model-registry';
import { classifyMusicVsVoice, computeMaxBinShare } from '../voice/music-vs-voice';
import { setWakeWordRuntime, type D2RuntimeStatus, type GainRuntimeStatus, type VadRuntimeStatus } from './engine-state';
import { logDetectorEvent } from './detector-events';
import {
  D2_ACTIVE_RMS_DBFS,
  D2_FLAT_FFT_HI,
  D2_FLAT_FFT_LO,
  D2_MOD_THRESHOLD_DB,
  DEFAULT_D2_GATE_CONFIG,
  clampD2GateConfig,
  computeD2FlatFft,
  d2GateForWindow,
  evaluateD2Gate,
  type D2GateConfig,
  type D2GateDecision,
} from './d2-pregate';
import {
  HEED_DEFAULT_THRESHOLD,
  HEED_HOP,
  HEED_N_FRAMES,
  HEED_N_MELS,
  HEED_SAMPLE_RATE,
  StreamingPreprocessor,
  computeModulationForActiveThreshold,
  heedEnergyGate,
  sigmoid,
} from './heed-preprocessing';
import {
  DEFAULT_VAD_SETTINGS,
  outcomeValue,
  recordValidationNotice,
  validateConfirmationBar,
  validateCooldownMs,
  validateDetectionThreshold,
  validateMicGain,
  validateVadSettings,
  type VadSettings,
} from '../settings/validation';
import type { AppliedWakeConfig, WakeWordAudioContextState, WakeWordDetection, WakeWordDetector } from './types';
import { isMediaStreamLive } from './types';
import { prewarmTtsVoices } from '../audio/tts-prewarm';

export interface HeedAdapterOptions {
  /** Where the browser fetches the model from (default `/models`). */
  baseUrl?: string;
  /** Prob above which a frame counts as a detection (default 0.75 from wake.json, §AL). */
  detectionThreshold?: number;
  /** Minimum time between two detections, outer cooldown (default 2000 ms). */
  cooldownMs?: number;
  /**
   * D2 noise-rejection pre-gate on/off (default true — the shipped
   * default). A window that fails the gate is never scored by the model.
   * Provided as a constructor option / `setD2Enabled()` so the gate's
   * delay contribution can be measured on/off on the same pipeline;
   * there is no Admin toggle — Admin sees the gate status, it does not
   * switch it off.
   */
  d2Enabled?: boolean;
}

const DEFAULT_COOLDOWN_MS = 2000;
/**
 * Score on exact 100 ms AUDIO boundaries (1600 samples @ 16 kHz),
 * not on worklet-chunk arrivals and not on a wall-clock interval.
 * The worklet delivers 40 ms chunks (§AM: 640 samples, down from 80 ms),
 * so a chunk can only be scored when it arrives — but the 1 s window that is scored is the one
 * ending at the latest 100 ms boundary inside the audio ingested so
 * far. `processChunk` therefore ingests each 80 ms chunk in slices
 * split at 1600-sample boundaries and scores at each boundary.
 *
 * Why boundaries, not every chunk: the scored windows are then
 * exactly the windows the offline / 100 ms-harness evaluations
 * measured (11/11 TP, 0/21 non-speech FP). Scoring every 80 ms chunk
 * instead shifts the windows onto the 80 ms grid, and on that grid
 * the D2 gate loses `pos-piper-ryan-weather.wav` entirely (its only
 * passing above-threshold frames are isolated by gate failures, and
 * the 800 ms window scores 0.598 < 0.617). A wall-clock interval
 * (e.g. 100 ms) does NOT fix this either: with 80 ms chunks it
 * scores every second chunk — the 160 ms grid — which loses the
 * same clip. Only audio boundaries reproduce the measured windows.
 *
 * Cost, stated plainly: a detection is reported when the chunk
 * containing its boundary arrives, i.e. up to 40 ms after the
 * boundary in wall-clock terms (§AM: worklet chunks are 40 ms, down
 * from 80 ms — mean ~+20 ms of tick-label latency vs the 100 ms
 * harness, vs ~+62 ms at 80 ms chunks). The per-tick compute gains
 * are unaffected (same ~1.3 ms/tick).
 * The 2-frame trigger, threshold, window, refractory and cooldown
 * are unchanged, and no frozen D2 setting is touched.
 */
const SCORE_BOUNDARY_SAMPLES = 1600;
/**
 * End-window confirmation timing (Stream E, measured by Stream D):
 * a held stage-1 detection is re-scored at the first scoring tick
 * >= trigger + this delay (350 ms — the 1 s window ending then
 * approximates Stream D's [onset−350 ms, onset+650 ms] end window
 * within one 100 ms tick). If no scorable window arrives within the
 * expiry after the target (e.g. the audio ended and every later
 * window fails the energy gate), the hold is dropped with a
 * `wake-confirmation-rejected` event — a stale hold must never fire
 * on unrelated later audio.
 */
const CONFIRMATION_DELAY_MS = 350;
const CONFIRMATION_EXPIRY_MS = 1000;
const MODEL_DIR = 'hey_ali';
const MODEL_FILE = 'wake.onnx';
const CONFIG_FILE = 'wake.json';

/** D2 pre-gate constants, read from the single source of truth in
 *  `d2-pregate.ts` (never hardcoded here). The modulation threshold
 *  and flatness low edge are frozen from the offline evaluation; the
 *  flatness upper edge (0.15) was raised from 0.02793 on 15 Nov 2026
 *  — see the D2_FLAT_FFT_HI note in `d2-pregate.ts`. */
export const D2_CONFIG = {
  modThresholdDb: D2_MOD_THRESHOLD_DB,
  flatFftLo: D2_FLAT_FFT_LO,
  flatFftHi: D2_FLAT_FFT_HI,
} as const;

/** Compiled-in fallback constants, taken verbatim from public/models/hey_ali/wake.json (§AL: threshold 0.75, trigger 2 — unchanged). */
export const HEED_COMPILED_CONFIG = {
  phrase: 'hey ali',
  threshold: 0.75,
  sampleRate: 16000,
  nFft: 512,
  nMels: 40,
  nFrames: 101,
  consecutiveFrames: 2,
  refractoryMs: 700,
  emaAlpha: 0.5,
  energyGateRmsDbfs: -55,
  voiceBandMinFraction: 0.15,
} as const;

interface HeedConfig {
  threshold: number;
  consecutiveFrames: number;
  refractoryMs: number;
  emaAlpha: number;
  energyGateRmsDbfs: number;
  voiceBandMinFraction: number;
}

/**
 * Worklet chunk size in samples (§AM Stream S3 — SPEED, 22 Nov 2026):
 * 640 samples = 40 ms @ 16 kHz (was 1280 / 80 ms). The scoring grid is
 * UNCHANGED — windows are still scored on exact 100 ms audio boundaries
 * (SCORE_BOUNDARY_SAMPLES), so the scored windows, model scores,
 * threshold, trigger, D2 decisions and TP/FP are identical. Only the
 * chunk-arrival delay shrinks: a boundary's audio becomes available
 * when its chunk arrives, so the worst-case boundary->report delay
 * drops 80 ms -> 40 ms (mean ~40 ms -> ~20 ms). postMessage rate rises
 * 12.5/s -> 25/s; per-chunk compute (~1.5 ms worst case) is far below
 * the 40 ms budget, so the processing queue cannot fall behind.
 * 20 ms chunks were considered and left alone: another ~10 ms mean
 * saving for double the message rate — diminishing returns.
 */
export const HEED_WORKLET_CHUNK_SAMPLES = 640;
/** AudioWorklet processor: batches mic samples into 40 ms frames. */
const AUDIO_PROCESSOR = `
class AudioProcessor extends AudioWorkletProcessor {
  bufferSize = ${HEED_WORKLET_CHUNK_SAMPLES};
  _buffer = new Float32Array(this.bufferSize);
  _pos = 0;
  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (input) {
      for (let i = 0; i < input.length; i++) {
        this._buffer[this._pos++] = input[i];
        if (this._pos === this.bufferSize) {
          this.port.postMessage(this._buffer);
          this._pos = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('audio-processor', AudioProcessor);
`;

type AdapterState = 'idle' | 'loading' | 'running' | 'suspended';

export class HeedAdapter implements WakeWordDetector {
  readonly id = 'heed';
  readonly label = 'Heed (browser engine, onnxruntime-web)';
  readonly isSupported = true;

  /** True only while real detection is running on a live mic stream. */
  get isRunning(): boolean {
    return this.state === 'running';
  }

  /** True while the model is still loading — the mic stream must not be stopped in this window. */
  get isStarting(): boolean {
    return this.state === 'loading';
  }

  /** True while the audio graph is built but the browser suspended its AudioContext (no audio flows yet). */
  get isSuspended(): boolean {
    return this.state === 'suspended';
  }

  /** The adapter's own AudioContext state, or null when it has no context. */
  get audioContextState(): WakeWordAudioContextState | null {
    return this.audioContext ? (this.audioContext.state as WakeWordAudioContextState) : null;
  }

  /** Phrase the running detector is listening for (null when not running). */
  get activePhrase(): string | null {
    return this.phrase;
  }

  /**
   * Whether a model session is in memory (Stream F — the Admin
   * "Loaded" state). The session is cached across restarts
   * (`loadConfigAndModel` returns early when the URL matches), so
   * loaded can stay true while the detector is stopped. Read-only;
   * it never loads a model.
   */
  get isModelLoaded(): boolean {
    return this.session !== null;
  }

  /** Which model file is loaded, or null when none is. */
  get loadedModelFile(): string | null {
    return this.loadedModelUrl ? this.loadedModelUrl.replace(/^.*\/models\//, '') : null;
  }

  /** Live detection config (threshold + cooldown), as set by Admin settings. */
  get detectionConfig(): { detectionThreshold: number; cooldownMs: number } {
    return { detectionThreshold: this.detectionThreshold, cooldownMs: this.cooldownMs };
  }

  /**
   * Update the live detection config from Admin settings. Takes effect
   * immediately — the threshold is read on every scored frame and the
   * cooldown on every detection — including while the engine is running,
   * so no restart is needed. Values are routed through S1's §3
   * validators (C-24 fix): a threshold inside (0, 1) but outside the
   * recommended 0.1–0.9 band is applied as chosen with a warning
   * (Tier A); a threshold outside (0, 1) or non-finite is rejected and
   * the current value is kept (Tier C). A cooldown is applied as
   * chosen (rounded) with warnings below 500 ms / above 10000 ms;
   * negative or non-finite is rejected, keeping the current value.
   * A cooldown change also re-times a cooldown already in progress
   * (shortening it when lowered, extending it when raised), because
   * the cooldown is stored as a deadline, not a started timer.
   */
  setDetectionConfig(options: { detectionThreshold?: number; cooldownMs?: number }): void {
    if (typeof options.detectionThreshold === 'number') {
      this.detectionThreshold = outcomeValue(
        'heed.detectionThreshold',
        validateDetectionThreshold(options.detectionThreshold, this.detectionThreshold),
      );
    }
    if (typeof options.cooldownMs === 'number') {
      this.cooldownMs = outcomeValue(
        'heed.cooldownMs',
        validateCooldownMs(options.cooldownMs, this.cooldownMs),
      );
      if (this.lastDetectionAtMs !== null) {
        this.cooldownUntilMs = this.lastDetectionAtMs + this.cooldownMs;
      }
    }
  }

  /**
   * Set ONLY the live detection threshold (Stream A — the client
   * sensitivity slider's path). Same clamp as setDetectionConfig
   * (0.1–0.9). Takes effect on the next scored frame; no restart.
   * NOTE: the Heed threshold range 0.1–0.9 admits every calibrated
   * sensitivity anchor (0.10 at 100% sits exactly on the lower end).
   */
  setThreshold(threshold: number): void {
    this.setDetectionConfig({ detectionThreshold: threshold });
  }

  /**
   * End-window confirmation bar (Stream E — the client phrase
   * tolerance slider's path, see `toleranceToConfirmationBar` in
   * client-wake-settings.ts). `null` = confirmation OFF: a stage-1
   * detection fires immediately, exactly as before. A number sets
   * the bar a stage-1 detection's end-window re-score must beat
   * before auto-capture starts (see `runInference` /
   * `runConfirmationInference`). Routed through S1's validator
   * (C-25 fix): inside (0, 1) but outside 0.5–0.95 it is applied as
   * chosen with a warning (Tier A); outside (0, 1) or non-finite it
   * is rejected and the current bar is kept (Tier C). Takes effect
   * on the next stage-1 detection; no restart, no model reload. A
   * pending (unconfirmed) detection keeps the bar it started under
   * — changing the bar mid-hold does not re-judge it.
   */
  setConfirmationBar(bar: number | null): void {
    this.confirmationBar = outcomeValue(
      'heed.confirmationBar',
      validateConfirmationBar(bar, this.confirmationBar),
    );
  }

  /** The live confirmation bar, or null when confirmation is off. */
  getConfirmationBar(): number | null {
    return this.confirmationBar;
  }

  /**
   * What this adapter is ACTUALLY applying right now (Stream A) —
   * threshold, cooldown, the live D2 config, and the live
   * end-window confirmation bar (Stream E) — so Admin can show
   * applied values next to client-selected values.
   */
  getAppliedConfig(): AppliedWakeConfig {
    return {
      detectionThreshold: this.detectionThreshold,
      cooldownMs: this.cooldownMs,
      d2: {
        enabled: this.d2Enabled,
        flatLo: this.d2RuntimeConfig.flatFftLo,
        flatHi: this.d2RuntimeConfig.flatFftHi,
        modThresholdDb: this.d2RuntimeConfig.modThresholdDb,
      },
      confirmationBar: this.confirmationBar,
    };
  }

  /**
   * Update the live D2 pre-gate config (Stream A — the client noise
   * filter slider's path). Applies to the NEXT scored window: the
   * gate reads `this.d2RuntimeConfig` on every tick, so there is no
   * restart, no new AudioContext, and no model reload — a plain
   * field write.
   *
   * Serialisation with the lifecycle: scoring is single-threaded
   * (chained through the processing queue) and the gate decision for
   * a tick is computed synchronously before the awaited model run,
   * so a setD2Config landing mid-tick can only affect the NEXT tick
   * — never a half-applied decision. It never touches start/stop
   * state, the startToken, the stream, or the audio graph. Changing
   * the bounds resets the consecutive-frame count (same rule as
   * setD2Enabled): a detection must not be built from one frame
   * scored under the old bounds and one under the new ones.
   *
   * Values are clamped to the D2 safety floors (modulation never
   * below 2.153 dB, flatHi never below the tightest measured bound
   * 0.02793, flatLo never above 0.00304 — Stream E re-scope, see
   * `clampD2GateConfig` in d2-pregate.ts; 0.15 is a warning, not a
   * clamp). A change that clamps to the current values is a no-op.
   */
  setD2Config(config: { enabled?: boolean; flatLo?: number; flatHi?: number; modThresholdDb?: number }): void {
    const nextEnabled = typeof config.enabled === 'boolean' ? config.enabled : this.d2Enabled;
    // Non-finite values (NaN / Infinity) leave the current value
    // alone — they must NOT fall through to clampD2GateConfig, whose
    // "not a number" fallback is the 0.15 default and would silently
    // reset a live bound (Stream F fix: NaN used to reset flatHi to
    // 0.15 instead of leaving it at the applied value).
    const finite = (v: unknown, current: number): number =>
      typeof v === 'number' && Number.isFinite(v) ? v : current;
    const nextConfig = clampD2GateConfig({
      modThresholdDb: finite(config.modThresholdDb, this.d2RuntimeConfig.modThresholdDb),
      flatFftLo: finite(config.flatLo, this.d2RuntimeConfig.flatFftLo),
      flatFftHi: finite(config.flatHi, this.d2RuntimeConfig.flatFftHi),
    });
    const changed =
      nextEnabled !== this.d2Enabled ||
      nextConfig.modThresholdDb !== this.d2RuntimeConfig.modThresholdDb ||
      nextConfig.flatFftLo !== this.d2RuntimeConfig.flatFftLo ||
      nextConfig.flatFftHi !== this.d2RuntimeConfig.flatFftHi;
    if (!changed) return;
    this.d2Enabled = nextEnabled;
    this.d2RuntimeConfig = nextConfig;
    this.aboveCount = 0;
    this.publishD2Status(true);
  }

  /**
   * D2 noise-rejection pre-gate status for Admin display (also mirrored
   * into the shared runtime state, throttled — see `publishD2Status`).
   * `lastDecision` is null until the first window is gated.
   */
  getD2Status(): D2RuntimeStatus & { lastDecision: D2GateDecision | null } {
    return {
      enabled: this.d2Enabled,
      lastPass: this.lastD2Decision ? this.lastD2Decision.pass : null,
      lastModDb: this.lastD2Decision ? this.lastD2Decision.modStdActiveDb : null,
      lastFlatFft: this.lastD2Decision ? this.lastD2Decision.flatFft : null,
      lastFailedRule: this.lastD2Decision ? this.lastD2Decision.failedRule : null,
      lastD2DecisionAt: this.lastD2DecisionAtMs,
      passedWindows: this.d2PassedWindows,
      failedWindows: this.d2FailedWindows,
      // The bounds actually being applied right now (Stream A).
      appliedFlatLo: this.d2RuntimeConfig.flatFftLo,
      appliedFlatHi: this.d2RuntimeConfig.flatFftHi,
      appliedModDb: this.d2RuntimeConfig.modThresholdDb,
      lastDecision: this.lastD2Decision,
    };
  }

  /** S3 N9: windows skipped by the sustained-tone gate (before D2). */
  getMusicSkippedWindows(): number {
    return this.musicSkippedWindows;
  }

  /**
   * Enable/disable the D2 pre-gate at runtime. Shipped default is ON.
   * Exists so the gate's delay contribution can be measured on vs off
   * on the same pipeline (harness / tests); the app never turns it off.
   * Disabling it also resets the consecutive-frame count, so a
   * detection cannot be built from one gated and one ungated frame.
   */
  setD2Enabled(enabled: boolean): void {
    if (this.d2Enabled === enabled) return;
    this.d2Enabled = enabled;
    this.aboveCount = 0;
    this.publishD2Status(true);
  }

  /* -------------------------------------------------------------- */
  /* ULTIMATE MASTER — Stream S2/S3: mic gain + VAD live-apply.     */
  /* -------------------------------------------------------------- */

  /** Live linear mic gain (default 1.0; shipped range 0.5–4.0). */
  getMicGain(): number {
    return this.micGain;
  }

  /**
   * Set the live mic gain — no restart, no new AudioContext, no
   * model reload. Validated via S1's `validateMicGain` (0.5–4.0;
   * Tier-A warning outside 0.5–2.0, clipping warning above 2.0x;
   * <= 0 / non-finite rejected, keeping the current gain). When the
   * detector is running, the change is a plain
   * `gainNode.gain.setTargetAtTime(value, ctx.currentTime, 0.02)`;
   * when it is not running yet, the value is stored and applied by
   * the next `start()` (via the `audio` option or this stored value).
   *
   * Measured (Stream 2): gain acts ONLY via the D2 modulation gate
   * (active-frame set) and the energy gate — never the model input
   * scale (peak-normalisation + CMN make model scores bit-identical
   * wherever the model runs). It is inert 0.35x–16x except quiet
   * voices below ~0.35x and brown-noise modulation above ~5x.
   */
  setMicGain(gain: number): void {
    const value = outcomeValue('heed.micGain', validateMicGain(gain, this.micGain));
    this.micGain = value;
    this.applyGainToNode();
    this.publishGainStatus(true);
  }

  /** Apply the stored gain to the live GainNode, if one exists. */
  private applyGainToNode(): void {
    const node = this.gainNode;
    const ctx = this.audioContext;
    if (!node || !ctx) return;
    try {
      const param = (node as GainNode).gain;
      if (param && typeof param.setTargetAtTime === 'function') {
        const now = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0;
        param.setTargetAtTime(this.micGain, now, 0.02);
      } else if (param) {
        param.value = this.micGain;
      }
    } catch { /* a fake / closed context must never break detection */ }
  }

  /** Live VAD config (energy gate + voice band + D2 active threshold + barge-in). */
  getVadConfig(): VadSettings {
    return { ...this.vadSettings };
  }

  /**
   * Update the live VAD config (design §5.3) — same no-restart
   * pattern as `setD2Config`: the energy gate reads
   * `this.config` on every scoring tick and the D2 active threshold
   * is read per tick, so a change applies to the NEXT tick. Changing
   * any Heed VAD field resets `aboveCount` (same rule as D2
   * changes): a detection must not be built from one frame scored
   * under the old thresholds and one under the new ones.
   *
   * Validated via S1's `validateVadSettings` (field-by-field; a bad
   * field keeps its current value with a warning, the rest apply):
   * energyGateRmsDbfs −120–0 (Tier A warn outside −70…−40),
   * voiceBandMinFraction 0–1 (warn outside 0.05–0.4),
   * d2ActiveRmsDbfs −120–0 (warn outside −50…−30),
   * bargeInRmsDbfs −120–0 (warn outside −60…−30).
   * `D2_MIN_ACTIVE_FRAMES = 3` stays a CONSTANT, never a setting.
   *
   * Measured (Stream 2): the brief's VAD ranges are one flat
   * plateau — every value in RMS −65…−45 × active −48…−36 behaves
   * identically (28/28 TP, 0/21 non-speech FP). The shipped VAD
   * Sensitivity control maps inside the flat region only
   * (RMS −60…−50, active −45…−39 — see `vadSensitivityToThresholds`
   * in `modules/audio/vad.ts`); there is no measured benefit
   * anywhere, only loss past the cliffs (RMS −25, active −30,
   * cliff −18).
   */
  setVadConfig(patch: Partial<VadSettings>): void {
    const outcome = validateVadSettings(patch, this.vadSettings);
    const next = outcome.ok ? outcome.value : outcome.keptValue;
    // validateVadSettings always returns ok (bad fields keep their
    // current value); record its warnings/reasons either way.
    if (!outcome.ok) {
      recordValidationNotice({ kind: 'rejected', field: 'heed.vad', message: outcome.reason });
    } else {
      for (const warning of outcome.warnings) {
        recordValidationNotice({ kind: 'warning', field: 'heed.vad', message: warning });
      }
    }
    const changed =
      next.energyGateRmsDbfs !== this.vadSettings.energyGateRmsDbfs ||
      next.voiceBandMinFraction !== this.vadSettings.voiceBandMinFraction ||
      next.d2ActiveRmsDbfs !== this.vadSettings.d2ActiveRmsDbfs;
    this.vadSettings = next;
    // The energy gate reads this.config on every tick — sync it.
    this.config.energyGateRmsDbfs = next.energyGateRmsDbfs;
    this.config.voiceBandMinFraction = next.voiceBandMinFraction;
    if (changed) {
      this.vadTouched = true;
      this.aboveCount = 0;
    }
    this.publishVadStatus(true);
  }

  /** The live gain status for engine-state / diagnostics. */
  getGainStatus(): GainRuntimeStatus {
    return {
      gain: this.micGain,
      postGainRmsDbfs: this.lastPostGainRmsDbfs,
      preGainRmsDbfs: null, // waveform-owned; the integration stream fills it from the AnalyserNode
      agcOn: null, // constraint-owned; the integration stream fills it from probeAppliedConstraints()
      clippingWarning:
        this.micGain > 2
          ? `Mic gain ${this.micGain}× is above 2.0× — it may clip loud speech. Gain moves the detector's energy gate, not the model input scale.`
          : null,
    };
  }

  /** The live VAD status for engine-state / diagnostics. */
  getVadStatus(): VadRuntimeStatus {
    return {
      energyGateRmsDbfs: this.vadSettings.energyGateRmsDbfs,
      voiceBandMinFraction: this.vadSettings.voiceBandMinFraction,
      d2ActiveRmsDbfs: this.vadSettings.d2ActiveRmsDbfs,
      bargeInRmsDbfs: this.vadSettings.bargeInRmsDbfs,
      owwSpeechActive: null,
      owwHangoverRemaining: null,
      owwHangoverFrames: null,
    };
  }

  /** Mirror the gain status into the shared runtime state (throttled like D2). */
  private publishGainStatus(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastGainPublishedAtMs < 1000) return;
    this.lastGainPublishedAtMs = now;
    setWakeWordRuntime({ gain: this.getGainStatus() });
  }

  /** Mirror the VAD status into the shared runtime state. */
  private publishVadStatus(force = false): void {
    void force;
    setWakeWordRuntime({ vad: this.getVadStatus() });
  }

  /* ---------------------------- end S2/S3 ---------------------------- */

  private readonly baseUrl: string;
  private detectionThreshold: number;
  private readonly explicitThreshold: boolean;
  private cooldownMs: number;
  private d2Enabled: boolean;
  /**
   * End-window confirmation bar (Stream E): null = confirmation OFF
   * (stage-1 fires immediately, pre-existing behaviour); a number is
   * the bar the end-window re-score must beat before auto-capture.
   * Set live by `setConfirmationBar` (App applies the client phrase
   * tolerance slider); read on every stage-1 trigger.
   */
  private confirmationBar: number | null = null;
  /**
   * A stage-1 detection held for end-window confirmation (Stream E).
   * `bar` is snapshotted at hold time: changing the bar mid-hold does
   * not re-judge the held detection. Null when nothing is held.
   */
  private pendingConfirmation: {
    stage1Score: number;
    stage1AtMs: number;
    targetMs: number;
    bar: number;
  } | null = null;
  /**
   * Timer that resolves a pending confirmation at its target time
   * (Stream E fix, 15 Nov 2026): a hold MUST NOT depend on the next
   * scoring tick arriving — a short utterance followed by silence, a
   * finite test burst, or a stalled stream would leave the hold
   * hanging forever (no confirm, no reject, no detection), which is
   * exactly what the App-level hands-free tests A2/A3 hit: the hold
   * was created, the fed frames ended, and no tick ever reached
   * targetMs. The timer re-scores the end window at target time
   * (energy gate only, same rule as the per-tick path) and, if that
   * window is not scorable, schedules the expiry rejection — so a
   * hold always resolves or rejects, even with no further ticks.
   * Cleared whenever the hold is resolved, expires, or is cancelled.
   */
  private confirmationTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * LIVE D2 pre-gate bounds (Stream A). Defaults are the frozen
   * constants (DEFAULT_D2_GATE_CONFIG) and the gate reads this object
   * on every scoring tick — `setD2Config` mutates it in place, so a
   * change applies to the next tick with no restart. The filtering
   * logic itself lives in exactly one place (`d2GateForWindow` /
   * `evaluateD2Gate` in d2-pregate.ts); this is only the parameters.
   */
  private d2RuntimeConfig: D2GateConfig = { ...DEFAULT_D2_GATE_CONFIG };

  private state: AdapterState = 'idle';
  /**
   * Start-generation counter (RC3): incremented by stop() and by every
   * start(). An in-flight start() re-checks its captured token after
   * EVERY await — a changed token means stop() (or a newer start())
   * ran meanwhile, and the stale attempt must abort silently instead
   * of setting running: true afterwards.
   */
  private startToken = 0;
  private phrase: string | null = null;
  private onDetected: ((detail?: WakeWordDetection) => void) | null = null;
  private onError: ((e: string) => void) | null = null;

  private session: ort.InferenceSession | null = null;
  /**
   * §AL Stream 2 — faster loading: the ONNX runtime (onnxruntime-web
   * WASM) is loaded LAZILY, only when the model actually loads
   * (loadConfigAndModel, i.e. after first paint on the first start()),
   * never at module evaluation. `ort` is therefore a type-only import
   * above; every runtime use goes through `loadOrt()` / this field.
   * (Note: App.tsx still statically imports the openWakeWord adapter,
   * which statically imports onnxruntime-web — so the runtime still
   * rides in the app bundle today. This change makes the Heed adapter
   * itself lazy and lets a future App-level lazy adapter import split
   * the chunk; it does not by itself remove the runtime from the
   * initial bundle. The MODEL FILE (wake.onnx) was already lazy: it
   * is fetched only in start(), never at import/first paint.)
   */
  private ortModule: typeof import('onnxruntime-web') | null = null;

  private async loadOrt(): Promise<typeof import('onnxruntime-web')> {
    if (!this.ortModule) this.ortModule = await import('onnxruntime-web');
    return this.ortModule;
  }
  private loadedModelUrl: string | null = null;
  private config: HeedConfig = {
    threshold: HEED_COMPILED_CONFIG.threshold,
    consecutiveFrames: HEED_COMPILED_CONFIG.consecutiveFrames,
    refractoryMs: HEED_COMPILED_CONFIG.refractoryMs,
    emaAlpha: HEED_COMPILED_CONFIG.emaAlpha,
    energyGateRmsDbfs: HEED_COMPILED_CONFIG.energyGateRmsDbfs,
    voiceBandMinFraction: HEED_COMPILED_CONFIG.voiceBandMinFraction,
  };

  private audioContext: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  /**
   * S2/S3 — mic gain. The GainNode sits between the
   * MediaStreamSource and the worklet (`source -> GainNode ->
   * worklet`); it is owned by this adapter, created per start(),
   * torn down in teardownAudio()/closeOwned(). The waveform
   * AnalyserNode keeps tapping the PRE-gain stream (it shows what
   * the mic hears); `lastPostGainRmsDbfs` is the post-gain RMS the
   * detector actually receives.
   */
  private micGain = 1;
  private gainNode: GainNode | null = null;
  /** Live VAD thresholds (S2/S3) — see setVadConfig(). */
  private vadSettings: VadSettings = { ...DEFAULT_VAD_SETTINGS };
  /** True once setVadConfig() has ever moved a Heed VAD field: a
   * later sidecar load must not clobber the live values. */
  private vadTouched = false;
  /** Post-gain RMS (dBFS) of the most recent worklet chunk, or null. */
  private lastPostGainRmsDbfs: number | null = null;
  private lastGainPublishedAtMs = 0;
  private processingQueue: Promise<void> = Promise.resolve();
  private preprocessor = new StreamingPreprocessor();
  private ema = 0;
  private aboveCount = 0;
  /** Internal refractory: last trigger, ms since epoch (-Infinity = never). */
  private lastTriggerMs = -Infinity;
  /** Outer (Admin) cooldown, stored as a deadline so setDetectionConfig can re-time it. */
  private lastDetectionAtMs: number | null = null;
  private cooldownUntilMs = 0;
  /** Total samples ingested since start() — drives the 100 ms scoring boundaries. */
  private totalIngestedSamples = 0;
  /** D2 pre-gate bookkeeping (see getD2Status / publishD2Status). */
  private lastD2Decision: D2GateDecision | null = null;
  private d2PassedWindows = 0;
  private d2FailedWindows = 0;
  /** S3 N9: windows skipped by the sustained-tone (music-vs-voice) gate, before D2. */
  private musicSkippedWindows = 0;
  private lastD2PublishedPass: boolean | null = null;
  private lastD2PublishedAtMs = 0;
  /** Wall-clock time of the last gated window (for Admin's timestamp). */
  private lastD2DecisionAtMs: number | null = null;
  /**
   * Gate-decision event logging (see logD2GateDecision): the pass/fail
   * value of the last decision that produced an event, so events fire
   * on transition only and a 100 ms tick cannot flood the capped (50)
   * event log. Null until the first gated window.
   */
  private lastD2LoggedPass: boolean | null = null;
  /** Wall-clock time of the last gate-decision event (5 s re-log cap). */
  private lastD2GateEventAtMs = 0;

  constructor(options: HeedAdapterOptions = {}) {
    this.baseUrl = (options.baseUrl ?? MODEL_BASE_URL).replace(/\/+$/, '');
    this.explicitThreshold = typeof options.detectionThreshold === 'number';
    // C-27 fix: route construction through the same §3 validators as
    // setDetectionConfig — warn + apply for range (Tier A); reject
    // non-finite / non-probability with the provider-aware default
    // (Heed 0.75) + warn (Tier C). Previously these were assigned
    // with no validation at all. An ABSENT option is initialisation
    // (the documented default), not a corrupt value — it is not
    // validated, so no spurious rejection notice is recorded.
    this.detectionThreshold =
      typeof options.detectionThreshold === 'number'
        ? outcomeValue(
            'heed.detectionThreshold',
            validateDetectionThreshold(options.detectionThreshold, HEED_DEFAULT_THRESHOLD),
          )
        : HEED_DEFAULT_THRESHOLD;
    this.cooldownMs =
      typeof options.cooldownMs === 'number'
        ? outcomeValue('heed.cooldownMs', validateCooldownMs(options.cooldownMs, DEFAULT_COOLDOWN_MS))
        : DEFAULT_COOLDOWN_MS;
    this.d2Enabled = options.d2Enabled ?? true;
  }

  /**
   * Resume this adapter's own AudioContext — the fix for a context the
   * browser created suspended (RC1). Called from later user gestures
   * (first tap / keypress, mic-button tap, tab-visible) because a
   * permission-prompt click's transient activation expires while the
   * model loads. Returns true only when the detector ends up running
   * with audio flowing. Never creates a second AudioContext. A no-op
   * (false) when there is no suspended context to resume.
   */
  async resume(): Promise<boolean> {
    if (this.state === 'running') return true;
    if (this.state !== 'suspended' || !this.audioContext) return false;
    const ctx = this.audioContext;
    try {
      // Older runtimes / unit-test fakes may not implement resume().
      if (typeof ctx.resume === 'function') await ctx.resume();
    } catch { /* the state check below decides */ }
    if (this.audioContext !== ctx) return false; // stopped while resuming
    const ctxState = ctx.state as WakeWordAudioContextState;
    if (ctxState === 'running') {
      this.state = 'running';
      setWakeWordRuntime({ running: true, phrase: this.phrase, lastError: null, audioContextState: 'running' });
      logDetectorEvent('detector-started', `Heed detector resumed for “${this.phrase ?? 'hey ali'}” after the browser suspended audio — microphone audio flowing.`);
      return true;
    }
    setWakeWordRuntime({ audioContextState: ctxState });
    return false;
  }

  async start(
    stream: MediaStream,
    phrase: string,
    onDetected: (detail?: WakeWordDetection) => void,
    onError: (e: string) => void,
    audio?: { gain?: number },
  ): Promise<void> {
    this.onDetected = onDetected;
    this.onError = onError;
    // §AM (Stream S3 — SPEED): TTS voice pre-warm. The browser loads
    // its speech-synthesis voices asynchronously; warming them now —
    // during the ~1 s model load that follows — means the voice list
    // is ready by the time the first reply is spoken, instead of the
    // first reply paying the voice-load delay. Fire-and-forget and
    // guarded: a no-op wherever speechSynthesis is absent, never
    // speaks, never selects a voice (voice selection stays with
    // modules/text-to-speech/voices.ts), never throws.
    try {
      prewarmTtsVoices();
    } catch { /* pre-warm must never break detection startup */ }
    // S2/S3 — optional 5th param (backwards-compatible): a live mic
    // gain for this start. Validated by setMicGain; stored when the
    // detector is not running yet and applied by the GainNode below.
    if (audio?.gain !== undefined) this.setMicGain(audio.gain);
    if (this.state !== 'idle') await this.stop();

    // Every start() takes a fresh generation; stop() (or a newer
    // start()) changing startToken aborts this attempt after its awaits.
    const token = ++this.startToken;
    const cancelled = (): boolean => token !== this.startToken;

    // NEVER fall back to another phrase: this adapter only runs "hey ali".
    const normalized = phrase.trim().toLowerCase();
    if (normalized !== 'hey ali') {
      const message = `needs-model: Heed adapter only supports phrase "hey ali" (got "${phrase}"); no model exists for another phrase here.`;
      setWakeWordRuntime({ running: false, phrase: null, lastError: message });
      onError(message);
      throw new Error(message);
    }

    if (typeof AudioContext === 'undefined' && typeof (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext === 'undefined') {
      const message = 'wake-word-unsupported: this browser has no AudioContext, so on-device wake-word detection cannot run here.';
      setWakeWordRuntime({ running: false, phrase: null, lastError: message });
      onError(message);
      throw new Error(message);
    }

    this.state = 'loading';
    try {
      await this.loadConfigAndModel();
    } catch (e) {
      const message = e instanceof Error && /^(heed-format-mismatch|heed-config-missing):/.test(e.message)
        ? e.message
        : `wake-word-model-load-failed: ${e instanceof Error ? e.message : String(e)}`;
      this.state = 'idle';
      setWakeWordRuntime({ running: false, phrase: null, lastError: message });
      onError(message);
      throw new Error(message);
    }
    // RC3: a stop() / provider switch during model load must not leave
    // this attempt running afterwards.
    if (cancelled()) return;
    // RC2: never attach to a dead stream — refuse (and let the app retry
    // on a fresh stream) instead of reporting running on ended tracks.
    if (!isMediaStreamLive(stream)) {
      const message = 'wake-word-stream-ended: the microphone stream ended before the detector could attach to it (tracks stopped while the model was loading).';
      this.state = 'idle';
      setWakeWordRuntime({ running: false, phrase: null, lastError: message });
      logDetectorEvent('detector-start-failed', message);
      onError(message);
      throw new Error(message);
    }

    // The audio graph for THIS start attempt — kept in locals so a
    // cancellation can only tear down its own graph, never a newer
    // attempt's (see closeOwned()).
    let ctx: AudioContext | null = null;
    let node: AudioWorkletNode | null = null;
    let gainNode: GainNode | null = null;
    try {
      this.phrase = phrase;
      this.resetInferenceState();
      const Ctor: typeof AudioContext =
        typeof AudioContext !== 'undefined'
          ? AudioContext
          : (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new Ctor({ sampleRate: HEED_SAMPLE_RATE });
      this.audioContext = ctx;
      const source = ctx.createMediaStreamSource(stream);
      // S2/S3 — GainNode insertion (design §5.1, binding staging
      // order): source -> GainNode(gain) -> worklet. The gain node
      // is owned by this adapter, created per start(). Older
      // runtimes / unit-test fakes without createGain fall back to
      // the direct source -> worklet connection (gain stays stored
      // and applies on the next start that can create a node).
      if (typeof ctx.createGain === 'function') {
        gainNode = ctx.createGain();
        this.gainNode = gainNode;
        this.applyGainToNode();
      }
      const blob = new Blob([AUDIO_PROCESSOR], { type: 'application/javascript' });
      const workletUrl = URL.createObjectURL(blob);
      try {
        await ctx.audioWorklet.addModule(workletUrl);
      } finally {
        URL.revokeObjectURL(workletUrl);
      }
      if (cancelled()) {
        await this.closeOwned(ctx, node, gainNode);
        return;
      }
      if (!isMediaStreamLive(stream)) {
        await this.closeOwned(ctx, node, gainNode);
        const message = 'wake-word-stream-ended: the microphone stream ended while the detector was starting.';
        this.state = 'idle';
        setWakeWordRuntime({ running: false, phrase: null, lastError: message });
        logDetectorEvent('detector-start-failed', message);
        onError(message);
        throw new Error(message);
      }
      node = new AudioWorkletNode(ctx, 'audio-processor');
      this.workletNode = node;
      node.port.onmessage = (event: MessageEvent<Float32Array>) => {
        const chunk = event.data;
        if (!chunk) return;
        this.processingQueue = this.processingQueue
          .then(() => this.processChunk(chunk))
          .catch((err: unknown) => this.reportError(err));
      };
      if (gainNode) {
        source.connect(gainNode);
        gainNode.connect(node);
      } else {
        source.connect(node);
      }
      // Keep the graph alive: the worklet outputs silence, so this is inaudible.
      node.connect(ctx.destination);
      // RC1: a context created with no user gesture in scope starts
      // SUSPENDED — its worklet never fires and no audio reaches the
      // model. Resume it now and VERIFY state === 'running' before
      // claiming the detector runs; if it stays suspended, report the
      // distinct 'wake-word-suspended' state instead of running: true.
      // (The resume() call is guarded: unit-test fakes have no resume().)
      if (typeof ctx.resume === 'function') {
        try {
          await ctx.resume();
        } catch { /* the state check below decides */ }
      }
      if (cancelled()) {
        await this.closeOwned(ctx, node, gainNode);
        return;
      }
      if (!isMediaStreamLive(stream)) {
        await this.closeOwned(ctx, node, gainNode);
        const message = 'wake-word-stream-ended: the microphone stream ended while the detector was starting.';
        this.state = 'idle';
        setWakeWordRuntime({ running: false, phrase: null, lastError: message });
        logDetectorEvent('detector-start-failed', message);
        onError(message);
        throw new Error(message);
      }
      const ctxState = ctx.state as WakeWordAudioContextState;
      if (ctxState !== 'running') {
        this.state = 'suspended';
        const message = `wake-word-suspended: the browser created the wake-word AudioContext ${ctxState} (no user gesture yet) and resume() left it ${ctxState}, so no audio reaches the detector. Tap anywhere to enable hands-free listening.`;
        setWakeWordRuntime({ running: false, phrase, lastError: message, audioContextState: ctxState });
        logDetectorEvent('detector-suspended', message);
        onError(message);
        return;
      }
      this.state = 'running';
      setWakeWordRuntime({ running: true, phrase, lastError: null, audioContextState: 'running' });
      this.publishGainStatus(true);
      this.publishVadStatus(true);
      logDetectorEvent('detector-started', `Heed detector started for “${phrase}” — microphone audio flowing (threshold ${this.detectionThreshold}, D2 pre-gate ${this.d2Enabled ? 'on' : 'off'}).`);
    } catch (e) {
      if (cancelled()) {
        await this.closeOwned(ctx, node, gainNode);
        return;
      }
      // A 'wake-word-stream-ended' refusal thrown above keeps its own
      // message (the app retries it on a fresh stream); anything else
      // is a genuine start failure.
      if (e instanceof Error && e.message.startsWith('wake-word-stream-ended:')) {
        throw e;
      }
      await this.closeOwned(ctx, node, gainNode);
      const message = `wake-word-start-failed: ${e instanceof Error ? e.message : String(e)}`;
      this.state = 'idle';
      setWakeWordRuntime({ running: false, phrase: null, lastError: message });
      onError(message);
      throw new Error(message);
    }
  }

  async stop(): Promise<void> {
    // Cancel any in-flight start(): its post-await token checks abort
    // it silently instead of setting running: true afterwards (RC3).
    // stop() during 'loading' therefore cancels the pending load.
    this.startToken += 1;
    this.lastDetectionAtMs = null;
    this.cooldownUntilMs = 0;
    this.pendingConfirmation = null;
    this.clearConfirmationTimer();
    const wasActive = this.state !== 'idle';
    const stoppedPhrase = this.phrase;
    this.phrase = null;
    this.state = 'idle';
    await this.teardownAudio();
    // NOTE: the mic stream belongs to the app — its tracks are NOT stopped here.
    setWakeWordRuntime({ running: false, phrase: null, audioContextState: null });
    if (wasActive) {
      logDetectorEvent('detector-stopped', stoppedPhrase ? `Heed detector stopped for “${stoppedPhrase}”.` : 'Heed detector stopped during start-up.');
    }
  }

  /**
   * Load `wake.json` (falling back to compiled-in constants when the fetch
   * itself fails) and the FP32 `wake.onnx` model — and nothing else.
   *
   * §AM (Stream S3 — SPEED): the config fetch and the model load run
   * CONCURRENTLY (they are independent — the session does not depend
   * on the config). Before §AM they were sequential, so the config
   * fetch latency sat on the cold-start critical path. Error precedence
   * is unchanged: a malformed sidecar still surfaces its config error
   * (the concurrent session load's failure, if any, is swallowed — it
   * is retried on the next start). After a FRESH session load, one
   * dummy inference warms the WASM kernels (see `warmupModelSession`):
   * the first real `session.run` costs ~27 ms unwarmed vs ~0.5 ms
   * steady (measured §AM), and that spike used to land on the first
   * scored tick. A cached session is never re-warmed.
   */
  private async loadConfigAndModel(): Promise<void> {
    const configUrl = `${this.baseUrl}/${MODEL_DIR}/${CONFIG_FILE}`;
    const modelUrl = `${this.baseUrl}/${MODEL_DIR}/${MODEL_FILE}`;
    const configPromise = this.loadConfig(configUrl);
    const sessionPromise: Promise<ort.InferenceSession | null> =
      this.loadedModelUrl === modelUrl && this.session
        ? Promise.resolve(null) // already loaded — no reload, no warmup
        : (async (): Promise<ort.InferenceSession> => {
            const ort = await this.loadOrt();
            const sessionOptions: ort.InferenceSession.SessionOptions = { executionProviders: ['wasm'] };
            const session = await ort.InferenceSession.create(modelUrl, sessionOptions);
            assertHeedModelShape(session);
            return session;
          })();
    // A config failure must not leave the concurrent session load as
    // an unhandled rejection — and the config error keeps its
    // precedence, exactly as when the loads were sequential.
    sessionPromise.catch(() => {});
    const config = await configPromise;
    this.config = config;
    if (!this.explicitThreshold) {
      this.detectionThreshold = config.threshold;
    }
    // S2/S3 — VAD sync: a sidecar load is the source of truth for the
    // energy gate UNTIL setVadConfig() has ever moved a Heed VAD field
    // (vadTouched); after that the live values win and the sidecar
    // must not clobber them. When untouched, the sidecar values flow
    // into the live VAD settings so getVadConfig() reports the truth.
    if (this.vadTouched) {
      this.config.energyGateRmsDbfs = this.vadSettings.energyGateRmsDbfs;
      this.config.voiceBandMinFraction = this.vadSettings.voiceBandMinFraction;
    } else {
      this.vadSettings = {
        ...this.vadSettings,
        energyGateRmsDbfs: config.energyGateRmsDbfs,
        voiceBandMinFraction: config.voiceBandMinFraction,
      };
    }

    if (this.loadedModelUrl === modelUrl && this.session) {
      return; // already loaded
    }
    const session = await sessionPromise;
    if (session === null) return; // already loaded (cached session)
    this.session = session;
    this.loadedModelUrl = modelUrl;
    await this.warmupModelSession(session);
  }

  /**
   * §AM (Stream S3 — SPEED) — first-inference warmup: run one dummy
   * inference on a zero mel tensor right after a FRESH session load,
   * so the WASM kernels are warm before the first real scored tick.
   * Measured (§AM baseline): first `session.run` 26.9 ms unwarmed vs
   * 0.57 ms steady — the spike used to land on the first scored tick
   * (and on a detection tick whenever the detector's first scored
   * window was also the model's first run). The dummy run writes no
   * adapter state, scores nothing, and cannot fire a detection.
   * Guarded: a warmup failure is logged and ignored — it must never
   * fail startup (the first real tick warms up instead, as before).
   */
  private async warmupModelSession(session: ort.InferenceSession): Promise<void> {
    try {
      const ort = await this.loadOrt();
      const inputName = session.inputNames[0] ?? 'mel';
      const outputName = session.outputNames[0] ?? 'logit';
      const tensor = new ort.Tensor('float32', new Float32Array(HEED_N_MELS * HEED_N_FRAMES), [
        1,
        HEED_N_MELS,
        HEED_N_FRAMES,
      ]);
      const result = await session.run({ [inputName]: tensor });
      // Touch the output so the run cannot be skipped as dead work.
      void (result[outputName] as ort.Tensor | undefined)?.data?.[0];
    } catch (e) {
      console.warn(
        `[heed] model warmup inference failed (ignored — the first real tick will warm up instead): ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  /**
   * Fetch `wake.json`. A fetch/network failure falls back to the compiled-in
   * constants with a warning (never a refusal). A fetched sidecar that is
   * malformed — wrong phrase, non-numeric threshold, n_fft != 512 — is a
   * hard `heed-config-missing:` / `heed-format-mismatch:` refusal.
   */
  private async loadConfig(url: string): Promise<HeedConfig> {
    const fallback: HeedConfig = {
      threshold: HEED_COMPILED_CONFIG.threshold,
      consecutiveFrames: HEED_COMPILED_CONFIG.consecutiveFrames,
      refractoryMs: HEED_COMPILED_CONFIG.refractoryMs,
      emaAlpha: HEED_COMPILED_CONFIG.emaAlpha,
      energyGateRmsDbfs: HEED_COMPILED_CONFIG.energyGateRmsDbfs,
      voiceBandMinFraction: HEED_COMPILED_CONFIG.voiceBandMinFraction,
    };
    let raw: unknown;
    try {
      if (typeof fetch !== 'function') throw new Error('fetch unavailable');
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      raw = await res.json();
    } catch (e) {
      console.warn(
        `[heed] wake.json could not be fetched (${url}); using compiled-in constants from wake.json: ${e instanceof Error ? e.message : String(e)}`,
      );
      return fallback;
    }
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new Error('heed-config-missing: wake.json did not parse to an object.');
    }
    const cfg = raw as Record<string, unknown>;
    if (typeof cfg.phrase === 'string' && cfg.phrase.trim().toLowerCase() !== 'hey ali') {
      throw new Error(`heed-config-missing: wake.json phrase is "${cfg.phrase}", expected "hey ali".`);
    }
    if (typeof cfg.n_fft === 'number' && cfg.n_fft !== 512) {
      throw new Error(
        `heed-format-mismatch: wake.json n_fft=${cfg.n_fft} but this preprocessor uses n_fft=512. Re-export the model from the current heed ('heed export <project>').`,
      );
    }
    const threshold = cfg.threshold;
    if (typeof threshold !== 'number' || !Number.isFinite(threshold)) {
      throw new Error('heed-config-missing: wake.json has no numeric threshold.');
    }
    // C-27: a finite sidecar threshold goes through the §3 validator
    // — inside (0, 1) it applies as chosen with Tier-A warnings
    // outside 0.1–0.9; outside (0, 1) it is not a probability and the
    // malformed sidecar is a hard refusal (the already-refused cases
    // in design §3.2.6 stay hard refusals: wrong phrase, non-numeric
    // threshold, n_fft != 512).
    if (threshold <= 0 || threshold >= 1) {
      throw new Error(
        `heed-config-missing: wake.json threshold ${threshold} is not a probability (it must be between 0 and 1).`,
      );
    }
    const validatedThreshold = outcomeValue(
      'heed.detectionThreshold',
      validateDetectionThreshold(threshold, fallback.threshold),
    );
    const trigger = (typeof cfg.trigger === 'object' && cfg.trigger !== null ? cfg.trigger : {}) as Record<string, unknown>;
    const gate = (typeof cfg.energy_gate === 'object' && cfg.energy_gate !== null ? cfg.energy_gate : {}) as Record<string, unknown>;
    // C-28 fix: validate the sidecar as a whole — sane ranges with
    // warnings (consecutiveFrames 1–10, refractory 0–5000 ms,
    // emaAlpha 0–1, energyGate −120–0 dBFS, voiceBand 0–1); non-finite
    // leaves the current (compiled-in fallback) value alone + warns
    // (S1's pattern), never resets to a default. Out-of-range finite
    // values are clamped to the sane range with a warning.
    const sidecarNumber = (value: unknown, fb: number, min: number, max: number, field: string): number => {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        recordValidationNotice({
          kind: 'warning',
          field: `heed.${field}`,
          message: `wake.json ${field} ${String(value)} is not a number — keeping the compiled-in value ${fb}.`,
          applied: String(fb),
        });
        return fb;
      }
      if (value < min || value > max) {
        const clamped = Math.min(max, Math.max(min, value));
        recordValidationNotice({
          kind: 'warning',
          field: `heed.${field}`,
          message: `wake.json ${field} ${value} is outside the usable range ${min}…${max} — using ${clamped}.`,
          requested: String(value),
          applied: String(clamped),
        });
        return clamped;
      }
      return value;
    };
    return {
      threshold: validatedThreshold,
      consecutiveFrames: Math.round(
        sidecarNumber(trigger.consecutive_frames, fallback.consecutiveFrames, 1, 10, 'consecutiveFrames'),
      ),
      refractoryMs: sidecarNumber(
        typeof trigger.refractory_seconds === 'number' ? trigger.refractory_seconds * 1000 : trigger.refractory_seconds,
        fallback.refractoryMs,
        0,
        5000,
        'refractoryMs',
      ),
      emaAlpha: sidecarNumber(trigger.ema_alpha, fallback.emaAlpha, 0, 1, 'emaAlpha'),
      energyGateRmsDbfs: sidecarNumber(gate.rms_threshold_dbfs, fallback.energyGateRmsDbfs, -120, 0, 'energyGateRmsDbfs'),
      voiceBandMinFraction: sidecarNumber(gate.voice_band_min_fraction, fallback.voiceBandMinFraction, 0, 1, 'voiceBandMinFraction'),
    };
  }

  private resetInferenceState(): void {
    this.preprocessor.reset();
    this.ema = 0;
    this.aboveCount = 0;
    this.pendingConfirmation = null;
    this.clearConfirmationTimer();
    this.lastTriggerMs = -Infinity;
    this.lastDetectionAtMs = null;
    this.cooldownUntilMs = 0;
    this.totalIngestedSamples = 0;
    this.lastD2Decision = null;
    this.d2PassedWindows = 0;
    this.d2FailedWindows = 0;
    this.lastD2PublishedPass = null;
    this.lastD2PublishedAtMs = 0;
    this.lastD2DecisionAtMs = null;
    this.lastD2LoggedPass = null;
    this.lastD2GateEventAtMs = 0;
    this.lastPostGainRmsDbfs = null;
    this.publishD2Status(true);
  }

  /**
   * Log a D2 gate decision to the detector event log — transition-only,
   * so the 100 ms scoring tick cannot flood the capped (50) log:
   *   - 'd2-gate-skipped' on the first skip of a run (re-logged at most
   *     every 5 s while skips continue, so a long skip run stays
   *     visible with fresh values instead of going stale);
   *   - 'd2-gate-passed' on the first pass after a skip run.
   * A pass with no preceding skip logs nothing (quiet start-up).
   * A skipped window has NO model score — the model never ran — so the
   * detail reports the measured flatness + modulation and which rule
   * failed; the event's own timestamp is WHEN it happened.
   */
  private logD2GateDecision(decision: D2GateDecision): void {
    const now = Date.now();
    // The bounds shown are the ones actually applied (Stream A live
    // config), not the frozen defaults — they can differ after a
    // noise-filter change.
    const cfg = this.d2RuntimeConfig;
    const values = `flatness ${decision.flatFft.toExponential(2)} (needs ${cfg.flatFftLo}–${cfg.flatFftHi}), modulation ${decision.modStdActiveDb.toFixed(2)} dB (needs ≥ ${cfg.modThresholdDb})`;
    if (!decision.pass) {
      const isTransition = this.lastD2LoggedPass !== false;
      const dueRelog = now - this.lastD2GateEventAtMs >= 5000;
      if (isTransition || dueRelog) {
        this.lastD2LoggedPass = false;
        this.lastD2GateEventAtMs = now;
        logDetectorEvent(
          'd2-gate-skipped',
          `D2 pre-gate skipped a window — ${values}, failed: ${decision.failedRule ?? 'unknown'}. The model never ran on this window, so there is no model score.`,
        );
      }
      return;
    }
    if (this.lastD2LoggedPass === false) {
      this.lastD2LoggedPass = true;
      this.lastD2GateEventAtMs = now;
      logDetectorEvent(
        'd2-gate-passed',
        `D2 pre-gate passing again — ${values}. Windows are being scored by the model.`,
      );
    }
  }

  /**
   * Mirror the D2 status into the shared runtime state for Admin
   * display. Throttled on purpose: the runtime state feeds React state
   * in App, so publishing every ~100 ms tick would re-render the whole
   * app 10×/s. Publish when the pass/fail decision flips, or at most
   * once per second while it stays the same.
   */
  private publishD2Status(force = false): void {
    const now = Date.now();
    const pass = this.lastD2Decision ? this.lastD2Decision.pass : null;
    if (!force && pass === this.lastD2PublishedPass && now - this.lastD2PublishedAtMs < 1000) return;
    this.lastD2PublishedPass = pass;
    this.lastD2PublishedAtMs = now;
    const { lastDecision: _ignored, ...status } = this.getD2Status();
    void _ignored;
    setWakeWordRuntime({ d2: status });
  }

  /**
   * One 40 ms worklet frame (§AM: 640 samples, down from 80 ms):
   * ingest it in slices split at the 100 ms scoring boundaries, and
   * score the 1 s window ending at each boundary (at most one boundary
   * per 40 ms chunk — a chunk never spans two boundaries). Ingest
   * (filter + ring buffer) stays continuous across slices; scoring
   * never runs synchronously inside the worklet callback and never
   * overlaps itself (chained through the processing queue by the caller).
   *
   * The energy gate is evaluated at each boundary, on the window
   * ending there — the same window the model would score — exactly
   * as the 100 ms-chunk harness evaluated it once per chunk.
   */
  private async processChunk(chunk: Float32Array): Promise<void> {
    // Stale queued frames (e.g. posted just before stop()) must never
    // be scored or fire a detection after the detector stopped.
    if (this.state !== 'running') return;
    // S2/S3 — post-gain RMS: the worklet receives audio AFTER the
    // GainNode, so these chunks are what the detector actually hears.
    // (The waveform AnalyserNode taps the PRE-gain stream instead.)
    let sumSq = 0;
    for (let i = 0; i < chunk.length; i++) {
      const v = chunk[i] ?? 0;
      sumSq += v * v;
    }
    const chunkRms = chunk.length === 0 ? 0 : Math.sqrt(sumSq / chunk.length);
    this.lastPostGainRmsDbfs = chunkRms < 1e-9 ? -Infinity : 20 * Math.log10(chunkRms);
    this.publishGainStatus();
    let offset = 0;
    while (offset < chunk.length) {
      const take = Math.min(
        SCORE_BOUNDARY_SAMPLES - (this.totalIngestedSamples % SCORE_BOUNDARY_SAMPLES),
        chunk.length - offset,
      );
      this.preprocessor.ingest(chunk.subarray(offset, offset + take));
      this.totalIngestedSamples += take;
      offset += take;
      if (this.totalIngestedSamples % SCORE_BOUNDARY_SAMPLES !== 0) continue;
      await this.scoreCurrentWindow();
    }
  }

  /**
   * Score the 1 s window ending at the latest 100 ms boundary.
   *
   * Scoring order per tick (features computed ONCE and shared):
   *   energy gate -> [pending confirmation, if due] -> D2 pre-gate
   *   (from the same window features) -> model. A window that fails
   *   D2 is skipped before the model runs and breaks the
   *   2-consecutive-frames count, exactly as the offline pre-gate
   *   evaluation simulated it.
   *
   * Confirmation (Stream E) is checked BEFORE the D2 gate on
   * purpose: Stream D's measured variant (A) re-scores the end
   * window with the energy gate only, so a D2-skipped end window
   * must not silently kill the confirmation — the hold waits for
   * the next scorable window (bounded by CONFIRMATION_EXPIRY_MS).
   * The confirmation re-score runs the model directly on this
   * tick's mel; it never invents a score for a skipped window.
   */
  private async scoreCurrentWindow(): Promise<void> {
    const nowMs = Date.now();
    // A hold whose end window never became scorable expires: drop it
    // (with an event) and keep scoring normally on this tick.
    if (this.pendingConfirmation && nowMs > this.pendingConfirmation.targetMs + CONFIRMATION_EXPIRY_MS) {
      const held = this.pendingConfirmation;
      this.pendingConfirmation = null;
      this.clearConfirmationTimer();
      logDetectorEvent(
        'wake-confirmation-rejected',
        `Held stage-1 detection (score ${held.stage1Score.toFixed(3)}) expired — no scorable end window arrived within ${(CONFIRMATION_EXPIRY_MS / 1000).toFixed(1)} s after the confirmation target, so no auto-capture started and no end-window score exists.`,
      );
    }
    const gate = heedEnergyGate(
      this.preprocessor.filteredBuffer,
      this.config.energyGateRmsDbfs,
      this.config.voiceBandMinFraction,
    );
    if (!gate.pass) {
      this.ema *= 0.5;
      this.aboveCount = 0;
      return;
    }
    // One shared feature pass for this window: log-mel for the model
    // AND the mean power spectrum the D2 gate needs — no second STFT.
    const { mel, meanPowerSpectrum } = this.preprocessor.computeMelWithSpectrum();
    if (this.pendingConfirmation && nowMs >= this.pendingConfirmation.targetMs) {
      await this.runConfirmationInference(nowMs, mel);
      return;
    }
    // §AM (Stream S3 — SPEED): the modulation + flatness features for
    // this window are computed ONCE here and shared by the music gate
    // and the D2 gate below. Before §AM the music gate computed both
    // and the D2 gate then re-computed both from scratch on the same
    // window (~0.05 ms/tick of pure duplication). The shared values
    // are the SAME features the two gates computed before, so every
    // decision is identical:
    //   - modulation at the frozen -42 dBFS active threshold
    //     (`computeModulationForActiveThreshold` at -42 returns exactly
    //     what `computeD2Modulation` returns — pinned by test), which
    //     is what the music gate's rule was measured at AND what the
    //     D2 gate uses at the shipped VAD config;
    //   - flatness from the same mean power spectrum.
    // When a live VAD change moved the D2 active threshold away from
    // -42, the D2 modulation is still recomputed at that live
    // threshold exactly as before (only the shared flatness is reused)
    // — the music gate keeps its -42 modulation in all cases.
    const { modStdActiveDb: mod42, nActive: nActive42 } = computeModulationForActiveThreshold(
      this.preprocessor.filteredBuffer,
      D2_ACTIVE_RMS_DBFS,
    );
    const flatFft = computeD2FlatFft(meanPowerSpectrum);
    // S3 N9 (music-vs-voice): sustained-tone gate BEFORE D2. A window
    // classified as music (dominant-bin share >= 0.50 AND modulation
    // < 1.5 dB — pure tones / held notes only) is skipped exactly like
    // a D2-skipped window: the model never sees it and the 2-frame
    // count resets. Recorded speech never reaches a 0.50 dominant-bin
    // share (worst measured 0.39), so this cannot skip a genuine
    // "Hey Ali" on the recorded sets; D2 runs unchanged afterwards
    // and remains the non-speech defence. Real music with vocals and
    // dynamics usually fails this rule and is NOT claimed rejected.
    {
      const maxBinShare = computeMaxBinShare(meanPowerSpectrum);
      if (classifyMusicVsVoice({ maxBinShare, modStdActiveDb: mod42, flatFft }) === 'music') {
        this.musicSkippedWindows += 1;
        this.aboveCount = 0;
        return;
      }
    }
    if (this.d2Enabled) {
      // The gate reads the LIVE runtime config (Stream A): the bounds
      // are the frozen defaults until a noise-filter change moves
      // them, and the filtering logic is the same single code path.
      // S2/S3 — live D2 active threshold: at the frozen −42 dBFS the
      // shipped `d2GateForWindow` runs unchanged (measured behaviour
      // preserved exactly) — here with the SHARED features (§AM), so
      // no second modulation/flatness pass runs; when `setVadConfig`
      // moved the threshold, the modulation is recomputed with the
      // parameterised helper and the same `evaluateD2Gate` rule is
      // applied (shared flatness reused — it does not depend on the
      // active threshold).
      let decision: D2GateDecision;
      if (this.vadSettings.d2ActiveRmsDbfs === D2_ACTIVE_RMS_DBFS) {
        decision = d2GateForWindow(
          this.preprocessor.filteredBuffer,
          meanPowerSpectrum,
          this.d2RuntimeConfig,
          { modStdActiveDb: mod42, flatFft, nActive: nActive42 },
        );
      } else {
        const { modStdActiveDb, nActive } = computeModulationForActiveThreshold(
          this.preprocessor.filteredBuffer,
          this.vadSettings.d2ActiveRmsDbfs,
        );
        decision = evaluateD2Gate(
          { modStdActiveDb, flatFft, nActive },
          this.d2RuntimeConfig,
        );
      }
      this.lastD2Decision = decision;
      this.lastD2DecisionAtMs = Date.now();
      if (decision.pass) this.d2PassedWindows += 1;
      else this.d2FailedWindows += 1;
      this.logD2GateDecision(decision);
      this.publishD2Status();
      if (!decision.pass) {
        // Pre-gate: the model never sees this window, and the trigger
        // needs 2 consecutive PASSING above-threshold frames.
        this.aboveCount = 0;
        return;
      }
    }
    await this.runInference(nowMs, mel);
  }

  private async runInference(nowMs: number, mel: Float32Array): Promise<void> {
    if (!this.session) return;
    // §AL Stream 2 — lazy ort: a session can exist without loadOrt()
    // having run (measurement harnesses inject a pre-created session
    // and loadConfigAndModel returns early), so ensure the runtime
    // here instead of bailing when ortModule is null. Without this,
    // an injected session never scores (evals=0) — caught by the
    // sensitivity-sweep probe, 21 Nov 2026.
    const ort = await this.loadOrt().catch(() => null);
    if (!ort) return;
    const inputName = this.session.inputNames[0] ?? 'mel';
    const outputName = this.session.outputNames[0] ?? 'logit';
    const tensor = new ort.Tensor('float32', mel, [1, HEED_N_MELS, HEED_N_FRAMES]);
    const result = await this.session.run({ [inputName]: tensor });
    const logit = (result[outputName] as ort.Tensor).data[0] as number;
    // The threshold is on the SIGMOID probability, not the raw logit:
    // logit 0.0 -> prob 0.5 must NOT fire at threshold 0.75.
    const prob = sigmoid(logit);

    // EMA is display smoothing only — never a trigger gate.
    this.ema = this.config.emaAlpha * prob + (1 - this.config.emaAlpha) * this.ema;

    if (prob > this.detectionThreshold) {
      // Above-threshold frame: the model RAN and this frame counts
      // toward the 2-frame trigger. Logged (score + threshold) so a
      // run of these with no `wake-detected` after them is visible;
      // below-threshold frames are not logged (see detector-events.ts).
      logDetectorEvent('wake-model-scored', `Model scored above threshold — score ${prob.toFixed(3)} (threshold ${this.detectionThreshold}).`);
      this.aboveCount += 1;
    } else {
      this.aboveCount = 0;
    }
    if (
      this.aboveCount >= this.config.consecutiveFrames &&
      nowMs - this.lastTriggerMs > this.config.refractoryMs &&
      nowMs >= this.cooldownUntilMs
    ) {
      this.aboveCount = 0;
      if (this.confirmationBar === null) {
        // Confirmation OFF (tolerance 100%): fire immediately, as before.
        this.fireDetection(nowMs, prob);
      } else if (!this.pendingConfirmation) {
        // Confirmation ON: HOLD — the refractory starts at stage-1,
        // but the outer cooldown and the detection itself wait for
        // the end-window re-score (see runConfirmationInference).
        // A second stage-1 trigger while one is held never starts a
        // second hold.
        this.lastTriggerMs = nowMs;
        this.pendingConfirmation = {
          stage1Score: prob,
          stage1AtMs: nowMs,
          targetMs: nowMs + CONFIRMATION_DELAY_MS,
          bar: this.confirmationBar,
        };
        // Timer resolution (Stream E fix): the hold must resolve at
        // its target time even if no further scoring tick arrives
        // (short utterance + silence, finite burst, stalled stream).
        this.clearConfirmationTimer();
        this.confirmationTimer = setTimeout(() => {
          this.confirmationTimer = null;
          void this.resolvePendingConfirmationByTimer();
        }, CONFIRMATION_DELAY_MS);
        logDetectorEvent(
          'wake-confirmation-held',
          `Stage-1 detection held for confirmation — stage-1 score ${prob.toFixed(3)} (threshold ${this.detectionThreshold}); the end-window re-score must beat ${this.confirmationBar.toFixed(4)} before auto-capture starts (about ${CONFIRMATION_DELAY_MS} ms). No command capture has started yet.`,
        );
      }
    }
  }

  /**
   * Clear a pending confirmation timer (Stream E). Called whenever
   * the hold is resolved, expires, or is cancelled (stop/reset), so
   * a stale timer can never resolve a hold that no longer exists.
   */
  private clearConfirmationTimer(): void {
    if (this.confirmationTimer !== null) {
      clearTimeout(this.confirmationTimer);
      this.confirmationTimer = null;
    }
  }

  /**
   * Timer resolution for a pending confirmation (Stream E fix):
   * fires at the hold's target time even when no further scoring
   * tick arrives. Same rule as the per-tick path — the 1 s window
   * ending now, energy gate only, no D2 gate — so a short utterance
   * followed by silence still confirms (the window still holds the
   * utterance tail). If the window is not scorable at target time,
   * the hold gets until the expiry bound, and the expiry timer
   * rejects it then — a hold never hangs past target + expiry.
   * The per-tick path may already have resolved the hold; then
   * `pendingConfirmation` is null and this is a no-op.
   */
  private async resolvePendingConfirmationByTimer(): Promise<void> {
    const pending = this.pendingConfirmation;
    if (!pending) return;
    const gate = heedEnergyGate(
      this.preprocessor.filteredBuffer,
      this.config.energyGateRmsDbfs,
      this.config.voiceBandMinFraction,
    );
    if (!gate.pass) {
      // Not scorable yet: wait out the expiry bound on a timer (no
      // ticks may ever come), then reject if still pending.
      this.confirmationTimer = setTimeout(() => {
        this.confirmationTimer = null;
        const stillPending = this.pendingConfirmation;
        if (!stillPending) return;
        this.pendingConfirmation = null;
        logDetectorEvent(
          'wake-confirmation-rejected',
          `Held stage-1 detection (score ${stillPending.stage1Score.toFixed(3)}) expired — no scorable end window arrived within ${(CONFIRMATION_EXPIRY_MS / 1000).toFixed(1)} s after the confirmation target, so no auto-capture started and no end-window score exists.`,
        );
      }, CONFIRMATION_EXPIRY_MS);
      return;
    }
    const { mel } = this.preprocessor.computeMelWithSpectrum();
    await this.runConfirmationInference(Date.now(), mel);
  }

  /**
   * End-window confirmation re-score (Stream E — Stream D variant
   * (A) `endFresh`): re-runs the model on the 1 s window ending at
   * this tick (energy gate only, no D2 gate — the caller already
   * applied the energy gate and skipped D2 for this path). A score
   * above the held bar CONFIRMS the detection (fires with the
   * confirmed score); at or below the bar the hold is dropped and
   * nothing fires. The model ran here, so the end-window score is
   * real — a window the model never ran on never produces a score.
   */
  private async runConfirmationInference(nowMs: number, mel: Float32Array): Promise<void> {
    const pending = this.pendingConfirmation;
    if (!pending) return;
    this.pendingConfirmation = null;
    this.clearConfirmationTimer();
    if (!this.session) {
      logDetectorEvent(
        'wake-confirmation-rejected',
        `Held stage-1 detection (score ${pending.stage1Score.toFixed(3)}) could not be confirmed — the model session is gone, so no end-window score exists and no auto-capture started.`,
      );
      return;
    }
    // §AL Stream 2 — lazy ort (see runInference): a session can exist
    // without loadOrt() having run, so ensure the runtime here.
    const ort = await this.loadOrt().catch(() => null);
    if (!ort) return;
    const inputName = this.session.inputNames[0] ?? 'mel';
    const outputName = this.session.outputNames[0] ?? 'logit';
    const tensor = new ort.Tensor('float32', mel, [1, HEED_N_MELS, HEED_N_FRAMES]);
    const result = await this.session.run({ [inputName]: tensor });
    const logit = (result[outputName] as ort.Tensor).data[0] as number;
    const prob = sigmoid(logit);
    if (prob > pending.bar) {
      this.fireDetection(nowMs, prob, pending.stage1Score);
    } else {
      logDetectorEvent(
        'wake-confirmation-rejected',
        `End-window re-score ${prob.toFixed(3)} did not beat the confirmation bar ${pending.bar.toFixed(4)} (stage-1 score ${pending.stage1Score.toFixed(3)}) — no auto-capture started. This removes other-speech false fires; it does not separate “Hey Ali” from similar phrases.`,
      );
    }
  }

  /**
   * Fire a detection: refractory + outer cooldown from now, mirror
   * the score + timestamp into the shared runtime state, log
   * `wake-detected` (with the stage-1 score when this detection was
   * confirmed, so the hold is traceable), and call the app's
   * onDetected (which starts command capture).
   */
  private fireDetection(nowMs: number, prob: number, stage1Score?: number): void {
    this.lastTriggerMs = nowMs;
    this.lastDetectionAtMs = nowMs;
    this.cooldownUntilMs = nowMs + this.cooldownMs;
    this.aboveCount = 0;
    setWakeWordRuntime({ lastDetectedAt: nowMs, lastDetectionScore: prob });
    if (stage1Score !== undefined) {
      logDetectorEvent(
        'wake-detected',
        `“${this.phrase ?? 'hey ali'}” detected — confirmed (end-window score ${prob.toFixed(3)}, stage-1 score ${stage1Score.toFixed(3)}) — starting command capture.`,
      );
    } else {
      logDetectorEvent(
        'wake-detected',
        `“${this.phrase ?? 'hey ali'}” detected (score ${prob.toFixed(3)}, threshold ${this.detectionThreshold}) — starting command capture.`,
      );
    }
    this.onDetected?.({ score: prob, at: nowMs });
  }

  /**
   * Close the audio graph created by ONE start attempt. Only touches
   * the shared fields when they still reference this attempt's own
   * context/node — a newer start() may already have installed its own,
   * and stop()'s teardownAudio owns closing a cancelled attempt's
   * graph, so this must never close a graph it does not own.
   */
  private async closeOwned(ctx: AudioContext | null, node: AudioWorkletNode | null, gainNode: GainNode | null = null): Promise<void> {
    if (gainNode && this.gainNode === gainNode) {
      this.gainNode = null;
      try {
        gainNode.disconnect();
      } catch { /* already disconnected */ }
    }
    if (node && this.workletNode === node) {
      this.workletNode = null;
      node.port.onmessage = null;
      try {
        node.disconnect();
      } catch { /* already disconnected */ }
    }
    if (ctx && this.audioContext === ctx) {
      this.audioContext = null;
      if (ctx.state !== 'closed') {
        try {
          await ctx.close();
        } catch { /* ignore */ }
      }
    }
  }

  private async teardownAudio(): Promise<void> {
    // Capture locals FIRST and null the shared fields only when they
    // still reference these objects: stop() awaits the close, and a
    // newer start() may install its own graph during that await — the
    // old close must never null or close the new graph.
    const gainNode = this.gainNode;
    if (gainNode) {
      this.gainNode = null;
      try {
        gainNode.disconnect();
      } catch { /* already disconnected */ }
    }
    const node = this.workletNode;
    if (node) {
      this.workletNode = null;
      node.port.onmessage = null;
      try {
        node.disconnect();
      } catch { /* already disconnected */ }
    }
    const ctx = this.audioContext;
    if (ctx) {
      if (this.audioContext === ctx) this.audioContext = null;
      if (ctx.state !== 'closed') {
        try {
          await ctx.close();
        } catch { /* ignore */ }
      }
    }
  }

  private reportError(err: unknown): void {
    const message = `wake-word-error: ${err instanceof Error ? err.message : String(err)}`;
    setWakeWordRuntime({ lastError: message });
    this.onError?.(message);
  }
}

/**
 * Format guard: the Heed model must take `mel` [1, 40, 101] float32 and
 * emit a single `logit`. Numeric shape dimensions that disagree are a
 * hard `heed-format-mismatch:` — feeding wrong-shaped features would
 * silently tank accuracy. Non-numeric / absent metadata is not treated
 * as a mismatch (some runtimes report symbolic dims).
 */
function assertHeedModelShape(session: ort.InferenceSession): void {
  const inputName = session.inputNames?.[0];
  if (inputName !== 'mel') {
    throw new Error(
      `heed-format-mismatch: expected Heed model input "mel", got "${inputName ?? '(none)'}". This is not a Heed wake.onnx.`,
    );
  }
  const meta = session.inputMetadata?.find((m) => m.name === inputName) ?? session.inputMetadata?.[0];
  const expected = [1, HEED_N_MELS, HEED_N_FRAMES];
  if (meta?.isTensor && Array.isArray(meta.shape)) {
    for (let i = 0; i < expected.length; i++) {
      const dim = meta.shape[i] as number | string | null | undefined;
      if (typeof dim === 'number' && dim !== expected[i]) {
        throw new Error(
          `heed-format-mismatch: expected Heed model input shape [1, 40, 101], got [${meta.shape.join(', ')}].`,
        );
      }
    }
  }
  const outputName = session.outputNames?.[0];
  if (outputName !== undefined && outputName !== 'logit') {
    throw new Error(
      `heed-format-mismatch: expected Heed model output "logit", got "${outputName}". This is not a Heed wake.onnx.`,
    );
  }
}

// Re-exported so tests / tooling can reference the hop without magic numbers.
export const HEED_HOP_SAMPLES = HEED_HOP;

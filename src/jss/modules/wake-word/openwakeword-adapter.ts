// @ts-nocheck
/**
 * OpenWakeWord browser adapter — REAL on-device wake-word detection.
 *
 * Pipeline (16 kHz mono PCM): Silero VAD -> mel-spectrogram -> embedding ->
 * keyword head, all via `onnxruntime-web` (WASM) against the genuine
 * openWakeWord v0.5.1 models in `public/models/` (see MODELS.md). No audio
 * leaves the device; no simulated detection anywhere — if a model cannot
 * load or the engine cannot run, `start()` reports the real error through
 * `onError` and rejects.
 *
 * Provenance: the pipeline constants and scoring flow mirror the
 * MIT-licensed `openwakeword-wasm-browser` v0.1.1 wrapper
 * (https://github.com/edbrdi/openwakeword_wasm, `WakeWordEngine.js`).
 * We implement the adapter directly on `onnxruntime-web` instead of using
 * that wrapper because the wrapper's `start()` calls `getUserMedia` itself
 * and cannot accept an externally-provided MediaStream — this app already
 * owns one mic stream (shared with speech-to-text and the waveform), and a
 * second parallel mic stream would fight it. The wrapper DOES support
 * custom model paths (`modelFiles` / `baseAssetUrl`), so that was not the
 * deciding factor; the externally-provided stream was.
 *
 * Detection rules: score > threshold (default 0.5) AND VAD speech active
 * (with hangover) AND cooldown clear (default 2000 ms between detections).
 * The adapter NEVER falls back to another phrase: `start()` first resolves
 * the requested phrase in the model registry (including a live signature
 * probe for the model file) and refuses with a `needs-model` error when no
 * openWakeWord model exists for it — or with `livekit-client-required`
 * when the file present is a LiveKit WakeWord 2.x model, which this old
 * openWakeWord v0.5.1 runtime cannot run (see model-registry.ts) — or
 * with `needs-model` when the file present is a Heed model, which this
 * runtime cannot run either. A Heed-signature file is never handed to
 * this adapter.
 *
 * The adapter does NOT own the mic stream: it is given one by the app and
 * must not stop its tracks on `stop()` — the app decides the stream's life.
 */
import * as ort from 'onnxruntime-web';
import { MODEL_BASE_URL, resolveModelLive } from './model-registry';
import { setWakeWordRuntime, type GainRuntimeStatus, type VadRuntimeStatus } from './engine-state';
import { logDetectorEvent } from './detector-events';
import type { AppliedWakeConfig, WakeWordAudioContextState, WakeWordDetection, WakeWordDetector } from './types';
import { isMediaStreamLive } from './types';
import {
  DEFAULT_VAD_SETTINGS,
  outcomeValue,
  recordValidationNotice,
  validateCooldownMs,
  validateDetectionThreshold,
  validateMicGain,
  validateVadSettings,
} from '../settings/validation';

export interface OpenWakeWordAdapterOptions {
  /** Where the browser fetches the .onnx files from (default `/models`). */
  baseUrl?: string;
  /** Score above which a frame counts as a detection (default 0.5). */
  detectionThreshold?: number;
  /** Minimum time between two detections (default 2000 ms). */
  cooldownMs?: number;
}

const FRAME_SIZE = 1280; // 80 ms at 16 kHz
const SAMPLE_RATE = 16000;
const MEL_BINS = 32;
const MEL_FRAMES_PER_CHUNK = 5;
const MEL_WINDOW_FRAMES = 76;
const EMBEDDING_DIM = 96;
const VAD_HANGOVER_FRAMES = 12;
const DEFAULT_THRESHOLD = 0.5;
const DEFAULT_COOLDOWN_MS = 2000;

/** AudioWorklet processor: batches mic samples into 1280-sample (80 ms) frames. */
const AUDIO_PROCESSOR = `
class AudioProcessor extends AudioWorkletProcessor {
  bufferSize = 1280;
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

interface KeywordModel {
  session: ort.InferenceSession;
  scores: number[];
  windowSize: number;
  history: Float32Array[];
}

type AdapterState = 'idle' | 'loading' | 'running' | 'suspended';

export class OpenWakeWordAdapter implements WakeWordDetector {
  readonly id = 'openwakeword';
  readonly label = 'openWakeWord (browser engine, onnxruntime-web)';
  readonly isSupported = true;

  /** True only while real detection is running on a live mic stream. */
  get isRunning(): boolean {
    return this.state === 'running';
  }

  /** True while the models are still loading — the mic stream must not be stopped in this window. */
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
   * Whether a keyword model session is in memory (Stream F — the
   * Admin "Loaded" state). Read-only; it never loads a model. The
   * pipeline models load together with the keyword model on start.
   */
  get isModelLoaded(): boolean {
    return this.keywordModel !== null;
  }

  /** Which keyword model file is loaded, or null when none is. */
  get loadedModelFile(): string | null {
    return this.loadedKeywordFile;
  }

  /** Live detection config (threshold + cooldown), as set by Admin settings. */
  get detectionConfig(): { detectionThreshold: number; cooldownMs: number } {
    return { detectionThreshold: this.detectionThreshold, cooldownMs: this.cooldownMs };
  }

  /**
   * Update the live detection config from Admin settings. Takes effect
   * immediately — the threshold is read on every scored frame and the
   * cooldown on every detection — including while the engine is running,
   * so no restart is needed. Routed through S1's §3 validators
   * (C-29 fix, same as Heed's C-24): a threshold inside (0, 1) but
   * outside the recommended 0.1–0.9 band is applied as chosen with a
   * warning (Tier A); outside (0, 1) or non-finite it is rejected and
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
        'openwakeword.detectionThreshold',
        validateDetectionThreshold(options.detectionThreshold, this.detectionThreshold),
      );
    }
    if (typeof options.cooldownMs === 'number') {
      this.cooldownMs = outcomeValue(
        'openwakeword.cooldownMs',
        validateCooldownMs(options.cooldownMs, this.cooldownMs),
      );
      if (this.lastDetectionAtMs !== null) {
        this.cooldownUntilMs = this.lastDetectionAtMs + this.cooldownMs;
      }
    }
  }

  /**
   * Set ONLY the live detection threshold (Stream A — the client
   * sensitivity slider's path; the sensitivity mapping for openWakeWord
   * is anchored at its 0.5 default, see client-wake-settings.ts).
   * Same clamp as setDetectionConfig (0.1–0.9); takes effect on the
   * next scored frame; no restart.
   */
  setThreshold(threshold: number): void {
    this.setDetectionConfig({ detectionThreshold: threshold });
  }

  /**
   * What this adapter is ACTUALLY applying right now (Stream A).
   * `d2` is null: openWakeWord has no D2 pre-gate, so the client
   * noise-filter slider has no effect on this engine — only the
   * sensitivity (threshold) applies. Documented, not silently ignored.
   */
  getAppliedConfig(): AppliedWakeConfig {
    return {
      detectionThreshold: this.detectionThreshold,
      cooldownMs: this.cooldownMs,
      d2: null,
    };
  }

  /* -------------------------------------------------------------- */
  /* ULTIMATE MASTER — Stream S2/S3: mic gain + OWW VAD state.      */
  /* -------------------------------------------------------------- */

  /** Live linear mic gain (default 1.0; shipped range 0.5–4.0). */
  getMicGain(): number {
    return this.micGain;
  }

  /**
   * Set the live mic gain — no restart, no new AudioContext, no
   * model reload (same pattern as the Heed adapter: a plain
   * `gainNode.gain.setTargetAtTime(value, ctx.currentTime, 0.02)`
   * while running; stored for the next start() otherwise).
   * Validated via S1's `validateMicGain`. The gain acts on the
   * audio reaching the Silero VAD + mel pipeline; the OWW keyword
   * scores themselves are not gain-calibrated (the OWW path has no
   * Stream 2 gain measurement — do not claim the Heed numbers for
   * it).
   */
  setMicGain(gain: number): void {
    const value = outcomeValue('openwakeword.micGain', validateMicGain(gain, this.micGain));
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

  /** Configured Silero VAD hangover, frames (default 12). */
  getOwwHangoverFrames(): number {
    return this.vadHangoverFrames;
  }

  /**
   * Set the Silero VAD hangover (C-47 fix, design §5.3) — an
   * OWW-only advanced field: Heed has no Silero VAD. Validated via
   * S1's `validateVadSettings` (sane 0–100 frames; Tier-A warn
   * outside 4–30; non-finite keeps the current value). Takes effect
   * on the next VAD frame; no restart. A hangover that is too short
   * drops the tail of a phrase; too long keeps `speechActive` true
   * through pauses.
   */
  setOwwHangoverFrames(frames: number): void {
    const current = { ...DEFAULT_VAD_SETTINGS, owwHangoverFrames: this.vadHangoverFrames };
    const outcome = validateVadSettings({ owwHangoverFrames: frames }, current);
    const next = outcome.ok ? outcome.value : outcome.keptValue;
    // validateVadSettings reports a rejected field as a warning
    // string on the outcome — surface it under this adapter's field.
    if (outcome.ok) {
      for (const warning of outcome.warnings) {
        recordValidationNotice({ kind: 'warning', field: 'openwakeword.owwHangoverFrames', message: warning });
      }
    }
    this.vadHangoverFrames = Math.round(next.owwHangoverFrames);
    this.publishOwwVad(true);
  }

  /** Live OWW VAD state: speech active + hangover countdown. */
  getOwwVadState(): { speechActive: boolean; hangoverRemaining: number; hangoverFrames: number } {
    return {
      speechActive: this.speechActive,
      hangoverRemaining: this.vadHangover,
      hangoverFrames: this.vadHangoverFrames,
    };
  }

  /** The live VAD status for engine-state / diagnostics (C-47 fix). */
  getVadStatus(): VadRuntimeStatus {
    return {
      energyGateRmsDbfs: null, // Heed-only
      voiceBandMinFraction: null,
      d2ActiveRmsDbfs: null,
      bargeInRmsDbfs: null,
      owwSpeechActive: this.speechActive,
      owwHangoverRemaining: this.vadHangover,
      owwHangoverFrames: this.vadHangoverFrames,
    };
  }

  /** Mirror the gain status into the shared runtime state (throttled). */
  private publishGainStatus(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastGainPublishedAtMs < 1000) return;
    this.lastGainPublishedAtMs = now;
    setWakeWordRuntime({ gain: this.getGainStatus() });
  }

  /**
   * Mirror the OWW VAD state into the shared runtime state (C-47).
   * Throttled like the Heed D2 publish: on a speechActive flip, or
   * at most once per second while it stays the same — publishing
   * every 80 ms frame would re-render the app 12×/s.
   */
  private publishOwwVad(force = false): void {
    const now = Date.now();
    if (!force && this.speechActive === this.lastVadPublishedActive && now - this.lastVadPublishedAtMs < 1000) return;
    this.lastVadPublishedActive = this.speechActive;
    this.lastVadPublishedAtMs = now;
    setWakeWordRuntime({ vad: this.getVadStatus() });
  }

  /* ---------------------------- end S2/S3 ---------------------------- */

  private readonly baseUrl: string;
  private detectionThreshold: number;
  private cooldownMs: number;

  private state: AdapterState = 'idle';
  /**
   * Start-generation counter: incremented by stop() and by every
   * start(). An in-flight start() re-checks its captured token after
   * EVERY await — a changed token means stop() (or a newer start())
   * ran meanwhile, and the stale attempt must abort silently instead
   * of setting running: true afterwards.
   */
  private startToken = 0;
  private phrase: string | null = null;
  private loadedKeywordFile: string | null = null;
  private onDetected: ((detail?: WakeWordDetection) => void) | null = null;
  private onError: ((e: string) => void) | null = null;

  private melspecModel: ort.InferenceSession | null = null;
  private embeddingModel: ort.InferenceSession | null = null;
  private vadModel: ort.InferenceSession | null = null;
  private keywordModel: KeywordModel | null = null;

  private audioContext: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  /** S2/S3 — mic gain (same pattern as the Heed adapter). */
  private micGain = 1;
  private gainNode: GainNode | null = null;
  private lastPostGainRmsDbfs: number | null = null;
  private lastGainPublishedAtMs = 0;
  /** S2/S3 — Silero VAD hangover, frames (C-47; default 12, Tier-A warn outside 4–30). */
  private vadHangoverFrames = VAD_HANGOVER_FRAMES;
  private lastVadPublishedActive: boolean | null = null;
  private lastVadPublishedAtMs = 0;
  private processingQueue: Promise<void> = Promise.resolve();
  private melBuffer: Float32Array[] = [];
  private vadH: ort.Tensor | null = null;
  private vadC: ort.Tensor | null = null;
  private speechActive = false;
  private vadHangover = 0;
  /** Cooldown as a deadline: re-timable live by setDetectionConfig. */
  private lastDetectionAtMs: number | null = null;
  private cooldownUntilMs = 0;

  constructor(options: OpenWakeWordAdapterOptions = {}) {
    this.baseUrl = (options.baseUrl ?? MODEL_BASE_URL).replace(/\/+$/, '');
    // C-29 fix: route construction through the same §3 validators as
    // setDetectionConfig (provider-aware default 0.5 for OWW). An
    // ABSENT option is initialisation, not a corrupt value.
    this.detectionThreshold =
      typeof options.detectionThreshold === 'number'
        ? outcomeValue(
            'openwakeword.detectionThreshold',
            validateDetectionThreshold(options.detectionThreshold, DEFAULT_THRESHOLD),
          )
        : DEFAULT_THRESHOLD;
    this.cooldownMs =
      typeof options.cooldownMs === 'number'
        ? outcomeValue('openwakeword.cooldownMs', validateCooldownMs(options.cooldownMs, DEFAULT_COOLDOWN_MS))
        : DEFAULT_COOLDOWN_MS;
  }

  /**
   * Resume this adapter's own AudioContext — the fix for a context the
   * browser created suspended (same defect as the Heed adapter: a
   * context created with no user gesture in scope starts suspended and
   * its worklet never fires). Called from later user gestures. Returns
   * true only when the detector ends up running with audio flowing.
   * Never creates a second AudioContext. Detection behaviour (models,
   * threshold, VAD) is unchanged.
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
      logDetectorEvent('detector-started', `openWakeWord detector resumed for “${this.phrase ?? 'hey jarvis'}” after the browser suspended audio — microphone audio flowing.`);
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
    // S2/S3 — optional 5th param (backwards-compatible): a live mic
    // gain for this start (same contract as the Heed adapter).
    if (audio?.gain !== undefined) this.setMicGain(audio.gain);
    if (this.state !== 'idle') await this.stop();

    // Every start() takes a fresh generation; stop() (or a newer
    // start()) changing startToken aborts this attempt after its awaits.
    const token = ++this.startToken;
    const cancelled = (): boolean => token !== this.startToken;

    // NEVER fall back to another phrase: refuse when this phrase has no model.
    // FORMAT GUARD: a present hey_ali.onnx is a LiveKit 2.x model — the old
    // openWakeWord v0.5.1 runtime here cannot run it, so refuse with a clear
    // error naming the required migration instead of failing inside ONNX.
    // A Heed model is refused the same way: this runtime cannot run Heed
    // exports either (mel [?, 40, 101] → logit is not a [1, window, 96]
    // keyword head). A Heed-signature file is never handed to this adapter.
    const resolution = await resolveModelLive(phrase);
    if (cancelled()) return; // stop() / provider switch during the probe
    if (resolution.status === 'needs_livekit_client') {
      const message = `livekit-client-required: ${resolution.explanation}`;
      setWakeWordRuntime({ running: false, phrase: null, lastError: message });
      onError(message);
      throw new Error(message);
    }
    if (resolution.format === 'heed') {
      const message = `needs-model: ${resolution.explanation} The openWakeWord engine cannot run Heed models — switch the provider to Heed in Admin settings to detect “${phrase}” hands-free.`;
      setWakeWordRuntime({ running: false, phrase: null, lastError: message });
      onError(message);
      throw new Error(message);
    }
    if (resolution.status !== 'available' || !resolution.modelFile) {
      const message = `needs-model: ${resolution.explanation}`;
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
      await this.loadModels(resolution.modelFile);
    } catch (e) {
      const message = `wake-word-model-load-failed: ${e instanceof Error ? e.message : String(e)}`;
      this.state = 'idle';
      setWakeWordRuntime({ running: false, phrase: null, lastError: message });
      onError(message);
      throw new Error(message);
    }
    // A stop() / provider switch during model load must not leave this
    // attempt running afterwards.
    if (cancelled()) return;
    // Never attach to a dead stream — refuse (and let the app retry on
    // a fresh stream) instead of reporting running on ended tracks.
    if (!isMediaStreamLive(stream)) {
      const message = 'wake-word-stream-ended: the microphone stream ended before the detector could attach to it (tracks stopped while the models were loading).';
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
      ctx = new Ctor({ sampleRate: SAMPLE_RATE });
      this.audioContext = ctx;
      const source = ctx.createMediaStreamSource(stream);
      // S2/S3 — GainNode insertion (design §5.1): source -> GainNode
      // -> worklet. Falls back to a direct connection when the
      // runtime has no createGain (older browsers / test fakes).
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
      // A context created with no user gesture in scope starts SUSPENDED
      // — its worklet never fires and no audio reaches the models. Resume
      // it now and VERIFY state === 'running' before claiming the detector
      // runs; if it stays suspended, report the distinct
      // 'wake-word-suspended' state instead of running: true.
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
      this.publishOwwVad(true);
      logDetectorEvent('detector-started', `openWakeWord detector started for “${phrase}” — microphone audio flowing.`);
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
    // it silently instead of setting running: true afterwards.
    // stop() during 'loading' therefore cancels the pending load.
    this.startToken += 1;
    this.lastDetectionAtMs = null;
    this.cooldownUntilMs = 0;
    const wasActive = this.state !== 'idle';
    const stoppedPhrase = this.phrase;
    this.phrase = null;
    this.state = 'idle';
    await this.teardownAudio();
    // NOTE: the mic stream belongs to the app — its tracks are NOT stopped here.
    setWakeWordRuntime({ running: false, phrase: null, audioContextState: null });
    if (wasActive) {
      logDetectorEvent('detector-stopped', stoppedPhrase ? `openWakeWord detector stopped for “${stoppedPhrase}”.` : 'openWakeWord detector stopped during start-up.');
    }
  }

  /** Load (or reuse) the core models plus the keyword model for `keywordFile`. */
  private async loadModels(keywordFile: string): Promise<void> {
    if (this.loadedKeywordFile === keywordFile && this.melspecModel && this.embeddingModel && this.vadModel && this.keywordModel) {
      return; // already loaded for this phrase
    }
    const sessionOptions: ort.InferenceSession.SessionOptions = { executionProviders: ['wasm'] };
    const url = (file: string): string => `${this.baseUrl}/${file}`;
    this.melspecModel = await ort.InferenceSession.create(url('melspectrogram.onnx'), sessionOptions);
    this.embeddingModel = await ort.InferenceSession.create(url('embedding_model.onnx'), sessionOptions);
    this.vadModel = await ort.InferenceSession.create(url('silero_vad.onnx'), sessionOptions);

    const session = await ort.InferenceSession.create(url(keywordFile), sessionOptions);
    const windowSize = inferKeywordWindowSize(session) ?? 16;
    const history: Float32Array[] = [];
    for (let i = 0; i < windowSize; i++) history.push(new Float32Array(EMBEDDING_DIM).fill(0));
    this.keywordModel = { session, scores: new Array<number>(50).fill(0), windowSize, history };
    this.loadedKeywordFile = keywordFile;
  }

  private resetInferenceState(): void {
    this.melBuffer = [];
    const vadShape = [2, 1, 64];
    if (!this.vadH || !this.vadC) {
      this.vadH = new ort.Tensor('float32', new Float32Array(128).fill(0), vadShape);
      this.vadC = new ort.Tensor('float32', new Float32Array(128).fill(0), vadShape);
    } else {
      (this.vadH.data as Float32Array).fill(0);
      (this.vadC.data as Float32Array).fill(0);
    }
    this.speechActive = false;
    this.vadHangover = 0;
    this.lastPostGainRmsDbfs = null;
    this.lastDetectionAtMs = null;
    this.cooldownUntilMs = 0;
    if (this.keywordModel) {
      this.keywordModel.scores.fill(0);
      this.keywordModel.history.forEach((h) => h.fill(0));
    }
    this.publishOwwVad(true);
  }

  private async processChunk(chunk: Float32Array): Promise<void> {
    // Stale queued frames (e.g. posted just before stop()) must never
    // be scored or fire a detection after the detector stopped.
    if (this.state !== 'running') return;
    // S2/S3 — post-gain RMS (the worklet receives audio AFTER the GainNode).
    let sumSq = 0;
    for (let i = 0; i < chunk.length; i++) {
      const v = chunk[i] ?? 0;
      sumSq += v * v;
    }
    const chunkRms = chunk.length === 0 ? 0 : Math.sqrt(sumSq / chunk.length);
    this.lastPostGainRmsDbfs = chunkRms < 1e-9 ? -Infinity : 20 * Math.log10(chunkRms);
    this.publishGainStatus();
    const vadTriggered = await this.runVad(chunk);
    if (vadTriggered) {
      this.speechActive = true;
      this.vadHangover = this.vadHangoverFrames;
    } else if (this.speechActive) {
      this.vadHangover -= 1;
      if (this.vadHangover <= 0) this.speechActive = false;
    }
    // C-47: publish the VAD state (speechActive + hangover countdown)
    // to engine-state + diagnostics — it was previously invisible.
    this.publishOwwVad();
    await this.runInference(chunk);
  }

  private async runVad(chunk: Float32Array): Promise<boolean> {
    if (!this.vadModel || !this.vadH || !this.vadC) return false;
    try {
      const input = new ort.Tensor('float32', chunk, [1, chunk.length]);
      const sr = new ort.Tensor('int64', new BigInt64Array([BigInt(SAMPLE_RATE)]), []);
      const res = await this.vadModel.run({ input, sr, h: this.vadH, c: this.vadC });
      this.vadH = res.hn as ort.Tensor;
      this.vadC = res.cn as ort.Tensor;
      const confidence = (res.output as ort.Tensor).data[0] as number;
      return confidence > 0.5;
    } catch (err) {
      this.reportError(err);
      return false;
    }
  }

  private async runInference(chunk: Float32Array): Promise<void> {
    if (!this.melspecModel || !this.embeddingModel || !this.keywordModel) return;
    const melspecTensor = new ort.Tensor('float32', chunk, [1, FRAME_SIZE]);
    const melspecResults = await this.melspecModel.run({ [this.melspecModel.inputNames[0]]: melspecTensor });
    const newMelData = (melspecResults[this.melspecModel.outputNames[0]] as ort.Tensor).data as Float32Array;
    for (let j = 0; j < newMelData.length; j++) {
      newMelData[j] = newMelData[j] / 10.0 + 2.0;
    }
    for (let j = 0; j < MEL_FRAMES_PER_CHUNK; j++) {
      this.melBuffer.push(new Float32Array(newMelData.subarray(j * MEL_BINS, (j + 1) * MEL_BINS)));
    }

    const keyword = this.keywordModel;
    while (this.melBuffer.length >= MEL_WINDOW_FRAMES) {
      const windowFrames = this.melBuffer.slice(0, MEL_WINDOW_FRAMES);
      const flattenedMel = new Float32Array(MEL_WINDOW_FRAMES * MEL_BINS);
      for (let j = 0; j < windowFrames.length; j++) flattenedMel.set(windowFrames[j], j * MEL_BINS);

      const embeddingFeeds = {
        [this.embeddingModel.inputNames[0]]: new ort.Tensor('float32', flattenedMel, [1, MEL_WINDOW_FRAMES, MEL_BINS, 1]),
      };
      const embeddingOut = await this.embeddingModel.run(embeddingFeeds);
      const newEmbedding = (embeddingOut[this.embeddingModel.outputNames[0]] as ort.Tensor).data as Float32Array;

      keyword.history.shift();
      keyword.history.push(new Float32Array(newEmbedding));
      const flattenedEmbeddings = new Float32Array(keyword.windowSize * EMBEDDING_DIM);
      for (let j = 0; j < keyword.history.length; j++) flattenedEmbeddings.set(keyword.history[j], j * EMBEDDING_DIM);
      const finalInput = new ort.Tensor('float32', flattenedEmbeddings, [1, keyword.windowSize, EMBEDDING_DIM]);
      const results = await keyword.session.run({ [keyword.session.inputNames[0]]: finalInput });
      const score = (results[keyword.session.outputNames[0]] as ort.Tensor).data[0] as number;
      keyword.scores.shift();
      keyword.scores.push(score);

      if (score > this.detectionThreshold && this.speechActive && Date.now() >= this.cooldownUntilMs) {
        const now = Date.now();
        this.lastDetectionAtMs = now;
        this.cooldownUntilMs = now + this.cooldownMs;
        setWakeWordRuntime({ lastDetectedAt: now, lastDetectionScore: score });
        logDetectorEvent('wake-detected', `“${this.phrase ?? 'hey jarvis'}” detected (score ${score.toFixed(4)}, threshold ${this.detectionThreshold}) — starting command capture.`);
        this.onDetected?.({ score, at: now });
      } else if (score > this.detectionThreshold) {
        // Above-threshold frame that did NOT detect (VAD quiet or
        // cooldown): the model RAN and the score counts — same
        // candidate-frame rule as the Heed adapter (see
        // detector-events.ts). Below-threshold frames are not logged.
        logDetectorEvent('wake-model-scored', `Model scored above threshold — score ${score.toFixed(4)} (threshold ${this.detectionThreshold}); held back by ${!this.speechActive ? 'VAD (no speech)' : 'cooldown'}.`);
      }
      this.melBuffer.splice(0, 8);
    }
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

/** Keyword window size comes from the model's input shape ([1, window, 96]). */
function inferKeywordWindowSize(session: ort.InferenceSession): number | undefined {
  const inputName = session.inputNames?.[0];
  if (!inputName) return undefined;
  const meta = session.inputMetadata.find((m) => m.name === inputName) ?? session.inputMetadata[0];
  if (!meta || !meta.isTensor) return undefined;
  const dim = meta.shape[1];
  return typeof dim === 'number' && Number.isFinite(dim) ? dim : undefined;
}

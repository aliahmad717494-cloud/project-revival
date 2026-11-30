// @ts-nocheck
/**
 * Pipeline-stage definitions for diagnostics (Stream S9, ULTIMATE MASTER §9.1).
 *
 * The diagnostics view shows EVERY stage of the voice pipeline, in order,
 * with its live value. Each stage reports: last value, timestamp,
 * pass/fail, and the bound it was judged against.
 *
 * HONESTY RULE (binding): a stage with no data reports "no data" — NEVER
 * a success. There is no inferred or default "pass". `createEmptyStageSnapshots`
 * marks every stage `no-data` with a null value, and `isStageOk` is true
 * only for an explicit `pass`.
 *
 * This module is pure data + pure helpers: it owns NO runtime state and
 * reads NO store. The integration stream owns wiring live values into
 * snapshots (via `updateStageSnapshot`) and adding the stage sections to
 * `engine-state.ts` — see the INTEGRATION NOTE in the S9 stream report.
 */

/** Every stage of the pipeline, in the order audio flows through it. */
export type PipelineStageId =
  | 'mic'
  | 'gain'
  | 'worklet'
  | 'filter'
  | 'window'
  | 'energy-gate'
  | 'd2'
  | 'model'
  | 'trigger'
  | 'confirmation'
  | 'detection'
  | 'stt'
  | 'parser'
  | 'action'
  | 'ai'
  | 'tts'
  | 'state-machine';

/**
 * Human-readable failure labels. Each stage maps to the subset that can
 * actually happen there (see `PIPELINE_STAGE_DEFINITIONS[].failureLabels`).
 * The labels are distinct on purpose: "the model did not detect" and
 * "audio rejected by D2" are different failures with different fixes,
 * and the UI must never blur them into a generic "failed".
 */
export type StageFailureLabel =
  | 'no-audio-received'
  | 'mic-permission-denied'
  | 'audio-rejected-by-d2'
  | 'model-did-not-detect'
  | 'phrase-not-supported'
  | 'stt-failed'
  | 'intent-not-understood'
  | 'integration-unavailable'
  | 'chat-backend-unavailable'
  | 'action-failed';

/** Human-readable text for each failure label. Distinct by construction. */
export const STAGE_FAILURE_LABEL_TEXT: Record<StageFailureLabel, string> = {
  'no-audio-received': 'No audio received — the microphone produced no samples',
  'mic-permission-denied': 'Microphone permission denied — the browser blocked mic access',
  'audio-rejected-by-d2': 'Audio rejected by the D2 noise gate — the model never ran on this window',
  'model-did-not-detect': 'Model did not detect the wake phrase on the audio it scored',
  'phrase-not-supported': 'Phrase not supported — no model is available for this phrase in this build',
  'stt-failed': 'Speech recognition failed — no transcript was produced',
  'intent-not-understood': 'Intent not understood — the transcript matched no known command',
  'integration-unavailable': 'Integration unavailable — the requested service is not connected',
  // Phase 3 (package only — DELIBERATE divergence from the main
  // project): the main project's text names the loopback server
  // (http://127.0.0.1:8787), which is correct there. This package is
  // the Lovable-hosted build, where no loopback server exists — the
  // old text blamed a server the preview never had. Backend-agnostic
  // wording instead; the remedy lives in getBackendUnavailableMessage().
  'chat-backend-unavailable': 'Chat backend unavailable — the configured backend could not be reached',
  'action-failed': 'Action failed — the command was understood but could not be carried out',
};

export function stageFailureLabelText(label: StageFailureLabel): string {
  return STAGE_FAILURE_LABEL_TEXT[label];
}

/** A stage's verdict. `no-data` is NOT a pass and must never render as one. */
export type StageStatus = 'pass' | 'fail' | 'no-data';

/** Static definition of one pipeline stage (no live values). */
export interface PipelineStageDefinition {
  id: PipelineStageId;
  /** Short label shown in the diagnostics view. */
  label: string;
  /** What this stage measures, in one sentence. */
  description: string;
  /**
   * The bound the stage is judged against, as display text (e.g. the
   * energy-gate thresholds). Null when the stage is informational rather
   * than a gate (it still reports a value + timestamp, never a fake pass).
   */
  bound: string | null;
  /** Failure labels that can actually occur at this stage. */
  failureLabels: readonly StageFailureLabel[];
}

/**
 * The full stage list, design §9.1, in pipeline order. Frozen bounds
 * (energy gate −55 dBFS / 0.15, D2 [0.00304, 0.15] / 2.153 dB, threshold
 * 0.75, 2-frame trigger, 0.7 s refractory, 350 ms confirmation) are the
 * shipped defaults — the LIVE bound shown in a snapshot comes from the
 * running adapter (`getAppliedConfig()` / D2 runtime status) and may
 * differ when the user moved a slider; the definition text here is the
 * reference, never the live value.
 */
export const PIPELINE_STAGE_DEFINITIONS: readonly PipelineStageDefinition[] = [
  {
    id: 'mic',
    label: 'Mic input',
    description: 'Live mic track and the browser constraints actually applied (noise suppression / echo cancellation / AGC from getSettings).',
    bound: 'A live audio track must exist; constraints shown are the browser\'s actual values, not the requested ones.',
    failureLabels: ['no-audio-received', 'mic-permission-denied'],
  },
  {
    id: 'gain',
    label: 'GainNode gain',
    description: 'Manual mic gain applied in the detector audio path (GainNode between the mic source and the worklet).',
    bound: 'Gain 0.5–4.0×; warn above 2.0× (may clip loud speech).',
    failureLabels: ['no-audio-received'],
  },
  {
    id: 'worklet',
    label: 'Worklet chunks',
    description: 'AudioWorklet delivery: 80 ms chunks (1280 samples at 16 kHz) reaching the preprocessor.',
    bound: 'Chunks of 1280 samples; a gap means audio stopped flowing before any gate ran.',
    failureLabels: ['no-audio-received'],
  },
  {
    id: 'filter',
    label: 'HPF / notch filters',
    description: '8th-order Butterworth high-pass at 100 Hz plus 50/60 Hz notch filters applied to the incoming audio.',
    bound: 'HPF 100 Hz; notches at 50 Hz and 60 Hz.',
    failureLabels: ['no-audio-received'],
  },
  {
    id: 'window',
    label: '1 s scoring window',
    description: 'Ring buffer holding the most recent 1 s (16,000 samples); scoring happens on exact 100 ms audio boundaries.',
    bound: '16,000-sample window; scoring ticks every 100 ms of audio (1600 samples).',
    failureLabels: ['no-audio-received'],
  },
  {
    id: 'energy-gate',
    label: 'Energy gate',
    description: 'Voice-activity gate on each scoring window: RMS level and voice-band (100–7000 Hz) power fraction.',
    bound: 'RMS ≥ −55 dBFS AND voice-band fraction ≥ 0.15; fail closes the window (no model run).',
    failureLabels: ['no-audio-received'],
  },
  {
    id: 'd2',
    label: 'D2 pre-gate',
    description: 'Noise-rejection pre-gate: spectral flatness and modulation of the window, judged against the applied D2 bounds.',
    bound: 'Modulation ≥ 2.153 dB AND flatness in [0.00304, 0.15] (applied bounds shown live).',
    failureLabels: ['audio-rejected-by-d2'],
  },
  {
    id: 'model',
    label: 'Wake-word model',
    description: 'Heed model score (sigmoid probability) for the window that passed the gates.',
    bound: 'Score must exceed the live threshold (default 0.75) to count toward the trigger.',
    failureLabels: ['model-did-not-detect'],
  },
  {
    id: 'trigger',
    label: 'Trigger',
    description: 'Two consecutive above-threshold frames, then the 0.7 s internal refractory and the Admin outer cooldown deadline.',
    bound: '2 consecutive frames; 0.7 s refractory; cooldown 2000 ms (applied value shown live).',
    failureLabels: ['model-did-not-detect'],
  },
  {
    id: 'confirmation',
    label: 'Confirmation hold',
    description: 'End-window re-score hold (when a confirmation bar is set): stage-1 score, the bar, and the end-window score.',
    bound: 'End-window re-score must beat the confirmation bar (null = confirmation off, stage-1 fires immediately).',
    failureLabels: ['model-did-not-detect'],
  },
  {
    id: 'detection',
    label: 'Detection',
    description: 'Confirmed wake-word detection: score and timestamp handed to the app for auto-capture.',
    bound: 'A detection exists only after trigger (+ confirmation, when set) — never inferred from a single high score.',
    failureLabels: ['model-did-not-detect', 'phrase-not-supported'],
  },
  {
    id: 'stt',
    label: 'Speech recognition (STT)',
    description: 'Browser speech recognition: the locale actually used, interim/final transcript, and confidence.',
    bound: 'One locale per session from the language chain; recognition is cloud-backed (Chrome) — audio leaves the device for STT only.',
    failureLabels: ['stt-failed', 'mic-permission-denied'],
  },
  {
    id: 'parser',
    label: 'Command parser',
    description: 'Local command parse of the final transcript: intent and slots (never a guessed action).',
    bound: 'Unknown transcript ⇒ `unknown` intent + a clarifying reply, never a guessed action.',
    failureLabels: ['intent-not-understood', 'phrase-not-supported'],
  },
  {
    id: 'action',
    label: 'Action registry',
    description: 'Action looked up for the parsed intent and its outcome (saved locally / not connected / needs confirmation / failed).',
    bound: 'Unknown intent kind ⇒ invalid, never guessed; TXS-backed intents report `not_connected` until a backend exists.',
    failureLabels: ['action-failed', 'integration-unavailable'],
  },
  {
    id: 'ai',
    label: 'AI provider',
    description: 'AI provider call, only when a turn needs AI: provider, model, tokens used, and latency. Local intents never invoke it.',
    bound: 'Unconfigured provider ⇒ honest "unavailable" reply; no keys, no audio, and no request body ever leave the device for AI.',
    failureLabels: ['integration-unavailable', 'chat-backend-unavailable'],
  },
  {
    id: 'tts',
    label: 'Speech synthesis (TTS)',
    description: 'Spoken reply: chunks spoken, the voice actually used, speech rate, and interruptions (mic-tap / stop-phrase / wake-phrase / timeout).',
    bound: 'Rate 0.5–2.0× (browser-clamped outside, warned); one interruption primitive: speechSynthesis.cancel().',
    failureLabels: ['action-failed'],
  },
  {
    id: 'state-machine',
    label: 'State machine',
    description: 'Current conversation state (Wake Standby / Listening / Processing / Speaking / Interrupted / Continuous / Returning to Standby) plus the transition log.',
    bound: null,
    failureLabels: [],
  },
];

/** Live snapshot of one stage: last value, timestamp, pass/fail, bound judged against. */
export interface PipelineStageSnapshot {
  id: PipelineStageId;
  label: string;
  /** Last measured value as display text, or null when the stage has never reported. */
  value: string | null;
  /** Extra detail (e.g. the measured numbers behind the value), or null. */
  detail: string | null;
  /** Timestamp (ms since epoch) of the last report, or null when never reported. */
  at: number | null;
  status: StageStatus;
  /** The bound this snapshot was judged against (live applied bound, not the definition text). */
  bound: string | null;
  /** Which failure label applies when status is `fail`, or null. */
  failureLabel: StageFailureLabel | null;
}

export function definitionForStage(id: PipelineStageId): PipelineStageDefinition {
  const def = PIPELINE_STAGE_DEFINITIONS.find((d) => d.id === id);
  if (!def) throw new Error(`Unknown pipeline stage: ${id}`);
  return def;
}

/**
 * All stages with no data: status `no-data`, null value, null timestamp.
 * This is the only honest initial state — never a success.
 */
export function createEmptyStageSnapshots(): PipelineStageSnapshot[] {
  return PIPELINE_STAGE_DEFINITIONS.map((def) => ({
    id: def.id,
    label: def.label,
    value: null,
    detail: null,
    at: null,
    status: 'no-data' as StageStatus,
    bound: def.bound,
    failureLabel: null,
  }));
}

/**
 * Return a new snapshot with the given fields updated. When a value is
 * supplied without an explicit timestamp, `at` is stamped now. The
 * caller must pass `status` explicitly — this helper never infers a
 * pass from the mere presence of a value.
 */
export function updateStageSnapshot(
  prev: PipelineStageSnapshot,
  patch: {
    value?: string | null;
    detail?: string | null;
    at?: number | null;
    status?: StageStatus;
    bound?: string | null;
    failureLabel?: StageFailureLabel | null;
  },
): PipelineStageSnapshot {
  const value = patch.value !== undefined ? patch.value : prev.value;
  return {
    ...prev,
    value,
    detail: patch.detail !== undefined ? patch.detail : prev.detail,
    at:
      patch.at !== undefined
        ? patch.at
        : patch.value !== undefined && patch.value !== null
          ? Date.now()
          : prev.at,
    status: patch.status !== undefined ? patch.status : prev.status,
    bound: patch.bound !== undefined ? patch.bound : prev.bound,
    failureLabel: patch.failureLabel !== undefined ? patch.failureLabel : prev.failureLabel,
  };
}

/** True only for an explicit `pass`. `no-data` and `fail` are both not-ok. */
export function isStageOk(snapshot: PipelineStageSnapshot): boolean {
  return snapshot.status === 'pass';
}

/**
 * Display value for the UI: the measured value, or the literal string
 * "no data" — never a success placeholder, never an invented value.
 */
export function stageDisplayValue(snapshot: PipelineStageSnapshot): string {
  return snapshot.value ?? 'no data';
}

/** Display status for the UI: "pass" | "fail" | "no data". */
export function stageDisplayStatus(snapshot: PipelineStageSnapshot): string {
  return snapshot.status === 'no-data' ? 'no data' : snapshot.status;
}

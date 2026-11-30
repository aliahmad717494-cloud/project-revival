// @ts-nocheck
/**
 * Wake-word provider capability registry — the honest answer to
 * "does this phrase actually work with the selected provider?"
 *
 * Phase 2: the openWakeWord browser engine IS wired in (see
 * `openwakeword-adapter.ts`). Whether a phrase can actually be detected is
 * decided by the model registry (`model-registry.ts`), which knows which
 * model files are really bundled in this build — the provider's upstream
 * phrase list alone is not enough. `engineStatus()` answers whether
 * detection is actually running, from the runtime engine state
 * (`engine-state.ts`), not from a guess.
 */
import type { WakeWordProviderId } from '../settings/admin-settings';
import { getWakeWordRuntime, type WakeWordRuntimeState } from './engine-state';
import { resolveModel } from './model-registry';

export interface WakeWordProviderInfo {
  id: WakeWordProviderId;
  label: string;
  licence: string;
  needsAccount: boolean;
  needsKey: boolean;
  /** Phrases the provider ships ready-made (no training needed). */
  pretrainedPhrases: string[];
  /** What a custom phrase needs with this provider. */
  customPhraseRequirement: string;
}

export const PROVIDERS: Record<WakeWordProviderId, WakeWordProviderInfo> = {
  none: {
    id: 'none',
    label: 'No provider configured',
    licence: '—',
    needsAccount: false,
    needsKey: false,
    pretrainedPhrases: [],
    customPhraseRequirement: 'Choose a provider first — with no provider, no phrase can trigger background listening.',
  },
  openwakeword: {
    id: 'openwakeword',
    label: 'openWakeWord (browser engine, on-device)',
    licence: 'Code Apache-2.0; pre-trained models CC BY-NC-SA 4.0 (non-commercial)',
    needsAccount: false,
    needsKey: false,
    pretrainedPhrases: ['alexa', 'hey jarvis', 'hey mycroft', 'hey rhasspy', 'timer', 'weather'],
    customPhraseRequirement: 'A custom phrase needs its own model trained with the openWakeWord training pipeline (free, synthetic-speech based, a few hours on a laptop). Pre-trained models are English-only and non-commercial. Only the phrases whose model file is actually bundled in this build can be detected — see the phrase support box.',
  },
  heed: {
    id: 'heed',
    label: 'Heed (browser engine, on-device)',
    licence: 'Heed reference Apache-2.0; the bundled hey_ali model is Ali’s own Heed export (no third-party licence)',
    needsAccount: false,
    needsKey: false,
    pretrainedPhrases: ['hey ali'],
    customPhraseRequirement: 'A custom phrase needs its own Heed model trained and exported with the free, open-source heed CLI (heed_export_version 1, mel [?, 40, 101] → logit). Only “Hey Ali” has a bundled Heed model in this build — see the phrase support box. Heed models cannot run in the openWakeWord engine and vice versa.',
  },
  porcupine: {
    id: 'porcupine',
    label: 'Picovoice Porcupine',
    licence: 'SDK Apache-2.0; models proprietary; AccessKey required',
    needsAccount: true,
    needsKey: true,
    pretrainedPhrases: ['porcupine', 'bumblebee', 'jarvis', 'computer', 'hey google', 'hey siri', 'ok google'],
    customPhraseRequirement: 'A custom phrase needs a model trained in Picovoice Console and a Picovoice AccessKey. Free-tier limits apply and must be verified on picovoice.ai before use.',
  },
};

export type PhraseSupportStatus = 'supported' | 'needs_training' | 'needs_console_model' | 'not_configured';

export interface PhraseSupport {
  status: PhraseSupportStatus;
  /** Plain-language explanation for the muted-mic engine status. */
  explanation: string;
}

/** Does the SELECTED provider support this phrase — in THIS build, with the models actually bundled? */
export function phraseSupport(providerId: WakeWordProviderId, phrase: string): PhraseSupport {
  const info = PROVIDERS[providerId];
  const p = phrase.trim().toLowerCase();
  if (providerId === 'none') {
    return {
      status: 'not_configured',
      explanation: 'No wake-word provider is configured, so this phrase cannot trigger background listening yet. It is saved as the active phrase and the app will strip it from typed/spoken commands, but hands-free detection needs a provider first.',
    };
  }
  if (providerId === 'heed') {
    // The registry is the truth, and the FORMAT is the truth within it:
    // a phrase counts as supported by Heed only when its bundled model is
    // a Heed model. An openWakeWord model for the same phrase (e.g. "hey
    // jarvis") does not count — the engines cannot run each other's models.
    const model = resolveModel(p);
    if (model.format === 'heed' && model.status === 'available') {
      return { status: 'supported', explanation: model.explanation };
    }
    if (model.format === 'openwakeword') {
      return {
        status: 'needs_training',
        explanation: `“${phrase}” has a bundled openWakeWord model, but Heed cannot run openWakeWord models. Switch the provider to openWakeWord to detect it, or train/export a Heed model for it with the heed CLI. Until then it works for tap-to-talk commands, but it will not wake the agent hands-free.`,
      };
    }
    return {
      status: 'needs_training',
      explanation: `“${phrase}” has no Heed model in this build. A Heed model for it would need to be trained and exported with the heed CLI (free, open-source). Until then it works for tap-to-talk commands, but it will not wake the agent hands-free.`,
    };
  }
  if (providerId === 'openwakeword') {
    // The registry is the truth, and the FORMAT is the truth within it: a
    // phrase counts as supported only when its bundled model is an
    // openWakeWord model — not merely because openWakeWord ships it
    // upstream, and not because a Heed model exists for it. Currently
    // that is only "hey jarvis".
    const model = resolveModel(p);
    if (model.format === 'heed') {
      return {
        status: 'needs_training',
        explanation: `“${phrase}” has a bundled Heed model, but openWakeWord cannot run Heed models. Switch the provider to Heed to detect it, or train a custom openWakeWord model for it. Until then it works for tap-to-talk commands, but it will not wake the agent hands-free.`,
      };
    }
    if (model.status === 'available') {
      return { status: 'supported', explanation: model.explanation };
    }
    if (model.status === 'not_configured') {
      return { status: 'not_configured', explanation: model.explanation };
    }
    return { status: 'needs_training', explanation: model.explanation };
  }
  if (info.pretrainedPhrases.includes(p)) {
    return {
      status: 'supported',
      explanation: `“${phrase}” is a pre-trained phrase for ${info.label}, so no custom training is needed for the model itself. (The engine still has to be integrated before detection actually runs — see engine status below.)`,
    };
  }
  return {
    status: 'needs_console_model',
    explanation: `“${phrase}” is NOT a built-in Porcupine keyword. It needs a custom model trained in Picovoice Console plus a Picovoice AccessKey, and free-tier limits must be checked first. Until then, the phrase is saved and works for tap-to-talk commands, but it will not wake the agent hands-free.`,
  };
}

export interface EngineStatus {
  /** Is background wake-word listening actually running right now? */
  listeningActive: boolean;
  reason: string;
  /**
   * D2 noise-rejection pre-gate status (Heed only; null when the Heed
   * adapter has not run yet, undefined for other engines / old callers).
   * Admin shows it so Ali can see the gate working.
   */
  d2?: import('./engine-state').D2RuntimeStatus | null;
}

/**
 * Is background wake-word listening ACTUALLY running right now?
 * `listeningActive` is true only when the real detector reports itself
 * running (via the runtime engine state, written by the adapter itself)
 * AND its AudioContext is in state 'running' — a detector whose context
 * is suspended receives no audio at all, so it must never read as
 * listening. A runtime object from an older caller that carries no
 * audioContextState is treated as "unknown context" and falls back to
 * the running flag alone. When the context is suspended, the reason
 * says so and tells the user the one action that fixes it (a tap).
 */
export function engineStatusInner(
  providerId: WakeWordProviderId,
  wakeWordEnabled: boolean,
  runtime: WakeWordRuntimeState = getWakeWordRuntime(),
  phrase = '',
  micMuted = false,
): EngineStatus {
  if (micMuted) {
    return { listeningActive: false, reason: 'Microphone is muted — wake-word listening is paused until you unmute the microphone (tap Start Listening, or Unmute).' };
  }
  if (!wakeWordEnabled) {
    return { listeningActive: false, reason: 'Wake-word listening is disabled in Admin settings.' };
  }
  if (providerId === 'none') {
    return { listeningActive: false, reason: 'Wake-word listening is enabled, but no provider is selected — choose Heed in Admin settings to enable hands-free detection for “Hey Ali” (or openWakeWord for “Hey Jarvis”). Tap-to-talk still works.' };
  }
  if (providerId === 'porcupine') {
    return { listeningActive: false, reason: 'Porcupine is selected, but its engine is not integrated into this build and it needs a Picovoice AccessKey. The phrase is saved and tap-to-talk still works.' };
  }
  // Suspended audio context: the detector's graph is built but the
  // browser is delivering no audio to it. Never report "listening".
  if (runtime.audioContextState === 'suspended') {
    return { listeningActive: false, reason: `Wake-word listening is suspended — the browser paused audio before you interacted with the page, so “${phrase}” cannot be heard yet. Tap anywhere (or tap the microphone) once to enable hands-free listening. Tap-to-talk still works.` };
  }
  // A context in any other non-running state ('closed' / 'interrupted')
  // also carries no audio.
  const contextFlowing = runtime.audioContextState == null || runtime.audioContextState === 'running';
  if (providerId === 'heed') {
    // Heed: the engine IS integrated in this build.
    if (runtime.running && contextFlowing) {
      return {
        listeningActive: true,
        reason: `Listening for “${runtime.phrase ?? phrase}” with the on-device Heed engine (onnxruntime-web). Say the wake phrase, then speak your command.`,
      };
    }
    if (runtime.lastError) {
      return { listeningActive: false, reason: `Wake-word engine stopped: ${runtime.lastError}` };
    }
    if (phrase) {
      const model = resolveModel(phrase);
      if (model.format !== 'heed' || model.status !== 'available') {
        return { listeningActive: false, reason: `Wake-word listening is enabled, but the Heed engine cannot start for “${phrase}”: ${model.format === 'heed' ? model.explanation : 'only “Hey Ali” has a bundled Heed model — other phrases need a Heed model trained/exported with the heed CLI, or a different provider.'} Tap-to-talk still works.` };
      }
    }
    return {
      listeningActive: false,
      reason: 'Wake-word listening is enabled and the Heed engine is integrated, but it has not started yet — it starts once microphone access is granted. Tap-to-talk still works.',
    };
  }
  // openWakeWord: the engine IS integrated in this build.
  if (runtime.running && contextFlowing) {
    return {
      listeningActive: true,
      reason: `Listening for “${runtime.phrase ?? phrase}” with the on-device openWakeWord engine (onnxruntime-web). Say the wake phrase, then speak your command.`,
    };
  }
  if (runtime.lastError) {
    return { listeningActive: false, reason: `Wake-word engine stopped: ${runtime.lastError}` };
  }
  if (phrase) {
    const model = resolveModel(phrase);
    if (model.format !== 'openwakeword' || model.status !== 'available') {
      return { listeningActive: false, reason: `Wake-word listening is enabled, but the engine cannot start: ${model.format === 'heed' ? `“${phrase}” has a bundled Heed model, but openWakeWord cannot run Heed models — switch the provider to Heed in Admin settings.` : model.explanation} Tap-to-talk still works.` };
    }
  }
  return {
    listeningActive: false,
    reason: 'Wake-word listening is enabled and the openWakeWord engine is integrated, but it has not started yet — it starts once microphone access is granted. Tap-to-talk still works.',
  };
}

/**
 * Public wrapper: same listening status as `engineStatusInner`, plus
 * the D2 pre-gate status from the runtime state (Heed only; null /
 * undefined otherwise) so Admin can show the gate working.
 */
export function engineStatus(
  providerId: WakeWordProviderId,
  wakeWordEnabled: boolean,
  runtime: WakeWordRuntimeState = getWakeWordRuntime(),
  phrase = '',
  micMuted = false,
): EngineStatus {
  const status = engineStatusInner(providerId, wakeWordEnabled, runtime, phrase, micMuted);
  return { ...status, d2: providerId === 'heed' ? (runtime.d2 ?? null) : undefined };
}

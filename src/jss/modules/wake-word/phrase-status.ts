// @ts-nocheck
/**
 * Phrase status — one honest status per wake phrase, for the Admin Panel.
 *
 * Statuses (the only six the UI ever shows):
 * - `ready`             — a model for this phrase is bundled and the engine can start for it.
 * - `model_required`    — a model exists upstream / in a console, but no model file is
 *                         bundled in this build (download it, or train it in the console).
 * - `training_required` — no model exists anywhere for this phrase; one must be trained
 *                         first ("Hey Ali" is in this state under the openWakeWord
 *                         provider — its bundled model is a Heed export, which
 *                         openWakeWord cannot run; under the Heed provider it is
 *                         `ready`).
 * - `unsupported`       — the phrase cannot work with the selected provider / in this
 *                         build at all (no provider, unknown phrase, engine not integrated).
 * - `failed`            — the engine tried to start for this phrase and reported a real
 *                         error (e.g. model file could not load).
 * - `testing`           — an evaluation run for this phrase is in progress right now.
 *                         Nothing sets this automatically: callers pass
 *                         `evalInProgress: true` only while a real eval run is running.
 *                         Today no phrase is ever in this state.
 *
 * A phrase is visibly BLOCKED from hands-free activation whenever its status
 * is anything other than `ready` — the UI must show the reason, and the
 * engine itself refuses to start for it (see the adapter: `needs-model`).
 * Saving a phrase as the active phrase is still allowed: it works for
 * tap-to-talk commands immediately; only hands-free detection is blocked.
 */
import type { WakeWordProviderId } from '../settings/admin-settings';
import { PROVIDERS, type PhraseSupportStatus } from './providers';
import { resolveModel } from './model-registry';

export type PhraseStatus =
  | 'ready'
  | 'model_required'
  | 'training_required'
  | 'unsupported'
  | 'failed'
  | 'testing';

export const PHRASE_STATUS_LABELS: Record<PhraseStatus, string> = {
  ready: 'Ready',
  model_required: 'Model required',
  training_required: 'Training required',
  unsupported: 'Unsupported',
  failed: 'Failed',
  testing: 'Testing',
};

export interface PhraseStatusResult {
  status: PhraseStatus;
  /** Plain-language reason, shown in the Admin Panel next to the status. */
  reason: string;
  /** True when hands-free activation is blocked for this phrase. */
  handsFreeBlocked: boolean;
  /** Expected model file for this phrase, or null when none exists. */
  modelFile: string | null;
}

export interface PhraseStatusOptions {
  /** Last real engine error for this phrase, if the engine tried and failed. */
  engineError?: string | null;
  /** True only while a real evaluation run for this phrase is in progress. */
  evalInProgress?: boolean;
}

export function resolvePhraseStatus(
  providerId: WakeWordProviderId,
  phrase: string,
  options: PhraseStatusOptions = {},
): PhraseStatusResult {
  const p = phrase.trim();
  const model = resolveModel(p);

  if (options.evalInProgress) {
    return {
      status: 'testing',
      reason: `An evaluation run for “${p}” is in progress. Hands-free activation is paused until it finishes.`,
      handsFreeBlocked: true,
      modelFile: model.modelFile,
    };
  }

  if (options.engineError) {
    return {
      status: 'failed',
      reason: `The wake-word engine tried to start for “${p}” and failed: ${options.engineError} Tap-to-talk still works.`,
      handsFreeBlocked: true,
      modelFile: model.modelFile,
    };
  }

  if (providerId === 'none') {
    return {
      status: 'unsupported',
      reason: 'No wake-word provider is configured, so no phrase can trigger hands-free listening. Choose a provider in Admin settings first.',
      handsFreeBlocked: true,
      modelFile: model.modelFile,
    };
  }

  if (providerId === 'heed') {
    // Mirror of the openwakeword branch, for the Heed engine: a phrase is
    // ready only when its bundled model is a Heed model. An openWakeWord
    // model for the same phrase does not count — the engines cannot run
    // each other's models, and the adapter never falls back to one.
    if (model.format === 'heed' && model.status === 'available') {
      return {
        status: 'ready',
        reason: model.explanation,
        handsFreeBlocked: false,
        modelFile: model.modelFile,
      };
    }
    if (model.modelFile) {
      // "Hey Ali" with no bundled file yet, or a phrase with an
      // openWakeWord model (e.g. "Hey Jarvis") but no Heed model.
      const reason =
        model.format === 'openwakeword'
          ? `“${p}” has a bundled openWakeWord model, but the selected provider is Heed, which cannot run openWakeWord models. Switch the provider to openWakeWord to detect it hands-free, or train/export a Heed model for it. Tap-to-talk still works.`
          : model.explanation;
      return {
        status: 'training_required',
        reason,
        handsFreeBlocked: true,
        modelFile: model.modelFile,
      };
    }
    return {
      status: 'unsupported',
      reason: model.explanation,
      handsFreeBlocked: true,
      modelFile: null,
    };
  }

  if (providerId === 'openwakeword') {
    if (model.format === 'heed') {
      // "Hey Ali" has a bundled model — but it is a Heed export, which the
      // openWakeWord engine cannot run. Still training_required for THIS
      // provider: an openWakeWord model would have to be trained, or the
      // provider switched to Heed.
      return {
        status: 'training_required',
        reason: `“${p}” has a bundled Heed model, but the selected provider is openWakeWord, which cannot run Heed models. Switch the provider to Heed in Admin settings to detect it hands-free, or train a custom openWakeWord model. Tap-to-talk still works.`,
        handsFreeBlocked: true,
        modelFile: model.modelFile,
      };
    }
    if (model.status === 'available') {
      return {
        status: 'ready',
        reason: model.explanation,
        handsFreeBlocked: false,
        modelFile: model.modelFile,
      };
    }
    if (model.status === 'needs_training') {
      // "Hey Ali" has a known expected file but no model anywhere yet.
      // An entirely unknown phrase has no model file mapping at all.
      if (model.modelFile) {
        return {
          status: 'training_required',
          reason: model.explanation,
          handsFreeBlocked: true,
          modelFile: model.modelFile,
        };
      }
      return {
        status: 'unsupported',
        reason: model.explanation,
        handsFreeBlocked: true,
        modelFile: null,
      };
    }
    // Pre-trained upstream phrase whose model file is not bundled here.
    return {
      status: 'model_required',
      reason: model.explanation,
      handsFreeBlocked: true,
      modelFile: model.modelFile,
    };
  }

  // Porcupine: engine is not integrated into this build (see providers.ts).
  const info = PROVIDERS[providerId];
  if (info.pretrainedPhrases.includes(p.toLowerCase())) {
    return {
      status: 'unsupported',
      reason: `“${p}” is a built-in Porcupine keyword, but the Porcupine engine is not integrated into this build and it needs a Picovoice AccessKey, so it cannot wake the agent hands-free here. Tap-to-talk still works.`,
      handsFreeBlocked: true,
      modelFile: null,
    };
  }
  return {
    status: 'model_required',
    reason: `“${p}” is not a built-in Porcupine keyword. It needs a custom model trained in Picovoice Console plus a Picovoice AccessKey. Until then it works for tap-to-talk commands, but it will not wake the agent hands-free.`,
    handsFreeBlocked: true,
    modelFile: null,
  };
}

/** Candidate phrases shown in the Admin phrase-status table. */
export const PHRASE_STATUS_CANDIDATES: readonly string[] = [
  'Hey Ali',
  'Hey Jarvis',
  'Alexa',
  'Hey Mycroft',
  'Hey Rhasspy',
  'Timer',
  'Weather',
];

/** Re-exported for callers that only need the provider-level support status. */
export type { PhraseSupportStatus };

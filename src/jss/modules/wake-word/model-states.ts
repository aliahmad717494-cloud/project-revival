// @ts-nocheck
/**
 * Four-state model distinction (Stream F) — four facts that must
 * NEVER be conflated in the Admin display:
 *
 *   1. AVAILABLE — a model file for the phrase is bundled and verified
 *      in this build (`resolveModel` status `available`). A phrase can
 *      be available without ever being loaded.
 *   2. LOADED — an adapter has actually loaded a model session into
 *      memory (`isModelLoaded`). The Heed adapter caches its session
 *      across restarts (`loadedModelUrl`), so loaded can stay true
 *      while the detector is stopped.
 *   3. ACTIVE — the detector for the selected provider is currently
 *      running (`isRunning`) for a phrase. Active implies loaded, but
 *      loaded does not imply active.
 *   4. WORKING HANDS-FREE — detection is actually receiving and
 *      processing mic audio right now: `engine.listeningActive`, which
 *      is true only when the detector reports running AND its
 *      AudioContext state is `running` (see `engineStatus` in
 *      providers.ts — a suspended context receives no audio and must
 *      never read as listening). Working implies active; active with a
 *      suspended context is NOT working.
 *
 * This module computes the four states from already-truthful inputs —
 * it introduces no new detection path and guesses nothing.
 */
import type { WakeWordProviderId } from '../settings/admin-settings';
import { resolveModel } from './model-registry';
import type { EngineStatus } from './providers';
import type { WakeWordAudioContextState } from './types';

export interface ModelState {
  /** Short label for the state value (e.g. 'Available', 'Not loaded'). */
  label: string;
  /** Plain-language detail, shown in Admin. */
  detail: string;
  /** True when the state is the "good" one (available / loaded / active / working). */
  good: boolean;
}

export interface FourModelStates {
  available: ModelState;
  loaded: ModelState;
  active: ModelState;
  working: ModelState;
}

export interface ModelStateInputs {
  providerId: WakeWordProviderId;
  wakePhrase: string;
  /** Live engine status from App (`engineStatus(...)`). */
  engine: EngineStatus;
  /** The selected provider adapter's own AudioContext state (null = no context). */
  audioContextState: WakeWordAudioContextState | null;
  /** Whether the selected adapter has a model session in memory. */
  adapterModelLoaded: boolean;
  /** Which model file the adapter loaded, or null. */
  adapterLoadedFile: string | null;
  /** Phrase the running detector is listening for, or null. */
  runningPhrase: string | null;
}

export function getFourModelStates(input: ModelStateInputs): FourModelStates {
  const model = resolveModel(input.wakePhrase);
  const formatMatches =
    (input.providerId === 'heed' && model.format === 'heed') ||
    (input.providerId === 'openwakeword' && model.format === 'openwakeword');

  const available: ModelState =
    model.status === 'available' && formatMatches
      ? {
          label: 'Available',
          detail: `“${input.wakePhrase}” has a verified ${model.format} model bundled (${model.modelFile}) for the selected provider.`,
          good: true,
        }
      : {
          label: 'Not available',
          detail: model.explanation,
          good: false,
        };

  const loaded: ModelState = input.adapterModelLoaded
    ? {
        label: 'Loaded',
        detail: `Model session in memory${input.adapterLoadedFile ? ` (${input.adapterLoadedFile})` : ''} — loaded once, reused across restarts, never loaded twice.`,
        good: true,
      }
    : {
        label: 'Not loaded',
        detail: 'No model session is in memory right now. The model loads when the detector starts; an available model that was never started is not loaded.',
        good: false,
      };

  const active: ModelState = input.engine.listeningActive || (input.runningPhrase !== null && input.audioContextState === 'running')
    ? {
        label: 'Active',
        detail: `Detector running for “${input.runningPhrase ?? input.wakePhrase}” on the ${input.providerId} engine.`,
        good: true,
      }
    : {
        label: 'Not active',
        detail: input.audioContextState === 'suspended'
          ? 'Detector built but its AudioContext is suspended — no audio is flowing, so it is not active.'
          : 'Detector is not running. An available, loaded model is not the same as a running detector.',
        good: false,
      };

  // WORKING is exactly engine.listeningActive — the one place that
  // already gates on running AND AudioContext 'running'. Never derive
  // it from `available`, `loaded`, or a bare `running` flag.
  const working: ModelState = input.engine.listeningActive
    ? {
        label: 'Working hands-free',
        detail: `Actually receiving and processing mic audio for “${input.runningPhrase ?? input.wakePhrase}” — detector running with its AudioContext in state “running”.`,
        good: true,
      }
    : {
        label: 'Not working hands-free',
        detail:
          input.audioContextState === 'suspended'
            ? 'Suspended — the browser paused audio before you interacted with the page, so no audio reaches the detector. Tap anywhere to enable it. “Listening” is NOT shown in this state.'
            : input.engine.reason,
        good: false,
      };

  return { available, loaded, active, working };
}

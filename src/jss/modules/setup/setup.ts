// @ts-nocheck
/** First-run setup state (pure logic + localStorage flag).
 *
 * The setup wizard is shown once, on first run. It is SKIPPABLE at every
 * step and never blocks the assistant: skipping marks setup done (with
 * `skipped: true`) so the user is not nagged again, and setup can be
 * re-opened from Settings later (the App exposes a "Replay setup" path
 * via `resetSetupState`).
 */
import type { ModelStatus } from '../wake-word/model-registry';
export type SetupStepId =
  | 'welcome'
  | 'mic-permission'
  | 'mic-test'
  | 'wake-phrase'
  | 'calibration'
  | 'final-test'
  | 'done';

export interface SetupStep {
  id: SetupStepId;
  title: string;
  /** Short honest description shown on the step. */
  description: string;
  skippable: true;
}

export const SETUP_STEPS: SetupStep[] = [
  { id: 'welcome', title: 'Welcome to Ali AI', description: 'Let’s set up your voice assistant. This takes about a minute, and you can skip any step — or the whole setup.', skippable: true },
  { id: 'mic-permission', title: 'Microphone permission', description: 'The assistant needs microphone access to hear you. Nothing is recorded until you tap Start Listening.', skippable: true },
  { id: 'mic-test', title: 'Microphone test', description: 'Speak and watch the level meter. This checks that your microphone actually hears you — it proves nothing about wake-word detection.', skippable: true },
  { id: 'wake-phrase', title: 'Your wake phrase', description: 'Meet “Hey Ali” — the phrase that wakes the assistant hands-free once its model exists.', skippable: true },
  { id: 'calibration', title: 'Voice check (optional)', description: 'Say “Hey Ali” 5–10 times if you like. This is a microphone calibration and audio-quality check only — it does NOT train a universal wake-word model. Recordings stay on this device and can be deleted.', skippable: true },
  { id: 'final-test', title: 'Final check', description: 'One tap-to-talk test: speak a command and see it recognised. What this can and cannot prove is stated on the step.', skippable: true },
  { id: 'done', title: 'You’re ready', description: 'Setup is complete. You can change language, voice and speed in Settings any time.', skippable: true },
];

export const SETUP_STORAGE_KEY = 'ali-ai-voice-agent.setup.v1';

export interface SetupState {
  done: boolean;
  skipped: boolean;
  completedAt: number | null;
  /** Last step reached (for resuming a half-finished setup). */
  lastStep: SetupStepId;
}

export const DEFAULT_SETUP_STATE: SetupState = {
  done: false,
  skipped: false,
  completedAt: null,
  lastStep: 'welcome',
};

let memoryFallback: SetupState | null = null;

export function loadSetupState(): SetupState {
  try {
    const raw = localStorage.getItem(SETUP_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETUP_STATE };
    const parsed = JSON.parse(raw) as Partial<SetupState>;
    return {
      ...DEFAULT_SETUP_STATE,
      ...parsed,
      done: parsed.done === true,
      skipped: parsed.skipped === true,
    };
  } catch {
    return memoryFallback ? { ...memoryFallback } : { ...DEFAULT_SETUP_STATE };
  }
}

export function saveSetupState(next: SetupState): void {
  try {
    localStorage.setItem(SETUP_STORAGE_KEY, JSON.stringify(next));
  } catch {
    memoryFallback = next;
  }
}

export function isSetupComplete(): boolean {
  return loadSetupState().done;
}

/** Mark setup finished (completed normally). */
export function completeSetupState(lastStep: SetupStepId = 'done'): SetupState {
  const next: SetupState = { done: true, skipped: false, completedAt: Date.now(), lastStep };
  saveSetupState(next);
  return next;
}

/** Mark setup finished via skip — the wizard will not reappear. */
export function skipSetupState(lastStep: SetupStepId): SetupState {
  const next: SetupState = { done: true, skipped: true, completedAt: Date.now(), lastStep };
  saveSetupState(next);
  return next;
}

/** Clear the flag so the wizard shows again (Settings → Replay setup). */
export function resetSetupState(): SetupState {
  try { localStorage.removeItem(SETUP_STORAGE_KEY); } catch { /* ignore */ }
  memoryFallback = null;
  return { ...DEFAULT_SETUP_STATE };
}

export function nextStepId(current: SetupStepId): SetupStepId {
  const idx = SETUP_STEPS.findIndex((s) => s.id === current);
  if (idx < 0 || idx + 1 >= SETUP_STEPS.length) return 'done';
  return SETUP_STEPS[idx + 1].id;
}

export function stepIndex(id: SetupStepId): number {
  const idx = SETUP_STEPS.findIndex((s) => s.id === id);
  return idx < 0 ? 0 : idx;
}

/**
 * Honest statement of what the final setup test can prove, given the
 * wake-phrase model status. It must NEVER claim to test "Hey Ali"
 * detection when no "Hey Ali" model exists — or when the model file
 * present is a LiveKit 2.x model this old runtime cannot run.
 */
export function finalTestExpectation(
  wakePhrase: string,
  modelStatus: ModelStatus,
): string {
  if (modelStatus === 'available') {
    return `This test checks the microphone and tap-to-talk speech recognition. It also confirms the “${wakePhrase}” model is bundled, but a single tap-to-talk test does not measure hands-free wake-word accuracy.`;
  }
  if (modelStatus === 'needs_livekit_client') {
    return `This test checks the microphone and tap-to-talk speech recognition only. It does NOT test “${wakePhrase}” wake-word detection — a model file for that phrase is present, but it is a LiveKit WakeWord 2.x model and this build's old openWakeWord runtime cannot run it until the @livekit/wakeword client migration lands. Tap the microphone and speak a command instead.`;
  }
  return `This test checks the microphone and tap-to-talk speech recognition only. It does NOT test “${wakePhrase}” wake-word detection — there is no model for that phrase in this build, so hands-free waking cannot be tested here. Tap the microphone and speak a command instead.`;
}

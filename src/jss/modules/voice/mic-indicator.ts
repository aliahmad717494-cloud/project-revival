// @ts-nocheck
/**
 * S3 — G27 Mic/camera indicator + N10 hard mute mic (client state).
 *
 * G27: the indicator state is derived ONLY from the real mic/camera
 * state (detector running + mic stream active, STT capturing, camera
 * capturing) — never a static badge. The UI subscribes via
 * `subscribeMicIndicator`; `setMicState` is called by the detector /
 * STT wiring (mount point in docs/_wiring/s3-manifest.md).
 *
 * N10 hard mute: when muted, the detector + mic stream are STOPPED
 * and wake-word is disabled; the state persists in localStorage.
 * HONEST LIMIT (web): while hard-muted the app CANNOT hear
 * "open your mic" — the mic is off. Re-enable requires a TAP on the
 * unmute button. The APK-native path (S5) can listen for the unmute
 * phrase; the web cannot, and this module never claims otherwise.
 */
import { s3Load, s3Save } from './local-store';

export type CaptureKind = 'mic' | 'camera' | 'mic+camera';

export interface MicIndicatorState {
  capturing: boolean;
  kind: CaptureKind | null;
  /** What is capturing, in plain words for the indicator. */
  label: string;
  /** True while the N10 hard mute is on (mic stopped, wake-word off). */
  hardMuted: boolean;
  updatedAt: number;
}

export const HARD_MUTE_KEY = 'ali-ai-voice-agent.hard-mute.v1';
export const HARD_MUTE_LIMIT_NOTE =
  'Mic is OFF — the assistant cannot hear "open your mic" while muted. Tap Unmute to turn the mic back on. (On the JSS phone app, saying "open your mic" can unmute.)';

const listeners = new Set<(s: MicIndicatorState) => void>();

let state: MicIndicatorState = {
  capturing: false,
  kind: null,
  label: 'Mic off',
  hardMuted: s3Load<boolean>(HARD_MUTE_KEY, false),
  updatedAt: Date.now(),
};

export function getMicIndicatorState(): MicIndicatorState {
  return { ...state };
}

export function subscribeMicIndicator(fn: (s: MicIndicatorState) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function emit(): void {
  state.updatedAt = Date.now();
  for (const fn of listeners) fn({ ...state });
}

/** Called by the real detector / STT / camera wiring — never faked. */
export function setMicState(capturing: boolean, kind: CaptureKind | null): MicIndicatorState {
  state = {
    ...state,
    capturing: capturing && !state.hardMuted,
    kind: capturing && !state.hardMuted ? kind : null,
    label: state.hardMuted
      ? 'Mic muted (hard mute on)'
      : capturing
        ? kind === 'camera' ? 'Camera on' : kind === 'mic+camera' ? 'Mic + camera on' : 'Mic on — listening'
        : 'Mic off',
  };
  emit();
  return getMicIndicatorState();
}

/** N10: hard mute on — stops detector + mic stream (caller stops them; this is the persisted state + indicator). */
export function hardMuteOn(): MicIndicatorState {
  s3Save(HARD_MUTE_KEY, true);
  state = { ...state, hardMuted: true, capturing: false, kind: null, label: 'Mic muted (hard mute on)' };
  emit();
  return getMicIndicatorState();
}

/** N10: hard mute off — mic may be started again by the normal start path (tap). */
export function hardMuteOff(): MicIndicatorState {
  s3Save(HARD_MUTE_KEY, false);
  state = { ...state, hardMuted: false, label: 'Mic off' };
  emit();
  return getMicIndicatorState();
}

export function isHardMuted(): boolean {
  return s3Load<boolean>(HARD_MUTE_KEY, false);
}

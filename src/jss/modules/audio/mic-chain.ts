// @ts-nocheck
/**
 * Mic chain — getUserMedia constraints, the GainNode, and the
 * applied-constraints probe (ULTIMATE MASTER, design §5.1–§5.2).
 *
 * Stream S2/S3 (Wave 2b). Owns:
 *   - `buildAudioConstraints()` — the explicit constraints object for
 *     getUserMedia (defaults true/true/true, matching today's
 *     browser-default behaviour, now explicit + visible).
 *   - `applyAudioConstraints()` — `track.applyConstraints()` on the
 *     LIVE track, no stream re-open, no detector restart. A rejection
 *     is surfaced per constraint and the stored value is kept with a
 *     `notApplied` flag — never silently reverted.
 *   - `probeAppliedConstraints()` — `track.getSettings()`: the
 *     browser's truth about what is actually applied, which can
 *     differ from what was requested.
 *
 * AGC interaction (Decisions Q1 / design §5.1 NOTE): the browser's
 * autoGainControl fights a manual micGain — AGC undoes manual gain
 * over seconds. When micGain != 1.0 the UI must recommend AGC off;
 * if the user keeps AGC on, `agcCounteractsGainNote()` supplies the
 * persistent note ("AGC is on — it will counteract your manual gain").
 *
 * Measured calibration (Stream 2, real adapter — binding):
 *   - Gain is almost entirely inert 0.35x–16x (identical outcomes);
 *     only the three quiet positives are lost below 0.35x
 *     (arctic-quiet recovers 0.18, lessac-quiet 0.25, joe-quiet 0.35).
 *   - Model scores are bit-identical wherever the model runs;
 *     flatness is scale-invariant; modulation is NOT gain-invariant
 *     (grows up to +17 dB with gain). At gain >= 5x, brown-505
 *     CROSSES the modulation cut (2.225 vs 2.153) and passes D2 on
 *     2 windows — gain and noise-filter CANNOT be calibrated
 *     independently.
 *   - Safe range g in [0.35, 16]; SHIPPED range [0.5, 4.0], default
 *     1.0, Tier-A warning outside 0.5–2.0, clipping warning above
 *     2.0x. Gain acts ONLY via the D2 modulation gate (active-frame
 *     set) and the energy gate — never the model input scale
 *     (peak-normalisation + CMN). The UI warning must say this
 *     (see MIC_GAIN_EFFECT_NOTE).
 *
 * This module never touches the detector audio graph itself — the
 * adapters own their GainNode (created per start(), torn down in
 * teardownAudio()/closeOwned()). It also never calls getUserMedia:
 * App's ensureMicStream owns the stream (integration stream wiring).
 */

import { validateMicGain } from '../settings/validation';

/** The three browser audio-processing constraints this app exposes. */
export interface AudioConstraints {
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
}

export type AudioConstraintName = keyof AudioConstraints;

/** Defaults — true/true/true, matching today's browser-default behaviour, now explicit + visible. */
export const DEFAULT_AUDIO_CONSTRAINTS: AudioConstraints = {
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
};

export const AUDIO_CONSTRAINT_NAMES: readonly AudioConstraintName[] = [
  'noiseSuppression',
  'echoCancellation',
  'autoGainControl',
];

/**
 * Build the `audio` constraints object for getUserMedia. Non-boolean
 * inputs fall back to the default (true) for that constraint — a
 * stored corrupt value must never reach the browser as a non-boolean.
 */
export function buildAudioConstraints(settings: Partial<AudioConstraints> = {}): MediaStreamConstraints {
  const pick = (name: AudioConstraintName): boolean =>
    typeof settings[name] === 'boolean' ? (settings[name] as boolean) : DEFAULT_AUDIO_CONSTRAINTS[name];
  return {
    audio: {
      noiseSuppression: pick('noiseSuppression'),
      echoCancellation: pick('echoCancellation'),
      autoGainControl: pick('autoGainControl'),
    },
  };
}

/** What the browser actually applied, from track.getSettings() — the browser's truth, not the request. */
export interface AppliedAudioConstraints {
  noiseSuppression: boolean | null;
  echoCancellation: boolean | null;
  autoGainControl: boolean | null;
}

export interface NotAppliedConstraint {
  constraint: AudioConstraintName;
  requested: boolean;
  /** What the browser actually has now (null when getSettings cannot tell). */
  actual: boolean | null;
  reason: string;
}

export interface ApplyConstraintsResult {
  requested: AudioConstraints;
  /** Browser truth after the attempt (null when the track cannot report it). */
  applied: AppliedAudioConstraints | null;
  /** One entry per constraint that could not be applied as requested. Empty = fully applied. */
  notApplied: NotAppliedConstraint[];
  /** Human-readable per-constraint failure lines for the UI. */
  warnings: string[];
}

/**
 * Read the ACTUAL constraints from a live track (`track.getSettings()`).
 * Returns null when the track cannot report settings (no getSettings —
 * older browser / test fake without one). A reported value that is not
 * a boolean becomes null ("unknown"), never a guessed boolean.
 */
export function probeAppliedConstraints(
  track: Pick<MediaStreamTrack, 'getSettings'> | null | undefined,
): AppliedAudioConstraints | null {
  if (!track || typeof track.getSettings !== 'function') return null;
  let settings: MediaTrackSettings;
  try {
    settings = track.getSettings();
  } catch {
    return null;
  }
  if (!settings || typeof settings !== 'object') return null;
  const pick = (name: AudioConstraintName): boolean | null => {
    const v = (settings as Record<string, unknown>)[name];
    return typeof v === 'boolean' ? v : null;
  };
  return {
    noiseSuppression: pick('noiseSuppression'),
    echoCancellation: pick('echoCancellation'),
    autoGainControl: pick('autoGainControl'),
  };
}

/** Human label for a constraint, for failure messages. */
function constraintLabel(name: AudioConstraintName): string {
  switch (name) {
    case 'noiseSuppression':
      return 'noise suppression';
    case 'echoCancellation':
      return 'echo cancellation';
    case 'autoGainControl':
      return 'automatic gain control';
  }
}

function onOff(value: boolean | null): string {
  return value === null ? 'unknown' : value ? 'ON' : 'OFF';
}

/**
 * Apply constraints to the LIVE track — no stream re-open, no
 * detector restart (the adapters hold the stream, not the
 * constraints). Never throws and never silently reverts the stored
 * value: every constraint that did not land as requested is reported
 * in `notApplied` with the browser's actual value, and the caller
 * keeps the stored value flagged `notApplied`.
 *
 * Strategy: try all three at once first (one round-trip). If the
 * browser rejects the batch, retry each constraint singly so a
 * per-constraint failure can be surfaced ("noise suppression could
 * not be changed in this browser — still ON") instead of one opaque
 * batch error. After any success, the probe verifies what actually
 * landed — the browser may accept a constraint and still apply
 * something else.
 */
export async function applyAudioConstraints(
  track: Pick<MediaStreamTrack, 'applyConstraints' | 'getSettings'> | null | undefined,
  constraints: AudioConstraints,
): Promise<ApplyConstraintsResult> {
  const requested: AudioConstraints = { ...constraints };
  const result: ApplyConstraintsResult = { requested, applied: null, notApplied: [], warnings: [] };

  if (!track || typeof track.applyConstraints !== 'function') {
    for (const name of AUDIO_CONSTRAINT_NAMES) {
      result.notApplied.push({
        constraint: name,
        requested: requested[name],
        actual: null,
        reason: 'applyConstraints is not supported in this browser',
      });
      result.warnings.push(
        `${constraintLabel(name)} could not be changed in this browser — still ${onOff(null)} (unsupported).`,
      );
    }
    result.applied = probeAppliedConstraints(track as Pick<MediaStreamTrack, 'getSettings'> | null);
    return result;
  }

  const fail = (name: AudioConstraintName, actual: boolean | null, reason: string): void => {
    result.notApplied.push({ constraint: name, requested: requested[name], actual, reason });
    result.warnings.push(
      `${constraintLabel(name)} could not be changed in this browser — still ${onOff(actual)}.`,
    );
  };

  let batchOk = false;
  try {
    await track.applyConstraints({
      noiseSuppression: requested.noiseSuppression,
      echoCancellation: requested.echoCancellation,
      autoGainControl: requested.autoGainControl,
    });
    batchOk = true;
  } catch (e) {
    batchOk = false;
    // Batch rejected — retry each constraint singly to isolate the failure.
    for (const name of AUDIO_CONSTRAINT_NAMES) {
      try {
        await track.applyConstraints({ [name]: requested[name] } as MediaTrackConstraints);
      } catch (singleErr) {
        const actual = probeAppliedConstraints(track)?.[name] ?? null;
        fail(
          name,
          actual,
          singleErr instanceof Error ? singleErr.message : String(singleErr),
        );
      }
    }
  }

  // Verify against the browser's truth, even after a successful batch:
  // acceptance and application can differ (e.g. a browser that ignores
  // echoCancellation: false).
  result.applied = probeAppliedConstraints(track);
  if (batchOk && result.applied) {
    for (const name of AUDIO_CONSTRAINT_NAMES) {
      const actual = result.applied[name];
      if (actual !== null && actual !== requested[name]) {
        result.notApplied.push({
          constraint: name,
          requested: requested[name],
          actual,
          reason: 'the browser accepted the request but kept the previous value',
        });
        result.warnings.push(
          `${constraintLabel(name)} could not be changed in this browser — still ${onOff(actual)}.`,
        );
      }
    }
  }
  return result;
}

/**
 * AGC interaction rule (design §5.1 NOTE): when micGain != 1.0 the UI
 * must recommend AGC off. If the user keeps AGC on, this persistent
 * note applies — AGC will counteract the manual gain over seconds.
 * Returns null when there is no conflict to warn about.
 */
export function agcCounteractsGainNote(micGain: number, autoGainControl: boolean): string | null {
  if (!autoGainControl) return null;
  if (micGain === 1) return null;
  return 'AGC is on — it will counteract your manual gain.';
}

/**
 * The UI warning that must accompany the mic-gain control (measured,
 * Stream 2): gain acts ONLY via the D2 modulation gate (active-frame
 * set) and the energy gate — never the model input scale, which is
 * peak-normalised to −3 dBFS with per-clip CMN (model scores are
 * bit-identical wherever the model runs). Above ~5x, gain lifts
 * brown-noise frames above the D2 active threshold and defeats the
 * modulation gate — gain and the noise filter cannot be calibrated
 * independently, so the shipped range stops at 4.0x.
 */
export const MIC_GAIN_EFFECT_NOTE =
  'Mic gain acts only on the detector’s energy gate and the D2 modulation gate (via the active-frame set) — ' +
  'never on the model input scale, which is peak-normalised to −3 dBFS with per-clip CMN. ' +
  'Measured: gain changes nothing from 0.35× to 16× except quiet voices below ~0.35× and brown-noise modulation above ~5×.';

/**
 * Tier-A warning text for a mic gain, via S1's validator (range
 * 0.5–4.0; warn outside 0.5–2.0, clipping warning above 2.0x).
 * Returns the validator's warning/reason, or null when the gain is
 * inside the recommended band with nothing to say.
 */
export function micGainWarningText(gain: number, current = 1): string | null {
  const outcome = validateMicGain(gain, current);
  if (!outcome.ok) return outcome.reason;
  return outcome.warnings[0] ?? null;
}

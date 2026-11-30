// @ts-nocheck
/**
 * Precedence rule (Stream F) — ONE explicit rule, replacing Stream A's
 * last-writer-wins.
 *
 * THE RULE: the CLIENT panel values are the source of truth for the
 * live detector. An Admin threshold / cooldown change is stored as the
 * Admin default and does NOT move the live detector while client
 * settings exist (they always exist — a fresh install has the
 * recommended defaults). It applies only via an explicit Admin action
 * ("Apply Admin settings to detector") or when the client restores
 * defaults.
 *
 * Consequences, enforced in App.tsx by construction:
 *   - The live-apply effect depends on [clientWake, providerId,
 *     cooldownMs] — NEVER on admin.detectionThreshold. An Admin
 *     threshold edit therefore cannot re-run the effect and cannot
 *     move the live threshold. (A static regression guard for this
 *     dep list lives in tests/admin-precedence.test.ts.)
 *   - Cooldown is Admin-only (the client store has no cooldown
 *     field), so Admin cooldown edits DO apply live, immediately.
 *   - Provider switches re-apply the CLIENT-derived threshold for
 *     the new provider (providerId is a dep).
 *   - "Apply Admin settings to detector" converts the Admin
 *     threshold back to a client sensitivity
 *     (`thresholdToSensitivity`, the exact inverse of
 *     `sensitivityToThreshold`) and writes it into the client store —
 *     after that the client values ARE the Admin values, so the live
 *     detector reflects them. A later client change re-asserts the
 *     client values. Restoring defaults returns to the verified
 *     recommended profile (Balanced: sensitivity 50 → Heed 0.75, §AL).
 *   - `getAppliedConfig()` on the adapter always shows the truth;
 *     Admin displays selected vs applied side by side so any
 *     divergence is visible, and the config-change history logs the
 *     change that caused it.
 *
 * WARNING — lockstep with the forward mapping: `thresholdToSensitivity`
 * inverts the CURRENT `sensitivityToThreshold` in
 * client-wake-settings.ts (Heed anchors 0→0.80, 25→0.70, 50→0.617,
 * 75→0.50, 100→0.10 — Stream B measured, Stream E re-anchored;
 * openWakeWord 0→0.70, 50→0.50, 100→0.30, UNCALIBRATED). If the
 * forward anchors move again, this inverse MUST move in the same
 * change — the round-trip tests in tests/admin-precedence.test.ts
 * fail loudly if they drift.
 */
import {
  DEFAULT_CLIENT_WAKE_SETTINGS,
  HEED_SENSITIVITY_ANCHORS,
  WAKE_PRESETS,
  sensitivityToThreshold,
  toleranceToConfirmationBar,
  type ClientWakeSettings,
  type WakePresetId,
} from './client-wake-settings';
import type { AdminVoiceSettings } from './admin-settings';
import type { AppliedWakeConfig } from '../wake-word/types';
import { recordValidationNotice, thresholdSaturationWarning, validateSlider } from './validation';

export const PRECEDENCE_RULE =
  'Client settings are the source of truth for the live detector. ' +
  'Admin threshold changes are stored as the Admin default and do NOT move the live detector — ' +
  'they apply only when you press “Apply Admin settings to detector”, or when the client restores defaults. ' +
  'Admin cooldown applies live (the client panel has no cooldown setting).';

/**
 * Inverse of `sensitivityToThreshold` for the current forward anchors,
 * with the saturation warning (C-31). The anchor table only spans
 * thresholds [0.10, 0.80]; outside it the mapping saturates at an end
 * point, and the outcome carries a warning saying so. Prefer this over
 * `thresholdToSensitivity` for new code.
 */
export function thresholdToSensitivityOutcome(
  threshold: number,
  providerId: 'heed' | 'openwakeword' | 'porcupine' | 'none',
): { value: number; warnings: string[] } {
  const warnings: string[] = [];
  if (typeof threshold !== 'number' || !Number.isFinite(threshold)) {
    return { value: 50, warnings: ['Admin threshold is not a number — using sensitivity 50%.'] };
  }
  const saturation = thresholdSaturationWarning(threshold);
  if (saturation) warnings.push(saturation);
  if (providerId === 'openwakeword') {
    // Forward: 0→0.70, 50→0.50, 100→0.30 (UNCALIBRATED).
    if (threshold >= 0.5) {
      const outcome = validateSlider((50 * (0.7 - threshold)) / 0.2, 50);
      return { value: outcome.ok ? outcome.value : outcome.keptValue, warnings };
    }
    const outcome = validateSlider(50 + (50 * (0.5 - threshold)) / 0.2, 50);
    return { value: outcome.ok ? outcome.value : outcome.keptValue, warnings };
  }
  // Heed (and fallback): invert the MEASURED 5-anchor piecewise
  // mapping (Stream B / Stream E). The anchors are [sensitivity,
  // threshold] with threshold falling as sensitivity rises, so the
  // segment is found by threshold and interpolated back.
  const anchors = HEED_SENSITIVITY_ANCHORS;
  if (threshold >= anchors[0]![1]) return { value: 0, warnings };
  for (let i = 1; i < anchors.length; i++) {
    const [s0, t0] = anchors[i - 1]!;
    const [s1, t1] = anchors[i]!;
    if (threshold >= t1) {
      if (t0 === t1) {
        const outcome = validateSlider(s1, 50);
        return { value: outcome.ok ? outcome.value : outcome.keptValue, warnings };
      }
      const outcome = validateSlider(s0 + ((t0 - threshold) / (t0 - t1)) * (s1 - s0), 50);
      return { value: outcome.ok ? outcome.value : outcome.keptValue, warnings };
    }
  }
  return { value: 100, warnings };
}

/** Inverse of `sensitivityToThreshold` for the current forward anchors. Clamped to 0–100. */
export function thresholdToSensitivity(
  threshold: number,
  providerId: 'heed' | 'openwakeword' | 'porcupine' | 'none',
): number {
  const outcome = thresholdToSensitivityOutcome(threshold, providerId);
  for (const warning of outcome.warnings) {
    recordValidationNotice({ kind: 'warning', field: 'admin.applyToDetector', message: warning, applied: `sensitivity ${outcome.value}%` });
  }
  return outcome.value;
}

/**
 * The live detector config under the precedence rule: threshold and D2
 * come from the CLIENT settings; cooldown comes from Admin (client
 * has no cooldown field). Pure — the App effect applies exactly this.
 */
export function resolveLiveDetectorConfig(
  // detectionThreshold is accepted (and IGNORED) here on purpose:
  // the precedence test passes an Admin object that carries it to
  // prove an Admin threshold edit does NOT move the live config.
  admin: Pick<AdminVoiceSettings, 'providerId' | 'cooldownMs'> & { detectionThreshold?: number },
  client: ClientWakeSettings,
): { threshold: number; cooldownMs: number; d2: ClientWakeSettings['d2'] | null } {
  return {
    threshold: sensitivityToThreshold(client.sensitivity, admin.providerId),
    cooldownMs: admin.cooldownMs,
    d2: admin.providerId === 'heed' ? { ...client.d2 } : null,
  };
}

/**
 * Explicit Admin apply: build the client settings that carry the Admin
 * threshold into the live detector. Only the sensitivity moves (via
 * the inverse mapping); noise filter / phrase tolerance are untouched.
 * The preset becomes 'custom' unless the resulting sliders exactly
 * match a named preset.
 */
export function applyAdminThresholdToClient(
  admin: Pick<AdminVoiceSettings, 'providerId' | 'detectionThreshold'>,
  client: ClientWakeSettings,
): ClientWakeSettings {
  const sensitivity = thresholdToSensitivity(admin.detectionThreshold, admin.providerId);
  const candidate: ClientWakeSettings = {
    ...client,
    sensitivity,
    preset: 'custom',
    lastChangedAt: Date.now(),
  };
  for (const [id, def] of Object.entries(WAKE_PRESETS) as Array<[WakePresetId, (typeof WAKE_PRESETS)['balanced']]>) {
    if (
      def.values.sensitivity === candidate.sensitivity &&
      def.values.noiseFilter === candidate.noiseFilter &&
      def.values.phraseTolerance === candidate.phraseTolerance
    ) {
      candidate.preset = id;
      break;
    }
  }
  return candidate;
}

/** The recommended profile restore returns to (Balanced = tested values). */
export function recommendedClientWakeSettings(): ClientWakeSettings {
  return {
    ...DEFAULT_CLIENT_WAKE_SETTINGS,
    d2: { ...DEFAULT_CLIENT_WAKE_SETTINGS.d2 },
    lastChangedAt: Date.now(),
  };
}

export interface SelectedVsAppliedRow {
  label: string;
  selected: string;
  applied: string;
  diverged: boolean;
  note: string;
}

/**
 * Selected-vs-applied comparison for the Admin display. `applied` is
 * the adapter's `getAppliedConfig()` (the truth); `selected` is what
 * the client panel + Admin defaults currently hold. A row diverges
 * when the two differ — under the precedence rule the threshold row
 * diverges exactly while an un-applied Admin threshold edit is
 * pending (selected = client value, applied = client value too…
 * see note). NOTE: because the client is the source of truth, the
 * live threshold always equals the client-derived value; the Admin
 * threshold is shown as a third column ("Admin default") so a pending
 * Admin edit is visible as Admin-default ≠ applied, not as a
 * selected/applied divergence.
 */
export function compareSelectedVsApplied(
  admin: Pick<AdminVoiceSettings, 'providerId' | 'detectionThreshold' | 'cooldownMs'>,
  client: ClientWakeSettings,
  applied: AppliedWakeConfig | null,
): SelectedVsAppliedRow[] {
  const live = resolveLiveDetectorConfig(admin, client);
  const rows: SelectedVsAppliedRow[] = [
    {
      label: 'Detection threshold',
      selected: `${live.threshold.toFixed(3)} (client sensitivity ${client.sensitivity}%, preset ${client.preset})`,
      applied: applied ? applied.detectionThreshold.toFixed(3) : '— (detector never started)',
      diverged: applied !== null && Math.abs(applied.detectionThreshold - live.threshold) > 0.0005,
      note:
        admin.detectionThreshold !== live.threshold
          ? `Admin default is ${admin.detectionThreshold.toFixed(3)} — stored, NOT live. Press “Apply Admin settings to detector” to make it live.`
          : 'Admin default agrees with the client value.',
    },
    {
      label: 'Cooldown between detections',
      selected: `${admin.cooldownMs} ms (Admin-only setting)`,
      applied: applied ? `${applied.cooldownMs} ms` : '— (detector never started)',
      diverged: applied !== null && applied.cooldownMs !== admin.cooldownMs,
      note: 'Cooldown is Admin-only and applies live immediately.',
    },
  ];
  if (admin.providerId === 'heed') {
    rows.push(
      {
        label: 'D2 pre-gate',
        selected: client.d2.enabled ? 'On' : 'Off',
        applied: applied?.d2 ? (applied.d2.enabled ? 'On' : 'Off') : '— (detector never started)',
        diverged: applied?.d2 ? applied.d2.enabled !== client.d2.enabled : false,
        note: 'Heed only — the noise-filter slider has no effect on openWakeWord.',
      },
      {
        label: 'D2 flatness band [lo, hi]',
        selected: `[${client.d2.flatLo}, ${client.d2.flatHi}]`,
        applied: applied?.d2 ? `[${applied.d2.flatLo}, ${applied.d2.flatHi}]` : '—',
        diverged: applied?.d2
          ? Math.abs(applied.d2.flatLo - client.d2.flatLo) > 1e-9 || Math.abs(applied.d2.flatHi - client.d2.flatHi) > 1e-9
          : false,
        note: 'Safety floors (Stream E re-scope): flatHi never below the tightest measured bound 0.02793; 0.15 is the recommended minimum — below it the client UI warns that it may reject your own voice (Ali’s live voice read 0.117). FlatLo never above 0.00304.',
      },
      {
        label: 'D2 modulation threshold',
        selected: `${client.d2.modThreshold} dB`,
        applied: applied?.d2 ? `${applied.d2.modThresholdDb} dB` : '—',
        diverged: applied?.d2 ? Math.abs(applied.d2.modThresholdDb - client.d2.modThreshold) > 1e-9 : false,
        note: 'Safety floor: never below 2.153 dB — at flatHi 0.15 modulation alone rejects brown noise.',
      },
      {
        label: 'End-window confirmation bar',
        selected: (() => {
          const bar = toleranceToConfirmationBar(client.phraseTolerance);
          return bar === null ? `Off (tolerance ${client.phraseTolerance}%)` : `${bar.toFixed(4)} (tolerance ${client.phraseTolerance}%)`;
        })(),
        applied: applied
          ? applied.confirmationBar === undefined
            ? '— (adapter does not report it)'
            : applied.confirmationBar === null
              ? 'Off'
              : applied.confirmationBar.toFixed(4)
          : '— (detector never started)',
        diverged: (() => {
          if (!applied || applied.confirmationBar === undefined) return false;
          const selected = toleranceToConfirmationBar(client.phraseTolerance);
          if (selected === null || applied.confirmationBar === null) return selected !== applied.confirmationBar;
          return Math.abs(selected - applied.confirmationBar) > 1e-9;
        })(),
        note: 'Tolerance is confirmation strictness before auto-capture, NOT phrase recognition (measured Stream D). Null/off at tolerance 100% — stage-1 as-is. Heed only.',
      },
    );
  } else {
    rows.push({
      label: 'D2 pre-gate',
      selected: '— (no D2 gate on this engine)',
      applied: applied?.d2 ? 'On' : '— (no D2 gate on this engine)',
      diverged: false,
      note: 'D2 exists only on Heed; the client noise-filter slider has no effect here.',
    });
  }
  return rows;
}

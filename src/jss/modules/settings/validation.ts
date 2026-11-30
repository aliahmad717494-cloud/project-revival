// @ts-nocheck
/**
 * Settings validation — the SINGLE validator owner (ULTIMATE MASTER, design §3).
 *
 * Three tiers, in order (design §3.1):
 *   A — Apply as chosen + warn. The value is valid and applicable but sits
 *       outside the measured/recommended range. Apply it, warn next to the
 *       control, log a history entry. Example: threshold 0.05, cooldown
 *       200 ms, speech rate 2.5x, flatHi in [0.02793, 0.15).
 *   B — Enforce + announce (hard safety floors). ONLY the three D2 floors:
 *       mod >= 2.153 dB, flatLo <= 0.00304, flatHi >= 0.02793. The floor is
 *       enforced, but the outcome records BOTH the requested and the
 *       enforced value, so the UI can say "enforced at X — your value Y
 *       was not applied because [measured reason]". Never weaken modulation.
 *   C — Reject. The value is not a value at all (NaN / Infinity /
 *       non-number) or is self-contradictory (flatLo >= flatHi, negative
 *       durations, threshold outside (0, 1)). Reject with a specific
 *       reason, KEEP the previous good value, never install a default.
 *
 * No other module may inline bounds after this pass: every `clamp*`
 * delegates here and the outcome-returning `validate*` functions are the
 * canonical API. The numeric `clamp*` wrappers kept in the settings
 * modules exist only for legacy call sites that still expect a number
 * (App.tsx / panels / adapters, owned by other streams); they delegate
 * to the validators here and record the outcome's warnings/rejections
 * in the notice queue below, so nothing is ever silently rewritten.
 *
 * Warning surfacing: validators are pure — they RETURN warnings and
 * reasons in the outcome. Callers that apply an outcome record it with
 * `recordOutcomeNotices()`. The in-memory notice queue
 * (`takeValidationNotices()`) is the handoff to the UI / history: the
 * integration stream drains it to show warnings next to controls and
 * to write `client-warning` / `admin-warning` / `*-enforced` /
 * `*-rejected` / `migration` history entries. Nothing here writes
 * localStorage history directly (that would cycle-import the history
 * module, which depends on the client-wake store).
 */
import {
  D2_FLAT_FFT_HI,
  D2_FLAT_FFT_HI_MIN_CALIBRATED,
  D2_FLAT_FFT_LO,
  D2_MOD_THRESHOLD_DB,
  clampD2GateConfig,
  d2FlatHiWarning,
  type D2GateConfig,
} from '../wake-word/d2-pregate';
import { EXTENDED_LANGUAGE_IDS } from '../language/registry';

/* ------------------------------------------------------------------ */
/* Outcome + spec shapes (design §3.3)                                 */
/* ------------------------------------------------------------------ */

export type ValidationOutcome<T> =
  | { ok: true; value: T; warnings: string[] }
  | { ok: true; value: T; enforced: true; requested: T; warnings: string[] }
  | { ok: false; reason: string; keptValue: T };

export interface FieldSpec<T> {
  validate(input: unknown, current: T): ValidationOutcome<T>;
  /** Warning band, NOT a clamp. Null when the field has no numeric band. */
  recommendedRange: [number, number] | null;
  /** ONLY the three D2 floors may carry a hard floor. */
  hardFloor?: { kind: 'min' | 'max'; value: number; reason: string };
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function ok<T>(value: T, warnings: string[] = []): ValidationOutcome<T> {
  return { ok: true, value, warnings };
}

function enforced<T>(value: T, requested: T, warnings: string[]): ValidationOutcome<T> {
  return { ok: true, value, enforced: true, requested, warnings };
}

function rejected<T>(reason: string, keptValue: T): ValidationOutcome<T> {
  return { ok: false, reason, keptValue };
}

function isEnforced<T>(o: ValidationOutcome<T>): o is Extract<ValidationOutcome<T>, { enforced: true }> {
  return o.ok && 'enforced' in o;
}

/* ------------------------------------------------------------------ */
/* Notice queue — warnings / enforcements / rejections / migrations    */
/* surfaced to the UI + history by the integration stream.              */
/* ------------------------------------------------------------------ */

export type ValidationNoticeKind = 'warning' | 'enforced' | 'rejected' | 'migration' | 'info';

export interface ValidationNotice {
  kind: ValidationNoticeKind;
  field: string;
  message: string;
  at: number;
  requested?: string;
  applied?: string;
}

const notices: ValidationNotice[] = [];

export function recordValidationNotice(notice: Omit<ValidationNotice, 'at'> & { at?: number }): void {
  const entry: ValidationNotice = { ...notice, at: notice.at ?? Date.now() };
  // Dedupe consecutive identical notices (e.g. a clamp wrapper hit on
  // every render with the same out-of-range value) so the queue never
  // spams the UI/history with repeats of one fact.
  const last = notices[notices.length - 1];
  if (
    last &&
    last.kind === entry.kind &&
    last.field === entry.field &&
    last.message === entry.message &&
    last.requested === entry.requested &&
    last.applied === entry.applied
  ) {
    return;
  }
  notices.push(entry);
}

/** Drain the queue (integration stream: render + log to history). */
export function takeValidationNotices(): ValidationNotice[] {
  return notices.splice(0, notices.length);
}

export function peekValidationNotices(): ValidationNotice[] {
  return [...notices];
}

export function clearValidationNotices(): void {
  notices.length = 0;
}

/**
 * Record every warning / enforcement / rejection carried by an outcome.
 * Call this once, at the point the outcome is applied.
 */
export function recordOutcomeNotices(field: string, outcome: ValidationOutcome<unknown>): void {
  if (!outcome.ok) {
    recordValidationNotice({
      kind: 'rejected',
      field,
      message: outcome.reason,
      applied: String(outcome.keptValue),
    });
    return;
  }
  for (const warning of outcome.warnings) {
    recordValidationNotice({
      kind: isEnforced(outcome) ? 'enforced' : 'warning',
      field,
      message: warning,
      requested: isEnforced(outcome) ? String(outcome.requested) : undefined,
      applied: String(outcome.value),
    });
  }
}

/**
 * A numeric clamp wrapper's shared tail: return the outcome's value
 * (or the kept value on rejection) and record its notices once.
 * Used by the legacy numeric `clamp*` functions in the settings
 * modules so old call sites still get a number, but never silently.
 */
export function outcomeValue<T>(field: string, outcome: ValidationOutcome<T>): T {
  recordOutcomeNotices(field, outcome);
  return outcome.ok ? outcome.value : outcome.keptValue;
}

/**
 * Preserve a newer-version store instead of silently dropping it
 * (design §4.2 rule 2 / C-10). The raw JSON is kept under
 * `<key>.preserved-v<n>` for export/diagnostics, and a migration
 * notice is recorded for the UI + history.
 */
export function preserveNewerVersion(key: string, raw: string, version: number): void {
  try {
    localStorage.setItem(`${key}.preserved-v${version}`, raw);
  } catch {
    // Storage blocked — the notice below still carries the fact.
  }
  recordValidationNotice({
    kind: 'migration',
    field: key,
    message:
      `Settings from a newer version (v${version}) were found and preserved, not applied — ` +
      `this build understands up to the version it ships with, so defaults were loaded. ` +
      `Your previous values are kept under ${key}.preserved-v${version}.`,
  });
}

export function recordMigrationNotice(field: string, fromVersion: number | string, toVersion: number | string, detail = ''): void {
  recordValidationNotice({
    kind: 'migration',
    field,
    message: `Migrated settings v${fromVersion} → v${toVersion}.${detail ? ` ${detail}` : ''} Known fields were carried forward verbatim; unknown fields were stripped.`,
  });
}

/* ------------------------------------------------------------------ */
/* Shared constants                                                    */
/* ------------------------------------------------------------------ */

/** Every `LanguageId` in the language registry (the single source of
 *  truth — fifty languages since §AH Stream 2) PLUS the legacy mixed
 *  choice 'ur-en', i.e. exactly `LanguageChoice` in `lib/types.ts`.
 *  Widened 16 Nov 2026 (Stream 9) from the Phase-1 remnant
 *  ['ur','en','ur-en']: save already accepted 'it'/'pa'/'hi'/'ar'
 *  through its `LanguageChoice` type while load rejected them — see
 *  validateLanguage below. Derived from the registry (§AH) so a new
 *  language is accepted by save AND load the moment it is registered. */
export const SUPPORTED_LANGUAGES = [...EXTENDED_LANGUAGE_IDS, 'ur-en'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const D2_MOD_MAX = 3.0;
export const D2_FLAT_LO_MIN = 0.0001;
export const D2_FLAT_HI_MAX = 0.3;
/** The 0.7 s internal refractory: the effective gap is max(cooldown, 700). */
export const WAKE_REFRACTORY_MS = 700;

/* ------------------------------------------------------------------ */
/* Password rule — the SINGLE client-side source (24 Nov 2026)         */
/* ------------------------------------------------------------------ */

/**
 * Password rule (Ali, 24 Nov 2026 — supersedes N13 9–15, FOR WEBSITE
 * auth flows): NEW passwords must be 8–15 characters. The server
 * enforces the same bounds (server/lib/auth.js PASSWORD_MIN/MAX);
 * this is the shared client-side mirror so signup, password change
 * and reset forms can never drift from the server. LOGIN never
 * validates length anywhere — existing passwords outside 8–15 keep
 * working. The APK is out of scope for this change.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 15;
export const PASSWORD_RULE_MESSAGE = 'Password must be 8–15 characters.';

/** Returns the validation message when the password is outside 8–15 chars, or null when it is valid. */
export function validatePasswordLength(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    return PASSWORD_RULE_MESSAGE;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Tier A/B/C validators — one per numeric setting                     */
/* ------------------------------------------------------------------ */

/**
 * Slider 0–100 (C-5). Range/rounding: WARN+APPLY — a fractional or
 * out-of-range programmatic value is rounded/clamped to the slider
 * range with a warning. Non-number/non-finite: Tier C — keep the
 * previous good value, never silently install 50.
 */
export function validateSlider(input: unknown, current = 50): ValidationOutcome<number> {
  if (!isFiniteNumber(input)) {
    return rejected(`Slider value ${String(input)} is not a number — keeping the previous value ${current}.`, current);
  }
  const rounded = Math.round(input);
  if (rounded < 0 || rounded > 100) {
    const clamped = Math.min(100, Math.max(0, rounded));
    return ok(clamped, [`Slider value ${input} is outside 0–100 — using ${clamped}.`]);
  }
  if (rounded !== input) return ok(rounded, []);
  return ok(input, []);
}

/**
 * Speech rate (C-19). The 0.5–2.0 range is a SpeechSynthesis
 * convention, not a measured safety bound: outside it, Tier A —
 * apply as chosen, warn that the browser may clamp or ignore it.
 * Rate <= 0 is meaningless (Tier C); non-finite keeps the current value.
 */
export function validateSpeechRate(input: unknown, current = 1): ValidationOutcome<number> {
  if (!isFiniteNumber(input)) {
    return rejected(`Speech rate ${String(input)} is not a number — keeping the previous rate ${current}.`, current);
  }
  if (input <= 0) {
    return rejected(`Speech rate ${input} is not usable — a rate must be above 0. Keeping the previous rate ${current}.`, current);
  }
  if (input < 0.5 || input > 2) {
    return ok(input, [
      `Speech rate ${input}× is outside the usual 0.5–2.0 range — applied as chosen, but the browser may clamp or ignore it.`,
    ]);
  }
  return ok(input, []);
}

/**
 * Volume (C-21). The Web API range is 0–1, so above 1 cannot be
 * applied: warn "capped at 100% by the browser" and apply 1 (the cap
 * is the browser's, and the UI says so). Below 0 / non-finite: Tier C.
 */
export function validateVolume(input: unknown, current = 1): ValidationOutcome<number> {
  if (!isFiniteNumber(input)) {
    return rejected(`Volume ${String(input)} is not a number — keeping the previous volume ${current}.`, current);
  }
  if (input < 0) {
    return rejected(`Volume ${input} is below 0 — keeping the previous volume ${current}.`, current);
  }
  if (input > 1) {
    return ok(1, [`Volume ${input} is above the browser's 0–1 range — capped at 100% by the browser.`]);
  }
  return ok(input, []);
}

/**
 * Detection threshold (C-15). A probability: outside (0, 1) is Tier C
 * (not a probability — reject, keep current). Inside (0, 1) but
 * outside the 0.1–0.9 recommended band is Tier A (apply + warn).
 * Non-finite keeps `current` — callers MUST pass the provider-aware
 * default as `current` (Heed 0.75, anything else 0.5), never a hard
 * 0.5 for a Heed install.
 */
export function validateDetectionThreshold(input: unknown, current = 0.75): ValidationOutcome<number> {
  // Default `current` is Heed's calibrated 0.75 (the fresh-install
  // provider). Callers with a known provider MUST pass that provider's
  // default explicitly — never rely on this fallback for a stored value.
  if (!isFiniteNumber(input)) {
    return rejected(
      `Detection threshold ${String(input)} is not a number — keeping the previous threshold ${current}.`,
      current,
    );
  }
  if (input <= 0 || input >= 1) {
    return rejected(
      `Detection threshold ${input} is not a probability (it must be between 0 and 1) — keeping the previous threshold ${current}.`,
      current,
    );
  }
  if (input < 0.1 || input > 0.9) {
    return ok(input, [
      `Detection threshold ${input} is outside the recommended 0.1–0.9 band — applied as chosen. ` +
        `Very low values trigger on almost anything; very high values may miss genuine “Hey Ali”.`,
    ]);
  }
  return ok(input, []);
}

/**
 * Cooldown between detections, ms (C-16). Negative / non-finite:
 * Tier C. Otherwise Tier A — apply as chosen with warnings: below
 * 500 ms risks double-fires; below the 700 ms refractory the
 * effective gap is max(cooldown, 700); above 10000 ms repeat
 * commands may be missed.
 */
export function validateCooldownMs(input: unknown, current = 2000): ValidationOutcome<number> {
  if (!isFiniteNumber(input)) {
    return rejected(`Cooldown ${String(input)} is not a number — keeping the previous cooldown ${current} ms.`, current);
  }
  if (input < 0) {
    return rejected(`Cooldown ${input} ms is negative — keeping the previous cooldown ${current} ms.`, current);
  }
  const rounded = Math.round(input);
  const warnings: string[] = [];
  if (rounded < 500) warnings.push(`Cooldown ${rounded} ms is below 500 ms — detections may double-fire.`);
  if (rounded < WAKE_REFRACTORY_MS) {
    warnings.push(
      `Cooldown ${rounded} ms is below the detector's ${WAKE_REFRACTORY_MS} ms refractory — the effective gap will be ${WAKE_REFRACTORY_MS} ms.`,
    );
  }
  if (rounded > 10000) warnings.push(`Cooldown ${rounded} ms is above 10000 ms — repeat commands within that window will be missed.`);
  return ok(rounded, warnings);
}

/**
 * D2 modulation floor (C-1, Tier B). Below 2.153 dB: ENFORCE the floor
 * and announce it — at flatHi 0.15 modulation alone rejects brown
 * noise (its modulation reads 0.000 on every tick), so weakening it
 * re-admits 15/21 non-speech false fires. Above 3.0: WARN+APPLY at the
 * 3.0 cap (no measured harm above 3.0, only fewer detections).
 * Non-finite: Tier C, keep current.
 */
export function validateD2ModThreshold(input: unknown, current = D2_MOD_THRESHOLD_DB): ValidationOutcome<number> {
  if (!isFiniteNumber(input)) {
    return rejected(
      `Modulation threshold ${String(input)} is not a number — keeping the previous value ${current} dB.`,
      current,
    );
  }
  if (input < D2_MOD_THRESHOLD_DB) {
    return enforced(D2_MOD_THRESHOLD_DB, input, [
      `Modulation ${input} dB was not applied — enforced at ${D2_MOD_THRESHOLD_DB} dB. ` +
        `Below this, background noise triggers the assistant: brown noise is rejected by modulation alone at flatHi 0.15.`,
    ]);
  }
  if (input > D2_MOD_MAX) {
    return ok(D2_MOD_MAX, [
      `Modulation ${input} dB is above the ${D2_MOD_MAX} dB sanity cap — capped at ${D2_MOD_MAX} dB. Above the floor, a higher value only means fewer detections.`,
    ]);
  }
  return ok(input, []);
}

/**
 * D2 flatness low edge (C-2, Tier B). Above 0.00304: ENFORCE the
 * ceiling and announce it — a genuine positive sits at 0.00307, only
 * 0.9% above the edge, so raising it can only reject genuine voices.
 * Below 0.0001: WARN+APPLY at the floor (below it the band admits
 * fan/music flatness 10⁻⁶–10⁻⁴). Non-finite: Tier C, keep current.
 */
export function validateD2FlatLo(input: unknown, current = D2_FLAT_FFT_LO): ValidationOutcome<number> {
  if (!isFiniteNumber(input)) {
    return rejected(`Flatness low edge ${String(input)} is not a number — keeping the previous value ${current}.`, current);
  }
  if (input > D2_FLAT_FFT_LO) {
    return enforced(D2_FLAT_FFT_LO, input, [
      `Flatness low edge ${input} was not applied — enforced at ${D2_FLAT_FFT_LO}. ` +
        `Raising it can only reject genuine voices: one genuine “Hey Ali” sits at flatness 0.00307, 0.9% above this edge.`,
    ]);
  }
  if (input < D2_FLAT_LO_MIN) {
    return ok(D2_FLAT_LO_MIN, [
      `Flatness low edge ${input} is below the ${D2_FLAT_LO_MIN} sanity floor — using ${D2_FLAT_LO_MIN}. Below it the band admits fan/music flatness.`,
    ]);
  }
  return ok(input, []);
}

/**
 * D2 flatness high edge (C-3, Tier B). Below 0.02793: ENFORCE the
 * floor and announce it — 0.02793 is the tightest MEASURED bound
 * (28/28 TP, 8/41 FP, 0/21 non-speech FP). Between 0.02793 and 0.15:
 * Tier A — applied as chosen, with the `d2FlatHiWarning` (Ali's live
 * voice read flatness 0.117). Above 0.3: WARN+APPLY at the cap.
 * Non-finite: Tier C, keep current.
 */
export function validateD2FlatHi(input: unknown, current = D2_FLAT_FFT_HI): ValidationOutcome<number> {
  if (!isFiniteNumber(input)) {
    return rejected(`Flatness high edge ${String(input)} is not a number — keeping the previous value ${current}.`, current);
  }
  if (input < D2_FLAT_FFT_HI_MIN_CALIBRATED) {
    return enforced(D2_FLAT_FFT_HI_MIN_CALIBRATED, input, [
      `Flatness high edge ${input} was not applied — enforced at ${D2_FLAT_FFT_HI_MIN_CALIBRATED}. ` +
        `That is the tightest measured bound; below it genuine voices are lost on recorded clips.`,
    ]);
  }
  if (input > D2_FLAT_HI_MAX) {
    return ok(D2_FLAT_HI_MAX, [
      `Flatness high edge ${input} is above the ${D2_FLAT_HI_MAX} sanity cap — capped at ${D2_FLAT_HI_MAX}.`,
    ]);
  }
  const warning = d2FlatHiWarning(input);
  return ok(input, warning ? [warning] : []);
}

/**
 * A whole D2 gate config (C-4/C-6/C-7). The single place the three
 * floors are enforced for a stored config. Behaviour:
 *   - `enabled: false` → bounds are not live: kept as-is, not
 *     validated, not deleted (they are the restore point).
 *   - Any provided field that is not a finite number → Tier C reject
 *     the WHOLE config, keep the current config, name the field.
 *   - Requested flatLo >= flatHi → Tier C reject, explain which side
 *     to move (relational guard, §3.2.3).
 *   - Otherwise each field goes through its Tier A/B validator; the
 *     outcome is `enforced` when any floor bit, with warnings
 *     aggregated. The numeric enforcement itself is delegated to
 *     `clampD2GateConfig` in d2-pregate.ts (the one DSP implementation
 *     of the floors), called with the CURRENT config as the fallback
 *     so a non-finite field can never reset a live bound to a default.
 */
export function validateD2GateConfig(
  input: Partial<D2GateConfig> | undefined,
  current: D2GateConfig,
  enabled = true,
): ValidationOutcome<D2GateConfig> {
  if (!enabled) {
    // Bounds not live — keep exactly as stored (or current when absent).
    return ok({
      modThresholdDb: isFiniteNumber(input?.modThresholdDb) ? input.modThresholdDb : current.modThresholdDb,
      flatFftLo: isFiniteNumber(input?.flatFftLo) ? input.flatFftLo : current.flatFftLo,
      flatFftHi: isFiniteNumber(input?.flatFftHi) ? input.flatFftHi : current.flatFftHi,
    });
  }
  if (input === undefined) return ok({ ...current });
  const badField =
    (input.modThresholdDb !== undefined && !isFiniteNumber(input.modThresholdDb) && 'modThresholdDb') ||
    (input.flatFftLo !== undefined && !isFiniteNumber(input.flatFftLo) && 'flatFftLo') ||
    (input.flatFftHi !== undefined && !isFiniteNumber(input.flatFftHi) && 'flatFftHi') ||
    null;
  if (badField) {
    return rejected(
      `D2 ${badField} ${(input as Record<string, unknown>)[badField] as string} is not a number — keeping the previous D2 config.`,
      { ...current },
    );
  }
  const requested: D2GateConfig = {
    modThresholdDb: input.modThresholdDb ?? current.modThresholdDb,
    flatFftLo: input.flatFftLo ?? current.flatFftLo,
    flatFftHi: input.flatFftHi ?? current.flatFftHi,
  };
  if (requested.flatFftLo >= requested.flatFftHi) {
    return rejected(
      `D2 flatness band is contradictory: flatLo ${requested.flatFftLo} must be below flatHi ${requested.flatFftHi} — ` +
        `lower flatLo or raise flatHi. Keeping the previous D2 config.`,
      { ...current },
    );
  }
  // Enforce through the single DSP implementation, with the CURRENT
  // config as the fallback (C-4: never reset to frozen defaults).
  const value = clampD2GateConfig(requested, current);
  const warnings: string[] = [];
  let anyEnforced = false;
  const modOutcome = validateD2ModThreshold(requested.modThresholdDb, current.modThresholdDb);
  const loOutcome = validateD2FlatLo(requested.flatFftLo, current.flatFftLo);
  const hiOutcome = validateD2FlatHi(requested.flatFftHi, current.flatFftHi);
  for (const o of [modOutcome, loOutcome, hiOutcome]) {
    if (o.ok) {
      warnings.push(...o.warnings);
      if (isEnforced(o)) anyEnforced = true;
    }
  }
  if (anyEnforced) return enforced(value, requested, warnings);
  return ok(value, warnings);
}

/**
 * End-window confirmation bar (C-25). `null` = confirmation OFF.
 * Outside (0, 1) is Tier C (not a probability); inside (0, 1) but
 * outside 0.5–0.95 is Tier A (0.97 is nearly unreachable, 0.40 barely
 * stricter than stage-1). Non-finite: Tier C, keep current.
 */
export function validateConfirmationBar(input: unknown, current: number | null = null): ValidationOutcome<number | null> {
  if (input === null || input === undefined) return ok(null, []);
  if (!isFiniteNumber(input)) {
    return rejected(`Confirmation bar ${String(input)} is not a number — keeping the previous bar ${current ?? 'off'}.`, current);
  }
  if (input <= 0 || input >= 1) {
    return rejected(
      `Confirmation bar ${input} is not a probability (it must be between 0 and 1) — keeping the previous bar ${current ?? 'off'}.`,
      current,
    );
  }
  if (input < 0.5) {
    return ok(input, [`Confirmation bar ${input} is below 0.5 — barely stricter than stage-1 detection, so it removes almost no false triggers.`]);
  }
  if (input > 0.95) {
    return ok(input, [`Confirmation bar ${input} is above 0.95 — nearly unreachable, so genuine “Hey Ali” will often fail confirmation.`]);
  }
  return ok(input, []);
}

/**
 * Mic gain, linear (Decisions Q1). Range 0.5–4.0; Tier-A warnings
 * outside 0.5–2.0, and above 2.0× the UI must warn about clipping
 * (gain helps the energy gate, not the model — and it cannot un-clip
 * loud speech). <= 0 / non-finite: Tier C.
 */
export function validateMicGain(input: unknown, current = 1): ValidationOutcome<number> {
  if (!isFiniteNumber(input)) {
    return rejected(`Mic gain ${String(input)} is not a number — keeping the previous gain ${current}×.`, current);
  }
  if (input <= 0) {
    return rejected(`Mic gain ${input}× is not usable — gain must be above 0. Keeping the previous gain ${current}×.`, current);
  }
  if (input < 0.5) {
    return ok(input, [`Mic gain ${input}× is below the 0.5–4.0 range — applied as chosen, but quiet voices may never cross the detector's energy gate.`]);
  }
  if (input > 4) {
    return ok(input, [`Mic gain ${input}× is above the 0.5–4.0 range — applied as chosen, but loud speech may clip before the detector hears it.`]);
  }
  if (input > 2) {
    return ok(input, [`Mic gain ${input}× is above 2.0× — it may clip loud speech. Gain moves the detector's energy gate, not the model input scale.`]);
  }
  return ok(input, []);
}

/**
 * Continuous-conversation silence timeout, seconds (design §4.3).
 * <= 0 / non-finite: Tier C. Outside 3–30 s: Tier A, apply + warn.
 */
export function validateContinuousTimeoutSec(input: unknown, current = 8): ValidationOutcome<number> {
  if (!isFiniteNumber(input)) {
    return rejected(`Continuous timeout ${String(input)} is not a number — keeping the previous timeout ${current} s.`, current);
  }
  if (input <= 0) {
    return rejected(`Continuous timeout ${input} s is not usable — keeping the previous timeout ${current} s.`, current);
  }
  if (input < 3 || input > 30) {
    return ok(input, [`Continuous timeout ${input} s is outside the recommended 3–30 s — applied as chosen.`]);
  }
  return ok(input, []);
}

/**
 * Language allow-list (C-36). Unknown code: Tier C — reject, keep the
 * current language. The caller passes the fresh-install default as
 * `current` on first load, so a corrupt stored language falls back to
 * the documented default WITH a warning, never silently.
 *
 * DECISION (16 Nov 2026, Stream 9 — fixes the save/load asymmetry
 * found by Stream 6, C-36): ACCEPT on load. `saveSettings` already
 * accepted 'it'/'pa'/'hi'/'ar' through its `LanguageChoice` type,
 * `speechLocale()` already mapped all six via the registry, and
 * parser patterns + reply templates exist for all six — so a saved
 * 'it' was written without complaint and then rejected on the next
 * load. Widening the validator (rather than narrowing save) is the
 * fix, because the six-language system is the shipped behaviour
 * everywhere else. Unknown codes ('xx', 'zz', 42, …) are still
 * Tier C rejected, exactly as before.
 */
export function validateLanguage(input: unknown, current: SupportedLanguage = 'en'): ValidationOutcome<SupportedLanguage> {
  if (typeof input === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(input)) {
    return ok(input as SupportedLanguage, []);
  }
  return rejected(
    `Language ${JSON.stringify(input)} is not a supported choice (${SUPPORTED_LANGUAGES.join(', ')}) — keeping ${current}.`,
    current,
  );
}

/** Voice name: a string, or null for the browser default (C-36). */
export function validateVoiceName(input: unknown, current: string | null = null): ValidationOutcome<string | null> {
  if (input === null || input === undefined) return ok(null, []);
  if (typeof input === 'string') return ok(input === '' ? null : input, []);
  return rejected(`Voice name ${JSON.stringify(input)} is not text — keeping the previous voice ${current ?? 'browser default'}.`, current);
}

/**
 * Inverse-mapping saturation warning (C-31). The threshold→sensitivity
 * anchor table only spans [0.10, 0.80]; outside it the mapping
 * saturates at an end point. Returns the warning text, or null when
 * the threshold is inside the measured range.
 */
export function thresholdSaturationWarning(threshold: unknown): string | null {
  if (!isFiniteNumber(threshold)) return 'Threshold is not a number — using sensitivity 50%.';
  if (threshold < 0.1 || threshold > 0.8) {
    return `Threshold ${threshold} is outside the measured sensitivity range [0.10, 0.80] — the nearest measured point is used.`;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* VAD settings (design §5.3) — validated shape, owned by this module */
/* so the client-wake store can import it without a cycle.             */
/* ------------------------------------------------------------------ */

export interface VadSettings {
  /** Heed energy-gate RMS, dBFS. Default −55. Tier A warn outside −70…−40. */
  energyGateRmsDbfs: number;
  /** Heed energy-gate voice-band power fraction. Default 0.15. Tier A warn outside 0.05–0.4. */
  voiceBandMinFraction: number;
  /** D2 active-frame threshold, dBFS. Default −42. Tier A warn outside −50…−30. */
  d2ActiveRmsDbfs: number;
  /** Barge-in energy threshold, dBFS. Default −45. Tier A warn outside −60…−30. */
  bargeInRmsDbfs: number;
  /** openWakeWord Silero VAD hangover, frames. Default 12. Tier A warn outside 4–30. Heed-inapplicable. */
  owwHangoverFrames: number;
}

export const DEFAULT_VAD_SETTINGS: VadSettings = {
  energyGateRmsDbfs: -55,
  voiceBandMinFraction: 0.15,
  d2ActiveRmsDbfs: -42,
  bargeInRmsDbfs: -45,
  owwHangoverFrames: 12,
};

function validateVadNumber(
  field: keyof VadSettings,
  input: unknown,
  current: number,
  sane: [number, number],
  recommended: [number, number],
  unit: string,
): ValidationOutcome<number> {
  if (!isFiniteNumber(input)) {
    return rejected(`VAD ${field} ${String(input)} is not a number — keeping the previous value ${current}${unit}.`, current);
  }
  if (input < sane[0] || input > sane[1]) {
    return rejected(
      `VAD ${field} ${input}${unit} is outside the usable range ${sane[0]}…${sane[1]}${unit} — keeping the previous value ${current}${unit}.`,
      current,
    );
  }
  if (input < recommended[0] || input > recommended[1]) {
    return ok(input, [`VAD ${field} ${input}${unit} is outside the recommended ${recommended[0]}…${recommended[1]}${unit} — applied as chosen.`]);
  }
  return ok(input, []);
}

/** Validate a whole VAD block field-by-field; a bad field keeps its current value, the rest apply. */
export function validateVadSettings(input: Partial<VadSettings> | undefined, current: VadSettings): ValidationOutcome<VadSettings> {
  if (input === undefined) return ok({ ...current });
  const warnings: string[] = [];
  const value: VadSettings = { ...current };
  const checks: Array<[keyof VadSettings, [number, number], [number, number], string]> = [
    ['energyGateRmsDbfs', [-120, 0], [-70, -40], ' dBFS'],
    ['voiceBandMinFraction', [0, 1], [0.05, 0.4], ''],
    ['d2ActiveRmsDbfs', [-120, 0], [-50, -30], ' dBFS'],
    ['bargeInRmsDbfs', [-120, 0], [-60, -30], ' dBFS'],
    ['owwHangoverFrames', [0, 100], [4, 30], ' frames'],
  ];
  for (const [field, sane, recommended, unit] of checks) {
    if (input[field] === undefined) continue;
    const outcome = validateVadNumber(field, input[field], current[field], sane, recommended, unit);
    if (!outcome.ok) {
      warnings.push(outcome.reason);
      continue; // keep the current value for this field
    }
    value[field] = field === 'owwHangoverFrames' ? Math.round(outcome.value) : outcome.value;
    warnings.push(...outcome.warnings);
  }
  return ok(value, warnings);
}

/* ------------------------------------------------------------------ */
/* Field specs (design §3.3) — the warning bands in one place.         */
/* ------------------------------------------------------------------ */

export const FIELD_SPECS: Record<string, FieldSpec<number>> = {
  slider: {
    validate: (input, current) => validateSlider(input, current),
    recommendedRange: [0, 100],
  },
  speechRate: {
    validate: (input, current) => validateSpeechRate(input, current),
    recommendedRange: [0.5, 2],
  },
  volume: {
    validate: (input, current) => validateVolume(input, current),
    recommendedRange: [0, 1],
  },
  detectionThreshold: {
    validate: (input, current) => validateDetectionThreshold(input, current),
    recommendedRange: [0.1, 0.9],
  },
  cooldownMs: {
    validate: (input, current) => validateCooldownMs(input, current),
    recommendedRange: [500, 10000],
  },
  micGain: {
    validate: (input, current) => validateMicGain(input, current),
    recommendedRange: [0.5, 2],
  },
  d2ModThreshold: {
    validate: (input, current) => validateD2ModThreshold(input, current),
    recommendedRange: [D2_MOD_THRESHOLD_DB, D2_MOD_MAX],
    hardFloor: {
      kind: 'min',
      value: D2_MOD_THRESHOLD_DB,
      reason: 'Brown noise is rejected by modulation alone at flatHi 0.15; below 2.153 dB it re-admits 15/21 non-speech false fires.',
    },
  },
  d2FlatLo: {
    validate: (input, current) => validateD2FlatLo(input, current),
    recommendedRange: [D2_FLAT_LO_MIN, D2_FLAT_FFT_LO],
    hardFloor: {
      kind: 'max',
      value: D2_FLAT_FFT_LO,
      reason: 'A genuine positive sits at flatness 0.00307, 0.9% above the edge; raising the low edge can only reject genuine voices.',
    },
  },
  d2FlatHi: {
    validate: (input, current) => validateD2FlatHi(input, current),
    recommendedRange: [D2_FLAT_FFT_HI, D2_FLAT_HI_MAX],
    hardFloor: {
      kind: 'min',
      value: D2_FLAT_FFT_HI_MIN_CALIBRATED,
      reason: '0.02793 is the tightest measured bound (28/28 TP, 0/21 non-speech FP); below it genuine voices are lost.',
    },
  },
  confirmationBar: {
    validate: (input, current) => {
      const out = validateConfirmationBar(input, current);
      return out.ok ? ok(out.value ?? current, out.warnings) : rejected(out.reason, current);
    },
    recommendedRange: [0.5, 0.95],
  },
  continuousTimeoutSec: {
    validate: (input, current) => validateContinuousTimeoutSec(input, current),
    recommendedRange: [3, 30],
  },
};

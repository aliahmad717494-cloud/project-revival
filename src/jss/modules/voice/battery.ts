// @ts-nocheck
/**
 * S3 — N3 Battery reminder + G34 Low-battery mode (Battery API).
 *
 * Uses navigator.getBattery() where the browser provides it (Chrome /
 * Edge on Android; Safari/Firefox do not expose it — feature-detected,
 * never assumed). All logic is pure over a BatteryLike snapshot so it
 * is testable with a mocked battery object.
 *
 * N3: at 20% and at 10% (once per threshold per session) the assistant
 * says "battery X% left, kindly charge your mobile". Settings toggle
 * `batteryReminder` (default on).
 * G34: when battery < 20% and NOT charging, low-battery mode reduces
 * wake-scoring cadence and polling (the mode returns the recommended
 * cadence + polling interval; the adapter wiring applies it — see the
 * manifest) and the UI labels the mode.
 */
export interface BatteryLike {
  level: number; // 0–1
  charging: boolean;
}

export const BATTERY_REMINDER_THRESHOLDS = [20, 10] as const;
export const LOW_BATTERY_LEVEL = 20; // percent

export interface BatteryReminder {
  threshold: number;
  message: string;
}

/** Which reminder thresholds (20/10) have just been crossed — once per threshold per session. */
export function batteryRemindersDue(
  battery: BatteryLike,
  alreadyReminded: Set<number> | number[],
): BatteryReminder[] {
  const done = alreadyReminded instanceof Set ? alreadyReminded : new Set(alreadyReminded);
  const pct = Math.round(battery.level * 100);
  const out: BatteryReminder[] = [];
  for (const t of BATTERY_REMINDER_THRESHOLDS) {
    if (pct <= t && !done.has(t)) {
      out.push({ threshold: t, message: `Battery ${pct}% left, kindly charge your mobile.` });
    }
  }
  return out;
}

export interface LowBatteryMode {
  active: boolean;
  /** Recommended wake-scoring cadence while active (ms between scores). */
  scoringCadenceMs: number;
  /** Recommended background polling interval while active (ms). */
  pollingIntervalMs: number;
  label: string;
}

export function lowBatteryMode(battery: BatteryLike): LowBatteryMode {
  const pct = Math.round(battery.level * 100);
  const active = pct < LOW_BATTERY_LEVEL && !battery.charging;
  return {
    active,
    scoringCadenceMs: active ? 200 : 100,
    pollingIntervalMs: active ? 120000 : 60000,
    label: active ? `Low-battery mode on (${pct}% — wake scoring slowed to save power)` : 'Low-battery mode off',
  };
}

/** Feature-detected read of the real Battery API; null when unavailable. */
export async function readBattery(): Promise<BatteryLike | null> {
  try {
    const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean }> }) : null;
    if (!nav || typeof nav.getBattery !== 'function') return null;
    const b = await nav.getBattery();
    return { level: b.level, charging: b.charging };
  } catch {
    return null;
  }
}

export const BATTERY_NOTE =
  'Battery status comes from your browser’s Battery API where supported; some browsers do not provide it, in which case no reminder is shown rather than a guessed one.';

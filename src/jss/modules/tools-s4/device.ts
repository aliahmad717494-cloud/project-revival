// @ts-nocheck
/**
 * Tools §AG Stream 4 — device capability readers (#61–#70).
 *
 * Every reader is feature-detected and returns `available: false` with a
 * plain reason when the platform cannot provide the value. Nothing is
 * invented — see the per-tool limits in logic.ts.
 *
 * - #61 battery health: NOT readable from any web API. `readBatteryHealth`
 *   returns the honest "cannot be measured" result, plus the level /
 *   charging the Battery API does expose.
 * - #62 battery %: reuses the existing `readBattery` (modules/voice/battery.ts).
 * - #70 brightness: web cannot read system brightness; the APK side is
 *   `JssDeviceToolsPlugin` (android/.../JssDeviceToolsPlugin.java) reached
 *   through `deviceToolsBridge` below (Capacitor plugin `JssDeviceTools`).
 * - #46 flashlight: same APK plugin (`setTorch`); web has no torch API.
 */

import { readBattery, type BatteryLike } from '../voice/battery';
import { formatFileSize, type DeviceSnapshot } from './logic';

export { readBattery };
export type { BatteryLike };

/* ---------------- #61 Battery health (honest: not measurable) ---------------- */

export interface BatteryHealthResult {
  available: false;
  reason: string;
  levelPercent: number | null;
  charging: boolean | null;
}

export async function readBatteryHealth(): Promise<BatteryHealthResult> {
  const b = await readBattery();
  return {
    available: false,
    reason:
      'Battery health % is not readable from any web API — no browser exposes battery wear or cycle count. Only the current level and charging state are available.',
    levelPercent: b ? Math.round(b.level * 100) : null,
    charging: b ? b.charging : null,
  };
}

/* ---------------- #63 Storage ---------------- */

export interface StorageEstimate {
  available: boolean;
  quotaBytes: number | null;
  usageBytes: number | null;
  reason?: string;
}

export async function readStorageEstimate(): Promise<StorageEstimate> {
  try {
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    if (!nav?.storage?.estimate) {
      return { available: false, quotaBytes: null, usageBytes: null, reason: 'This browser does not expose storage estimates.' };
    }
    const est = await nav.storage.estimate();
    return {
      available: true,
      quotaBytes: typeof est.quota === 'number' ? est.quota : null,
      usageBytes: typeof est.usage === 'number' ? est.usage : null,
    };
  } catch {
    return { available: false, quotaBytes: null, usageBytes: null, reason: 'Storage estimate failed.' };
  }
}

export function describeStorage(est: StorageEstimate): string {
  if (!est.available) return est.reason ?? 'Storage information is unavailable.';
  const used = est.usageBytes === null ? 'unknown' : formatFileSize(est.usageBytes);
  const quota = est.quotaBytes === null ? 'unknown' : formatFileSize(est.quotaBytes);
  return `This site is using ${used} of ${quota} allowed for this origin. This is the browser storage for this site only — not the whole device.`;
}

/* ---------------- #64 RAM (Chromium performance.memory, approximate) ---------------- */

export interface RamReading {
  available: boolean;
  usedJsHeapBytes: number | null;
  totalJsHeapBytes: number | null;
  reason?: string;
}

export function readRam(): RamReading {
  try {
    const perf = typeof performance !== 'undefined' ? (performance as unknown as { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }) : null;
    if (!perf?.memory) {
      return { available: false, usedJsHeapBytes: null, totalJsHeapBytes: null, reason: 'This browser does not expose memory info (Chromium only).' };
    }
    return { available: true, usedJsHeapBytes: perf.memory.usedJSHeapSize, totalJsHeapBytes: perf.memory.totalJSHeapSize };
  } catch {
    return { available: false, usedJsHeapBytes: null, totalJsHeapBytes: null, reason: 'Memory info could not be read.' };
  }
}

/** Label the RAM reading honestly: it is this tab's JS heap, not device RAM. */
export function describeRam(reading: RamReading): string {
  if (!reading.available) return reading.reason ?? 'RAM information is unavailable.';
  return `This tab is using about ${formatFileSize(reading.usedJsHeapBytes ?? 0)} of JS heap (total heap ${formatFileSize(reading.totalJsHeapBytes ?? 0)}). Approximate — this is the browser tab's JavaScript heap, not the device's total RAM.`;
}

/* ---------------- #65/#66 Device info + resolution ---------------- */

export function snapshotDevice(): DeviceSnapshot {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const scr = typeof screen !== 'undefined' ? screen : null;
  const win = typeof window !== 'undefined' ? window : null;
  return {
    userAgent: nav?.userAgent ?? '',
    platform: (nav as unknown as { platform?: string } | null)?.platform ?? '',
    language: nav?.language ?? '',
    hardwareConcurrency: typeof nav?.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
    deviceMemoryGb:
      typeof (nav as unknown as { deviceMemory?: number } | null)?.deviceMemory === 'number'
        ? (nav as unknown as { deviceMemory: number }).deviceMemory
        : null,
    screenWidth: scr?.width ?? 0,
    screenHeight: scr?.height ?? 0,
    devicePixelRatio: win?.devicePixelRatio ?? 1,
    viewportWidth: win?.innerWidth ?? 0,
    viewportHeight: win?.innerHeight ?? 0,
    online: nav?.onLine ?? true,
    touchPoints: typeof nav?.maxTouchPoints === 'number' ? nav.maxTouchPoints : 0,
  };
}

/* ---------------- #67 Vibration ---------------- */

export interface VibrateResult {
  attempted: boolean;
  supported: boolean;
  reason?: string;
}

export function vibrate(pattern: number | number[]): VibrateResult {
  try {
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    if (!nav || typeof nav.vibrate !== 'function') {
      return { attempted: false, supported: false, reason: 'Vibration is not supported on this device/browser (iOS Safari and most desktops do not vibrate).' };
    }
    const ok = nav.vibrate(pattern);
    return { attempted: true, supported: true, reason: ok ? undefined : 'The vibration request was ignored by the device.' };
  } catch {
    return { attempted: false, supported: false, reason: 'Vibration failed.' };
  }
}

/* ---------------- #68 Sensors — list only what exists ---------------- */

export interface SensorAvailability {
  deviceMotion: boolean;
  deviceOrientation: boolean;
  ambientLight: boolean;
  /** True when the page is served over HTTPS / a secure context (most sensor APIs require it). */
  secureContext: boolean;
}

export function detectSensors(): SensorAvailability {
  const w = typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>) : {};
  return {
    deviceMotion: 'DeviceMotionEvent' in w,
    deviceOrientation: 'DeviceOrientationEvent' in w,
    ambientLight: 'AmbientLightSensor' in w,
    secureContext: typeof window !== 'undefined' ? window.isSecureContext : false,
  };
}

export function describeSensors(s: SensorAvailability): { name: string; present: boolean; note: string }[] {
  return [
    { name: 'Motion (accelerometer / gyroscope)', present: s.deviceMotion, note: s.deviceMotion ? 'DeviceMotion events are available.' : 'No DeviceMotion events on this device/browser.' },
    { name: 'Orientation (compass heading)', present: s.deviceOrientation, note: s.deviceOrientation ? 'DeviceOrientation events are available.' : 'No DeviceOrientation events on this device/browser.' },
    { name: 'Ambient light sensor', present: s.ambientLight, note: s.ambientLight ? 'AmbientLightSensor is available.' : 'No ambient light sensor API on this device/browser.' },
    { name: 'Secure context (HTTPS)', present: s.secureContext, note: s.secureContext ? 'Page is in a secure context — sensor APIs are allowed to run.' : 'Page is NOT in a secure context — most sensor APIs are blocked.' },
  ];
}

/* ---------------- APK bridge: torch (#46) + brightness (#70) ---------------- */

/** Minimal Capacitor plugin shape for the new JssDeviceTools plugin. */
interface DeviceToolsPlugin {
  setTorch?: (opts: { on: boolean }) => Promise<{ on: boolean }>;
  getBrightness?: () => Promise<{ brightness: number | null; available: boolean }>;
  setBrightness?: (opts: { brightness: number }) => Promise<{ brightness: number | null; applied: boolean }>;
}

function getDeviceToolsPlugin(): DeviceToolsPlugin | null {
  try {
    const cap = (globalThis as unknown as { Capacitor?: { Plugins?: Record<string, unknown> } }).Capacitor;
    const plugin = cap?.Plugins?.JssDeviceTools as DeviceToolsPlugin | undefined;
    return plugin ?? null;
  } catch {
    return null;
  }
}

export interface TorchResult {
  available: boolean;
  on: boolean | null;
  reason?: string;
}

/** APK torch via JssDeviceToolsPlugin. On the web there is no torch API — returns available:false honestly. */
export async function setTorch(on: boolean): Promise<TorchResult> {
  const plugin = getDeviceToolsPlugin();
  if (!plugin?.setTorch) {
    return { available: false, on: null, reason: 'Flashlight needs the JSS Android app (APK torch). The web browser has no torch API.' };
  }
  try {
    const res = await plugin.setTorch({ on });
    return { available: true, on: res.on };
  } catch (err) {
    return { available: false, on: null, reason: err instanceof Error ? err.message : 'Torch failed.' };
  }
}

export interface BrightnessResult {
  available: boolean;
  brightness: number | null;
  reason?: string;
}

/** APK system brightness read. Web: always unavailable (no API exists) — the panel offers an in-app preview slider instead. */
export async function readSystemBrightness(): Promise<BrightnessResult> {
  const plugin = getDeviceToolsPlugin();
  if (!plugin?.getBrightness) {
    return { available: false, brightness: null, reason: 'System brightness cannot be read from the web — no browser API exists. In the JSS Android app it is read from the system (WRITE_SETTINGS permission).' };
  }
  try {
    const res = await plugin.getBrightness();
    return { available: res.available, brightness: res.brightness, reason: res.available ? undefined : 'System brightness is unavailable on this device.' };
  } catch (err) {
    return { available: false, brightness: null, reason: err instanceof Error ? err.message : 'Brightness read failed.' };
  }
}

export async function setSystemBrightness(brightness: number): Promise<BrightnessResult> {
  const plugin = getDeviceToolsPlugin();
  if (!plugin?.setBrightness) {
    return { available: false, brightness: null, reason: 'System brightness can only be changed from the JSS Android app (WRITE_SETTINGS permission).' };
  }
  if (!Number.isFinite(brightness) || brightness < 0 || brightness > 1) {
    return { available: false, brightness: null, reason: 'Brightness must be between 0 and 1.' };
  }
  try {
    const res = await plugin.setBrightness({ brightness });
    return { available: res.applied, brightness: res.brightness, reason: res.applied ? undefined : 'Brightness could not be changed — the app may lack the system-settings permission.' };
  } catch (err) {
    return { available: false, brightness: null, reason: err instanceof Error ? err.message : 'Brightness change failed.' };
  }
}

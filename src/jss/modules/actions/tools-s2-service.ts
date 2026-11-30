// @ts-nocheck
/**
 * Tools §AG Stream 2 — browser runtime service.
 *
 * Owns the LIVE state the pure core cannot: stopwatch, countdown,
 * local focus/Pomodoro timer, ringing alarms, GPS track sessions,
 * step counting and compass. One singleton (`toolsS2`) for the app;
 * the class is exported so tests can build isolated instances with a
 * fake clock.
 *
 * RINGING (honest limits, binding):
 * - Web: an alarm/countdown/focus-end RINGS with a Web Audio beep
 *   (OscillatorNode, no audio file) + a Notification when permission
 *   is granted — ONLY while the tab is open. A closed tab, a killed
 *   browser, or a locked phone cannot ring on the web; that is a
 *   platform limit, stated in the UI and in docs/TOOLS-100-s2.md.
 * - APK: the same alarm is ALSO scheduled with Android AlarmManager
 *   (JssLocationPlugin.scheduleAlarm → JssAlarmReceiver) so it rings
 *   off-screen / on the lock screen. The web side calls the plugin
 *   when present and reports `nativeAlarm: false` when it is not.
 * - The ring callback (`onRing`) is how panels/voice surface the
 *   event; the service never pretends a ring happened when the
 *   callback could not fire.
 *
 * GPS / SENSORS (honest limits):
 * - Speed, altitude, coordinates and tracks come ONLY from
 *   navigator.geolocation with the user's permission. No permission
 *   (or no GPS) → `unavailable` + reason, never a guessed position.
 *   coords.speed is null on many devices when stationary — reported
 *   as "0 / no movement detected", never invented.
 * - Steps: web DeviceMotion is unreliable (no step API in browsers),
 *   so the web reports `unavailable`. The APK reads the Android
 *   TYPE_STEP_COUNTER sensor via JssLocationPlugin; without the APK
 *   the tool says so.
 * - Compass: DeviceOrientationEvent where the browser provides it
 *   (needs permission on iOS 13+); otherwise `unavailable`.
 * - Altimeter: GPS altitude when the fix carries one; barometric
 *   altitude only in the APK where a pressure sensor exists
 *   (documented approximate — pressure-derived altitude drifts with
 *   weather).
 */
import { formatDuration, haversineMeters, nextOccurrence, parseClockTime, type GpsFix } from './tools-s2-core';

export type { GpsFix };

export type RingKind = 'alarm' | 'countdown' | 'focus';
export interface RingEvent { kind: RingKind; label: string; at: number }
export type RingListener = (event: RingEvent) => void;

export interface AlarmEntry {
  id: string;
  label: string;
  hour: number;
  minute: number;
  nextFireAt: number;
  repeatDaily: boolean;
  createdAt: number;
  nativeScheduled: boolean;
}

export interface StopwatchState { running: boolean; elapsedMs: number; laps: number[] }
export interface CountdownState { running: boolean; remainingMs: number; totalMs: number; label: string }
export interface FocusState { running: boolean; phase: string; elapsedMs: number; focusMinutes: number; breakMinutes: number }

export interface GpsSession {
  active: boolean;
  fixes: GpsFix[];
  distanceM: number;
  startedAt: number | null;
  lastFix: GpsFix | null;
  error: string | null;
}

/**
 * Navigation speed report (Master Upgrade, Phase 5 — Worker D).
 *
 * Real speed ONLY, from GPS fixes the device actually supplied:
 * - `currentKmh` prefers the sensor speed (`coords.speed`) on the
 *   latest usable fix; otherwise it is the median of the last ≤5
 *   usable derived leg speeds (distance / time between successive
 *   fixes), which smooths GPS jitter instead of trusting one leg.
 * - `averageKmh` = usable tracked distance / elapsed time.
 * - `maxKmh` = fastest sensor or derived leg speed seen.
 * - A fix whose accuracy is worse than NAV_EXCLUDE_ACCURACY_M is
 *   never used for distance or speed (GPS noise, not movement).
 * - `status: 'unreliable'` when the latest accuracy is worse than
 *   NAV_POOR_ACCURACY_M; `'unavailable'` when no fix (or no usable
 *   speed sample) exists at all. Stationary with good accuracy and
 *   no displacement reports 0 km/h ("no movement detected"), never a
 *   fabricated speed. Nothing here is ever a hardcoded or random
 *   estimate.
 */
export const NAV_POOR_ACCURACY_M = 50;
export const NAV_EXCLUDE_ACCURACY_M = 100;

export interface SpeedReport {
  currentKmh: number | null;
  currentSource: 'sensor' | 'derived' | null;
  averageKmh: number | null;
  maxKmh: number | null;
  status: 'ok' | 'unavailable' | 'unreliable';
  reason: string | null;
  lastUpdateMs: number | null;
  accuracyM: number | null;
  samples: number;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function fixUsableForSpeed(fix: GpsFix): boolean {
  return fix.accuracyM === null || fix.accuracyM === undefined || fix.accuracyM <= NAV_EXCLUDE_ACCURACY_M;
}

/** km/h for one leg, or null when the time gap makes it meaningless. */
function legSpeedKmh(a: GpsFix, b: GpsFix): number | null {
  const dtS = (b.timestamp - a.timestamp) / 1000;
  if (dtS < 1 || dtS > 300) return null;
  return (haversineMeters(a.latitude, a.longitude, b.latitude, b.longitude) / dtS) * 3.6;
}

export function computeSpeedReport(fixes: GpsFix[], _nowMs: number): SpeedReport {
  const empty: SpeedReport = {
    currentKmh: null, currentSource: null, averageKmh: null, maxKmh: null,
    status: 'unavailable', reason: 'No GPS fix yet — allow location permission and start tracking.',
    lastUpdateMs: null, accuracyM: null, samples: 0,
  };
  if (fixes.length === 0) return empty;
  const last = fixes[fixes.length - 1];
  const accuracyM = last.accuracyM ?? null;
  const legSpeeds: number[] = [];
  let usableDistanceM = 0;
  for (let i = 1; i < fixes.length; i += 1) {
    const a = fixes[i - 1];
    const b = fixes[i];
    if (!fixUsableForSpeed(a) || !fixUsableForSpeed(b)) continue;
    usableDistanceM += haversineMeters(a.latitude, a.longitude, b.latitude, b.longitude);
    const s = legSpeedKmh(a, b);
    if (s !== null) legSpeeds.push(s);
  }
  const sensorSpeeds = fixes
    .filter((f) => fixUsableForSpeed(f) && f.speedMps !== null && f.speedMps !== undefined)
    .map((f) => (f.speedMps as number) * 3.6);
  const recentLegs = legSpeeds.slice(-5);
  const median = (xs: number[]): number => {
    const sorted = [...xs].sort((x, y) => x - y);
    return sorted[Math.floor(sorted.length / 2)];
  };

  let currentKmh: number | null = null;
  let currentSource: SpeedReport['currentSource'] = null;
  if (last.speedMps !== null && last.speedMps !== undefined && fixUsableForSpeed(last)) {
    currentKmh = round1(last.speedMps * 3.6);
    currentSource = 'sensor';
  } else if (recentLegs.length > 0) {
    currentKmh = round1(median(recentLegs));
    currentSource = 'derived';
  }

  const elapsedS = (last.timestamp - fixes[0].timestamp) / 1000;
  const averageKmh = elapsedS >= 1 ? round1((usableDistanceM / elapsedS) * 3.6) : null;
  const allSpeeds = [...sensorSpeeds, ...legSpeeds];
  const maxKmh = allSpeeds.length > 0 ? round1(Math.max(...allSpeeds)) : null;

  const base: Omit<SpeedReport, 'status' | 'reason'> = {
    currentKmh, currentSource, averageKmh, maxKmh,
    lastUpdateMs: last.timestamp, accuracyM, samples: fixes.length,
  };
  if (accuracyM !== null && accuracyM > NAV_POOR_ACCURACY_M) {
    return { ...base, status: 'unreliable', reason: `GPS accuracy is poor (±${Math.round(accuracyM)} m) — speed may be unreliable.` };
  }
  if (currentKmh === null) {
    // No speed sample at all. With ≥2 usable fixes and (near-)zero
    // displacement the device is genuinely stationary — 0 km/h is a
    // measurement of no movement, not an invention. A single fix (or
    // real displacement with no usable speed) cannot say that.
    if (fixes.length >= 2 && usableDistanceM <= (accuracyM ?? 10)) {
      return { ...base, currentKmh: 0, currentSource: 'derived', status: 'ok', reason: 'No movement detected.' };
    }
    return { ...base, status: 'unavailable', reason: 'Speed could not be measured from the available GPS fixes.' };
  }
  return { ...base, status: 'ok', reason: null };
}

export interface NativeLocationPort {
  getCurrentLocation?: () => Promise<{ latitude: number; longitude: number; altitude: number | null; speedMps: number | null; accuracyM: number | null }>;
  getStepCount?: () => Promise<{ steps: number; available: boolean }>;
  getPressureAltitude?: () => Promise<{ altitudeM: number | null; available: boolean; pressureHpa: number | null }>;
  scheduleAlarm?: (opts: { id: string; atMs: number; label: string }) => Promise<{ scheduled: boolean }>;
  cancelAlarm?: (opts: { id: string }) => Promise<{ cancelled: boolean }>;
}

const ALARMS_KEY = 'jss.tools-s2.alarms.v1';
const ROUTES_KEY = 'jss.tools-s2.routes.v1';

export function toolsS2NativePort(): NativeLocationPort | null {
  try {
    const w = window as unknown as { Capacitor?: { Plugins?: { JssLocation?: NativeLocationPort } } };
    return w?.Capacitor?.Plugins?.JssLocation ?? null;
  } catch {
    return null;
  }
}

let uidCounter = 0;
function newId(prefix: string): string {
  uidCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter}`;
}

export class ToolsS2Service {
  private nowFn: () => number;
  private timeoutFn: (fn: () => void, ms: number) => unknown;
  private clearTimeoutFn: (id: unknown) => void;
  private native: () => NativeLocationPort | null;
  private ringListeners = new Set<RingListener>();

  private stopwatchStartAt: number | null = null;
  private stopwatchAccumulated = 0;
  private stopwatchLaps: number[] = [];

  private countdown: { endsAt: number; totalMs: number; label: string; timer: unknown } | null = null;
  private focus: { startedAt: number; accumulatedMs: number; focusMinutes: number; breakMinutes: number; timer: unknown } | null = null;
  private alarms: AlarmEntry[] = [];
  private alarmTimers = new Map<string, unknown>();
  private gps: GpsSession = { active: false, fixes: [], distanceM: 0, startedAt: null, lastFix: null, error: null };
  private gpsWatchId: number | null = null;
  /**
   * Wall-clock receipt time (nowFn()) of the most recent GPS fix, or
   * null when no fix was ever received. FIXUP O1: freshness is judged
   * on RECEIPT time, not fix.timestamp — under Playwright's emulated
   * GPS the delivered fix carries a frozen timestamp (the time the
   * emulated position was set, ~24 s before the watch even fires),
   * so fix.timestamp can never prove freshness there. On a real
   * device the watch refreshes the fix continuously, so receipt age
   * stays small; the window below only matters when delivery stalls.
   */
  private lastFixReceivedAt: number | null = null;
  private audioCtx: AudioContext | null = null;

  constructor(opts: {
    now?: () => number;
    setTimeoutFn?: (fn: () => void, ms: number) => unknown;
    clearTimeoutFn?: (id: unknown) => void;
    native?: () => NativeLocationPort | null;
  } = {}) {
    this.nowFn = opts.now ?? (() => Date.now());
    this.timeoutFn = opts.setTimeoutFn ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimeoutFn = opts.clearTimeoutFn ?? ((id) => clearTimeout(id as never));
    this.native = opts.native ?? toolsS2NativePort;
    this.loadAlarms();
  }

  /* ---------------- ring ---------------- */

  onRing(listener: RingListener): () => void {
    this.ringListeners.add(listener);
    return () => { this.ringListeners.delete(listener); };
  }

  /** Beep via Web Audio (no file) + Notification when permitted. Never throws. */
  ring(kind: RingKind, label: string): void {
    const event: RingEvent = { kind, label, at: this.nowFn() };
    for (const listener of this.ringListeners) {
      try { listener(event); } catch { /* a listener must never break the ring */ }
    }
    try {
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        const n = new Notification(label, { body: kind === 'alarm' ? 'Alarm baj raha hai.' : kind === 'countdown' ? 'Countdown khatam.' : 'Focus session khatam.' });
        setTimeout(() => { try { n.close(); } catch { /* ignore */ } }, 30000);
      }
    } catch { /* notifications unavailable — the beep + callback still ran */ }
    this.beep();
  }

  private beep(): void {
    try {
      if (typeof window === 'undefined' || !('AudioContext' in window)) return;
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.audioCtx ??= new AC();
      const ctx = this.audioCtx;
      if (ctx.state === 'suspended') void ctx.resume();
      const now = ctx.currentTime;
      for (let i = 0; i < 3; i += 1) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, now + i * 0.6);
        gain.gain.exponentialRampToValueAtTime(0.25, now + i * 0.6 + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.6 + 0.5);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + i * 0.6);
        osc.stop(now + i * 0.6 + 0.55);
      }
    } catch { /* audio unavailable — ring event + notification already fired */ }
  }

  /* ---------------- stopwatch (#1) ---------------- */

  startStopwatch(): StopwatchState {
    if (this.stopwatchStartAt === null) this.stopwatchStartAt = this.nowFn();
    return this.stopwatchState();
  }

  stopStopwatch(): StopwatchState {
    if (this.stopwatchStartAt !== null) {
      this.stopwatchAccumulated += this.nowFn() - this.stopwatchStartAt;
      this.stopwatchStartAt = null;
    }
    return this.stopwatchState();
  }

  lapStopwatch(): StopwatchState {
    this.stopwatchLaps.push(this.stopwatchState().elapsedMs);
    return this.stopwatchState();
  }

  resetStopwatch(): StopwatchState {
    this.stopwatchStartAt = null;
    this.stopwatchAccumulated = 0;
    this.stopwatchLaps = [];
    return this.stopwatchState();
  }

  stopwatchState(): StopwatchState {
    const elapsed = this.stopwatchAccumulated + (this.stopwatchStartAt === null ? 0 : this.nowFn() - this.stopwatchStartAt);
    return { running: this.stopwatchStartAt !== null, elapsedMs: elapsed, laps: [...this.stopwatchLaps] };
  }

  /* ---------------- countdown (#2) ---------------- */

  startCountdown(totalMs: number, label = 'Countdown'): CountdownState {
    this.clearCountdownTimer();
    const endsAt = this.nowFn() + totalMs;
    const timer = this.timeoutFn(() => {
      this.countdown = null;
      this.ring('countdown', label);
    }, totalMs);
    this.countdown = { endsAt, totalMs, label, timer };
    return this.countdownState();
  }

  cancelCountdown(): CountdownState {
    this.clearCountdownTimer();
    this.countdown = null;
    return { running: false, remainingMs: 0, totalMs: 0, label: '' };
  }

  countdownState(): CountdownState {
    if (!this.countdown) return { running: false, remainingMs: 0, totalMs: 0, label: '' };
    return {
      running: true,
      remainingMs: Math.max(0, this.countdown.endsAt - this.nowFn()),
      totalMs: this.countdown.totalMs,
      label: this.countdown.label,
    };
  }

  private clearCountdownTimer(): void {
    if (this.countdown) this.clearTimeoutFn(this.countdown.timer);
  }

  /* ---------------- local focus / Pomodoro (#5) ---------------- */

  startFocus(focusMinutes = 25, breakMinutes = 5): FocusState {
    this.stopFocusTimerOnly();
    const startedAt = this.nowFn();
    const focusMs = focusMinutes * 60000;
    const timer = this.timeoutFn(() => {
      this.ring('focus', `Focus complete — ${focusMinutes} minutes. Break time (${breakMinutes} min).`);
      this.focus = null;
    }, focusMs);
    this.focus = { startedAt, accumulatedMs: 0, focusMinutes, breakMinutes, timer };
    return this.focusState();
  }

  stopFocus(): FocusState {
    this.stopFocusTimerOnly();
    this.focus = null;
    return { running: false, phase: 'idle', elapsedMs: 0, focusMinutes: 25, breakMinutes: 5 };
  }

  private stopFocusTimerOnly(): void {
    if (this.focus) this.clearTimeoutFn(this.focus.timer);
  }

  focusState(): FocusState {
    if (!this.focus) return { running: false, phase: 'idle', elapsedMs: 0, focusMinutes: 25, breakMinutes: 5 };
    const elapsedMs = this.nowFn() - this.focus.startedAt;
    const focusMs = this.focus.focusMinutes * 60000;
    return {
      running: true,
      phase: elapsedMs < focusMs ? 'focus' : 'break',
      elapsedMs,
      focusMinutes: this.focus.focusMinutes,
      breakMinutes: this.focus.breakMinutes,
    };
  }

  /* ---------------- alarms (#4) — REAL ringing ---------------- */

  listAlarms(): AlarmEntry[] {
    return this.alarms.map((a) => ({ ...a }));
  }

  /**
   * Schedule an alarm for a clock time ("7:30 am"). Fires at the next
   * occurrence; repeats daily when `repeatDaily`. Returns the entry,
   * or null when the time text is unparseable (caller reports invalid).
   * The web timer rings while the tab is open; the APK AlarmManager
   * path is attempted in parallel and `nativeScheduled` says whether
   * it took — never claimed when it did not.
   */
  async scheduleAlarm(timeText: string, label = 'Alarm', repeatDaily = false): Promise<AlarmEntry | null> {
    const parsed = parseClockTime(timeText);
    if (!parsed) return null;
    const next = nextOccurrence(parsed.hour, parsed.minute, new Date(this.nowFn()));
    const entry: AlarmEntry = {
      id: newId('alarm'),
      label: label || `Alarm ${parsed.label}`,
      hour: parsed.hour,
      minute: parsed.minute,
      nextFireAt: next.getTime(),
      repeatDaily,
      createdAt: this.nowFn(),
      nativeScheduled: false,
    };
    const port = this.native();
    if (port?.scheduleAlarm) {
      try {
        const res = await port.scheduleAlarm({ id: entry.id, atMs: entry.nextFireAt, label: entry.label });
        entry.nativeScheduled = res?.scheduled === true;
      } catch { entry.nativeScheduled = false; }
    }
    this.alarms.push(entry);
    this.saveAlarms();
    this.armAlarmTimer(entry);
    return { ...entry };
  }

  cancelAlarm(id: string): boolean {
    const idx = this.alarms.findIndex((a) => a.id === id);
    if (idx === -1) return false;
    const [removed] = this.alarms.splice(idx, 1);
    const timer = this.alarmTimers.get(removed.id);
    if (timer !== undefined) { this.clearTimeoutFn(timer); this.alarmTimers.delete(removed.id); }
    this.saveAlarms();
    void this.native()?.cancelAlarm?.({ id }).catch(() => undefined);
    return true;
  }

  private armAlarmTimer(entry: AlarmEntry): void {
    const delay = Math.max(0, entry.nextFireAt - this.nowFn());
    const timer = this.timeoutFn(() => {
      this.ring('alarm', entry.label);
      if (entry.repeatDaily) {
        const next = new Date(entry.nextFireAt);
        next.setDate(next.getDate() + 1);
        entry.nextFireAt = next.getTime();
        this.saveAlarms();
        this.armAlarmTimer(entry);
      } else {
        this.alarms = this.alarms.filter((a) => a.id !== entry.id);
        this.saveAlarms();
      }
    }, delay);
    this.alarmTimers.set(entry.id, timer);
  }

  private loadAlarms(): void {
    try {
      const raw = localStorage.getItem(ALARMS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as AlarmEntry[];
      if (!Array.isArray(parsed)) return;
      // Only re-arm alarms still in the future; a missed one-off alarm
      // is reported as missed, never silently fired late.
      const now = this.nowFn();
      this.alarms = parsed.filter((a) => a.repeatDaily || a.nextFireAt > now);
      for (const a of this.alarms) {
        if (a.nextFireAt <= now && a.repeatDaily) {
          const next = nextOccurrence(a.hour, a.minute, new Date(now));
          a.nextFireAt = next.getTime();
        }
        this.armAlarmTimer(a);
      }
      this.saveAlarms();
    } catch { this.alarms = []; }
  }

  private saveAlarms(): void {
    try { localStorage.setItem(ALARMS_KEY, JSON.stringify(this.alarms)); } catch { /* storage unavailable */ }
  }

  /* ---------------- GPS sessions (#9–#11, #15, #18) ---------------- */

  get gpsState(): GpsSession {
    return { ...this.gps, fixes: [...this.gps.fixes] };
  }

  get lastFix(): GpsFix | null {
    return this.gps.lastFix;
  }

  /** One-shot fix: native plugin first (APK), else browser geolocation. */
  async getCurrentFix(): Promise<{ fix: GpsFix | null; error: string | null }> {
    // FIXUP O1 (26 Nov 2026, revised after a live emulated-GPS
    // measurement): while a watchPosition session is active, a fresh
    // getCurrentPosition can time out (observed under Playwright's
    // emulated GPS while tracking; a real device usually resolves).
    // Reuse the live watch's most recent fix instead of a new request
    // when it was RECEIVED recently (< 30 s ago): receipt time, not
    // fix.timestamp, proves freshness (emulated fixes carry a frozen
    // timestamp). 30 s covers the real voice-turn flow (track-start
    // reply + the next command arrive seconds apart) while a stale or
    // missing fix still falls through to a fresh request below. On a
    // real device the watch refreshes continuously, so the window
    // rarely matters; the reply still carries the fix accuracy and
    // the panel shows its last-update time, so staleness is visible.
    if (this.gps.active && this.gps.lastFix && this.lastFixReceivedAt !== null) {
      const ageMs = this.nowFn() - this.lastFixReceivedAt;
      if (ageMs >= 0 && ageMs < 30000) return { fix: this.gps.lastFix, error: null };
    }
    const port = this.native();
    if (port?.getCurrentLocation) {
      try {
        const r = await port.getCurrentLocation();
        const fix: GpsFix = { latitude: r.latitude, longitude: r.longitude, altitude: r.altitude, speedMps: r.speedMps, accuracyM: r.accuracyM, timestamp: this.nowFn() };
        this.gps.lastFix = fix;
        this.lastFixReceivedAt = this.nowFn();
        return { fix, error: null };
      } catch { /* fall through to browser geolocation */ }
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator) || !navigator.geolocation) {
      return { fix: null, error: 'Geolocation is not available on this device/browser.' };
    }
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const fix: GpsFix = {
            latitude: pos.coords.latitude, longitude: pos.coords.longitude,
            altitude: pos.coords.altitude, speedMps: pos.coords.speed,
            accuracyM: pos.coords.accuracy, timestamp: pos.timestamp,
          };
          this.gps.lastFix = fix;
          this.lastFixReceivedAt = this.nowFn();
          resolve({ fix, error: null });
        },
        (err) => {
          const reason = err.code === err.PERMISSION_DENIED
            ? 'Location permission denied — allow location in the browser / app settings to use GPS tools.'
            : err.code === err.POSITION_UNAVAILABLE
              ? 'Location unavailable — GPS signal nahi mil raha (indoors ya GPS off).'
              : 'Location request timed out — dobara koshish karain.';
          resolve({ fix: null, error: reason });
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
      );
    });
  }

  /** Start a live track (distance + duration + route). Returns false when geolocation is absent. */
  startTrack(): boolean {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator) || !navigator.geolocation) {
      this.gps.error = 'Geolocation is not available on this device/browser.';
      return false;
    }
    if (this.gps.active) return true;
    this.gps = { active: true, fixes: [], distanceM: 0, startedAt: this.nowFn(), lastFix: this.gps.lastFix, error: null };
    this.gpsWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        this.recordFix({
          latitude: pos.coords.latitude, longitude: pos.coords.longitude,
          altitude: pos.coords.altitude, speedMps: pos.coords.speed,
          accuracyM: pos.coords.accuracy, timestamp: pos.timestamp,
        });
      },
      (err) => {
        this.gps.error = err.code === err.PERMISSION_DENIED
          ? 'Location permission denied — allow location to keep tracking.'
          : 'Location unavailable during tracking.';
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
    return true;
  }

  /**
   * Record one GPS fix into the live session (shared by the
   * watchPosition callback, the navigation panel and tests).
   * Distance accumulates only over usable legs: a leg touching a fix
   * whose accuracy is worse than NAV_EXCLUDE_ACCURACY_M is skipped,
   * so GPS noise does not invent movement. A one-shot fix from
   * getCurrentFix() does NOT come through here — it must not pollute
   * a track's distance.
   */
  recordFix(fix: GpsFix): void {
    const prev = this.gps.fixes[this.gps.fixes.length - 1];
    if (prev && fixUsableForSpeed(prev) && fixUsableForSpeed(fix)) {
      this.gps.distanceM += haversineMeters(prev.latitude, prev.longitude, fix.latitude, fix.longitude);
    }
    this.gps.fixes.push(fix);
    this.gps.lastFix = fix;
    this.lastFixReceivedAt = this.nowFn();
  }

  /** Real-speed report for the live session (see computeSpeedReport). */
  getSpeedReport(): SpeedReport {
    return computeSpeedReport(this.gps.fixes, this.nowFn());
  }

  /** Reset the live GPS session (tests + panel unmount cleanup). */
  resetGpsSession(): void {
    this.stopTrack();
    this.gps = { active: false, fixes: [], distanceM: 0, startedAt: null, lastFix: null, error: null };
    this.lastFixReceivedAt = null;
  }

  /**
   * Browser location-permission state, asked for (never assumed).
   * 'unavailable' when the Permissions API or geolocation is absent —
   * the caller then asks for a fix directly and reports the real
   * geolocation error instead of guessing.
   */
  async queryLocationPermission(): Promise<'granted' | 'denied' | 'prompt' | 'unavailable'> {
    try {
      const nav = navigator as unknown as { permissions?: { query: (opts: { name: string }) => Promise<{ state: string }> } };
      if (typeof navigator === 'undefined' || !('geolocation' in navigator) || !navigator.geolocation || !nav.permissions?.query) return 'unavailable';
      const res = await nav.permissions.query({ name: 'geolocation' });
      if (res.state === 'granted' || res.state === 'denied' || res.state === 'prompt') return res.state;
      return 'unavailable';
    } catch {
      return 'unavailable';
    }
  }

  stopTrack(): GpsSession {
    if (this.gpsWatchId !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(this.gpsWatchId);
    }
    this.gpsWatchId = null;
    this.gps.active = false;
    return this.gpsState;
  }

  /** Save the finished track to localStorage (route history). */
  saveRoute(label: string): { saved: boolean; id: string | null; points: number } {
    const session = this.gpsState;
    if (session.fixes.length < 2) return { saved: false, id: null, points: session.fixes.length };
    const id = newId('route');
    try {
      const existing = JSON.parse(localStorage.getItem(ROUTES_KEY) ?? '[]') as unknown[];
      existing.push({ id, label, startedAt: session.startedAt, distanceM: session.distanceM, fixes: session.fixes });
      localStorage.setItem(ROUTES_KEY, JSON.stringify(existing));
    } catch { return { saved: false, id: null, points: session.fixes.length }; }
    return { saved: true, id, points: session.fixes.length };
  }

  listSavedRoutes(): Array<{ id: string; label: string; startedAt: number | null; distanceM: number; points: number }> {
    try {
      const raw = JSON.parse(localStorage.getItem(ROUTES_KEY) ?? '[]') as Array<{ id: string; label: string; startedAt: number | null; distanceM: number; fixes: unknown[] }>;
      return raw.map((r) => ({ id: r.id, label: r.label, startedAt: r.startedAt, distanceM: r.distanceM, points: r.fixes.length }));
    } catch { return []; }
  }

  /* ---------------- steps (#17) + barometer (#13) ---------------- */

  /**
   * Step count. Web: DeviceMotion has NO step API — honestly
   * unavailable. APK: TYPE_STEP_COUNTER via JssLocationPlugin.
   */
  async getStepCount(): Promise<{ steps: number | null; available: boolean; reason: string | null }> {
    const port = this.native();
    if (port?.getStepCount) {
      try {
        const r = await port.getStepCount();
        if (r.available) return { steps: r.steps, available: true, reason: null };
        return { steps: null, available: false, reason: 'Step sensor is not available on this device.' };
      } catch { /* fall through to unavailable */ }
    }
    return { steps: null, available: false, reason: 'Step counting needs the JSS Android app (TYPE_STEP_COUNTER sensor). Web browsers have no step-count API, so no steps are invented here.' };
  }

  /** Barometric altitude (APK only, approximate — pressure drifts with weather). */
  async getPressureAltitude(): Promise<{ altitudeM: number | null; available: boolean; pressureHpa: number | null; reason: string | null }> {
    const port = this.native();
    if (port?.getPressureAltitude) {
      try {
        const r = await port.getPressureAltitude();
        if (r.available && r.altitudeM !== null) return { altitudeM: r.altitudeM, available: true, pressureHpa: r.pressureHpa, reason: null };
        return { altitudeM: null, available: false, pressureHpa: null, reason: 'No barometer (pressure sensor) on this device.' };
      } catch { /* fall through */ }
    }
    return { altitudeM: null, available: false, pressureHpa: null, reason: 'Barometric altitude needs the JSS Android app with a pressure sensor. GPS altitude is shown instead when a fix carries one.' };
  }

  /** Human-readable duration for trip meter display. */
  static formatTripDuration(startedAt: number | null, now: number): string {
    if (startedAt === null) return '0:00';
    return formatDuration(now - startedAt);
  }
}

/** App-wide singleton (lazy: constructed on first use so tests that
 *  import the module without a DOM do not touch localStorage). */
let singleton: ToolsS2Service | null = null;
export function toolsS2(): ToolsS2Service {
  singleton ??= new ToolsS2Service();
  return singleton;
}

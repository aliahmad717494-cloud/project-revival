// @ts-nocheck
/**
 * Tools §AG Stream 2 — pure logic for tools #1–18 (time/clock + GPS/travel).
 *
 * PURE: no DOM, no geolocation, no storage, no network. Every function
 * here is unit-testable with fixed dates, so tests are timezone- and
 * date-independent (tests pass explicit UTC dates / IANA zones).
 *
 * REAL-ONLY (binding): nothing here invents a value. Functions that need
 * a sensor (GPS speed, altitude, steps, compass) live in
 * tools-s2-service.ts and return `unavailable` + reason when the
 * platform cannot supply the reading — they never call these pure
 * helpers with a made-up input.
 *
 * No new dependencies. Intl.DateTimeFormat (built-in) is the only
 * "world clock / timezone" engine — real, no API, no key.
 */

/** One tool's Free-plan gate key. Server keys are `tool_<name>`; the
 *  coordinator registers them in server/lib/free-plan-limits.js. */
export const TOOL_S2_GATE_KEYS = [
  'tool_stopwatch', 'tool_countdown', 'tool_world_clock', 'tool_alarm',
  'tool_focus', 'tool_date_calculator', 'tool_age_calculator', 'tool_timezone_converter',
  'tool_speedometer', 'tool_running_tracker', 'tool_distance_tracker', 'tool_compass',
  'tool_altimeter', 'tool_gps_coordinates', 'tool_trip_meter', 'tool_fuel_efficiency',
  'tool_step_counter', 'tool_route_tracker',
] as const;
export type ToolS2GateKey = (typeof TOOL_S2_GATE_KEYS)[number];

/** Default Free-plan per-feature daily limit — 10 uses/feature/day (Ali, 20 Nov 2026; admin-settable 1–10000, out-of-range → 400, never clamped). NOT a 10-total/day system. */
export const TOOL_S2_DEFAULT_DAILY_LIMIT = 10;

/* ------------------------------------------------------------------ */
/* Durations                                                           */
/* ------------------------------------------------------------------ */

/** Format a millisecond duration as H:MM:SS or M:SS (stopwatch style). */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${minutes}:${ss}`;
}

/** Format a millisecond duration with tenths (stopwatch lap display). */
export function formatDurationTenths(ms: number): string {
  const tenths = Math.max(0, Math.floor(ms / 100));
  const whole = Math.floor(tenths / 10);
  return `${formatDuration(whole * 1000)}.${tenths % 10}`;
}

export interface ParsedDuration { ms: number; label: string }

/**
 * Parse "5 minutes", "90 seconds", "1 hour 30 minutes", "2h 15m",
 * "45 sec", "10 min" into milliseconds. Returns null when nothing
 * parseable is present. Never guesses a unit: a bare number with no
 * unit is treated as minutes ONLY when `bareMeansMinutes` is set
 * (voice "timer 5" — documented at the call site, never silent).
 */
export function parseDurationText(text: string, bareMeansMinutes = false): ParsedDuration | null {
  const t = text.toLowerCase();
  const unitRe = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/g;
  let totalMs = 0;
  let found = false;
  let m: RegExpExecArray | null;
  while ((m = unitRe.exec(t)) !== null) {
    found = true;
    const value = parseFloat(m[1]);
    const unit = m[2];
    if (/^h/.test(unit)) totalMs += value * 3_600_000;
    else if (/^m/.test(unit)) totalMs += value * 60_000;
    else totalMs += value * 1_000;
  }
  if (!found && bareMeansMinutes) {
    const bare = t.match(/(\d+(?:\.\d+)?)/);
    if (bare) { totalMs = parseFloat(bare[1]) * 60_000; found = true; }
  }
  if (!found || totalMs <= 0) return null;
  return { ms: totalMs, label: formatDuration(totalMs) };
}

/* ------------------------------------------------------------------ */
/* Clock times + alarms                                                */
/* ------------------------------------------------------------------ */

export interface ParsedClockTime { hour: number; minute: number; label: string }

/**
 * Parse "7:30", "7.30 am", "7 am", "19:30", "7:30pm" into 24h time.
 * Returns null for unparseable text — never guesses a time.
 */
export function parseClockTime(text: string): ParsedClockTime | null {
  const t = text.trim().toLowerCase().replace(/\./g, ':');
  const m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/);
  if (!m) return null;
  let hour = parseInt(m[1], 10);
  const minute = m[2] ? parseInt(m[2], 10) : 0;
  const meridiem = m[3];
  if (minute > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem.startsWith('p') && hour !== 12) hour += 12;
    if (meridiem.startsWith('a') && hour === 12) hour = 0;
  } else if (hour > 23) return null;
  const label = `${hour === 0 ? 12 : hour > 12 ? hour - 12 : hour}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
  return { hour, minute, label };
}

/**
 * Next occurrence of a clock time after `now` (same day if still ahead,
 * otherwise tomorrow). Pure date math — the caller decides the timezone
 * by passing a Date already in local time (device clock).
 */
export function nextOccurrence(hour: number, minute: number, now: Date): Date {
  const next = new Date(now);
  next.setHours(hour, minute, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next;
}

/* ------------------------------------------------------------------ */
/* Dates: difference + age                                             */
/* ------------------------------------------------------------------ */

export interface DateParts { year: number; month: number; day: number }

/** Parse an ISO date (YYYY-MM-DD) strictly; null when invalid. */
export function parseIsoDate(text: string): DateParts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return { year, month, day };
}

/** Whole calendar days between two ISO dates (end − start). Negative when end < start. */
export function daysBetween(startIso: string, endIso: string): number | null {
  const a = parseIsoDate(startIso);
  const b = parseIsoDate(endIso);
  if (!a || !b) return null;
  const aMs = Date.UTC(a.year, a.month - 1, a.day);
  const bMs = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((bMs - aMs) / 86_400_000);
}

export interface AgeResult { years: number; months: number; days: number; totalDays: number }

/** Age at `asOfIso` for a birth date `birthIso`. Null on invalid input or birth after asOf. */
export function calculateAge(birthIso: string, asOfIso: string): AgeResult | null {
  const birth = parseIsoDate(birthIso);
  const asOf = parseIsoDate(asOfIso);
  if (!birth || !asOf) return null;
  const birthMs = Date.UTC(birth.year, birth.month - 1, birth.day);
  const asOfMs = Date.UTC(asOf.year, asOf.month - 1, asOf.day);
  if (birthMs > asOfMs) return null;
  let years = asOf.year - birth.year;
  let months = asOf.month - birth.month;
  let days = asOf.day - birth.day;
  if (days < 0) {
    months -= 1;
    const prevMonth = new Date(Date.UTC(asOf.year, asOf.month - 1, 0));
    days += prevMonth.getUTCDate();
  }
  if (months < 0) { years -= 1; months += 12; }
  return { years, months, days, totalDays: Math.round((asOfMs - birthMs) / 86_400_000) };
}

/* ------------------------------------------------------------------ */
/* World clock + timezone conversion (Intl — real, no API)             */
/* ------------------------------------------------------------------ */

export interface WorldCity { label: string; timeZone: string }

export const WORLD_CITIES: WorldCity[] = [
  { label: 'Karachi', timeZone: 'Asia/Karachi' },
  { label: 'Lahore', timeZone: 'Asia/Karachi' },
  { label: 'Islamabad', timeZone: 'Asia/Karachi' },
  { label: 'Dubai', timeZone: 'Asia/Dubai' },
  { label: 'Riyadh', timeZone: 'Asia/Riyadh' },
  { label: 'Makkah', timeZone: 'Asia/Riyadh' },
  { label: 'Istanbul', timeZone: 'Europe/Istanbul' },
  { label: 'London', timeZone: 'Europe/London' },
  { label: 'Paris', timeZone: 'Europe/Paris' },
  { label: 'Berlin', timeZone: 'Europe/Berlin' },
  { label: 'Rome', timeZone: 'Europe/Rome' },
  { label: 'Moscow', timeZone: 'Europe/Moscow' },
  { label: 'Mumbai', timeZone: 'Asia/Kolkata' },
  { label: 'Dhaka', timeZone: 'Asia/Dhaka' },
  { label: 'Bangkok', timeZone: 'Asia/Bangkok' },
  { label: 'Singapore', timeZone: 'Asia/Singapore' },
  { label: 'Hong Kong', timeZone: 'Asia/Hong_Kong' },
  { label: 'Tokyo', timeZone: 'Asia/Tokyo' },
  { label: 'Sydney', timeZone: 'Australia/Sydney' },
  { label: 'New York', timeZone: 'America/New_York' },
  { label: 'Chicago', timeZone: 'America/Chicago' },
  { label: 'Los Angeles', timeZone: 'America/Los_Angeles' },
  { label: 'Toronto', timeZone: 'America/Toronto' },
];

/** Format `date` in an IANA zone. Throws RangeError for an unknown zone — callers catch it and report honestly. */
export function formatInTimeZone(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone, hour: 'numeric', minute: '2-digit', weekday: 'short',
    month: 'short', day: 'numeric',
  }).format(date);
}

/** True when the IANA zone name is known to Intl on this device. */
export function isKnownTimeZone(timeZone: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone }); return true; }
  catch { return false; }
}

/**
 * Convert a wall-clock time ("14:30") on a date in `fromZone` to the
 * wall-clock time in `toZone`. Works by resolving the instant: the
 * given wall time in fromZone is found by offset search (two-pass,
 * correct across DST transitions for ordinary times). Returns null
 * for an unknown zone or unparseable time.
 */
export function convertTimeZone(dateIso: string, timeText: string, fromZone: string, toZone: string): string | null {
  const parsed = parseClockTime(timeText);
  const dateParts = parseIsoDate(dateIso);
  if (!parsed || !dateParts || !isKnownTimeZone(fromZone) || !isKnownTimeZone(toZone)) return null;
  const instant = zonedWallTimeToUtc(dateParts, parsed.hour, parsed.minute, fromZone);
  if (instant === null) return null;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: toZone, hour: 'numeric', minute: '2-digit',
  }).format(instant);
}

/** Resolve a wall-clock time in a zone to a UTC instant (offset search). */
export function zonedWallTimeToUtc(date: DateParts, hour: number, minute: number, timeZone: string): Date | null {
  try {
    const guess = new Date(Date.UTC(date.year, date.month - 1, date.day, hour, minute));
    const offsetAt = (d: Date): number => {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
      }).formatToParts(d);
      const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
      const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
      return (asUtc - d.getTime()) / 60000;
    };
    const off1 = offsetAt(guess);
    const corrected = new Date(guess.getTime() - off1 * 60000);
    const off2 = offsetAt(corrected);
    if (off2 !== off1) return new Date(corrected.getTime() - (off2 - off1) * 60000);
    return corrected;
  } catch { return null; }
}

/* ------------------------------------------------------------------ */
/* Focus / Pomodoro                                                    */
/* ------------------------------------------------------------------ */

export type PomodoroPhase = 'focus' | 'short_break' | 'long_break' | 'done';

/** Pomodoro phase for elapsed ms in a cycle of focus/break minutes. */
export function pomodoroPhase(
  elapsedMs: number,
  focusMinutes = 25,
  breakMinutes = 5,
  cyclesBeforeLongBreak = 4,
  longBreakMinutes = 15,
): { phase: PomodoroPhase; cycle: number; phaseRemainingMs: number; totalElapsedMs: number } {
  const focusMs = focusMinutes * 60000;
  const breakMs = breakMinutes * 60000;
  const longMs = longBreakMinutes * 60000;
  // Walk the repeating pattern: focus, break, … focus, long break.
  let remaining = elapsedMs;
  let cycle = 1;
  for (;;) {
    if (remaining < focusMs) return { phase: 'focus', cycle, phaseRemainingMs: focusMs - remaining, totalElapsedMs: elapsedMs };
    remaining -= focusMs;
    const isLong = cycle % cyclesBeforeLongBreak === 0;
    const thisBreak = isLong ? longMs : breakMs;
    if (remaining < thisBreak) {
      return { phase: isLong ? 'long_break' : 'short_break', cycle, phaseRemainingMs: thisBreak - remaining, totalElapsedMs: elapsedMs };
    }
    remaining -= thisBreak;
    cycle += 1;
  }
}

/* ------------------------------------------------------------------ */
/* GPS / travel math                                                   */
/* ------------------------------------------------------------------ */

export interface GpsFix { latitude: number; longitude: number; altitude: number | null; speedMps: number | null; accuracyM: number | null; timestamp: number }

const EARTH_RADIUS_M = 6_371_000;

/** Great-circle distance in metres between two lat/lon points. */
export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

/** m/s → km/h (1 decimal). Null when the sensor gave no speed. */
export function speedToKmh(speedMps: number | null | undefined): number | null {
  if (speedMps === null || speedMps === undefined || Number.isNaN(speedMps)) return null;
  return Math.round(speedMps * 3.6 * 10) / 10;
}

/** m/s → mph (1 decimal). */
export function speedToMph(speedMps: number | null | undefined): number | null {
  const kmh = speedToKmh(speedMps);
  return kmh === null ? null : Math.round(kmh * 0.621371 * 10) / 10;
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

export function formatSpeed(kmh: number | null): string {
  return kmh === null ? '—' : `${kmh} km/h`;
}

/** km per litre from distance (km) and fuel used (litres). Null on bad input. */
export function fuelEfficiencyKmPerLitre(distanceKm: number, fuelLitres: number): number | null {
  if (!Number.isFinite(distanceKm) || !Number.isFinite(fuelLitres) || distanceKm <= 0 || fuelLitres <= 0) return null;
  return Math.round((distanceKm / fuelLitres) * 100) / 100;
}

/** litres per 100 km. Null on bad input. */
export function fuelEfficiencyLPer100km(distanceKm: number, fuelLitres: number): number | null {
  const kpl = fuelEfficiencyKmPerLitre(distanceKm, fuelLitres);
  return kpl === null ? null : Math.round((100 / kpl) * 100) / 100;
}

/** Compass point (N, NNE, …) for a heading in degrees. */
export function bearingToCompass(headingDeg: number): string {
  const points = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const idx = Math.round((((headingDeg % 360) + 360) % 360) / 22.5) % 16;
  return points[idx];
}

/** Parse "24.8607, 67.0011" / "24.8607 N, 67.0011 E" into lat/lon. Null when unparseable. */
export function parseLatLon(text: string): { latitude: number; longitude: number } | null {
  const m = text.trim().match(/(-?\d+(?:\.\d+)?)\s*[°]?\s*([NS])?\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*[°]?\s*([EW])?/i);
  if (!m) return null;
  let lat = parseFloat(m[1]);
  let lon = parseFloat(m[3]);
  if (m[2]?.toUpperCase() === 'S') lat = -Math.abs(lat);
  if (m[4]?.toUpperCase() === 'W') lon = -Math.abs(lon);
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { latitude: lat, longitude: lon };
}

/** Sum of haversine legs along a track of fixes (metres). */
export function trackDistanceMeters(fixes: Array<{ latitude: number; longitude: number }>): number {
  let total = 0;
  for (let i = 1; i < fixes.length; i += 1) {
    total += haversineMeters(fixes[i - 1].latitude, fixes[i - 1].longitude, fixes[i].latitude, fixes[i].longitude);
  }
  return total;
}

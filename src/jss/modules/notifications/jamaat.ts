// @ts-nocheck
/**
 * D2 (Final Website Completion, item 2) — Jamaat Times, client side.
 *
 * Pure helpers, so they are unit-testable without a server. The data
 * source is the Phase 21 `p21_jamaat_times` feature: one row per
 * user+prayer, { mosque, prayer, time (HH:MM) }, stored by the server
 * in `phase21_records` (D1 validates HH:MM + the prayer enum
 * server-side; the Phase 21 panel also validates before sending).
 *
 * Server contract (D1): when `jamaat_notify` is ON and a jamaat row
 * exists for a prayer, the prayer sync schedules that prayer's
 * reminder at the jamaat time, labelled with the mosque name,
 * REPLACING the azan reminder for that prayer. Prayers without rows
 * keep their azan reminders. Everything here is derived from data
 * the server actually returned — nothing is claimed about a jamaat
 * reminder the sync response does not show.
 */

export const JAMAAT_PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;

export type JamaatPrayer = (typeof JAMAAT_PRAYERS)[number];

export interface JamaatRow {
  mosque: string;
  prayer: JamaatPrayer;
  /** HH:MM, 24-hour. */
  time: string;
}

export function isJamaatPrayer(value: unknown): value is JamaatPrayer {
  return typeof value === 'string' && (JAMAAT_PRAYERS as readonly string[]).includes(value);
}

export function isValidJamaatTime(raw: unknown): boolean {
  return typeof raw === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.trim());
}

/**
 * Parse GET /api/v1/phase21/records?feature=p21_jamaat_times rows.
 * Rows arrive with their fields at the top level ({ id, mosque,
 * prayer, time, day, createdAt }); a nested `data` object is also
 * accepted. Invalid rows are counted, never rendered, never used.
 */
export function parseJamaatRows(records: unknown): { rows: JamaatRow[]; invalid: number } {
  const rows: JamaatRow[] = [];
  let invalid = 0;
  if (!Array.isArray(records)) return { rows, invalid: 0 };
  for (const raw of records) {
    if (!raw || typeof raw !== 'object') { invalid += 1; continue; }
    const r = raw as Record<string, unknown>;
    const data = (r.data && typeof r.data === 'object' ? r.data : r) as Record<string, unknown>;
    const mosque = typeof data.mosque === 'string' ? data.mosque.trim() : '';
    const prayer = data.prayer;
    const time = typeof data.time === 'string' ? data.time.trim() : '';
    if (!mosque || !isJamaatPrayer(prayer) || !isValidJamaatTime(time)) { invalid += 1; continue; }
    rows.push({ mosque, prayer, time });
  }
  return { rows, invalid };
}

/** The jamaat row for one prayer (first valid row wins; the server keeps one per user+prayer). */
export function jamaatRowForPrayer(rows: JamaatRow[], prayer: string): JamaatRow | null {
  return rows.find((r) => r.prayer === prayer) ?? null;
}

export interface JamaatScheduleInfo {
  /** True when this schedule entry / reminder is a jamaat one (not azan). */
  isJamaat: boolean;
  /** Mosque name when the server labelled it with one. */
  mosque: string | null;
}

/**
 * Detect a jamaat-marked schedule entry or reminder from the prayer
 * sync response. Tolerant of D1's exact field shape: `jamaat: true`
 * and/or `mosque` on the entry itself or inside `repeat`, a
 * `kind === 'jamaat'`, or a title/body that says "jamaat". The mosque
 * name is only ever taken from a server field — never guessed from
 * the title.
 */
export function jamaatInfoOf(entry: unknown): JamaatScheduleInfo {
  const e = (entry && typeof entry === 'object' ? entry : {}) as {
    title?: unknown;
    body?: unknown;
    repeat?: unknown;
    jamaat?: unknown;
    mosque?: unknown;
    kind?: unknown;
  };
  const repeat = (e.repeat && typeof e.repeat === 'object' ? e.repeat : {}) as Record<string, unknown>;
  const mosqueFromField =
    (typeof repeat.mosque === 'string' && repeat.mosque.trim() !== '' ? repeat.mosque.trim() : null) ??
    (typeof e.mosque === 'string' && e.mosque.trim() !== '' ? e.mosque.trim() : null);
  const flagged =
    e.jamaat === true ||
    repeat.jamaat === true ||
    repeat.jamaatTime !== undefined ||
    e.kind === 'jamaat' ||
    repeat.kind === 'jamaat';
  const titled =
    typeof e.title === 'string' && /jamaat/i.test(e.title);
  const isJamaat = flagged || (titled && mosqueFromField !== null);
  return { isJamaat, mosque: isJamaat ? mosqueFromField : null };
}

/** "Fajr jamaat — Jamia Masjid Audit at 05:45". */
export function jamaatLabel(prayerLabel: string, row: JamaatRow): string {
  return `${prayerLabel} jamaat — ${row.mosque} at ${row.time}`;
}

/**
 * Honest copy when jamaat reminders are ON but no mosque times exist
 * yet: says what to do, never promises a reminder that cannot fire.
 */
export const JAMAAT_NO_ROWS_COPY =
  'Jamaat reminders are on, but no mosque times are set yet — set your mosque times in the ' +
  'Jamaat Times tool (New Features → Namaz Jamaat Times) to enable jamaat reminders.';

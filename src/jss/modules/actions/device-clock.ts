// @ts-nocheck
/**
 * Device-clock formatting for the `get_time` / `get_date` intents
 * (ULTIMATE MASTER §6.4, probe §4). The time and date come from the
 * device clock only — no backend, no network, nothing invented.
 *
 * LIMITATION (documented): the values are formatted in English
 * (`2:35 PM`, `Sunday, November 15, 2026`) in every language for now.
 * Per-language date/time formatting is a follow-up, not a guess — the
 * device value itself is always correct.
 */
export function formatDeviceTime(now: Date = new Date()): string {
  return now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export function formatDeviceDate(now: Date = new Date()): string {
  return now.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

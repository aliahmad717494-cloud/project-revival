// @ts-nocheck
/**
 * Call log + missed-call notes for the default dialer (backlog §AA,
 * 19 Nov 2026).
 *
 * The native side is the source of truth: the system call log comes
 * from the CallLog provider (READ_CALL_LOG) and missed calls are
 * recorded by JssInCallService (SharedPreferences) — both read
 * through the JssDialer plugin (src/dialer/dialer.ts). This module
 * is the pure TypeScript side: entry types, day grouping (local
 * day keys, same rule as the scroll counter — never toISOString()
 * for "today"), and the announcement texts the agent speaks:
 *   - who is calling ("Ammi se call aa rahi hai — 0300…")
 *   - missed-call summary ("aap ki 2 missed calls hain — Ammi, 0312…")
 *
 * Nothing here invents a call: an entry with no name shows the
 * number only ("unknown number" is labelled as unknown, never given
 * a guessed name). On the web build there is no native plugin, so
 * the log is empty and the panel says so honestly.
 */

import { getDialerString, type DialerLangVariant, type DialerSlots } from './dialer-strings';
import { localDayKey } from '../modules/scroll/scroll-counter';

export type CallLogType = 'incoming' | 'outgoing' | 'missed';
export type CallDirection = 'incoming' | 'outgoing';

export interface CallLogEntry {
  /** E.164 / national number as the system stored it, may be null
   *  (withheld number). */
  number: string | null;
  /** Saved-contact / cached name, may be null. */
  name: string | null;
  type: CallLogType;
  /** ms since epoch (system clock). */
  date: number;
  /** Call length in seconds (0 for missed / unanswered). */
  durationSec: number;
}

export interface MissedCallNote {
  number: string | null;
  name: string | null;
  /** ms since epoch when the call ended unanswered. */
  at: number;
}

export interface LiveCall {
  number: string | null;
  name: string | null;
  direction: CallDirection;
  state: 'idle' | 'ringing' | 'active' | 'holding' | 'disconnected';
  startedAt: number;
  durationMs: number;
}

/** Display name for an entry: saved name, else the number, else the
 *  "unknown caller" label in the user's language. */
export function displayNameForCall(
  entry: { number: string | null; name: string | null },
  lang: DialerLangVariant,
): string {
  if (entry.name && entry.name.trim()) return entry.name.trim();
  if (entry.number && entry.number.trim()) return entry.number.trim();
  return getDialerString(lang, 'unknownCaller', {});
}

/** Local day key (YYYY-MM-DD, device-local) for one entry — the
 *  grouping key for "today / yesterday" in the panel. Reuses the
 *  scroll counter's localDayKey so the rule stays in one place. */
export function callLogDayKey(dateMs: number): string {
  return localDayKey(new Date(dateMs));
}

/** Group entries by local day, newest day first, entries inside a
 *  day newest first. Pure — the panel renders the groups. */
export function groupCallLogByDay(entries: CallLogEntry[]): Array<{ day: string; entries: CallLogEntry[] }> {
  const byDay = new Map<string, CallLogEntry[]>();
  const sorted = [...entries].sort((a, b) => b.date - a.date);
  for (const e of sorted) {
    const day = localDayKey(new Date(e.date));
    const list = byDay.get(day) ?? [];
    list.push(e);
    byDay.set(day, list);
  }
  return [...byDay.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([day, list]) => ({ day, entries: list }));
}

/** "Ammi se call aa rahi hai — 0300…" / "Unknown number se call aa
 *  rahi hai." Never invents a name: no name → number only. */
export function announceCallerText(call: LiveCall, lang: DialerLangVariant): string {
  const slots: DialerSlots = {
    name: call.name ?? undefined,
    number: call.number ?? undefined,
  };
  if (call.name && call.name.trim()) {
    return getDialerString(lang, 'incomingAnnounceNamed', slots);
  }
  if (call.number && call.number.trim()) {
    return getDialerString(lang, 'incomingAnnounceNumber', slots);
  }
  return getDialerString(lang, 'incomingAnnounceUnknown', slots);
}

/** "Aap ki 2 missed calls hain — Ammi (0300…), 0312…." Names first,
 *  then bare numbers; at most 3 listed, the rest counted ("aur 2").
 *  Empty list → the "no missed calls" line. */
export function missedCallsSummary(missed: MissedCallNote[], lang: DialerLangVariant): string {
  if (missed.length === 0) {
    return getDialerString(lang, 'missedSummaryNone', {});
  }
  const shown = missed.slice(0, 3).map((m) => displayNameForCall(m, lang));
  const rest = missed.length - shown.length;
  return getDialerString(lang, 'missedSummary', {
    count: missed.length,
    names: shown.join(', '),
    rest: rest > 0 ? rest : undefined,
  });
}

/** Short "2 missed" badge text for the panel header. */
export function missedCallsBadge(missed: MissedCallNote[], lang: DialerLangVariant): string {
  return getDialerString(lang, 'missedCallsBadge', { count: missed.length });
}
